import { describe, expect, test } from 'vitest';

import { livePreviewChunk } from './live-preview-loader';

describe('livePreviewChunk', () => {
  // The chunk is compiled from source on first import, its Svelte components included, which can
  // take longer than the default timeout on a busy machine
  test('loads the live preview chunk', { timeout: 30000 }, async () => {
    const { LivePreview } = await livePreviewChunk.load();

    expect(LivePreview).toBeTypeOf('function');
  });
});
