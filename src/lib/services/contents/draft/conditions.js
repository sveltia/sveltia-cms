/**
 * The `condition` field option applied to an entry draft. See `fields/condition.js`.
 */

import {
  getFieldValueMapSnapshot,
  getValueMapSnapshot,
  getValueMapSnapshots,
} from '$lib/services/contents/draft/value-map.svelte';
import { getTopLevelKey } from '$lib/services/contents/entry/key-paths';
import { isKeyPathHidden, removeHiddenValues } from '$lib/services/contents/fields/condition';
import { hasAnyCondition } from '$lib/services/contents/fields/condition-shape';
import { isInHiddenFieldGroup } from '$lib/services/contents/fields/field-groups';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { getDraftSharedValues } from '$lib/services/contents/i18n/shared-values';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { ConditionContext } from '$lib/services/contents/fields/condition';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Regular expression matching the key path of a rich text editor component value, capturing the
 * key path of the field holding the component, e.g. `body` in `body:c12:src`.
 */
const COMPONENT_OWNER_REGEX = /^([^:]+):/;
/**
 * Get the key path a condition is evaluated for: that of the field holding the component for a rich
 * text editor component value, or the given one.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {FieldKeyPath} Key path of an entry field.
 */
const getOwnerKeyPath = (keyPath) => keyPath.match(COMPONENT_OWNER_REGEX)?.[1] ?? keyPath;

/**
 * Get what a condition is evaluated against in an entry draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft. A synthetic one, which a bulk operation validates an
 * entry with, may have no values, in which case `valueMap` is needed.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {LocaleContentMap} [args.valueStore] Values of every locale. Default: the draft’s current
 * values.
 * @param {FlattenedEntryContent} [args.valueMap] Values of the locale, if not the ones in the value
 * store.
 * @param {boolean} [args.reactive] Whether to read the draft’s values so a `$derived` only depends
 * on the fields it has read, rather than on the values it goes through.
 * @returns {ConditionContext} Context.
 */
export const getDraftConditionContext = ({
  draft,
  locale,
  valueStore = draft.currentValues,
  valueMap,
  reactive = false,
}) => {
  const { defaultLocale } = getDraftI18nConfig(draft);
  const shared = draft.currentValues ? getDraftSharedValues(draft, locale) : undefined;

  return {
    fields: draft.fields,
    locale,
    read: reactive
      ? (keyPath) => getFieldValueMapSnapshot(draft, locale, keyPath)
      : () => valueMap ?? valueStore?.[locale] ?? {},
    shared: shared
      ? {
          isShared: shared.isShared,
          read: reactive
            ? (keyPath) => getFieldValueMapSnapshot(draft, defaultLocale, keyPath)
            : () => valueStore[defaultLocale] ?? shared.values,
        }
      : undefined,
  };
};

/**
 * Check whether a field of an entry draft is hidden because of its condition, or that of a field
 * holding it. A rich text editor component value goes with the field holding the component.
 * @param {Omit<Parameters<typeof getDraftConditionContext>[0], 'draft'> & {
 * draft: EntryDraft | null | undefined, keyPath: FieldKeyPath }} args Arguments.
 * @returns {boolean} Result. `false` without a draft.
 */
export const isDraftFieldHidden = ({ draft, keyPath, ...args }) => {
  if (!draft || !hasAnyCondition(draft.fields)) {
    return false;
  }

  const ownerKeyPath = getOwnerKeyPath(keyPath);

  return isKeyPathHidden(
    getDraftConditionContext({
      ...args,
      draft,
      // The values of an editor component don’t hold the ones of the entry
      ...(ownerKeyPath === keyPath ? {} : { valueMap: undefined }),
    }),
    ownerKeyPath,
  );
};

/**
 * Get a function to check whether a field of an entry draft is hidden, for a service that isn’t
 * given the draft. Called from a `$derived`, the function only depends on the values the conditions
 * read. See {@link isDraftFieldHidden}.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {(keyPath: FieldKeyPath) => boolean} Function.
 */
export const createHiddenFieldCheck = (draft, locale) => (keyPath) =>
  isDraftFieldHidden({ draft, locale, keyPath, reactive: true });

