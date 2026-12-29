import { getCollection } from '$lib/services/contents/collection';
import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { getCollectionFile } from '$lib/services/contents/collection/files';

/**
 * @import {
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * Look up what content is checked against.
 * @param {object} args Arguments.
 * @param {string} args.collection Collection name.
 * @param {string} [args.file] File name.
 * @param {string} [args.locale] Locale.
 * @returns {{
 * collection: InternalCollection,
 * collectionFile: InternalCollectionFile | undefined,
 * locale: InternalLocaleCode,
 * }} Collection, file in a file/singleton collection, and locale, the default one if not given.
 * @throws {Error} If the collection, file or locale is unknown, or the file is missing.
 */
export const resolveTarget = ({ collection: collectionName, file: fileName, locale }) => {
  // The internal name of a companion file isn’t part of the API
  const collection = isCompanionCollectionName(collectionName)
    ? undefined
    : getCollection(collectionName);

  if (!collection) {
    throw new Error(`Unknown collection: "${collectionName}"`);
  }

  const collectionFile = getCollectionFile(collection, fileName);

  if (fileName !== undefined && !collectionFile) {
    throw new Error(`Unknown file in the "${collectionName}" collection: "${fileName}"`);
  }

  if (fileName === undefined && '_fileMap' in collection) {
    throw new Error(
      `The \`file\` option is required for the "${collectionName}" file/singleton collection`,
    );
  }

  const { allLocales, defaultLocale } = (
    collectionFile ?? /** @type {InternalEntryCollection} */ (collection)
  )._i18n;

  if (locale !== undefined && !allLocales.includes(locale)) {
    throw new Error(`Unknown locale in the "${collectionName}" collection: "${locale}"`);
  }

  return { collection, collectionFile, locale: locale ?? defaultLocale };
};
