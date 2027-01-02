/**
 * Answer a request Gitea/Forgejo gets when a file is looked up by object ID: for the head of a
 * branch, or for the listing of a commit or folder. Every commit holds the same files.
 * @param {string} path Request path.
 * @param {Record<string, string>} files Blob SHAs, keyed by path.
 * @returns {Record<string, any> | undefined} Response, or `undefined` for any other request.
 */
export const answerTreeRequest = (path, files) => {
  if (path.includes('/branches/')) {
    return { commit: { id: 'branch-head' } };
  }

  const [, ref] = path.match(/\/git\/trees\/([^?]+)/) ?? [];

  if (!ref) {
    return undefined;
  }

  const [, dir] = decodeURIComponent(ref).match(/^tree:(.+)/) ?? [];
  const prefix = dir ? `${dir}/` : '';
  /** @type {Map<string, Record<string, any>>} */
  const entries = new Map();

  Object.entries(files).forEach(([filePath, sha]) => {
    if (filePath.startsWith(prefix)) {
      const [name, ...rest] = filePath.slice(prefix.length).split('/');

      entries.set(
        name,
        rest.length
          ? { path: name, type: 'tree', mode: '040000', sha: `tree:${prefix}${name}` }
          : { path: name, type: 'blob', mode: '100644', sha },
      );
    }
  });

  return { tree: [...entries.values()], truncated: false, total_count: entries.size };
};
