/**
 * Validators registered with the `CMS.registerValidator()` API.
 */

import { _ } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';

import { validatorRegistry } from '$lib/services/api/registries';
import { getVisibleValues } from '$lib/services/contents/draft/conditions';
import { awaitCustomFieldValidations } from '$lib/services/contents/draft/validate/custom-fields';
import { isFieldValidated } from '$lib/services/contents/draft/validate/eligibility';
import { getFieldValidationMessages } from '$lib/services/contents/draft/validate/messages';
import {
  DEFAULT_VALIDITY,
  ENTRY_KEY,
  setValidatorMessages,
} from '$lib/services/contents/draft/validate/validity';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getDraftFieldArgs, getField, isFieldMultiple } from '$lib/services/contents/entry/fields';
import { ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { getValueOwnerField } from '$lib/services/contents/entry/owner-field';
import { unflattenMap } from '$lib/services/utils/object';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocaleValidationMessagesMap,
 * LocaleValidityMap,
 * } from '$lib/types/private';
 * @import { CustomValidator, CustomValidatorArgs, Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Errors reported by validators, keyed by locale and then by the key path they are shown at, which
 * is `_entry` for the ones about the whole entry. Only a field has a configuration.
 * @typedef {Record<InternalLocaleCode,
 * Map<FieldKeyPath, { messages: string[], fieldConfig?: Field }>>} ValidatorErrors
 */

/**
 * Get the validators that apply to the given draft.
 * @param {EntryDraft} draft Entry draft.
 * @returns {CustomValidator[]} Validators, in the order of registration.
 */
export const getMatchingValidators = ({ collectionName, fileName }) =>
  [...validatorRegistry].filter(
    ({ collection, file }) =>
      (collection === undefined || collection === collectionName) &&
      (file === undefined || file === fileName),
  );

/**
 * Get the enabled locales of a draft.
 * @param {EntryDraft} draft Entry draft.
 * @returns {InternalLocaleCode[]} Locales.
 */
const getEnabledLocales = ({ currentValues, currentLocales }) =>
  Object.keys(currentValues).filter((locale) => currentLocales[locale]);

/**
 * Get what tells whether the values of a draft have changed.
 * @param {EntryDraft} draft Entry draft.
 * @returns {any[]} Locales and their values. The snapshot of an unchanged value map with a version
 * is the same object. A plain object is compared as a string instead.
 */
export const getSignature = (draft) =>
  getEnabledLocales(draft).flatMap((locale) => {
    const snapshot = getValueMapSnapshot(draft, locale);

    return [
      locale,
      snapshot === getValueMapSnapshot(draft, locale) ? snapshot : JSON.stringify(snapshot),
    ];
  });

/**
 * Check whether two signatures of a draft are the same.
 * @param {any[]} a Signature.
 * @param {any[]} b Signature.
 * @returns {boolean} Result.
 */
export const isSameSignature = (a, b) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * Turn what a validator returned into a list of key paths and their messages.
 * @param {any} result Result of a validator.
 * @returns {[FieldKeyPath, string[]][]} Key paths, `''` for the whole entry, and messages.
 */
const parseResult = (result) => {
  if (result === undefined || result === null || result === true || result === '') {
    return [];
  }

  if (result === false) {
    return [['', [_('validation.invalid_value')]]];
  }

  if (typeof result === 'string') {
    return [['', [result]]];
  }

  if (!isObject(result)) {
    // eslint-disable-next-line no-console
    console.warn('A validator returned an unsupported value:', result);

    return [];
  }

  return Object.entries(result).map(([keyPath, value]) => [
    keyPath,
    [value].flat().filter((message) => typeof message === 'string' && !!message),
  ]);
};

/**
 * Run a validator, turning an error thrown by it into a message about the whole entry.
 * @param {CustomValidator} validator Validator.
 * @param {CustomValidatorArgs} args Arguments.
 * @returns {Promise<[FieldKeyPath, string[]][]>} Key paths and messages.
 */
const runValidator = async (validator, args) => {
  try {
    return parseResult(await validator.validate(args));
  } catch (error) {
    // A validator is likely to reject once its run has been aborted
    if (!args.signal.aborted) {
      // eslint-disable-next-line no-console
      console.error(error);
    }

    const message = error instanceof Error ? error.message : '';

    return [['', [message || _('validation.unexpected_error')]]];
  }
};

/**
 * Find the field a key path given by a validator is shown at in the editor. An item of a list
 * without subfields, or of a multiple-value field, is shown at the field, as is an item of a list
 * with subfields, a KeyValue pair and the code or language of a Code field.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {{ keyPath: FieldKeyPath, fieldConfig: Field } | undefined} Field, if found.
 */
const findField = ({ draft, keyPath, valueMap }) => {
  // A wildcard would be taken as any list item
  if (keyPath.includes('*')) {
    return undefined;
  }

  const getFieldArgs = getDraftFieldArgs(draft, { keyPath, valueMap });

  if (ITEM_INDEX_SUFFIX_REGEX.test(keyPath)) {
    const parentKeyPath = keyPath.replace(ITEM_INDEX_SUFFIX_REGEX, '');
    const parent = getField({ ...getFieldArgs, keyPath: parentKeyPath });

    if (parent && (isFieldMultiple(parent) || (parent.widget === 'list' && !('field' in parent)))) {
      return { keyPath: parentKeyPath, fieldConfig: parent };
    }
  }

  const fieldConfig = getField(getFieldArgs);

  return fieldConfig ? { keyPath, fieldConfig } : getValueOwnerField(getFieldArgs);
};

/**
 * Add the messages of a validator for a locale to the errors, at the key paths they are shown at.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @param {[FieldKeyPath, string[]][]} args.results Key paths and messages of the validator.
 * @param {ValidatorErrors[InternalLocaleCode]} args.errors Errors of the locale, modified in place.
 */
const addErrors = ({ draft, locale, valueMap, results, errors }) => {
  results.forEach(([givenKeyPath, givenMessages]) => {
    if (!givenMessages.length) {
      return;
    }

    const field = givenKeyPath ? findField({ draft, keyPath: givenKeyPath, valueMap }) : undefined;

    if (field) {
      const getFieldArgs = getDraftFieldArgs(draft, { keyPath: field.keyPath, valueMap });

      // Ignore an error on a field the built-in validation skips
      if (!isFieldValidated({ draft, locale, valueMap, getFieldArgs, ...field })) {
        return;
      }
    } else if (givenKeyPath) {
      // Don’t block a save without saying why
      // eslint-disable-next-line no-console
      console.warn(`A validator reported an error for an unknown field: ${givenKeyPath}`);
    }

    // A Hidden field has no editor to show the error in
    const shownField = field?.fieldConfig.widget === 'hidden' ? undefined : field;
    const keyPath = shownField?.keyPath ?? ENTRY_KEY;

    // Say which field an error shown with the whole entry is about
    const messages =
      givenKeyPath && !shownField
        ? givenMessages.map((message) => `${givenKeyPath}: ${message}`)
        : givenMessages;

    errors.set(keyPath, {
      fieldConfig: shownField?.fieldConfig,
      messages: [...(errors.get(keyPath)?.messages ?? []), ...messages],
    });
  });
};

/**
 * Run validators against every enabled locale of a draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {CustomValidator[]} args.validators Validators.
 * @param {AbortSignal} args.signal Signal passed to the validators.
 * @returns {Promise<ValidatorErrors>} Errors.
 */
export const runValidators = async ({ draft, validators, signal }) => {
  const { collectionName, fileName, defaultLocale, isNew, originalEntry } = draft;
  const locales = getEnabledLocales(draft);

  const valueMaps = Object.fromEntries(
    locales.map((locale) => [locale, getValueMapSnapshot(draft, locale)]),
  );

  /**
   * Get the content of a locale to give a validator. It’s a copy, as the snapshot is shared, and
   * `unflattenMap()` fills the objects and arrays in it.
   * @param {InternalLocaleCode} locale Locale.
   * @returns {Record<string, any>} Content.
   */
  const getData = (locale) =>
    unflattenMap(structuredClone(getVisibleValues(draft, locale, valueMaps[locale])));

  const runs = await Promise.all(
    locales.map((locale) =>
      Promise.all(
        validators.map((validator) =>
          runValidator(validator, {
            data: getData(locale),
            locale,
            defaultLocale,
            i18n: Object.fromEntries(
              locales
                .filter((other) => other !== locale)
                .map((other) => [other, { data: getData(other) }]),
            ),
            slug: isNew ? '' : /** @type {Entry} */ (originalEntry).slug,
            isNew,
            collection: collectionName,
            file: fileName,
            signal,
          }),
        ),
      ),
    ),
  );

  return Object.fromEntries(
    locales.map((locale, index) => {
      /** @type {ValidatorErrors[InternalLocaleCode]} */
      const errors = new Map();

      runs[index].forEach((results) => {
        addErrors({ draft, locale, valueMap: valueMaps[locale], results, errors });
      });

      return [locale, errors];
    }),
  );
};

/**
 * Run validators against a draft for a full validation. If the values change while the validators
 * are in flight, they are run again until the values hold still for a whole run, so content that
 * hasn’t been checked is never taken as valid. The validations of custom fields changed meanwhile
 * are waited for as well, as the built-in rules, applied next, read their results.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {CustomValidator[]} args.validators Validators.
 * @returns {Promise<ValidatorErrors>} Errors.
 */
export const collectValidatorErrors = async ({ draft, validators }) => {
  for (;;) {
    const controller = new AbortController();
    const signature = getSignature(draft);
    // eslint-disable-next-line no-await-in-loop
    const errors = await runValidators({ draft, validators, signal: controller.signal });

    // eslint-disable-next-line no-await-in-loop
    await awaitCustomFieldValidations();

    if (isSameSignature(signature, getSignature(draft))) {
      return errors;
    }

    controller.abort();
  }
};

/**
 * Add the errors reported by validators to the validation results.
 * @param {object} args Arguments.
 * @param {ValidatorErrors} args.errors Errors.
 * @param {LocaleValidityMap} args.validities Validity state, modified in place.
 * @param {LocaleValidationMessagesMap} args.validationMessages Messages, modified in place.
 * @returns {boolean} Whether there’s no error.
 */
export const applyValidatorErrors = ({ errors, validities, validationMessages }) => {
  let valid = true;

  Object.entries(errors).forEach(([locale, localeErrors]) => {
    validities[locale] ??= {};
    validationMessages[locale] ??= {};

    localeErrors.forEach(({ messages, fieldConfig }, keyPath) => {
      const validity = setValidatorMessages(
        validities[locale][keyPath] ?? DEFAULT_VALIDITY,
        messages,
      );

      validities[locale][keyPath] = validity;
      valid = false;

      // The errors about the whole entry are read from the validity state
      if (fieldConfig) {
        validationMessages[locale][keyPath] = getFieldValidationMessages({ validity, fieldConfig });
      }
    });
  });

  return valid;
};
