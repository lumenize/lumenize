/**
 * Pictures — the platform's first blob: uploaded behind a bearer, served in public. A profile's
 * picture and an account's or app's go through the same route, and each is stored where it
 * belongs: in the Profile, or in the scope's `_About`.
 *
 * A profile's `picture` is a PUBLIC field (ADR-012): anyone holding the profileId may read it. An
 * `_About`'s is readable by anyone its `about` node's grants reach, `anyone` by default. Either is
 * rendered by `<img>` tags on every surface — Studio, a built app, Home — each on its own host.
 * Serving is unauthenticated because holding the URL is the capability, exactly as holding the
 * profileId is for the field itself (`calibration.md` § 1 — do not gate a public thing). There is
 * little to gate it by in any case: an image load carries no bearer, and on a scope host no cookie of
 * ours either, since every session lives on the platform host (ADR-022).
 *
 * The stored value is the relative path `/pictures/{key}`, so it names no host: no tenant's slug
 * lands in markup another scope renders, and each `<img>` resolves it against the host that served
 * its page, every one of which answers `/pictures`.
 *
 * The bucket is the platform's ONE blob bucket (`BLOBS`), never per-app infrastructure
 * (roadmap-pre-alpha-fast-follow § blob storage). Keys are random and opaque (ADR-010) under a
 * `profile-pictures/` prefix; a new picture is a NEW key, so every URL is immutable and cached
 * forever, and a changed picture propagates by the Profile's own fanout, not by cache expiry.
 *
 * Studio's agent stores the picture of an app's agent by the same steps ({@link storePicture}), from a
 * file attached to a post.
 *
 * Trust boundary (security.md): the upload derives WHOSE picture from the VERIFIED claims — never
 * from the body or a header — sniffs the container from magic bytes rather than trusting
 * `Content-Type`, and bounds the size before reading it. The serve trusts nothing but the key's
 * shape, which admits no separator, so a key can never name anything outside the prefix.
 */
import { debug } from '@lumenize/debug';
import { verifyAccessToken } from '@lumenize/mesh/auth';
import { PICTURES_PREFIX, isPictureKey } from '@lumenize/resources';

/** A display avatar, not an archive — the SPA downscales before upload, so this is a hard ceiling
 *  against a raw camera file, not a target. */
export const PICTURE_MAX_BYTES = 2 * 1024 * 1024;
const KEY_PREFIX = 'profile-pictures/';
const IMMUTABLE = 'public, max-age=31536000, immutable';

export interface ImageKind { mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; ext: 'png' | 'jpg' | 'gif' | 'webp' }

/** The container, from magic bytes. `undefined` for anything that is not one of the four we serve. */
export function sniffImage(b: Uint8Array): ImageKind | undefined {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { mime: 'image/png', ext: 'png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 &&
      (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return { mime: 'image/gif', ext: 'gif' };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { mime: 'image/webp', ext: 'webp' };
  return undefined;
}

/** Why the upload route refuses, as it answers it. */
interface Refusal { status: number; error: string; description: string }

function refuse({ status, error, description }: Refusal): Response {
  return new Response(JSON.stringify({ error, error_description: description }), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

/** A picture as it is stored, or why it is refused. */
export type StoredPicture =
  | { url: string; bytes: number; type: ImageKind['mime'] }
  | { refused: Refusal };

const TOO_LARGE = { status: 413, error: 'too_large', description: `Pictures are capped at ${PICTURE_MAX_BYTES} bytes` };

/** Store `bytes` as the picture of `profileId`, and answer the address its Profile keeps. The type
 *  comes from the bytes alone, since whoever sent them wrote any other word on it. */
export async function storePicture(env: Pick<Env, 'BLOBS'>, bytes: Uint8Array, profileId: string): Promise<StoredPicture> {
  if (bytes.byteLength === 0) return { refused: { status: 400, error: 'empty', description: 'No image bytes were sent' } };
  if (bytes.byteLength > PICTURE_MAX_BYTES) return { refused: TOO_LARGE };
  const kind = sniffImage(bytes);
  if (!kind) return { refused: { status: 415, error: 'unsupported_type', description: 'PNG, JPEG, GIF or WebP only' } };

  const segment = `${crypto.randomUUID()}.${kind.ext}`;
  await env.BLOBS.put(KEY_PREFIX + segment, bytes, {
    httpMetadata: { contentType: kind.mime, cacheControl: IMMUTABLE },
    // Attribution only — never an authorization input (the serve is public by design).
    customMetadata: { profileId },
  });
  debug('nebula.pictures.upload').info('stored', { profileId, bytes: bytes.byteLength, type: kind.mime });
  // Relative, so the stored value names no host (the module JSDoc).
  return { url: `${PICTURES_PREFIX}/${segment}`, bytes: bytes.byteLength, type: kind.mime };
}

/** `PUT /pictures` — body is the image bytes; answers `{ url }` for the Profile to store. */
export async function handlePictureUpload(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
  const jwt = token ? await verifyAccessToken(token, env) : null;
  if (!jwt) return refuse({ status: 401, error: 'invalid_token', description: 'A valid access token is required' });
  if (!jwt.profileId) return refuse({ status: 403, error: 'no_profile', description: 'This session carries no profile to attach a picture to' });

  // Bound BEFORE reading: a declared size over the cap is refused without buffering it.
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > PICTURE_MAX_BYTES) return refuse(TOO_LARGE);
  const stored = await storePicture(env, new Uint8Array(await request.arrayBuffer()), jwt.profileId);
  if ('refused' in stored) return refuse(stored.refused);
  return Response.json(stored);
}

/** `GET /pictures/{key}` — public, immutable. */
export async function servePicture(segment: string, env: Env): Promise<Response> {
  if (!isPictureKey(segment)) return new Response('Not Found', { status: 404 });
  const obj = await env.BLOBS.get(KEY_PREFIX + segment);
  if (!obj) return new Response('Not Found', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', IMMUTABLE);
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(obj.body, { headers });
}
