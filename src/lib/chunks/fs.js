/**
 * Entry point of the `fs` chunk, built separately from the main bundle and loaded on demand, as
 * only the backends working with files in the browser need it: the local backend, which developers
 * use to edit a repository on their own computer, and the test backend, which demo sites and the
 * tests use. The modules it shares with the rest of the app come from the main bundle, see
 * `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=fs';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { checkLocalGitStatus, default as local } from '$lib/services/backends/fs/local';
export { default as test } from '$lib/services/backends/fs/test';

registerChunkStrings(strings);
