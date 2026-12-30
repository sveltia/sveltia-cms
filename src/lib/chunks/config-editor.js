/**
 * Entry point of the `config-editor` chunk, built separately from the main bundle and loaded on
 * demand, as only developers open the CMS Configuration section of the Administration page, which
 * `ConfigPanel` renders the editor in. The modules it shares with the rest of the app come from the
 * main bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=config-editor';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as ConfigEditor } from '$lib/components/admin/config-editor/config-editor.svelte';

registerChunkStrings(strings);
