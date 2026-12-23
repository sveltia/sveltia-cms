import { describe, expect, test } from 'vitest';

import { imageToolsChunk } from './image-tools-loader';

describe('imageToolsChunk', () => {
  // The chunk is compiled from source on first import, its Svelte components included, which can
  // take longer than the default timeout on a busy machine
  test('loads the image tools chunk', { timeout: 30000 }, async () => {
    const { EditImageDialog, ImageCreationPanel } = await imageToolsChunk.load();

    expect(EditImageDialog).toBeTypeOf('function');
    expect(ImageCreationPanel).toBeTypeOf('function');
  });
});
