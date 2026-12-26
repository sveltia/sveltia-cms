import { describe, expect, test } from 'vitest';

import { settingsChunk } from './settings-loader';

describe('settingsChunk', () => {
  // The chunk is compiled from source on first import, its Svelte components included, which can
  // take longer than the default timeout on a busy machine
  test('loads the settings chunk', { timeout: 30000 }, async () => {
    const { SettingsDialog, SettingsPage } = await settingsChunk.load();

    expect(SettingsDialog).toBeTypeOf('function');
    expect(SettingsPage).toBeTypeOf('function');
  });
});