/**
 * Check whether a field of an entry draft is in a hidden field group. A rich text editor component
 * value goes with the field holding the component.
 * @param {EntryDraft} draft Entry draft.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isDraftFieldInHiddenGroup = (draft, keyPath) => {
  const name = getTopLevelKey(getOwnerKeyPath(keyPath));

  return isInHiddenFieldGroup(draft.fields?.find((field) => field.name === name));
};

/**
 * Check whether a field of an entry draft is shown to the user, that is, neither in a hidden field
 * group nor hidden because of a condition. One that isn’t can’t be changed, so it’s not validated,
 * reset or edited by the AI Assistant either. Whether the field is shown in the locale at all
 * depends on its `i18n` option, which isn’t checked here.
 * @param {Parameters<typeof getDraftConditionContext>[0] & { keyPath: FieldKeyPath }} args
 * Arguments.
 * @returns {boolean} Result.
 */
export const isDraftFieldShown = (args) =>
  !isDraftFieldInHiddenGroup(args.draft, args.keyPath) && !isDraftFieldHidden(args);

/**
 * Get the values of a locale of an entry draft without those of hidden fields, so that anything
 * built from them, like the slug, doesn’t use a value that isn’t going to be saved.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FlattenedEntryContent} [content] Values of the locale, if not the ones in the draft.
 * @returns {FlattenedEntryContent} Values.
 */
export const getVisibleValues = (draft, locale, content = draft.currentValues[locale]) => {
  if (!content || !hasAnyCondition(draft.fields)) {
    return content;
  }

  const { shared } = getDraftConditionContext({ draft, locale });

  return removeHiddenValues({ content, fields: draft.fields, locale, shared });
};

/**
 * Get a snapshot of the values of a locale of an entry draft without those of hidden fields. It’s
 * replaced rather than changed as the draft is edited. See {@link getValueMapSnapshot}.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {FlattenedEntryContent} Values. An empty object if unavailable.
 */
export const getVisibleValueSnapshot = (draft, locale) =>
  getVisibleValues(draft, locale, getValueMapSnapshot(draft, locale));

/**
 * Get the value of a field of an entry draft, unless the field is hidden. Called from a `$derived`,
 * this only depends on the field itself and on the ones its condition reads.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {any} Value, or `undefined` if there’s none or the field is hidden.
 */
export const getVisibleFieldValue = (draft, locale, keyPath) =>
  isDraftFieldHidden({ draft, locale, keyPath, reactive: true })
    ? undefined
    : getFieldValueMapSnapshot(draft, locale, keyPath)[keyPath];

/**
 * Get a snapshot of the values of every locale of an entry draft without those of hidden fields, to
 * show the entry the way it’s going to be saved. Without a condition, a locale that hasn’t changed
 * keeps the same snapshot. See {@link getValueMapSnapshots}.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Record<InternalLocaleCode, FlattenedEntryContent>} Values, keyed by locale.
 */
export const getVisibleValueSnapshots = (draft) => {
  const currentValues = getValueMapSnapshots(draft);

  return Object.fromEntries(
    Object.keys(currentValues).map((locale) => [
      locale,
      getVisibleValues({ ...draft, currentValues }, locale),
    ]),
  );
};

/**
 * Forget the validity and validation messages recorded for fields that are now hidden, so their
 * errors are no longer counted.
 * @param {EntryDraft} draft Entry draft, modified in place.
 */
export const pruneHiddenValidities = (draft) => {
  if (!hasAnyCondition(draft.fields)) {
    return;
  }

  // Only a field with a condition of its own or somewhere inside it can have a hidden value. The
  // other key paths, which are often most of the entry, aren’t looked into
  const names = new Set(
    draft.fields.filter((field) => hasAnyCondition([field])).map(({ name }) => name),
  );

  Object.entries(draft.validities ?? {}).forEach(([locale, validities]) => {
    if (!draft.currentValues[locale]) {
      return;
    }

    // This runs on every change, so a condition shared by many key paths is evaluated once
    const context = { ...getDraftConditionContext({ draft, locale }), cache: new Map() };

    Object.keys(validities).forEach((keyPath) => {
      const ownerKeyPath = getOwnerKeyPath(keyPath);

      // A valid field is checked as well: its state would have it validated again as it’s changed
      // after being shown again, unlike a field that was hidden when the entry was validated
      if (names.has(getTopLevelKey(ownerKeyPath)) && isKeyPathHidden(context, ownerKeyPath)) {
        delete validities[keyPath];
        delete draft.validationMessages?.[locale]?.[keyPath];
      }
    });
  });
};
