import { runWithConfig } from '$lib/services/contents/check/config';
import { copyContent } from '$lib/services/contents/check/data';
import { createErrorCollector } from '$lib/services/contents/check/errors';
import { reportRepairs } from '$lib/services/contents/check/repairs';
import { resolveTarget } from '$lib/services/contents/check/target';
import { reportValidities } from '$lib/services/contents/check/validities';
import { reportValues } from '$lib/services/contents/check/values';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { buildDraft } from '$lib/services/contents/draft/create';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { hasRootField } from '$lib/services/contents/entry/fields';
import { transformRawContent } from '$lib/services/contents/file/process';
import { flattenKeys } from '$lib/services/utils/object';

/**
 * @import { ContentValidationResult, ValidateContentArgs } from '$lib/types/public';
 */

/**
 * Check content against the configuration of the collection, once it’s in place.
 * @param {Omit<ValidateContentArgs, 'config'>} args Arguments.
 * @returns {Promise<ContentValidationResult>} Result.
 * @throws {Error} If the target is unknown or the content isn’t of the right shape.
 */
const checkEntry = async ({ collection: collectionName, file, locale: givenLocale, data }) => {
  const { collection, collectionFile, locale } = resolveTarget({
    collection: collectionName,
    file,
    locale: givenLocale,
  });

  const fields = getEntryFields({ collection, collectionFile });
  const copy = copyContent(data);

  if (Array.isArray(copy) && !hasRootField(fields, 'list')) {
    throw new TypeError('The `data` option for `CMS.validateContent()` must be an object');
  }

  // Read the content the way an entry file is read, e.g. a list stored as a map
  const content = transformRawContent(copy, fields, false);

  if (!content) {
    return {
      valid: false,
      errors: [
        {
          keyPath: fields[0].name,
          type: 'typeMismatch',
          message: 'The content has the wrong type for this field.',
        },
      ],
    };
  }

  const flatContent = flattenKeys(content);
  const slug = collectionFile?.name ?? '';

  // A throwaway draft of an existing entry, which is neither opened nor saved
  const draft = buildDraft({
    collection,
    collectionFile,
    originalEntry: {
      id: crypto.randomUUID(),
      slug,
      subPath: '',
      locales: { [locale]: { slug, path: '', content: flatContent } },
    },
  });

  const context = { draft, locale, valueMap: getValueMapSnapshot(draft, locale) };
  const collector = createErrorCollector();
  const replaced = reportRepairs({ context, content: flatContent, collector });

  await reportValidities({ context, replaced, collector });
  reportValues({ context, content, collector });

  const errors = collector.getErrors(draft.fields);

  return { valid: !errors.length, errors };
};

/**
 * Check content of one locale of an entry against the configuration of its collection. See
 * `CMS.validateContent()`.
 * @param {ValidateContentArgs} args Arguments, which have been checked.
 * @returns {Promise<ContentValidationResult>} Result.
 */
export const checkContent = ({ config, ...args }) =>
  runWithConfig(/** @type {Record<string, any> | undefined} */ (config), () => checkEntry(args));
