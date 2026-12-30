import { getFlagMessage } from '$lib/services/contents/check/field';
import { validateDraft } from '$lib/services/contents/draft/validate';
import { DEFAULT_VALIDITY, ENTRY_KEY } from '$lib/services/contents/draft/validate/validity';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';

/**
 * @import { CheckContext } from '$lib/services/contents/check/field';
 * @import { createErrorCollector } from '$lib/services/contents/check/errors';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Flags that need the other entries or an open editor to be told: an entry of a running CMS would
 * clash with itself, the `isValid()` results of custom fields belong to the entry being edited, and
 * only a rich text editor holds back a change.
 */
const IGNORED_FLAGS = ['duplicateError', 'customError', 'changeHeld'];
/**
 * Validity flags that are reported.
 */
const FLAGS = Object.keys(DEFAULT_VALIDITY).filter((flag) => !IGNORED_FLAGS.includes(flag));
/**
 * Keys of the validity states of the slug and path, which are about the file, not the content.
 */
const IGNORED_KEYS = ['_slug', '_path'];

/**
 * Validate the draft the way saving it in the editor does, including with the validators
 * registered with `CMS.registerValidator()`, and report the errors.
 * @param {object} args Arguments.
 * @param {CheckContext} args.context Context.
 * @param {Set<FieldKeyPath>} args.replaced Key paths of the values that aren’t the stored ones, so
 * the built-in rules don’t apply to them.
 * @param {ReturnType<typeof createErrorCollector>} args.collector Error collector.
 */
export const reportValidities = async ({ context, replaced, collector }) => {
  const { draft, locale, valueMap } = context;
  const { validities } = await validateDraft({ draft });

  Object.entries(validities[locale])
    .filter(([key]) => !IGNORED_KEYS.includes(key))
    .forEach(([key, validity]) => {
      const keyPath = key === ENTRY_KEY ? '' : key;

      if (!replaced.has(keyPath)) {
        FLAGS.filter((flag) => /** @type {Record<string, any>} */ (validity)[flag]).forEach(
          (flag) => {
            const fieldConfig = /** @type {Field} */ (
              getField(getDraftFieldArgs(draft, { keyPath, valueMap }))
            );

            collector.add(keyPath, flag, getFlagMessage(flag, fieldConfig));
          },
        );
      }

      if (validity.validatorMessages) {
        collector.add(keyPath, 'customError', validity.validatorMessages.join(' '));
      }
    });
};
