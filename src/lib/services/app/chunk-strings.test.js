import { addMessages } from '@sveltia/i18n';
import { describe, expect, test, vi } from 'vitest';

import { registerChunkStrings } from './chunk-strings';

vi.mock('@sveltia/i18n', () => ({ addMessages: vi.fn() }));

describe('registerChunkStrings()', () => {
  test('registers the strings of a chunk as English ones', () => {
    registerChunkStrings({ a: 'A' });

    expect(addMessages).toHaveBeenCalledExactlyOnceWith('en-US', { a: 'A' });
  });

  test('registers nothing where the strings aren’t split', () => {
    vi.mocked(addMessages).mockClear();
    registerChunkStrings({});

    expect(addMessages).not.toHaveBeenCalled();
  });
});
