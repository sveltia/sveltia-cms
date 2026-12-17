import { describe, expect, test } from 'vitest';

import { configEditorChunk } from './editor-loader';

describe('configEditorChunk', () => {
  // The chunk is compiled from source on first import, its Svelte components included, which can
  // take longer than the default timeout on a busy machine
  test('loads the config-editor chunk', { timeout: 30000 }, async () => {
    const { ConfigEditor } = await configEditorChunk.load();

    expect(ConfigEditor).toBeTypeOf('function');
  });
});
