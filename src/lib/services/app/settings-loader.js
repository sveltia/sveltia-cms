import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/settings')} SettingsChunk
 */

/**
 * Loader of the `settings` chunk, which holds the Settings dialog and page. It’s fetched when the
 * account menu is first opened, which leads to the settings.
 * @type {LazyModule<SettingsChunk>}
 */
export const settingsChunk = createChunkModule('settings');
