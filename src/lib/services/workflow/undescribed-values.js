/*
 * Values of an unpublished entry that differ from the published version, and that the editor
 * doesn’t show, or may not show in full. Marking the entry ready approves them, so they’re listed
 * before that. A value isn’t shown if it has no field, its field doesn’t hold that type or shape,
 * the locale doesn’t have the field, or the field is hidden: a Hidden or Compute field, one in a
 * hidden group, or one whose condition isn’t met. The control of a custom field type or an Object
 * field without subfields may not show its value in full.
 */

import equal from 'fast-deep-equal';

import { getCollection } from '$lib/services/contents/collection';
import { getCollectionCompanions } from '$lib/services/contents/collection/companions';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { hasNestedEntries } from '$lib/services/contents/collection/nested';
import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { getAliasesKey, getAliasKeyPaths } from '$lib/services/contents/entry/aliases';
import {
  fillCanonicalSlug,
  getContentDateTimeParts,
} from '$lib/services/contents/entry/canonical-slug';
import { getField } from '$lib/services/contents/entry/fields';
import { getPermalinkKey } from '$lib/services/contents/entry/permalink';
import { toLiteralText } from '$lib/services/contents/entry/revisions/diff-text';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import {
  getFieldNodes,
  isKeyPathHidden,
  removeHiddenValues,
} from '$lib/services/contents/fields/condition';
import { hasAnyCondition } from '$lib/services/contents/fields/condition-shape';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { getUnsafeIntegerSource } from '$lib/services/contents/file/integers';
import { getLocaleName } from '$lib/services/contents/i18n';
import { addSharedValues, isFieldInLocale } from '$lib/services/contents/i18n/shared-values';
import { unescapeKeySegment } from '$lib/services/utils/object';
import { getPublishedVersion } from '$lib/services/workflow';
import { getCompanionEntryItems } from '$lib/services/workflow/companion-entries';
import { getPublishedCompanionFiles } from '$lib/services/workflow/companion-files';
import { getValueVisibility, isEmptyContainer } from '$lib/services/workflow/described-values';
import { findManagedNode, getAuthors, isManagedValue } from '$lib/services/workflow/managed-values';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * UnpublishedEntry,
 * User,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ListField } from '$lib/types/public';
 */

/**
 * A change of a value the editor doesn’t show, or may not show in full.
 * @typedef {object} UndescribedChange
 * @property {string} source Label of the companion file or companion entry the value is in, or an
 * empty string for the entry itself.
 * @property {string} locale Name of the language, or an empty string if there is only one.
 * @property {string} key Key path.
 * @property {string | undefined} value New value, written so its type can be told, e.g. `"false"`
 * and `false`, or `undefined` if the value is removed.
 * @property {boolean} partial Whether the editor may show the value, though not necessarily all of
 * it, rather than not showing it.
 * @property {boolean} unseen Whether the diff of the Review dialog doesn’t show the change either.
 */

/**
 * Where the values of a file come from, and how they’re to be read.
 * @typedef {object} FileContext
 * @property {InternalCollection} collection Collection.
 * @property {string} collectionName Collection name.
 * @property {string | undefined} fileName Collection file name.
 * @property {Field[]} fields Field list.
 * @property {boolean} isIndexFile Whether the file is the collection’s index file.
 * @property {string} bodyKey Property name of the body.
 * @property {InternalLocaleCode | undefined} defaultLocale Default locale.
 * @property {Entry | undefined} entry Version in the pull request, or `undefined` if deleted.
 * @property {Entry | undefined} publishedEntry Published version.
 * @property {User[]} authors Author of the pull request. See {@link getAuthors}.
 */

/**
 * Characters that can’t be seen or told apart from a space, or that change the order of the text
 * around them. The ideographic space is wide enough to be seen, and the variation selector after an
 * emoji only picks its color form.
 */
