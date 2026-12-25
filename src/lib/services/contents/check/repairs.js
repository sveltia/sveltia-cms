import { isFieldExpected, isShown } from '$lib/services/contents/check/field';
import { normalizeContent } from '$lib/services/contents/draft/create/normalize';

/**
 * @import { CheckContext } from '$lib/services/contents/check/field';
 * @import { createErrorCollector } from '$lib/services/contents/check/errors';
 * @import { ContentRepair, FlattenedEntryContent } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Report what has to be repaired in the stored content to fit the configuration. Some of it, like a
 * missing value with a default or a missing Boolean, would otherwise pass the validation, as the
 * draft holds the repaired values.
 * @param {object} args Arguments.
 * @param {CheckContext} args.context Context.
 * @param {FlattenedEntryContent} args.content Stored content, which is left as it is.
 * @param {ReturnType<typeof createErrorCollector>} args.collector Error collector.
 * @returns {Set<FieldKeyPath>} Key paths of the values that have been filled in or replaced, so
 * what the validation says about them isn’t about the stored content.
 */
export const reportRepairs = ({ context, content, collector }) => {
  const { draft, locale } = context;
  /** @type {ContentRepair[]} */
  const repairs = [];
  /** @type {Set<FieldKeyPath>} */
  const replaced = new Set();

  normalizeContent({
    fields: draft.fields,
    content: structuredClone(content),
    locale,
    defaultLocale: draft.defaultLocale,
    // eslint-disable-next-line jsdoc/require-jsdoc
    onRepair: (repair) => {
      repairs.push(repair);
    },
  });

  repairs.forEach(({ keyPath, field: fieldConfig, repair }) => {
    if (repair !== 'converted') {
      replaced.add(keyPath);
    }

    if (
      !isShown(context, keyPath) ||
      (repair === 'missing' && !isFieldExpected(context, { fieldConfig, keyPath })) ||
      // A Compute field can hold a number, which the CMS writes itself on save
      (repair === 'converted' && fieldConfig.widget === 'compute')
    ) {
      return;
    }

    if (repair === 'missing') {
      collector.addMissing(keyPath, fieldConfig);
    } else {
      collector.addMismatch(keyPath);
    }
  });

  return replaced;
};
