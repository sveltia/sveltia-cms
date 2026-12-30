/**
 * Entry point of the `gitea` chunk, built separately from the main bundle and loaded on demand, as
 * only a site configured with the Gitea or Forgejo backend needs it. The modules it shares with the
 * rest of the app come from the main bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=gitea';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as gitea, forgejo } from '$lib/services/backends/git/gitea';

registerChunkStrings(strings);
