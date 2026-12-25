import { createElement, useLayoutEffect, useRef } from 'react';
import { mount, unmount } from 'svelte';

import FieldPreview from '$lib/components/contents/details/preview/field-preview.svelte';
import { getImmutable } from '$lib/services/api/immutable';
import { toPlainContent } from '$lib/services/api/plain-content';
import {
  buildPreviewData,
  convertEntryToMap,
  getAssociatedPreviewAssets,
} from '$lib/services/api/preview-data';
import { createReferenceGetter } from '$lib/services/api/preview-references';
import { getCollection } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { createEntryDraftMountContext } from '$lib/services/contents/draft/state.svelte';
import { writePreviewValue } from '$lib/services/contents/draft/update/preview';
import { getField } from '$lib/services/contents/entry/fields';
import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';
import { getPublicLocale } from '$lib/services/contents/i18n/public-locale';
import { getOrCreate, getOrCreateBounded } from '$lib/services/utils/cache';

/**
 * @import { MapOf } from 'immutable';
 * @import { ReactElement, RefObject } from 'react';
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import {
 * Entry,
 * EntryDraft,
 * GetFieldArgs,
 * InternalLocaleCode,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import {
 * ApiEntry,
 * CustomPreviewTemplateProps,
 * Field,
 * FieldKeyPath,
 * RawEntryContent,
 * } from '$lib/types/public';
 */

/**
 * Mount a Svelte component for field preview.
 * @param {object} args Arguments.
 * @param {HTMLElement} args.target The DOM element to mount the Svelte component into.
 * @param {EntryDraftState} args.entryDraft Entry draft state of the editor. The mounted component
 * is outside the Svelte component tree, so the state has to be passed to it as a mount context.
 * @param {InternalLocaleCode} args.locale Current locale.
 * @param {FieldKeyPath} args.keyPath The key path of the field to preview.
 * @param {Field} args.fieldConfig Configuration of the field.
 * @returns {Record<string, any>} The mounted Svelte component instance.
 */
export const mountFieldPreview = ({ target, entryDraft, locale, keyPath, fieldConfig }) =>
  mount(FieldPreview, {
    target,
    context: createEntryDraftMountContext(entryDraft),
    props: { keyPath, typedKeyPath: '', locale, fieldConfig, showLabel: false },
  });

/**
 * React component rendering the preview of a field, which `widgetFor()` returns. It’s defined once,
 * so that React keeps the preview mounted when the template renders again, as it does on every
 * change to the entry. The preview follows the draft by itself, so it’s only mounted again when it
 * has to show another field or locale: remounting it on every keystroke would make an image flash,
 * a map reinitialize and the preview lose its state.
 * @param {object} props Props.
 * @param {EntryDraftState} props.entryDraft Entry draft state of the editor.
 * @param {InternalLocaleCode} props.locale Current locale.
 * @param {FieldKeyPath} props.keyPath The key path of the field to preview.
 * @param {Field} props.fieldConfig Configuration of the field.
 * @returns {ReactElement} A div the field preview is mounted into.
 */
export const FieldWidget = ({ entryDraft, locale, keyPath, fieldConfig }) => {
  /** @type {RefObject<HTMLDivElement | null>} */
  const ref = useRef(null);

  useLayoutEffect(() => {
    const component = mountFieldPreview({
      target: /** @type {HTMLDivElement} */ (ref.current),
      entryDraft,
      locale,
      keyPath,
      fieldConfig,
    });

    return () => {
      unmount(component);
    };
  }, [entryDraft, locale, keyPath, fieldConfig]);

  return createElement('div', { ref });
};

/**
 * Create a widget preview function for React preview templates.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Entry draft state of the editor, used by the field
 * previews.
 * @param {InternalLocaleCode} args.locale Current locale.
 * @param {Omit<GetFieldArgs, 'keyPath'>} args.getFieldArgs Arguments for getField function.
 * @returns {(keyPath: string) => ReactElement | null} Function that creates widget previews.
 */
