import { describe, expect, test } from 'vitest';

import { getMediaLibraryGroups, getReplacingOptions } from './assets';

/**
 * Get the group of the options at the given path.
 * @param {Record<string, any>} config Configuration.
 * @param {string} path Path, separated by dots.
 * @returns {object | undefined} Group without the path and the definition name.
 */
const getGroup = (config, path) => {
  const group = getMediaLibraryGroups(config).find((g) => g.path.join('.') === path);

  return group ? { exclude: group.exclude, expanded: group.expanded } : undefined;
};

/**
 * Get the paths of all the groups.
 * @param {Record<string, any>} config Configuration.
 * @returns {string[]} Paths.
 */
const getPaths = (config) => getMediaLibraryGroups(config).map(({ path }) => path.join('.'));
const DEFAULT = 'media_libraries.default.config';
const ALL = 'media_libraries.all';
const LEGACY = 'media_library.config';

describe('getMediaLibraryGroups()', () => {
  test('starts with the options of the repository open if nothing is set', () => {
    expect(getMediaLibraryGroups({})).toEqual([
      {
        path: ['media_libraries', 'default', 'config'],
        definitionName: 'GlobalDefaultMediaLibraryConfig',
        exclude: [],
        expanded: true,
        ownOptions: [],
      },
      {
        path: ['media_libraries', 'all'],
        definitionName: 'SharedMediaLibraryOptions',
        exclude: [],
        expanded: false,
      },
      {
        path: ['media_libraries'],
        definitionName: 'MediaLibraries',
        exclude: ['default', 'all'],
        expanded: false,
      },
    ]);
  });

  test('opens the shared options instead if only those are set', () => {
    const config = { media_libraries: { all: { max_file_size: 1000 } } };

    expect(getGroup(config, DEFAULT)).toEqual({ exclude: [], expanded: false });
    expect(getGroup(config, ALL)).toEqual({ exclude: [], expanded: true });
  });

  test('leaves out the options of the repository if it’s turned off', () => {
    expect(getPaths({ media_libraries: { default: false } })).toEqual([ALL, 'media_libraries']);
  });

  test('edits the legacy option if it’s the one used for the repository', () => {
    const config = { multiple: true };

    expect(getPaths({ media_library: { config } })[0]).toBe(LEGACY);
    expect(getPaths({ media_library: { name: 'default', config } })[0]).toBe(LEGACY);
    expect(getGroup({ media_library: { config } }, LEGACY)).toEqual({
      exclude: [],
      expanded: true,
    });
    // An empty YAML key
    expect(getPaths({ media_library: { config }, media_libraries: { default: null } })[0]).toBe(
      LEGACY,
    );

    // Not used
    expect(getPaths({ media_library: { config }, media_libraries: { default: {} } })[0]).toBe(
      DEFAULT,
    );
    // Another library
    expect(getPaths({ media_library: { name: 'cloudinary', config } })[0]).toBe(DEFAULT);
    expect(getPaths({ media_library: null })[0]).toBe(DEFAULT);
  });

  test('opens the other libraries if a storage service is set, even turned off', () => {
    [{ imagekit: { url_endpoint: 'https://ik.imagekit.io/x' } }, { aws_s3: false }].forEach(
      (libraries) => {
        expect(getGroup({ media_libraries: libraries }, 'media_libraries')).toMatchObject({
          expanded: true,
        });
      },
    );
  });

  test('opens the other libraries if one is set', () => {
    ['stock_assets', 'image_creation'].forEach((name) => {
      expect(getGroup({ media_libraries: { [name]: false } }, 'media_libraries')).toEqual({
        exclude: ['default', 'all'],
        expanded: true,
      });
    });
  });
});

describe('getReplacingOptions()', () => {
  const all = { max_file_size: 1000, transformations: { raster_image: { width: 800 } } };

  test('gives the options that are only shared', () => {
    const config = { media_libraries: { all } };
    const [repository, shared, others] = getMediaLibraryGroups(config);

    expect(getReplacingOptions(config, repository)).toEqual(['max_file_size', 'transformations']);
    expect(getReplacingOptions(config, shared)).toEqual([]);
    expect(getReplacingOptions(config, others)).toEqual([]);
    expect(getReplacingOptions({}, repository)).toEqual([]);
  });

  test('follows the changes made after the groups were found', () => {
    const [repository] = getMediaLibraryGroups({});

    expect(getReplacingOptions({ media_libraries: { all } }, repository)).toEqual([
      'max_file_size',
      'transformations',
    ]);
    // Set for the repository first
    expect(
      getReplacingOptions(
        { media_libraries: { all, default: { config: { max_file_size: 2000 } } } },
        repository,
      ),
    ).toEqual(['transformations']);
  });

  test('keeps offering an option of the repository once it’s cleared', () => {
    const [repository] = getMediaLibraryGroups({
      media_libraries: { all, default: { config: { max_file_size: 2000 } } },
    });

    expect(getReplacingOptions({ media_libraries: { all } }, repository)).toEqual([
      'transformations',
    ]);
  });
});
