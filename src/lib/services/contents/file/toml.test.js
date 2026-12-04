import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';

import { loadTomlLibraryFor, tomlLibrary } from './toml';

vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(),
}));

describe('loadTomlLibraryFor()', () => {
  const library = { parse: vi.fn(), stringify: vi.fn(), TomlDate: vi.fn() };

  beforeEach(() => {
    tomlLibrary.reset();
    vi.mocked(loadChunk).mockResolvedValue(library);
  });

  test.each(['toml', 'toml-frontmatter'])(
    'loads the `toml` chunk for the %s format',
    async (format) => {
      await loadTomlLibraryFor(format);

      expect(loadChunk).toHaveBeenCalledExactlyOnceWith('toml');
      expect(tomlLibrary.get()).toBe(library);
    },
  );

  test.each(['yaml', 'yaml-frontmatter', 'json', 'frontmatter', 'raw', undefined])(
    'loads nothing for the %s format',
    async (format) => {
      await loadTomlLibraryFor(format);

      expect(loadChunk).not.toHaveBeenCalled();
      expect(() => tomlLibrary.get()).toThrow('The toml chunk is not loaded yet.');
    },
  );
});
