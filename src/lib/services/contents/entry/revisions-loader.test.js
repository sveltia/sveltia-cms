import { describe, expect, test } from 'vitest';

import { revisionsChunk } from './revisions-loader';

describe('revisionsChunk', () => {
  // The chunk is compiled from source on first import, its Svelte components included, which can
  // take longer than the default timeout on a busy machine
  test('loads the revisions chunk', { timeout: 30000 }, async () => {
    const { RevisionsDialog } = await revisionsChunk.load();

    expect(RevisionsDialog).toBeTypeOf('function');
  });
});