export const createWidgetFor =
  ({ entryDraft, locale, getFieldArgs }) =>
  /**
   * Get a widget preview component for a field.
   * @param {string} keyPath Field key path.
   * @returns {ReactElement | null} Widget preview. It’s a React element that renders a Svelte
   * component inside a div, or `null` if the key path doesn’t point to a configured field, like
   * Netlify/Decap CMS returns.
   */
  (keyPath) => {
    const fieldConfig = getField({ ...getFieldArgs, keyPath });

    if (!fieldConfig) {
      return null;
    }

    return createElement(FieldWidget, { entryDraft, locale, keyPath, fieldConfig });
  };

/**
 * Create widgets map for an object value. Only the keys pointing to a configured subfield are
 * included.
 * @param {Record<string, any>} obj Object value.
 * @param {string} basePath Base key path.
 * @param {(keyPath: string) => ReactElement | null} widgetFor Function to create widget previews.
 * @returns {MapOf<any>} Immutable Map of widgets.
 */
export const createWidgetsMap = (obj, basePath, widgetFor) =>
  getImmutable().Map(
    Object.fromEntries(
      Object.keys(obj)
        .map((key) => [key, widgetFor(`${basePath}.${key}`)])
        .filter(([, widget]) => widget !== null),
    ),
  );

/**
 * Get the value at a key path in the unflattened entry content. Only the content’s own properties
 * and list items are looked up, not a list’s `length`, a character of a string, or anything
 * inherited, like `toString`.
 * @param {RawEntryContent} content Unflattened entry content.
 * @param {FieldKeyPath} keyPath Field key path, e.g. `title` or `about.links.0`.
 * @returns {any} Value, or `undefined` if the key path doesn’t lead to any.
 */
const getContentValue = (content, keyPath) =>
  // The argument comes from a custom template, so don’t assume it’s a string
  String(keyPath)
    .split('.')
    .reduce(
      (/** @type {any} */ parent, key) =>
        typeof parent === 'object' &&
        parent !== null &&
        Object.prototype.propertyIsEnumerable.call(parent, key)
          ? parent[key]
          : undefined,
      content,
    );

/**
 * Create the widgets data structure for an object or a list item.
 * @param {any} value Object, or a list item of any type.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @param {(keyPath: string) => ReactElement | null} widgetFor Function to create widget previews.
 * @returns {MapOf<any>} Immutable Map with the `data` and `widgets` keys. The `widgets` Map is
 * empty for a primitive value.
 */
const createWidgetsData = (value, keyPath, widgetFor) => {
  const { fromJS, Map: ImmutableMap } = getImmutable();

  return ImmutableMap({
    data: fromJS(value),
    widgets:
      typeof value === 'object' && value !== null
        ? createWidgetsMap(value, keyPath, widgetFor)
        : ImmutableMap({}),
  });
};

/**
 * Create a widgetsFor function.
 * @param {RawEntryContent} content Unflattened entry content.
 * @param {(keyPath: string) => ReactElement | null} widgetFor Function to create widget
 * previews.
 * @returns {(keyPath: FieldKeyPath) => any} Function that gets widgets data structure for a field.
 */
export const createWidgetsFor =
  (content, widgetFor) =>
  /**
   * Get widgets data structure for a given field key path. For list fields, returns an array of
   * ImmutableMaps; for object fields, returns a single ImmutableMap. Each map has `data` and
   * `widgets` keys containing the field values. Returns the raw value for primitives and `null`/
   * `undefined` for missing or null fields.
   * @param {FieldKeyPath} keyPath Field key path: a top-level field name, or a path to a nested
   * field, e.g. `about.links` or `sections.0.items`.
   * @returns {any} Widgets data structure.
   */
  (keyPath) => {
    const value = getContentValue(content, keyPath);

    if (Array.isArray(value)) {
      return value.map((item, index) => createWidgetsData(item, `${keyPath}.${index}`, widgetFor));
    }

    if (typeof value === 'object' && value !== null) {
      return createWidgetsData(value, keyPath, widgetFor);
    }

    return value;
  };

/**
 * Get entries from a collection. If `slug` is provided, returns the entry with the matching slug;
 * otherwise, returns all entries.
 * @param {string} name Collection name.
 * @param {string} [slug] Optional entry slug to filter by.
 * @returns {Promise<(MapOf<ApiEntry>[] | MapOf<ApiEntry>)>} Collection entries.
 */
