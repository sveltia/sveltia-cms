import { getAssetKind, isMediaKind } from '$lib/services/assets/kinds';
import { getAssetReferences } from '$lib/services/assets/references';
import { MEDIA_FIELD_TYPES } from '$lib/services/contents/fields';
import { isAcceptedFile } from '$lib/services/integrations/media-libraries/default';

/**
 * @import { Asset, CompanionEntry, Entry } from '$lib/types/private';
 * @import { Field, MediaField } from '$lib/types/public';
 */

/**
 * Regular expression to match the extensions of TypeScript files, which the media type lookup takes
 * for MPEG transport streams, i.e. `video/mp2t`.
 */
const TYPESCRIPT_REGEX = /\.[cm]?ts$/i;
/**
 * Regular expression to match the extensions of archives and e-books, which are often offered for
 * download with a File field, and nothing a site or its build runs. Any other `.gz` file isn’t one
 * of them: a server set up to serve precompressed files answers a request for `app.js` with
 * `app.js.gz`.
 */
const ARCHIVE_REGEX = /\.(?:7z|epub|rar|tar(?:\.gz)?|tgz|zip)$/i;

/**
 * Check whether the site configuration explicitly allows the given file in the given field. A
 * wildcard, such as `*` or `text/*`, isn’t explicit enough to let a script or a configuration file
 * through.
 * @param {MediaField} field Field config.
 * @param {string} path File path.
 * @returns {boolean} Result.
 */
const isExplicitlyAccepted = ({ accept }, path) => {
  const specifiers = (typeof accept === 'string' ? accept : '')
    .split(',')
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier && !specifier.includes('*'));

  // No specifier would mean any file
  return !!specifiers.length && isAcceptedFile({ name: path }, specifiers.join(','));
};

/**
 * Check whether the type of the given file suits the field referring to it: an image for an Image
 * field; an image, video or audio file for a Markdown or RichText field; and any of those, a
 * document or an archive for a File field. A File or Image field can allow more with its `accept`
 * option. Anything else could be a script the site serves or a configuration file its build reads,
 * which a pull request mustn’t bring in under the cover of an entry. The types are listed rather
 * than ruled out, as there’s no telling all the files a build may read.
 * @param {Field} field Field config.
 * @param {string} path File path.
 * @returns {boolean} Result.
 */
export const isSuitableAsset = (field, path) => {
  const { widget: fieldType = 'string' } = field;

  if (
    MEDIA_FIELD_TYPES.includes(fieldType) &&
    isExplicitlyAccepted(/** @type {MediaField} */ (field), path)
  ) {
    return true;
  }

  if (TYPESCRIPT_REGEX.test(path)) {
    return false;
  }

  const kind = getAssetKind(path);

  if (fieldType === 'image') {
    return kind === 'image';
  }

  return (
    isMediaKind(kind) || (fieldType === 'file' && (kind === 'document' || ARCHIVE_REGEX.test(path)))
  );
};

/**
 * Get those of the given asset paths that can be published along with the given entry, because the
 * entry, or an entry committed along with it, displays the file in a field its type suits. This is
 * stricter than `getUsedAssetPaths()`: a reference in a comment or code doesn’t count, as nobody
 * reviewing the entry would see it.
 * @param {Entry} entry Entry being published.
 * @param {CompanionEntry[]} companions Entries of other collections committed along with it.
 * @param {string[]} paths Asset paths.
 * @returns {Promise<Set<string>>} Paths that can be published.
 */
export const getPublishableAssetPaths = async (entry, companions, paths) => {
  if (!paths.length) {
    return new Set();
  }

  const references = await getAssetReferences(
    paths.map((path) => ({ asset: /** @type {Asset} */ ({ path }) })),
    {
      entries: [entry, ...companions.map(({ entry: companion }) => companion)],
      displayedOnly: true,
    },
  );

  return new Set(
    references.flatMap(({ targetIndexes, fieldConfig }) =>
      targetIndexes
        .map((index) => paths[index])
        .filter((path) => isSuitableAsset(fieldConfig, path)),
    ),
  );
};
