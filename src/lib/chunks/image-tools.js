/**
 * Entry point of the `image-tools` chunk, built separately from the main bundle and loaded on
 * demand, as the image editor and the panels to create an image are only needed once a user edits
 * or creates an image. The modules it shares with the rest of the app come from the main bundle,
 * see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=image-tools';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as ImageCreationPanel } from '$lib/components/assets/shared/image-creation/image-creation-panel.svelte';
export { default as EditImageDialog } from '$lib/components/assets/shared/image-editor/edit-image-dialog.svelte';

registerChunkStrings(strings);
