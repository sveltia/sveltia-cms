/**
 * Entry point of the `settings` chunk, built separately from the main bundle and loaded on demand,
 * as it’s only needed once a user opens the settings: the Settings dialog and, on small screens,
 * the Settings page, with their panels, and the re-saving of all content, which the Developer panel
 * offers. The modules it shares with the rest of the app, including a few of the panel controls
 * used elsewhere, come from the main bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=settings';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as SettingsDialog } from '$lib/components/settings/settings-dialog.svelte';
export { default as SettingsPage } from '$lib/components/settings/settings-page.svelte';

registerChunkStrings(strings);
