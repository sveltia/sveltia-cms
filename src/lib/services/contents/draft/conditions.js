/**
 * The `condition` field option applied to an entry draft. See `fields/condition.js`.
 */

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import {
  getFieldValueMapSnapshot,
  getValueMapSnapshot,
  getValueMapSnapshots,
} from '$lib/services/contents/draft/value-map.svelte';
import { getContentByPrefix, getTopLevelKey } from '$lib/services/contents/entry/key-paths';
import {
  getFieldNodes,
  isKeyPathHidden,
  removeHiddenValues,
} from '$lib/services/contents/fields/condition';
import { hasAnyCondition } from '$lib/services/contents/fields/condition-shape';
import {
  hasAnyHiddenGroup,
  isInHiddenFieldGroup,
} from '$lib/services/contents/fields/field-groups';
import { getCustomComponentName } from '$lib/services/contents/fields/rich-text/components/definitions';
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
 * Check whether a key path, within the given fields, leads through a field in a hidden group.
 * @param {ConditionContext} context Context, whose `fields` the key path starts from.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
const isThroughHiddenGroup = (context, keyPath) =>
  getFieldNodes(context, keyPath).some(({ field }) => isInHiddenFieldGroup(field));

/**
 * Check whether a rich text editor component value is in a hidden group of the component, or of a
 * component holding it, e.g. `body:c12:text:c34:alt` is in the `text` field of the component
 * `body:c12:`, and in the `alt` field of the one nested in it.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path with component prefixes.
 * @returns {boolean} Result.
 */
const isInHiddenComponentGroup = (draft, locale, keyPath) => {
  const segments = keyPath.split(':');
  const valueMap = draft.extraValues?.[locale] ?? {};

  // The segments after the key path of the field holding the component are pairs of an instance ID
  // and a key path within the component
  return segments.some((_segment, index) => {
    if (index < 2 || index % 2) {
      return false;
    }

    const prefix = `${segments.slice(0, index).join(':')}:`;
    const name = getCustomComponentName(valueMap[`${prefix}__sc_component_name`]);
    const { fields } = /** @type {any} */ (name ? customComponentRegistry.get(name) : {});

    return (
      hasAnyHiddenGroup(fields) &&
      isThroughHiddenGroup(
        {
          fields,
          // eslint-disable-next-line jsdoc/require-jsdoc
          read: () => getContentByPrefix(valueMap, prefix),
        },
        segments[index],
      )
    );
  });
};

/**
 * Check whether a field of an entry draft, or a field holding it, is in a hidden field group. A
 * rich text editor component value is checked against the fields of the component as well as the
 * field holding the component.
 * @param {EntryDraft} draft Entry draft.
 * @param {FieldKeyPath} keyPath Key path.
 * @param {Partial<Omit<Parameters<typeof getDraftConditionContext>[0], 'draft'>>} [options] Where
 * to read the variable types of the ancestors from. See {@link getDraftConditionContext}. `locale`
 * defaults to the default locale.
 * @returns {boolean} Result.
 */
export const isDraftFieldInHiddenGroup = (draft, keyPath, options = {}) => {
  const { locale = draft.defaultLocale, valueMap, ...args } = options;
  const ownerKeyPath = getOwnerKeyPath(keyPath);
  const isComponentValue = ownerKeyPath !== keyPath;

  if (isComponentValue && isInHiddenComponentGroup(draft, locale, keyPath)) {
    return true;
  }

  if (!hasAnyHiddenGroup(draft.fields)) {
    return false;
  }

  // A top-level field has no ancestors to follow
  if (ownerKeyPath === getTopLevelKey(ownerKeyPath)) {
    return isInHiddenFieldGroup(draft.fields.find((field) => field.name === ownerKeyPath));
  }

  return isThroughHiddenGroup(
    getDraftConditionContext({
      ...args,
      draft,
      locale,
      // The values of an editor component don’t hold the ones of the entry
      valueMap: isComponentValue ? undefined : valueMap,
    }),
    ownerKeyPath,
  );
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
  !isDraftFieldInHiddenGroup(args.draft, args.keyPath, args) && !isDraftFieldHidden(args);

/**
 * Get the values of a locale of an entry draft without those of hidden fields, so that anything
 * built from them, like the slug, doesn’t use a value that isn’t going to be saved.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FlattenedEntryContent} [content] Values of the locale, if not the ones in the draft.
 * @param {ConditionContext['flags']} [flags] See {@link ConditionContext}.
 * @returns {FlattenedEntryContent} Values.
 */
export const getVisibleValues = (
  draft,
  locale,
  content = draft.currentValues[locale],
  flags = undefined,
) => {
  if (!content || !hasAnyCondition(draft.fields)) {
    return content;
  }

  const { shared } = getDraftConditionContext({ draft, locale });

  return removeHiddenValues({ content, fields: draft.fields, locale, shared, flags });
};

/**
 * Results of {@link getVisibleValueSnapshot}, keyed by the snapshot of the locale’s values, along
 * with what else they were worked out from. A plain `WeakMap`, as it’s only a memo.
 * @type {WeakMap<FlattenedEntryContent, { locale: InternalLocaleCode, defaultValues:
 * FlattenedEntryContent, fields: EntryDraft['fields'], config: object | undefined, result:
 * FlattenedEntryContent }>}
 */
const visibleSnapshotCache = new WeakMap();

/**
 * Get a snapshot of the values of a locale of an entry draft without those of hidden fields. It’s
 * replaced rather than changed as the draft is edited, and shared between callers, so it mustn’t be
 * changed. See {@link getValueMapSnapshot}.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {FlattenedEntryContent} Values. An empty object if unavailable.
 */
export const getVisibleValueSnapshot = (draft, locale) => {
  const content = getValueMapSnapshot(draft, locale);

  if (!hasAnyCondition(draft.fields)) {
    return content;
  }

  // Everything the result depends on is read before the cache is looked up, so a `$derived` depends
  // on it when the result is reused as well
  const defaultValues = getValueMapSnapshot(draft, getDraftI18nConfig(draft).defaultLocale);
  const config = cmsConfig.current;
  const { fields } = draft;
  const cached = visibleSnapshotCache.get(content);

  if (
    cached?.locale === locale &&
    cached.defaultValues === defaultValues &&
    cached.fields === fields &&
    cached.config === config
  ) {
    return cached.result;
  }

  /** @type {NonNullable<ConditionContext['flags']>} */
  const flags = {};
  const result = getVisibleValues(draft, locale, content, flags);

  // A condition comparing with the current time can change the result at any moment
  if (!flags.usesCurrentTime) {
    visibleSnapshotCache.set(content, { locale, defaultValues, fields, config, result });
  }

  return result;
};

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
