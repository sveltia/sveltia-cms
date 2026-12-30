/**
 * Entry point of the `revisions` chunk, built separately from the main bundle and loaded on demand,
 * as it’s only needed once a user opens the Revisions dialog from the History panel of the entry
 * editor, or the Review dialog of an unpublished entry, which shows the changes with its diff. It
 * includes the diff library. The modules it shares with the rest of the app come from the main
 * bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=revisions';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as RevisionDiff } from '$lib/components/contents/details/revisions/revision-diff.svelte';
export { default as RevisionsDialog } from '$lib/components/contents/details/revisions/revisions-dialog.svelte';

registerChunkStrings(strings);
