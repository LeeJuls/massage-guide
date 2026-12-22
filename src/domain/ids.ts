/** "Vertebra L3" -> "vertebra-l3", the id used in GLB node names. */
export const boneId = (mesh: string): string => mesh.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Key of an item's search words in `search.json`. Vertebrae use their short code: `alias.bone.L3`. */
export const aliasKey = (kind: 'region' | 'muscle' | 'bone', id: string): string =>
  `alias.${kind}.${kind === 'bone' ? (/-([ctl]\d+)$/.exec(id)?.[1]?.toUpperCase() ?? id) : id}`;
