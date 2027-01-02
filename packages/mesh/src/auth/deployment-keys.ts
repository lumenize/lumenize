/**
 * The deployment's JWT signing key pair, as every token this deployment issues uses it: an access
 * token, and a file ticket (`@lumenize/resources`' `file-tickets.ts`). `PRIMARY_JWT_KEY` picks
 * BLUE or GREEN to sign with, and both public keys verify, so a key rotation keeps every token
 * already issued. Imports nothing from `cloudflare:workers`, so the Worker and every mesh node take it.
 *
 * Each kind of token names itself with a `typ` claim, or names none, as an access token does.
 * {@link verifyDeploymentJwt} takes the kind its caller expects, so no kind passes for another.
 */
import { signJwt, verifyJwtWithRotation, importPrivateKey, importPublicKey } from '@lumenize/crypto';
import type { JwtPayload } from '@lumenize/crypto';

/**
 * Imported keys, by PEM. An import is a `crypto.subtle` call per token otherwise, and a PEM names
 * one key for the life of the isolate. A rotation changes the PEM, so it misses here.
 */
const keyCache = new Map<string, Promise<CryptoKey>>();
function cachedKey(pem: string, load: (pem: string) => Promise<CryptoKey>): Promise<CryptoKey> {
  let key = keyCache.get(pem);
  if (!key) {
    key = load(pem);
    key.catch(() => keyCache.delete(pem));
    keyCache.set(pem, key);
  }
  return key;
}

/** Sign `payload` with the deployment's active private key. Throws when that key is not configured. */
export async function signDeploymentJwt(env: object, payload: JwtPayload): Promise<string> {
  const e = env as { PRIMARY_JWT_KEY?: string; JWT_PRIVATE_KEY_BLUE?: string; JWT_PRIVATE_KEY_GREEN?: string };
  const activeKey = (e.PRIMARY_JWT_KEY || 'BLUE') as 'BLUE' | 'GREEN';
  const privateKeyPem = activeKey === 'GREEN' ? e.JWT_PRIVATE_KEY_GREEN : e.JWT_PRIVATE_KEY_BLUE;
  if (!privateKeyPem) throw new Error(`JWT private key not configured for ${activeKey}`);
  return signJwt(payload, await cachedKey(privateKeyPem, importPrivateKey), activeKey);
}

/**
 * The payload of a token either public key signed whose `typ` is `typ`, or `null`. Leave `typ` out
 * for a kind that names none: a token naming any `typ` is then refused. Throws when no public key
 * is configured.
 */
export async function verifyDeploymentJwt(token: string, env: object, typ?: string): Promise<JwtPayload | null> {
  const e = env as { JWT_PUBLIC_KEY_BLUE?: string; JWT_PUBLIC_KEY_GREEN?: string };
  const pems = [e.JWT_PUBLIC_KEY_BLUE, e.JWT_PUBLIC_KEY_GREEN].filter(Boolean) as string[];
  if (pems.length === 0) throw new Error('No JWT public keys found in env');
  const payload = await verifyJwtWithRotation(token, await Promise.all(pems.map((pem) => cachedKey(pem, importPublicKey))));
  if (!payload) return null;
  if (typ === undefined ? 'typ' in payload : (payload as { typ?: unknown }).typ !== typ) return null;
  return payload;
}
