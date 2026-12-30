/**
 * Entry point of the `live-preview` chunk, built separately from the main bundle and loaded on
 * demand, as it’s only needed for an entry with the `editor.live_preview` option. The modules it
 * shares with the rest of the app come from the main bundle, see `shareMainModules()` in
 * `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=live-preview';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as LivePreview } from '$lib/components/contents/details/preview/live/live-preview.svelte';

registerChunkStrings(strings);
