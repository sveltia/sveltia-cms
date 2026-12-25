/**
 * Helpers for the tests of the modules behind `CMS.validateContent()`, which use real modules with
 * a real configuration.
 */

import { initDefaultAppLocale } from '$lib/services/app/i18n';
import { applyRawConfig } from '$lib/services/config/init';
import { createErrorCollector } from '$lib/services/contents/check/errors';
import { resolveTarget } from '$lib/services/contents/check/target';
import { buildDraft } from '$lib/services/contents/draft/create';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { flattenKeys } from '$lib/services/utils/object';

/**
 * Get a configuration with the given fields in a `posts` entry collection.
 * @param {Record<string, any>[]} fields Fields.
 * @param {Record<string, any>} [options] Other options of the configuration.
 * @returns {any} Configuration.
 */
export const getTestConfig = (fields, options = {}) => ({
  backend: { name: 'github', repo: 'owner/repo' },
  media_folder: 'media',
  collections: [{ name: 'posts', folder: 'posts', fields }],
  ...options,
});

/**
 * Apply a configuration and build what the checks work with for the given content.
 * @param {Record<string, any>[]} fields Fields of the `posts` collection.
 * @param {Record<string, any>} data Content.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.config] Other options of the configuration.
 * @param {string} [options.locale] Locale of the content.
 * @returns {Promise<any>} Context, flattened content and error collector.
 */
export const setUpCheck = async (fields, data, { config, locale: givenLocale } = {}) => {
  initDefaultAppLocale();
  await applyRawConfig(getTestConfig(fields, config));

  const { collection, locale } = resolveTarget({ collection: 'posts', locale: givenLocale });
  const content = flattenKeys(data);

  const draft = buildDraft({
    collection,
    originalEntry: {
      id: 'test',
      slug: '',
      subPath: '',
      locales: { [locale]: { slug: '', path: '', content } },
    },
  });

  return {
    context: { draft, locale, valueMap: getValueMapSnapshot(draft, locale) },
    content,
    collector: createErrorCollector(),
  };
};