export const getCollectionByName = async (name, slug) => {
  const collection = getCollection(name);

  if (!collection) {
    throw new Error(`Collection "${name}" not found`);
  }

  const { defaultLocale } = collection._i18n;
  const entries = getEntriesByCollection(name);

  const convertArgs = {
    locale: defaultLocale,
    collectionName: name,
    associatedAssets: getAssociatedPreviewAssets({ collectionName: name }),
  };

  /**
   * Convert an entry to an Immutable Map with unflattened content and the same metadata shape as
   * other entry maps.
   * @param {Entry | undefined} entry Entry object to convert.
   * @returns {MapOf<ApiEntry>} Immutable Map of entry data.
   */
  const convertEntry = (entry) => convertEntryToMap({ ...convertArgs, entry });

  if (slug) {
    return convertEntry(entries.find((entry) => entry.slug === slug));
  }

  return entries.map(convertEntry);
};

/**
 * `setValue` functions given to preview templates, keyed by draft ID and locale, so a template
 * keeps receiving the same one.
 * @type {WeakMap<EntryDraftState, Map<string, CustomPreviewTemplateProps['setValue']>>}
 */
const valueSetters = new WeakMap();

/**
 * Get the `setValue` function of a preview template. It only writes to the draft with the given ID,
 * which is read when the function is called: the editor uses the same state for every entry, so a
 * late call would otherwise change the entry opened in the meantime.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Entry draft state of the editor.
 * @param {string} args.draftId ID of the draft being previewed.
 * @param {InternalLocaleCode} args.locale Locale being previewed.
 * @returns {CustomPreviewTemplateProps['setValue']} Function writing a value of a field.
 */
const getValueSetter = ({ entryDraft, draftId, locale }) => {
  const setters = getOrCreate(valueSetters, entryDraft, () => new Map());

  /**
   * Create the function.
   * @returns {CustomPreviewTemplateProps['setValue']} Function.
   */
  const create = () => (keyPath, value) => {
    writePreviewValue({ draft: entryDraft.current, draftId, locale, keyPath, value });
  };

  // Only the locales shown in the panes are needed, and not those of the entries closed since
  return getOrCreateBounded(setters, JSON.stringify([draftId, locale]), create, 10);
};

/**
 * Prepare props for a custom preview template React component. The `document` and `window` props
 * should be provided by the iframe wrapper.
 * @param {object} options Options.
 * @param {EntryDraftState} options.entryDraft Entry draft state of the editor, used by the field
 * previews mounted by `widgetFor()`.
 * @param {EntryDraft} options.draft Snapshot of the entry draft being previewed.
 * @param {InternalLocaleCode} options.locale Current locale.
 * @returns {Omit<CustomPreviewTemplateProps, 'document' | 'window'>} Props for the React component
 * without `document` and `window`.
 * @see https://decapcms.org/docs/customization/#registerpreviewtemplate
 * @see https://sveltiacms.app/docs/api/preview-templates
 */
export const preparePreviewTemplateProps = ({ entryDraft, draft, locale }) => {
  const { entryMap, valueMap, getFieldArgs, fieldsMetaData, getAsset } = buildPreviewData({
    draft,
    locale,
  });

  const widgetFor = createWidgetFor({ entryDraft, locale, getFieldArgs });
  const data = toPlainContent(valueMap);

  return {
    entry: entryMap,
    data,
    widgetFor,
    renderField: widgetFor,
    widgetsFor: createWidgetsFor(data, widgetFor),
    getReference: createReferenceGetter({
      locale,
      getFieldArgs,
      // Copy the reactive array, so the template is rendered again once an entry is created or
      // edited from a Relation field: React calls the function, which tracks nothing it reads
      pendingEntries: [.../** @type {UnlistedEntry[]} */ (getUnlistedEntries(draft))],
    }),
    getAsset,
    getCollection: getCollectionByName,
    setValue: getValueSetter({ entryDraft, draftId: draft.id, locale }),
    fieldsMetaData,
    locale: getPublicLocale(locale),
    // There are some undocumented props in Netlify/Decap CMS that Sveltia CMS doesn’t implement:
    // boundGetAsset, collection, config, isLoadingAsset, onFieldClick, fields, state
  };
};