const INVISIBLE_REGEX =
  /(?![ \u3000]|(?<=\p{Extended_Pictographic})\uFE0F)[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * Runs of spaces long enough to push what follows them out of view.
 */
const SPACE_RUN_REGEX = / {8,}|\u3000{8,}/g;

/**
 * Write a character as an escape.
 * @param {string} char Character.
 * @returns {string} Escape.
 */
const escapeChar = (char) => {
  const code = /** @type {number} */ (char.codePointAt(0)).toString(16).toUpperCase();

  return code.length > 4 ? `\\u{${code}}` : `\\u${code.padStart(4, '0')}`;
};

/**
 * Write the invisible characters of a text, and long runs of spaces, as escapes.
 * @param {string} text Text.
 * @returns {string} Text.
 */
export const showInvisible = (text) =>
  text
    .replace(INVISIBLE_REGEX, escapeChar)
    .replace(SPACE_RUN_REGEX, (run) => `${escapeChar(run[0])}×${run.length}`);

/**
 * Write the name of a property, quoted where it could be taken for something else, e.g. a name with
 * a dot for a property within another.
 * @param {string} name Name.
 * @returns {string} Text.
 */
const formatName = (name) =>
  showInvisible(name === '' || /[."\\]|^ | $/.test(name) ? JSON.stringify(name) : name);

/**
 * Write a key path the way it’s read.
 * @param {FieldKeyPath} keyPath Key path, with the dots within names escaped.
 * @returns {string} Text.
 */
const formatKey = (keyPath) =>
  keyPath
    .split('.')
    .map((segment) => formatName(unescapeKeySegment(segment)))
    .join('.');

/**
 * Turn what JSON can’t hold into what it can.
 * @param {string} _key Property name.
 * @param {any} value Value.
 * @returns {any} Value.
 */
const toJSONValue = (_key, value) => {
  if (value instanceof Set || value instanceof Map) {
    return [...value];
  }

  return typeof value === 'bigint' ? String(value) : value;
};

/**
 * Write a value so its type can be told.
 * @param {any} value Value read from a file.
 * @returns {string} Text.
 */
export const formatValue = (value) => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }

  // `NaN` and `Infinity` would be written as `null`, and a large integer may have been rounded
  if (typeof value === 'number' || typeof value === 'bigint') {
    return getUnsafeIntegerSource(value) ?? String(value);
  }

  const text = JSON.stringify(value, toJSONValue);

  if (value instanceof Set) {
    return `Set ${text}`;
  }

  return value instanceof Map ? `Map ${text}` : text;
};

/**
 * Check whether a value is a `Set` or `Map`, which a YAML file can hold with a `!!set` or `!!omap`
 * tag. No field holds one, and a diff doesn’t show what’s in it.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isSetOrMap = (value) => value instanceof Set || value instanceof Map;

/**
 * Check whether two values are the same, type included.
 * @param {any} a Value.
 * @param {any} b Value.
 * @returns {boolean} Result.
 */
const isSameValue = (a, b) => {
  if ([a, b].some((value) => [Date, Set, Map].some((type) => value instanceof type))) {
    return a?.constructor === b?.constructor && formatValue(a) === formatValue(b);
  }

  // Two large integers can be read as the same number. Its text is only remembered if there’s one
  if (Number.isInteger(a) && !Number.isSafeInteger(a) && a === b) {
    return getUnsafeIntegerSource(a) !== undefined;
  }

  return equal(a, b);
};

/**
 * Get the value at a key path of the content, not one every object inherits.
 * @param {FlattenedEntryContent} content Content.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {any} Value.
 */
const getValue = (content, keyPath) =>
  Object.hasOwn(content, keyPath) ? content[keyPath] : undefined;

/**
 * Get the content of a locale to compare. The body of a Markdown file is read as an empty one where
 * there’s none, and a save writes a line break after it, neither of which is a change.
 * @param {Entry | undefined} entry Entry.
 * @param {InternalLocaleCode} locale Locale.
 * @param {string} bodyKey Property name of the body.
 * @returns {FlattenedEntryContent} Content.
 */
const getContent = (entry, locale, bodyKey) => {
  const content = { ...entry?.locales[locale]?.content };
  const body = content[bodyKey];

  if (typeof body === 'string') {
    let end = body.length;

    // A loop, as a regular expression anchored at the end takes quadratic time on long runs of line
    // breaks elsewhere in the text
    while (end && (body[end - 1] === '\n' || body[end - 1] === '\r')) {
      end -= 1;
    }

    content[bodyKey] = body.slice(0, end);
  }

  if (content[bodyKey] === '' || content[bodyKey] === null) {
    delete content[bodyKey];
  }

  return content;
};

/**
 * Get the key paths that have others below them, all at once, as looking for the children of each
 * one would take quadratic time.
 * @param {FlattenedEntryContent} content Content.
 * @returns {Set<FieldKeyPath>} Key paths.
 */
const getParentKeyPaths = (content) => {
  /** @type {Set<FieldKeyPath>} */
  const parents = new Set();

  Object.keys(content).forEach((keyPath) => {
    let index = keyPath.lastIndexOf('.');

    while (index >= 0) {
      const parent = keyPath.slice(0, index);

      // Its own parents have been added along with it
      if (parents.has(parent)) {
        break;
      }

      parents.add(parent);
      index = parent.lastIndexOf('.');
    }
  });

  return parents;
};

/**
 * Get the strings of a list property, e.g. `aliases`.
 * @param {FlattenedEntryContent} content Content.
 * @param {string} key Property name.
 * @returns {string[] | undefined} Items, or `undefined` if the property holds anything else.
 */
const getStringList = (content, key) => {
  const keyPaths = getAliasKeyPaths(content, key);
  const items = keyPaths.map((keyPath) => content[keyPath]);
  const itemKeyPaths = new Set(keyPaths);

  const rest = Object.keys(content).filter(
    (k) => (k === key || k.startsWith(`${key}.`)) && !itemKeyPaths.has(k),
  );

  const isList = rest.every((k) => k === key && !keyPaths.length && equal(content[k], []));

  return isList && items.every((item) => typeof item === 'string') ? items : undefined;
};

/**
 * Get the site path of a locale of an entry.
 * @param {FileContext} context Context.
 * @param {Entry | undefined} entry Entry.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string | undefined} Path, if it can be worked out.
 */
const getPath = ({ collection, defaultLocale, publishedEntry }, entry, locale) => {
  /* v8 ignore next -- a deleted companion file has no entry, and no permalink or aliases */
  const { slug, path, content } = entry?.locales[locale] ?? {};

  if (!content) {
    return undefined;
  }

  const defaultContent =
    entry?.locales[/** @type {string} */ (defaultLocale)]?.content ??
    publishedEntry?.locales[/** @type {string} */ (defaultLocale)]?.content;

  return getSitePath({ collection, locale, slug, path, content, defaultContent });
};

/**
 * Get the canonical slug the CMS writes for the entry.
 * @param {FileContext} context Context.
 * @returns {string} Canonical slug.
 */
const getOwnCanonicalSlug = ({ collection, fields, isIndexFile, defaultLocale, entry }) => {
  // The value being checked is in the entry, so there is one
  const { slug, subPath, locales } = /** @type {Entry} */ (entry);
  const locale = /** @type {string} */ (defaultLocale);
  const content = locales[locale]?.content ?? {};

  return fillCanonicalSlug({
    template: collection._i18n.canonicalSlug.value,
    slug: hasNestedEntries(collection) ? subPath : (locales[locale]?.slug ?? slug),
    options: {
      collection: /** @type {InternalEntryCollection} */ (collection),
      content,
      locale,
      dateTimeParts: getContentDateTimeParts({
        fields,
        /**
         * Get the content holding the date.
         * @returns {FlattenedEntryContent} Content.
         */
        getContent: () => content,
        locale,
      }),
      isIndexFile,
    },
  });
};

/**
 * Create a function telling whether a change is one the CMS makes itself to a property that no
 * field describes. Only a value of the kind the CMS writes counts as such, so e.g. a permalink
 * pointing anywhere else than the entry’s own path is listed.
 * @param {FileContext} context Context.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FlattenedEntryContent} from Published content.
 * @param {FlattenedEntryContent} to Content in the pull request.
 * @returns {(keyPath: FieldKeyPath) => boolean} Function.
 */
const createCmsChangeChecker = (context, locale, from, to) => {
  const { collection, fields, isIndexFile, defaultLocale, entry, publishedEntry } = context;
  const { _i18n: i18n } = collection;
  const slugKey = getSlugKey({ collection, isIndexFile });
  const permalinkKey = isIndexFile ? undefined : getPermalinkKey({ collection, fields });
  const aliasesKey = getAliasesKey({ collection, fields });
  const orderKey = getOrderFieldKey(collection);

  // Written to link the localized files of an entry whose slug is localized
  // `undefined` when unused, as a property can be named with an empty string
  const canonicalKey =
    !slugKey && hasLocalizedSlugs(collection) ? i18n.canonicalSlug.key : undefined;

  // Written along with the slug in each file, and removed once the `slug_field` option is on
  const staleKey = slugKey ? i18n.canonicalSlug.key : undefined;
  const isDefault = locale === defaultLocale;
  const fromAliases = aliasesKey ? getStringList(from, aliasesKey) : undefined;
  const toAliases = aliasesKey ? getStringList(to, aliasesKey) : undefined;

  const isLangList =
    !!i18n.structureMap?.i18nSingleFileDefaultRoot &&
    isDefault &&
    (() => {
      const items = getStringList(to, 'lang');

      // The list is written over on a save, so a missing one is no change
      return (
        !!items &&
        (!items.length ||
          equal(
            [...items].sort(),
            // There are items, so there is an entry
            Object.entries(/** @type {Entry} */ (entry).locales)
              .filter(([, { content }]) => !!content)
              .map(([name]) => name)
              .sort(),
          ))
      );
    })();

  // Sets, as a file can hold any number of aliases
  const fromAliasSet = new Set(fromAliases);
  const toAliasSet = new Set(toAliases);
  const path = permalinkKey || aliasesKey ? getPath(context, entry, locale) : undefined;
  const publishedPath = aliasesKey ? getPath(context, publishedEntry, locale) : undefined;
  // E.g. turned off, which removes the values the CMS has written along with the others
  const isLocaleRemoved = !entry?.locales[locale]?.content;

  return (keyPath) => {
    const value = getValue(to, keyPath);
    const removed = value === undefined;

    const isAlias =
      !!aliasesKey && (keyPath === aliasesKey || keyPath.startsWith(`${aliasesKey}.`));

    if (
      removed &&
      isLocaleRemoved &&
      (isAlias || [canonicalKey, staleKey, slugKey, permalinkKey, orderKey].includes(keyPath))
    ) {
      return true;
    }

    if (isLangList && /^lang(\.\d+)?$/.test(keyPath)) {
      return true;
    }

    if (keyPath === canonicalKey) {
      return (
        typeof value === 'string' &&
        (value === getOwnCanonicalSlug(context) ||
          // A language being added gets the value the others have
          Object.values(publishedEntry?.locales ?? {}).some(
            ({ content }) => !!content && getValue(content, keyPath) === value,
          ))
      );
    }

    if (keyPath === staleKey) {
      return removed;
    }

    if (keyPath === slugKey && !isDefault) {
      return (
        removed || Number.isFinite(value) || (typeof value === 'string' && /^[^/\\]+$/.test(value))
      );
    }

    if (keyPath === permalinkKey) {
      return value === path;
    }

    if (keyPath === orderKey) {
      return Number.isInteger(value);
    }

    if (isAlias && fromAliases && toAliases) {
      // A list is compared as a whole, as adding an item moves the others
      if (removed) {
        const alias = getValue(from, keyPath);

        return toAliasSet.has(alias) || alias === path;
      }

      // A previous path on the live site is redirected to the entry’s new one
      return fromAliasSet.has(value) || value === publishedPath;
    }

    return false;
  };
};

/**
 * Check how the editor shows a value in a locale, leaving aside fields that are hidden.
 * @param {FileContext} context Context.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path.
 * @param {FlattenedEntryContent} content Content of the locale.
 * @returns {'shown' | 'unshown' | 'partial'} Result.
 */
const getVisibilityInLocale = (context, locale, keyPath, content) => {
  const { collectionName, fileName, fields, isIndexFile, defaultLocale, entry } = context;
  const value = getValue(content, keyPath);
  const visibility = getValueVisibility({ fields, keyPath, value, content, locale });

  if (visibility === 'unshown' || locale === defaultLocale || !defaultLocale) {
    return visibility;
  }

  const getFieldArgs = { collectionName, fileName, isIndexFile, valueMap: content };
  // Empty for a top-level value
  const parentKeyPath = keyPath.slice(0, Math.max(keyPath.lastIndexOf('.'), 0));
  const parent = parentKeyPath ? getField({ ...getFieldArgs, keyPath: parentKeyPath }) : undefined;

  if (!isFieldInLocale({ getFieldArgs, locale, defaultLocale, keyPath })) {
    // The items of a localized list with a single subfield that isn’t are hidden, but a new entry
    // is still saved with the list’s default items in every locale
    const { default: defaultItems } = /** @type {ListField} */ (parent ?? {});

    return parent?.widget === 'list' &&
      Array.isArray(defaultItems) &&
      defaultItems.includes(value) &&
      isFieldInLocale({ getFieldArgs, locale, defaultLocale, keyPath: parentKeyPath })
      ? visibility
      : 'unshown';
  }

  const defaultContent = entry?.locales[defaultLocale]?.content;

  // The keys of a `duplicate_keys` KeyValue field follow the default locale’s, and the editor
  // drops any other
  return parent?.widget === 'keyvalue' &&
    parent.i18n === 'duplicate_keys' &&
    defaultContent &&
    !Object.hasOwn(defaultContent, keyPath)
    ? 'unshown'
    : visibility;
};

/**
 * Create a function telling how the editor shows a changed value of a file, fields that are hidden
 * included, and the values the CMS writes to them left out.
 * @param {FileContext} context Context.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FlattenedEntryContent} from Published content.
 * @param {FlattenedEntryContent} to Content in the pull request.
 * @returns {(keyPath: FieldKeyPath) => 'shown' | 'unshown' | 'partial'} Function.
 */
const createVisibilityChecker = (context, locale, from, to) => {
  const { collectionName, fileName, fields, isIndexFile, defaultLocale, entry, authors } = context;
  const getFieldArgs = { collectionName, fileName, isIndexFile };
  const baseLocale = defaultLocale ?? locale;
  const defaultContent = entry?.locales[baseLocale]?.content;

  // What the editor evaluates conditions against: the values of the locale, with those shared with
  // the default locale
  const values = addSharedValues({
    getFieldArgs,
    locale,
    defaultLocale: baseLocale,
    content: to,
    defaultContent,
  });

  // The values don’t change, so each condition is evaluated once
  const cache = new Map();

  const conditionContext = {
    fields,
    locale,
    // eslint-disable-next-line jsdoc/require-jsdoc
    read: () => values,
    cache,
  };

  /** @type {FlattenedEntryContent | undefined} */
  let visibleValues;
  const toParents = getParentKeyPaths(to);
  const conditional = hasAnyCondition(fields);
  const isLocaleRemoved = !entry?.locales[locale]?.content;

  /**
   * Get the values without those of the fields hidden by their condition.
   * @returns {FlattenedEntryContent} Values.
   */
  const getVisible = () => {
    visibleValues ??= removeHiddenValues({ content: values, fields, locale });

    return visibleValues;
  };

  return (keyPath) => {
    const value = getValue(to, keyPath);
    const removed = value === undefined;
    const isHidden = conditional && isKeyPathHidden(conditionContext, keyPath);

    // A save removes the values of a field whose condition isn’t met, and writes nothing to it
    // besides an empty object or list item in its place
    if (isHidden) {
      return removed || value === null || isEmptyContainer(value) ? 'shown' : 'unshown';
    }

    const content = removed ? from : to;
    // Not cached, as the fields a removed value goes through are those of the published content
    // eslint-disable-next-line jsdoc/require-jsdoc
    const contentContext = { ...conditionContext, read: () => content, cache: undefined };
    const node = findManagedNode(getFieldNodes(contentContext, keyPath));

    if (!node) {
      return getVisibilityInLocale(context, locale, keyPath, content);
    }

    if (removed) {
      const { prefix, single } = /** @type {any} */ (node.scopes.at(-1));
      const container = single ? node.keyPath : prefix;

      // Gone with the language, the object or list item holding it, or its type
      const isGone =
        isLocaleRemoved ||
        (!!container && !toParents.has(container) && !isEmptyContainer(to[container])) ||
        !findManagedNode(getFieldNodes({ ...conditionContext, cache: undefined }, keyPath));

      return isGone ? 'shown' : 'unshown';
    }

    return isManagedValue(
      {
        getFieldArgs,
        locale,
        defaultLocale: baseLocale,
        from,
        to,
        values: /** @type {any} */ (node.field).widget === 'compute' ? getVisible() : values,
        defaultContent,
        authors,
      },
      node,
      keyPath,
    )
      ? 'shown'
      : 'unshown';
  };
};

/**
 * Get the changes of the values the editor doesn’t show, or may not show in full, in a file.
 * @param {FileContext} context Context.
 * @param {string} source Label of the file.
 * @returns {UndescribedChange[]} Changes.
 */
const getFileChanges = (context, source) => {
  const { bodyKey, entry, publishedEntry } = context;

  const locales = [
    ...new Set([
      ...Object.keys(entry?.locales ?? {}),
      ...Object.keys(publishedEntry?.locales ?? {}),
    ]),
  ];

  return locales.flatMap((locale) => {
    const from = getContent(publishedEntry, locale, bodyKey);
    const to = getContent(entry, locale, bodyKey);
    const isCmsChange = createCmsChangeChecker(context, locale, from, to);
    const localeName = locales.length > 1 ? getLocaleName(locale) : '';
    const fromParents = getParentKeyPaths(from);
    const toParents = getParentKeyPaths(to);
    const getVisibility = createVisibilityChecker(context, locale, from, to);

    return [...new Set([...Object.keys(to), ...Object.keys(from)])]
      .flatMap((keyPath) => {
        const a = getValue(from, keyPath);
        const b = getValue(to, keyPath);

        if (isSameValue(a, b)) {
          return [];
        }

        // A list or object placeholder, whose items are listed
        const isMarker =
          (a === undefined || isEmptyContainer(a)) &&
          (b === undefined || isEmptyContainer(b)) &&
          (fromParents.has(keyPath) || toParents.has(keyPath));

        // A `Set` or `Map` is listed whatever the field is
        const visibility =
          isSetOrMap(a) || isSetOrMap(b)
            ? 'unshown'
            : isMarker || isCmsChange(keyPath)
              ? 'shown'
              : getVisibility(keyPath);

        return visibility === 'shown' ? [] : [{ keyPath, partial: visibility === 'partial' }];
      })
      .map(({ keyPath, partial }) => {
        const value = getValue(to, keyPath);
        const publishedValue = getValue(from, keyPath);

        return {
          // Without the marks a message has around its placeholders, which are no part of the name
          source: showInvisible(source.replace(/[\u2068\u2069]/g, '')),
          locale: localeName,
          key: formatKey(keyPath),
          value: value === undefined ? undefined : showInvisible(formatValue(value)),
          partial,
          // The diff tells the types apart, but not what’s in a `Set` or `Map`
          unseen:
            isSetOrMap(publishedValue) ||
            isSetOrMap(value) ||
            toLiteralText(publishedValue) === toLiteralText(value),
        };
      });
  });
};

/**
 * Get what’s needed to read a file of an entry collection or collection file.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {Entry | undefined} args.entry Version in the pull request.
 * @param {Entry | undefined} args.publishedEntry Published version.
 * @param {User[]} args.authors See {@link getAuthors}.
 * @returns {FileContext} Context.
 */
const getFileContext = ({ collectionName, entry, publishedEntry, authors }) => {
  const found = getCollection(collectionName);
  const file = /** @type {Entry} */ (entry ?? publishedEntry);
  const isIndexFile = found?._type === 'entry' && isCollectionIndexFile(found, file);
  const collectionFile = found ? getCollectionFile(found, file.slug) : undefined;
  // Without the collection, no field describes any value
  const fields = found ? getEntryFields({ collection: found, collectionFile, isIndexFile }) : [];

  const collection = /** @type {InternalEntryCollection} */ (
    /** @type {unknown} */ (collectionFile ?? found ?? { _i18n: {} })
  );

  const bodyField = found
    ? resolveFileConfig({ collection: found, collectionFile, isIndexFile }).bodyField
    : undefined;

  // An entry moved here from another collection in the same folder had its values shown by the
  // fields of that collection, if at all, so it’s as good as new
  const isMoved =
    !!found && !!entry && !!publishedEntry && !matchesCollectionFilter(found, publishedEntry);

  return {
    collection,
    collectionName,
    fileName: collectionFile?.name,
    fields,
    isIndexFile,
    bodyKey: bodyField?.key ?? 'body',
    defaultLocale: collection._i18n.defaultLocale,
    entry,
    publishedEntry: isMoved ? undefined : publishedEntry,
    authors,
  };
};

/**
 * Get the changes of the values the editor doesn’t show, or may not show in full, between two
 * versions of an entry that aren’t those of a pull request of its own.
 * @param {Parameters<typeof getFileContext>[0]} versions Versions. Without a collection of the
 * given name, no value is taken to be shown.
 * @param {string} source Label of the entry.
 * @returns {UndescribedChange[]} Changes.
 */
export const getVersionChanges = (versions, source) =>
  getFileChanges(getFileContext(versions), source);

/**
 * Get the changes of the values the editor doesn’t show, or may not show in full, in the entry, its
 * companion files and companion entries.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {UndescribedChange[]} Changes.
 */
const collectChanges = (entry) => {
  const { collectionName, companionFiles = [], companions = [] } = entry.workflow;
  const publishedEntry = getPublishedVersion(entry);
  const authors = getAuthors(entry);

  // Joined at the end, as spreading a long list into `push()` overflows the stack
  const changes = [
    getFileChanges(getFileContext({ collectionName, entry, publishedEntry, authors }), ''),
  ];

  if (companionFiles.length) {
    const published = getPublishedCompanionFiles({ collectionName, entry, publishedEntry });
    const configured = getCollectionCompanions(collectionName);

    companionFiles.forEach(({ name, entry: version }) => {
      const publishedFile = published.find((item) => item.name === name)?.entry;
      const companion = configured.find((item) => item.name === name);

      if (version || publishedFile) {
        changes.push(
          getFileChanges(
            getFileContext({
              collectionName: companion?.collectionName ?? '',
              entry: version,
              publishedEntry: publishedFile,
              authors,
            }),
            companion?.label ?? name,
          ),
        );
      }
    });
  }

  getCompanionEntryItems(companions).forEach(({ companion, label, publishedEntry: previous }) => {
    changes.push(
      getFileChanges(
        getFileContext({
          collectionName: companion.collectionName,
          entry: companion.entry,
          publishedEntry: previous,
          authors,
        }),
        label,
      ),
    );
  });

  return changes.flat();
};

/**
 * Get the changes of the values not fully shown that marking an entry ready would approve.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {{ changes: UndescribedChange[], failed: boolean }} Changes, and whether they
 * couldn’t be worked out, which is reported to the user as well, as there may be some.
 */
export const getUndescribedChanges = (entry) => {
  try {
    return { changes: collectChanges(entry), failed: false };
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return { changes: [], failed: true };
  }
};
