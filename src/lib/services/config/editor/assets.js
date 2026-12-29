import { isObject } from '@sveltia/utils/object';

import { getNestedObject } from '$lib/services/config/editor/nested-options';

/**
 * Global options about assets, which are edited in the Assets tab along with the media libraries
 * rather than with the other global settings.
 */
export const ASSET_OPTIONS = [
  'media_folder',
  'public_folder',
  'asset_library',
  'asset_collections',
];

/**
 * A group of media library options to edit.
 * @typedef {object} MediaLibraryGroup
 * @property {string[]} path Option names leading from the configuration to the options.
 * @property {string} definitionName Name of the definition describing them in the JSON schema.
 * @property {string[]} exclude Options to leave out.
 * @property {boolean} expanded Whether the group starts open.
 * @property {string[]} [ownOptions] Options the configuration sets there. Only for the group of the
 * repository, see {@link getReplacingOptions}.
 */

/**
 * Get the names of the options set in an object of the configuration.
 * @param {unknown} object Object, if it’s there.
 * @returns {string[]} Option names.
 */
const getOptionNames = (object) => (isObject(object) ? Object.keys(object) : []);

/**
 * Check whether the options of the default media library, which is the repository, are set with the
 * legacy `media_library` option. It’s only used without `media_libraries.default`, and can also be
 * about another library, such as Cloudinary.
 * @param {Record<string, any>} config Configuration.
 * @returns {boolean} Result.
 */
const usesLegacyOption = ({ media_libraries: libraries, media_library: legacyLibrary }) =>
  (libraries?.default ?? undefined) === undefined &&
  isObject(legacyLibrary) &&
  (legacyLibrary.name ?? 'default') === 'default';

/**
 * Get the groups of media library options that can be edited: those of the repository, where the
 * configuration has them, those shared between the libraries, and the other libraries. The options
 * of the repository are left out if it’s turned off with `false`, as setting one would turn it on
 * again.
 * @param {Record<string, any>} config Configuration.
 * @returns {MediaLibraryGroup[]} Groups.
 */
export const getMediaLibraryGroups = (config) => {
  const { media_libraries: libraries } = config;
  const legacy = usesLegacyOption(config);
  const library = legacy ? config.media_library : libraries?.default;
  const sharedOptions = getOptionNames(libraries?.all);
  const ownOptions = getOptionNames(library?.config);

  return [
    ...(library === false
      ? []
      : [
          {
            path: legacy ? ['media_library', 'config'] : ['media_libraries', 'default', 'config'],
            definitionName: 'GlobalDefaultMediaLibraryConfig',
            exclude: [],
            expanded: !!ownOptions.length || !sharedOptions.length,
            ownOptions,
          },
        ]),
    {
      path: ['media_libraries', 'all'],
      definitionName: 'SharedMediaLibraryOptions',
      exclude: [],
      expanded: !!sharedOptions.length,
    },
    // The other libraries, like `stock_assets` and the storage services, and the image creation
    {
      path: ['media_libraries'],
      definitionName: 'MediaLibraries',
      exclude: ['default', 'all'],
      expanded: getOptionNames(libraries).some((key) => key !== 'default' && key !== 'all'),
    },
  ];
};

/**
 * Get the options to leave out of a group because setting them there would replace a shared one as
 * a whole, e.g. all the `transformations` for the sake of one. An option the repository has, or had
 * when the groups were found, is still offered, so it doesn’t go away as its value is cleared.
 * @param {Record<string, any>} config Configuration.
 * @param {MediaLibraryGroup} group Group.
 * @returns {string[]} Option names. Empty for a group other than that of the repository.
 */
export const getReplacingOptions = (config, { path, ownOptions }) => {
  if (!ownOptions) {
    return [];
  }

  const currentOptions = getOptionNames(getNestedObject(config, path));

  return getOptionNames(config.media_libraries?.all).filter(
    (key) => !ownOptions.includes(key) && !currentOptions.includes(key),
  );
};
