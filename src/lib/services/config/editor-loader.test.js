import { describe, expect, test } from 'vitest';

import { configEditorChunk } from './editor-loader';

describe('configEditorChunk', () => {
  test('loads the config-editor chunk', async () => {
    const { ConfigEditor } = await configEditorChunk.load();

    expect(ConfigEditor).toBeTypeOf('function');
  });
});
