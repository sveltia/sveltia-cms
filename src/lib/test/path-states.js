// Test data shared by the `fetchUnchangedPaths()` tests of the Git backends

/**
 * Files as `[mode, oid]` on the configured branch and at the head commit, with `undefined` for a
 * side that doesn’t have the file.
 * @type {Record<string, ([string, string] | undefined)[]>}
 */
export const PATH_STATES = {
  'same.md': [
    ['100644', 'b1'],
    ['100644', 'b1'],
  ],
  'changed.md': [
    ['100644', 'b2'],
    ['100644', 'b3'],
  ],
  'added.md': [undefined, ['100644', 'b4']],
  'missing.md': [undefined, undefined],
  'module-changed': [
    ['160000', 'c1'],
    ['160000', 'c2'],
  ],
  'module-added': [undefined, ['160000', 'c3']],
  'module-removed': [['160000', 'c4'], undefined],
  'module-same': [
    ['160000', 'c5'],
    ['160000', 'c5'],
  ],
  // Turned into a symbolic link, whose target is the text of the file
  'link.md': [
    ['100644', 'b5'],
    ['120000', 'b5'],
  ],
};

/**
 * What `fetchUnchangedPaths()` is to find among {@link PATH_STATES}.
 */
export const UNCHANGED_PATHS = {
  identical: ['same.md', 'module-same'],
  missing: ['missing.md'],
};
