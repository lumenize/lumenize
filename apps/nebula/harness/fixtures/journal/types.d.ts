// The ontology `website/docs/nebula/files.md` declares, checked by `@check-example`, which
// `file-image-shows` builds as `src/ontology/types.d.ts`. Edit the two together.
/** @title Entry */
export interface Entry {
  /** @title Text */
  text: string;
  /** @title Photos */
  photos: _File[];
}
