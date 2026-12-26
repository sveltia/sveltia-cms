/**
 * Runner of the default value providers registered with the `CMS.registerDefaultValueProvider()`
 * API. The values are applied to a draft in `default-values.js`.
 */

import { isObject } from '@sveltia/utils/object';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';
import { getCollection } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { user } from '$lib/services/user/account.svelte';
import { isPlainObject, unflattenMap } from '$lib/services/utils/object';

/**
 * @import {
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import {
 * CustomDefaultValueProvider,
 * CustomDefaultValueProviderArgs,
 * CustomDefaultValueProviderEntry,
 * FieldKeyPath,
 * } from '$lib/types/public';
 */

/**
 * Values given by the providers for each locale, as nested objects.
 * @typedef {Record<InternalLocaleCode, Record<string, any>>} ProviderValues
 */

/**
 * Get the providers that apply to the given collection or file.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] File name.
 * @returns {CustomDefaultValueProvider[]} Providers, in the order of registration.
 */
export const getMatchingDefaultValueProviders = ({ collectionName, fileName }) =>
  [...defaultValueProviderRegistry].filter(
    ({ collection, file }) =>
      (collection === undefined || collection === collectionName) &&
      (file === undefined || file === fileName),
  );

/**
 * Get the entries of a collection for a provider.
 * @param {string} collectionName Collection name.
 * @returns {Promise<CustomDefaultValueProviderEntry[]>} Plain copies of the entries.
 * @throws {Error} If the collection doesn’t exist.
 */
const getProviderEntries = async (collectionName) => {
  const collection = getCollection(collectionName);

  if (!collection) {
    throw new Error(`Collection "${collectionName}" not found`);
  }

  return getEntriesByCollection(collectionName).map(({ slug, locales }) => {
    // A file of a file/singleton collection has an i18n configuration of its own
    const { defaultLocale } =
      ('_fileMap' in collection ? collection._fileMap[slug]?._i18n : undefined) ?? collection._i18n;

    /**
     * Copy the content of a locale.
     * @param {InternalLocaleCode} locale Locale.
     * @returns {Record<string, any>} Nested content.
     */
    const getData = (locale) => unflattenMap(structuredClone(locales[locale]?.content ?? {}));

    return {
      slug,
      data: getData(defaultLocale),
      i18n: Object.fromEntries(
        Object.keys(locales)
          .filter((locale) => locale !== defaultLocale)
          .map((locale) => [locale, { data: getData(locale) }]),
      ),
    };
  });
};

/**
 * Copy a value given by a provider, leaving out the `undefined` properties.
 * @param {any} value Value.
 * @returns {any} Copy.
 * @throws {TypeError} If the value can’t be stored in an entry, e.g. a `Date` or a function.
 */
const copyValue = (value) => {
  if (Array.isArray(value)) {
    return value.map(copyValue);
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, copyValue(item)]),
    );
  }

  if (value !== null && !['string', 'number', 'boolean', 'bigint'].includes(typeof value)) {
    throw new TypeError('The value must be a string, number, boolean, array or plain object');
  }

  return value;
};

/**
 * Set a value at a dotted key path of a nested object, creating the objects and arrays on the way.
 * @param {Record<string, any>} target Object, modified in place.
 * @param {FieldKeyPath} keyPath Key path.
 * @param {any} value Value.
 */
const setValueAt = (target, keyPath, value) => {
  const keys = keyPath.split('.');
  const lastKey = /** @type {string} */ (keys.pop());
  let node = target;

  keys.forEach((key, index) => {
    if (!Object.hasOwn(node, key) || !node[key] || typeof node[key] !== 'object') {
      node[key] = /^\d+$/.test(keys[index + 1] ?? lastKey) ? [] : {};
    }

    node = node[key];
  });

  node[lastKey] = value;
};

/**
 * Run a provider, ignoring what it returns if it’s unsupported or it fails.
 * @param {CustomDefaultValueProvider} provider Provider.
 * @param {CustomDefaultValueProviderArgs} args Arguments.
 * @returns {Promise<[FieldKeyPath, any][]>} Key paths and copies of the values.
 */
const runProvider = async (provider, args) => {
  try {
    const result = await provider.getValues(args);

    if (result === undefined || result === null) {
      return [];
    }

    if (!isObject(result)) {
      // eslint-disable-next-line no-console
      console.warn('A default value provider returned an unsupported value:', result);

      return [];
    }

    return Object.entries(result)
      .filter(([, value]) => value !== undefined)
      .flatMap(([keyPath, value]) => {
        try {
          return [/** @type {[FieldKeyPath, any]} */ ([keyPath, copyValue(value)])];
        } catch (error) {
          // eslint-disable-next-line no-console
          console.warn(`A default value provider gave an unsupported value: ${keyPath}`, error);

          return [];
        }
      });
  } catch (error) {
    // A provider is likely to reject once its run has been aborted
    if (!args.signal.aborted) {
      // eslint-disable-next-line no-console
      console.error(error);
    }

    return [];
  }
};

/**
 * Run the providers that apply to a new entry, for every locale.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {AbortSignal} args.signal Signal passed to the providers.
 * @returns {Promise<ProviderValues> | undefined} Values of each locale, the later registered
 * providers overriding the earlier ones, or `undefined` if no provider applies, so the caller
 * doesn’t have to wait.
 */
export const runDefaultValueProviders = ({ collection, collectionFile, signal }) => {
  const { name: collectionName } = collection;
  const fileName = collectionFile?.name;
  const providers = getMatchingDefaultValueProviders({ collectionName, fileName });

  if (!providers.length) {
    return undefined;
  }

  const { allLocales, defaultLocale } = (collectionFile ?? collection)._i18n;
  const { login, name, email } = user.account ?? {};

  /**
   * Run the providers for a locale.
   * @param {InternalLocaleCode} locale Locale.
   * @returns {Promise<[InternalLocaleCode, Record<string, any>]>} Locale and its values.
   */
  const runForLocale = async (locale) => {
    const results = await Promise.all(
      providers.map((provider) =>
        runProvider(provider, {
          locale,
          defaultLocale,
          collection: collectionName,
          file: fileName,
          // The backends give `null` for what the user hasn’t made public
          user: { login: login ?? '', name: name ?? '', email: email ?? '' },
          getEntries: getProviderEntries,
          signal,
        }),
      ),
    );

    /** @type {Record<string, any>} */
    const values = {};

    results.flat().forEach(([keyPath, value]) => {
      setValueAt(values, keyPath, value);
    });

    return [locale, values];
  };

  return Promise.all(allLocales.map(runForLocale)).then(Object.fromEntries);
};
