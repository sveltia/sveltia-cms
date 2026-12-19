/**
 * Entry point of the `revisions` chunk, built separately from the main bundle and loaded on demand,
 * as it’s only needed once a user opens the Revisions dialog from the History panel of the entry
 * editor. It includes the diff library. The modules it shares with the rest of the app come from
 * the main bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
export { default as RevisionsDialog } from '$lib/components/contents/details/revisions/revisions-dialog.svelte';
