/**
 * Changes a rich text editor has held back, because they would turn text into code that runs, e.g.
 * a `<script>` pasted as Markdown. The text with such a change is kept in the draft’s `heldValues`,
 * next to the last good value in `currentValues` or `extraValues`, so it isn’t lost when the editor
 * goes away. It blocks a save, and never goes to a file or the preview.
 */

import { _ } from '@sveltia/i18n';

import { finalizeValidity } from '$lib/services/contents/draft/validate/validity';
import { isKeyPathWithin } from '$lib/services/contents/entry/key-paths';

/**
 * @import { EntryDraft, InternalLocaleCode, RemovedHeldValues } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Get the held text of a field.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {string | undefined} Text, or `undefined` if nothing is held.
 */
export const getHeldValue = (draft, locale, keyPath) => draft?.heldValues?.[locale]?.[keyPath];

/**
 * Get the key paths of the fields with held text at the given key path and under it, including the
 * fields of the components in a rich text field, e.g. `body:c12:text` for `body`.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} [keyPath] Key path. If omitted, every field.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getHeldKeyPaths = (draft, locale, keyPath = '') =>
  Object.keys(draft?.heldValues?.[locale] ?? {}).filter(
    (key) => !keyPath || isKeyPathWithin(key, keyPath) || key.startsWith(`${keyPath}:`),
  );

/**
 * Check whether a draft has any held text in a locale that’s going to be saved.
 * @param {EntryDraft} draft Entry draft.
 * @returns {boolean} Result.
 */
export const hasHeldValues = (draft) =>
  Object.keys(draft.heldValues ?? {}).some(
    (locale) => draft.currentLocales[locale] && getHeldKeyPaths(draft, locale).length > 0,
  );

/**
 * Update the error shown for a field once its held text is set or cleared, which leaves the value
 * alone. This is a no-op until the field has been validated, as no error is shown before that.
 * @param {EntryDraft} draft Entry draft, modified in place.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 */
const updateValidity = (draft, locale, keyPath) => {
  const { valid: _valid, ...validity } = draft.validities?.[locale]?.[keyPath] ?? {};
  const changeHeld = getHeldValue(draft, locale, keyPath) !== undefined;

  if (_valid === undefined || !!validity.changeHeld === changeHeld) {
    return;
  }

  const message = _('validation.change_held');

  const otherMessages = (draft.validationMessages[locale][keyPath] ?? []).filter(
    (text) => text !== message,
  );

  draft.validities[locale][keyPath] = finalizeValidity(
    /** @type {any} */ ({ ...validity, changeHeld }),
  );
  draft.validationMessages[locale][keyPath] = [...(changeHeld ? [message] : []), ...otherMessages];
};

/**
 * Set or clear the held text of a field.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft, modified in place.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {string | undefined} args.value Text, or `undefined` to clear it.
 */
export const setHeldValue = ({ draft, locale, keyPath, value }) => {
  if (getHeldValue(draft, locale, keyPath) === value) {
    return;
  }

  draft.heldValues ??= {};
  draft.heldValues[locale] ??= {};

  if (value === undefined) {
    delete draft.heldValues[locale][keyPath];
  } else {
    draft.heldValues[locale][keyPath] = value;
  }

  updateValidity(draft, locale, keyPath);
};

/**
 * Clear the held text at the given key path and under it, e.g. when a field is reverted.
 * @param {EntryDraft} draft Entry draft, modified in place.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} [keyPath] Key path. If omitted, every field.
 */
export const clearHeldValues = (draft, locale, keyPath = '') => {
  getHeldKeyPaths(draft, locale, keyPath).forEach((key) => {
    setHeldValue({ draft, locale, keyPath: key, value: undefined });
  });
};

/**
 * Get the held text at the given key path and under it in every locale, so it can be put back with
 * {@link restoreHeldValues} once a removed list item or object is restored. That of rich text
 * editor components is left out, as a restored component is a new one.
 * @param {EntryDraft} draft Entry draft.
 * @param {FieldKeyPath} keyPath Key path of the list item or object.
 * @returns {RemovedHeldValues} Held text.
 */
export const getRemovedHeldValues = (draft, keyPath) =>
  Object.fromEntries(
    Object.entries(draft.heldValues ?? {}).map(([locale, valueMap]) => [
      locale,
      Object.fromEntries(
        getHeldKeyPaths(draft, locale, keyPath)
          .map((key) => [key.slice(keyPath.length), valueMap[key]])
          .filter(([suffix]) => !suffix.includes(':')),
      ),
    ]),
  );

/**
 * Put back the held text of a list item or object, after its values, as writing a value drops it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft, modified in place.
 * @param {FieldKeyPath} args.keyPath Key path the list item or object is restored to.
 * @param {RemovedHeldValues} [args.heldValues] Held text.
 * @param {InternalLocaleCode[]} args.locales Locales the list item or object is restored in.
 */
export const restoreHeldValues = ({ draft, keyPath, heldValues = {}, locales }) => {
  locales.forEach((locale) => {
    // The locale may have been disabled since
    if (draft.currentValues[locale]) {
      Object.entries(heldValues[locale] ?? {}).forEach(([suffix, value]) => {
        setHeldValue({ draft, locale, keyPath: `${keyPath}${suffix}`, value });
      });
    }
  });
};

/**
 * Create the functions called when a value of the draft is written or deleted. A held change was
 * made to the value the field had, so it’s dropped once the value is another one, whoever has
 * written it: the editor itself, or something else, such as a copy from another locale, a
 * translation or the AI Assistant.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale of the values.
 * @returns {{
 * onSet: (obj: any, keyPath: FieldKeyPath, value: any, previousValue: any) => void,
 * onDelete: (obj: any, keyPath: FieldKeyPath) => void,
 * }} Functions for `createValueMap()`.
 */
export const createHeldValueHooks = (draft, locale) => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  onSet: (_obj, keyPath, value, previousValue) => {
    if (value !== previousValue) {
      setHeldValue({ draft, locale, keyPath, value: undefined });
    }
  },
  // eslint-disable-next-line jsdoc/require-jsdoc
  onDelete: (_obj, keyPath) => {
    setHeldValue({ draft, locale, keyPath, value: undefined });
  },
});
