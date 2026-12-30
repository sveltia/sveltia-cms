/**
 * Entry point of the `assets` chunk, built separately from the main bundle and loaded on demand, as
 * much of the asset management UI is only needed once a user opens the Asset Library or one of the
 * dialogs that pick, upload or describe assets: the Asset Library page, the Select Assets dialog,
 * the Upload Assets confirmation dialog, the Edit Metadata dialog and the widgets of the Cloudinary
 * and ImageKit media libraries. The modules it shares with the rest of the app come from the main
 * bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=assets';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as AssetsPage } from '$lib/components/assets/assets-page.svelte';
export { default as CloudinaryIframe } from '$lib/components/assets/browser/cloudinary-iframe.svelte';
export { default as ImagekitIframe } from '$lib/components/assets/browser/imagekit-iframe.svelte';
export { default as SelectAssetsDialog } from '$lib/components/assets/browser/select-assets-dialog.svelte';
export { default as EditMetadataDialog } from '$lib/components/assets/shared/edit-metadata-dialog.svelte';
export { default as UploadAssetsConfirmDialog } from '$lib/components/assets/shared/upload-assets-confirm-dialog.svelte';

registerChunkStrings(strings);
