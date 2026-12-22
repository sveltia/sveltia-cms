import { describe, expect, test, vi } from 'vitest';

import { parseEntryFile } from '$lib/services/contents/file/parse';

import { findLostKeys } from './lost-data';

vi.mock('$lib/services/contents/file/parse', () => ({
  parseEntryFile: vi.fn(async ({ text }) => JSON.parse(text)),
}));

describe('findLostKeys()', () => {
  test('parses both files without remembering anything about them', async () => {
    const folder = { collectionName: 'posts' };

    expect(
      await findLostKeys({ path: 'a.json', original: '{"a":1,"b":2}', data: '{"a":1}', folder }),
    ).toEqual(['b']);
    expect(parseEntryFile).toHaveBeenCalledWith(
      { path: 'a.json', text: '{"a":1}', folder },
      { detached: true },
    );
  });
});
