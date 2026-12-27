import { isCompanionCollection } from '$lib/services/contents/collection/companion-config';
import { validateFields } from '$lib/services/contents/draft/validate/fields';
import { validatePath } from '$lib/services/contents/draft/validate/path';
import { validateSlugs } from '$lib/services/contents/draft/validate/slugs';
import {
  enableValidatorReruns,
  stopValidatorReruns,
} from '$lib/services/contents/draft/validate/validator-reruns';
import {
  applyValidatorErrors,
  collectValidatorErrors,
  getMatchingValidators,
} from '$lib/services/contents/draft/validate/validators';

/**
 * @import {
 * EntryDraft,
 * LocaleValidationMessagesMap,
 * LocaleValidityMap,
 * } from '$lib/types/private';
 */

/**
 * Number of validations started for each draft with {@link validateEntry}.
 * @type {WeakMap<EntryDraft, number>}
 */
const startedValidations = new WeakMap();
/**
 * Number of the validation whose results each draft holds, counted from 1 in the order they were
 * started.
 * @type {WeakMap<EntryDraft, number>}
 */
const shownValidations = new WeakMap();

/**
 * Validate the given entry draft and return the results, without touching any application state.
 * The draft doesn’t have to be the one open in the editor: an entry shown on the Editorial Workflow
 * board can be checked with a throwaway draft built from its content.
 *
 * The validators registered with `CMS.registerValidator()` run first, only when required fields are
 * enforced, and the built-in rules after them, so the latter reflect the latest values.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to validate.
 * @param {boolean} [args.enforceRequired] Whether an empty required field is an error. Set to
 * `false` to save an Editorial Workflow draft that hasn’t been filled in yet, which leaves those
 * fields unmarked: the save succeeds, so the editor has nothing to report.
 * @returns {Promise<{ valid: boolean, validities: LocaleValidityMap,
 * validationMessages: LocaleValidationMessagesMap }>} Validation results.
 */
export const validateDraft = async ({ draft, enforceRequired = true }) => {
  // A companion file has no slug or path of its own, and the validators registered with a public
  // API are only given the main file
  const isCompanion = isCompanionCollection(draft.collection);
  const validators = enforceRequired && !isCompanion ? getMatchingValidators(draft) : [];

  const validatorErrors = validators.length
    ? await collectValidatorErrors({ draft, validators })
    : undefined;

  const {
    valid: currentValuesValid,
    validities: currentValuesValidities,
    validationMessages: currentValuesMessages,
  } = validateFields('currentValues', { enforceRequired, draft });

  const {
    valid: extraValuesValid,
    validities: extraValuesValidities,
    validationMessages: extraValuesMessages,
  } = validateFields('extraValues', { enforceRequired, draft });

  // The slug is what the entry’s file is named after, so an empty or malformed one blocks the save
  // whether or not the entry is complete
  const { valid: slugsValid, validities: slugsValidities } = isCompanion
    ? { valid: true, validities: /** @type {LocaleValidityMap} */ ({}) }
    : validateSlugs(draft);

  // Likewise for the folder chosen with the path editor, which decides where the file goes
  const { valid: pathValid, validities: pathValidities } = isCompanion
    ? { valid: true, validities: /** @type {LocaleValidityMap} */ ({}) }
    : validatePath(draft);

  const results = {
    valid: currentValuesValid && extraValuesValid && slugsValid && pathValid,
    validities: Object.fromEntries(
      Object.keys(currentValuesValidities).map((locale) => [
        locale,
        {
          ...currentValuesValidities[locale],
          ...extraValuesValidities[locale],
          ...slugsValidities[locale],
          ...pathValidities[locale],
        },
      ]),
    ),
    validationMessages: Object.fromEntries(
      Object.keys(currentValuesMessages).map((locale) => [
        locale,
        {
          ...currentValuesMessages[locale],
          ...extraValuesMessages[locale],
        },
      ]),
    ),
  };

  if (validatorErrors && !applyValidatorErrors({ errors: validatorErrors, ...results })) {
    results.valid = false;
  }

  return results;
};

/**
 * Validate the field values, update the validity for all the fields in the draft, and return the
 * final results as a boolean.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to validate.
 * @param {boolean} [args.enforceRequired] Whether an empty required field makes the entry invalid.
 * See {@link validateDraft}.
 * @returns {Promise<boolean>} Whether the entry draft is valid.
 */
export const validateEntry = async ({ draft, enforceRequired = true }) => {
  const sequence = (startedValidations.get(draft) ?? 0) + 1;

  startedValidations.set(draft, sequence);
  // A rerun of the validators still waiting or in flight is superseded by this validation
  stopValidatorReruns(draft);

  const { valid, validities, validationMessages } = await validateDraft({ draft, enforceRequired });

  // A validation started later may have finished first, e.g. one that doesn’t run validators. Its
  // results are the ones to be shown
  if (sequence < (shownValidations.get(draft) ?? 0)) {
    return valid;
  }

  shownValidations.set(draft, sequence);
  draft.validities = validities;
  draft.validationMessages = validationMessages;
  // An earlier validation may have turned the reruns on in the meantime
  stopValidatorReruns(draft);

  if (
    enforceRequired &&
    !isCompanionCollection(draft.collection) &&
    getMatchingValidators(draft).length
  ) {
    enableValidatorReruns(draft);
  }

  return valid;
};
