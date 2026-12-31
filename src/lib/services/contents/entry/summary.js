import { locale as appLocale } from '@sveltia/i18n';
import { getDateTimeParts } from '@sveltia/utils/datetime';
import { marked, parseInline } from 'marked';
import { parseEntities } from 'parse-entities';

import { processNestedTemplates } from '$lib/services/common/template/nested';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import {
  getFileNameLocaleSuffixes,
  getFileNameParts,
  stripFieldTagPrefix,
} from '$lib/services/common/template/utils';
import { applyTransformations, parseTransformations } from '$lib/services/common/transformations';
import { allEntries } from '$lib/services/contents';
import {
  getIndexFile,
  isCollectionIndexFile,
} from '$lib/services/contents/collection/entries/index-file';
import {
  getCollectionFile,
  getCollectionFileEntry,
  getCollectionFileLabel,
} from '$lib/services/contents/collection/files';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getEntryFolderCollection } from '$lib/services/contents/collection/nested/folder-options';
import { resolveDateTimeValue } from '$lib/services/contents/entry/date-time';
import { getField } from '$lib/services/contents/entry/fields';
import { getEntryDirName } from '$lib/services/contents/entry/paths';
import { parseReference } from '$lib/services/contents/entry/reference';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { getOrCreate } from '$lib/services/utils/cache';
import { getCommitAuthorName } from '$lib/services/utils/commit-author';
import { sanitizeHTML } from '$lib/services/utils/sanitize';

/**
 * @import {
 * CommitAuthor,
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * ListFieldWithSubField,
 * ListFieldWithSubFields,
 * ListFieldWithTypes,
 * RawEntryContent,
 * } from '$lib/types/public';
 */

/**
 * @typedef {object} ReplacerSubContext
 * @property {string} slug Entry slug.
 * @property {string} entryPath Entry path.
 * @property {string | undefined} basePath Base path for the entry.
 * @property {RegExp} [fullPathRegEx] Entry collection’s entry path matcher, which tells the
 * `{{dirname}}` tag where the locale folder is.
 * @property {string[]} locales Enabled locales for the entry.
 * @property {string[]} [localeSuffixes] Locale codes that can follow the entry file name, with the
 * `multiple_files` i18n structure.
 * @property {Date | undefined} commitDate Commit date.
 * @property {CommitAuthor | undefined} commitAuthor Commit author.
 */

/**
 * @typedef {object} ReplaceContext
 * @property {FlattenedEntryContent} content Entry content.
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name, whose fields the tags refer to. File
 * collection only.
 * @property {boolean} [isIndexFile] Whether the tags refer to the fields of the collection’s index
 * file.
 * @property {ReplacerSubContext} replaceSubContext Context for the `replaceSub` function.
 * @property {InternalLocaleCode} locale Locale of the content, which a field value is displayed
 * and transformed in: a DateTime field value may be written in it.
 * @property {string | undefined} [fallbackSummary] Fallback summary for the entry.
 * @property {(tag: string) => string} [resolveNestedTag] Function to resolve a tag nested in a
 * transformation argument, for a template whose tags aren’t those of a summary. Default:
 * {@link replace} itself.
 */

/**
 * @typedef {object} CachedSummary
 * @property {string} summary Formatted summary.
 * @property {number} [generation] {@link entriesGeneration} the summary was formatted in, if it
 * contains a Relation field label and has to be regenerated once other entries change.
 */

/**
 * Regular expression to match each line of Markdown, so the lines can be read one by one until a
 * heading is found.
 */
const LINE_REGEX = /^.*$/gm;
/**
 * Regular expression to match the start of an ATX heading line in Markdown: up to three spaces of
 * indentation, one to six `#` characters, then spaces or tabs or the end of the line. The body is
 * untrusted, so the heading text is read with string operations rather than captured; see
 * {@link getBodyHeader}.
 * @see https://spec.commonmark.org/0.31.2/#atx-headings
 */
const ATX_HEADING_START_REGEX = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
/**
 * Regular expression to match the start of a code fence line in Markdown: up to three spaces of
 * indentation, then three or more backticks or tildes, which are captured.
 * @see https://spec.commonmark.org/0.31.2/#fenced-code-blocks
 */
const CODE_FENCE_START_REGEX = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Remove the optional closing sequence of `#` characters at the end of the given ATX heading text,
 * which has to be preceded by a space or tab unless it’s all the heading has, like `Title` in
 * `## Title ##`.
 * @param {string} text Heading text without leading and trailing whitespace.
 * @returns {string} Heading text without the closing sequence.
 * @see https://spec.commonmark.org/0.31.2/#atx-headings
 */
const removeClosingSequence = (text) => {
  let end = text.length;

  while (end > 0 && text[end - 1] === '#') {
    end -= 1;
  }

  return end === 0 || /[ \t]/.test(text[end - 1]) ? text.slice(0, end).trimEnd() : text;
};

/**
 * Remove a custom anchor like `{#my-anchor}` at the end of the given heading text.
 * @param {string} text Heading text without leading and trailing whitespace.
 * @returns {string} Heading text without the anchor.
 * @see https://vitepress.dev/guide/markdown#custom-anchors
 */
const removeHeadingAnchor = (text) => {
  if (!text.endsWith('}')) {
    return text;
  }

  // The anchor starts at the first `{#` that follows whitespace and has a name before the last `}`
  for (let index = text.indexOf('{#', 1); index > 0; index = text.indexOf('{#', index + 1)) {
    if (index + 2 >= text.length - 1) {
      break;
    }

    if (/\s/.test(text[index - 1])) {
      return text.slice(0, index).trimEnd();
    }
  }

  return text;
};

/**
 * Get the text of the given line of Markdown if it’s an ATX heading.
 * @param {string} line Line.
 * @returns {string} Heading text without a closing sequence and a custom anchor, or an empty string
 * if the line is not a heading or has no text.
 */
const getHeadingText = (line) => {
  const [prefix] = line.match(ATX_HEADING_START_REGEX) ?? [];

  return prefix ? removeHeadingAnchor(removeClosingSequence(line.slice(prefix.length).trim())) : '';
};

/**
 * Find the first ATX heading with text in the given Markdown, skipping fenced code blocks, where a
 * line starting with `#` is often a comment, like a shell one.
 * @param {string} markdown Markdown string.
 * @returns {string} Heading text without a closing sequence and a custom anchor, or an empty string
 * if there is no heading.
 */
const getBodyHeader = (markdown) => {
  /** @type {string | undefined} */
  let openingFence;

  return (
    markdown
      .matchAll(LINE_REGEX)
      .map(([line]) => {
        const fence = line.match(CODE_FENCE_START_REGEX);

        if (openingFence) {
          // A closing fence is at least as long as the opening one, uses the same character, and
          // is followed only by spaces or tabs. An unclosed code block runs to the end
          if (fence?.[1].startsWith(openingFence) && /^[ \t]*$/.test(line.slice(fence[0].length))) {
            openingFence = undefined;
          }

          return '';
        }

        // The info string of a backtick fence can’t contain a backtick, or it’s inline code
        if (fence && (fence[1][0] === '~' || !line.includes('`', fence[0].length))) {
          [, openingFence] = fence;

          return '';
        }

        return getHeadingText(line);
      })
      .find((header) => !!header) ?? ''
  );
};

/**
 * Character standing in for a `<` that doesn’t start one of the formatting tags a summary can
 * contain, from the Private Use Area, so it’s neither parsed as Markdown nor as HTML.
 */
const LT_PLACEHOLDER = '\uE000';
/**
 * Match a `<` that doesn’t start a `strong`, `em` or `code` tag. Any other tag in a field value is
 * text, like `<T>` in `Vec<T> in Rust` or `<script>` in a title about it, which would otherwise be
 * sanitized away, and an unclosed one would take the rest of the summary with it.
 */
const NON_FORMATTING_TAG_REGEX = /<(?!\/?(?:strong|em|code)(?:\s[^>]*)?>)/g;
/**
 * Match a character that can make a summary anything but plain text: Markdown syntax, an HTML tag
 * or character reference, a backslash escape or a line break, which a trailing double space turns
 * into `<br>`. An autolink is left out, as a link is stripped back to its text either way.
 */
const MARKUP_CHAR_REGEX = /[\n\r<>&*_`~\\[\]!]/;

/**
 * Check whether the given summary is plain text, which parsing and sanitizing would only trim. Not
 * if a site has extended the Marked instance shared through `window.marked`, as an extension can
 * turn anything into markup, e.g. `:smile:` into an emoji.
 * @param {string} str Summary.
 * @returns {boolean} Result.
 */
const isPlainSummary = (str) => {
  if (MARKUP_CHAR_REGEX.test(str)) {
    return false;
  }

  const { extensions, hooks, walkTokens, tokenizer, renderer } = marked.defaults;

  return (
    !extensions &&
    !hooks &&
    !walkTokens &&
    !tokenizer &&
    // The preview’s own renderers only change block elements, which a summary doesn’t have
    !(renderer && (Object.hasOwn(renderer, 'text') || Object.hasOwn(renderer, 'link')))
  );
};

/**
 * Parse the given entry summary as Markdown and sanitize HTML with a few exceptions if the Markdown
 * option is enabled. Also, parse HTML character references (entities).
 * Without the Markdown option, the references are decoded after sanitizing, so the result can
 * contain markup, e.g. `&lt;img&gt;` becomes `<img>`: it’s only safe as text, never with Svelte’s
 * `@html` tag or `innerHTML`. A raw `<` that doesn’t start a formatting tag is kept as text.
 * @param {string} str Original string.
 * @param {object} [options] Options.
 * @param {boolean} [options.allowMarkdown] Whether to allow Markdown and return HTML string.
 * @returns {string} Parsed string.
 */
export const sanitizeEntrySummary = (str, { allowMarkdown = false } = {}) => {
  // Skip the parser and the sanitizer for most summaries, which are a few words of plain text: a
  // long entry list would otherwise spend tens of milliseconds on them
  if (isPlainSummary(str)) {
    return str.trim();
  }

  str = /** @type {string} */ (parseInline(str.replace(NON_FORMATTING_TAG_REGEX, LT_PLACEHOLDER)));

  if (allowMarkdown) {
    str = parseEntities(str);
  }

  // Attributes are dropped, so an entry value cannot restyle the app with `style`, e.g. a title
  // wrapped in `<strong style="position: fixed; inset: 0">` covering the whole page
  str = sanitizeHTML(str, {
    ALLOWED_TAGS: allowMarkdown ? ['strong', 'em', 'code'] : [],
    ALLOWED_ATTR: [],
  });

  if (!allowMarkdown) {
    str = parseEntities(str);
  }

  return str.replaceAll(LT_PLACEHOLDER, allowMarkdown ? '&lt;' : '<').trim();
};

/**
 * Determine an entry summary from the given content. Fields other than `title` should be defined
 * with the `identifier_field` collection option as per the Netlify/Decap CMS document. We also look
 * for the `name` and `label` properties as well as a header in the Markdown `body` as a fallback.
 * @param {FlattenedEntryContent | RawEntryContent} content Content.
 * @param {object} options Options.
 * @param {string} [options.identifierField] Field name to identify the title.
 * @param {boolean} [options.useBody] Whether to fall back to a header in the Markdown `body`.
 * @returns {string} Entry summary. Can be an empty string if it cannot be determined.
 * @see https://decapcms.org/docs/configuration-options/#identifier_field
 */
export const getEntrySummaryFromContent = (
  content,
  { identifierField = 'title', useBody = true } = {},
) => {
  const idField = [identifierField, 'title', 'name', 'label'].find(
    (fieldName) => typeof content[fieldName] === 'string' && !!content[fieldName].trim(),
  );

  if (idField) {
    return content[idField].trim();
  }

  // Find a header in Markdown, excluding an anchor suffix
  // https://vitepress.dev/guide/markdown#custom-anchors
  if (useBody && typeof content.body === 'string') {
    return getBodyHeader(content.body);
  }

  return '';
};

/**
 * Replacer subroutine.
 * @param {string} tag Field name or one of special tags.
 * @param {ReplacerSubContext} context Context.
 * @returns {string | Date | undefined} Replaced value or `undefined` if the tag is not recognized.
 */
export const replaceSub = (tag, context) => {
  const {
    slug,
    entryPath,
    basePath,
    fullPathRegEx,
    locales,
    localeSuffixes,
    commitDate,
    commitAuthor,
  } = context;

  if (tag === 'slug') {
    return slug;
  }

  if (tag === 'locales') {
    return locales.sort((a, b) => a.localeCompare(b)).join(', ');
  }

  if (tag === 'dirname') {
    return getEntryDirName(entryPath, { basePath, fullPathRegEx });
  }

  if (tag === 'filename' || tag === 'extension') {
    return getFileNameParts(entryPath, localeSuffixes)[tag];
  }

  if (tag === 'commit_date') {
    return commitDate ?? '';
  }

  if (tag === 'commit_author') {
    return getCommitAuthorName(commitAuthor);
  }

  return undefined;
};

/**
 * Whether a Relation field label has been resolved since the flag was last reset. Set by
 * {@link replace}, so {@link getEntrySummary} can tell whether the summary it has just formatted
 * depends on other entries.
 */
let relationLabelResolved = false;

/**
 * Check whether the display value of the given field is resolved from other entries: a Relation
 * field shows a label taken from the referenced entry, and so does each item of a List field with a
 * Relation field as its single subfield, as {@link getFieldDisplayValue} resolves those items like
 * the subfield itself.
 * @param {Field | undefined} field Field configuration.
 * @returns {boolean} Result.
 */
export const isDisplayValueFromOtherEntries = (field) => {
  if (field?.widget === 'relation') {
    return true;
  }

  if (field?.widget === 'list') {
    const { field: subField } = /** @type {ListFieldWithSubField} */ (field);
    const { fields } = /** @type {ListFieldWithSubFields} */ (field);
    const { types } = /** @type {ListFieldWithTypes} */ (field);

    return !fields && !types && isDisplayValueFromOtherEntries(subField);
  }

  return false;
};

/**
 * Replacer.
 * @param {string} placeholder Field name or one of special tags. May contain transformations.
 * @param {ReplaceContext} context Context.
 * @returns {string} Replaced string.
 */
export const replace = (placeholder, context) => {
  const {
    content: valueMap,
    collectionName,
    fileName,
    isIndexFile,
    replaceSubContext,
    locale,
    fallbackSummary,
    resolveNestedTag,
  } = context;

  const { value: tag, transformations: parsedTransformations } = parseTransformations(placeholder);
  const keyPath = stripFieldTagPrefix(tag);
  const getFieldArgs = { collectionName, fileName, valueMap, keyPath, isIndexFile };
  let value = replaceSub(tag, replaceSubContext);

  // Process nested templates in transformation arguments
  const transformations = processNestedTemplates(
    parsedTransformations,
    resolveNestedTag ?? ((innerTag) => replace(innerTag, context)),
  );

  // A reference like `author.@name` is read from another entry or an option, with the
  // transformations applied to what is found there
  if (keyPath.includes('.@') && parseReference(getFieldArgs)) {
    relationLabelResolved = true;

    return getFieldDisplayValue({ ...getFieldArgs, locale, transformations });
  }

  /**
   * Get the field the tag refers to, along with where its value is, which differs for a DateTime
   * field with the `fields` option.
   * @returns {{ fieldConfig: Field | undefined, keyPath: FieldKeyPath }} Field configuration, in
   * the time zone stored next to a date, and key path of the value.
   */
  const getTarget = () =>
    resolveDateTimeValue({ fieldConfig: getField(getFieldArgs), keyPath, valueMap });

  if (value === undefined) {
    // If the `date` transformation is defined, e.g. `{{publish_date | date('YYYY-MM')}}`, use the
    // raw field value from the entry content. Otherwise, use the field display value. This is to
    // avoid applying the transformation to the display value, which leads to unexpected results.
    // Also use raw value for ternary transformations to preserve boolean truthiness.
    if (transformations.some(({ method }) => method === 'date' || method === 'ternary')) {
      value = Object.hasOwn(valueMap, keyPath) ? valueMap[keyPath] : undefined;

      if (value === undefined || value === null) {
        const { keyPath: valueKeyPath } = getTarget();

        if (valueKeyPath !== keyPath) {
          value = Object.hasOwn(valueMap, valueKeyPath) ? valueMap[valueKeyPath] : undefined;
        }
      }
    } else {
      // A Relation field is displayed with a label taken from the referenced entry
      if (isDisplayValueFromOtherEntries(getField(getFieldArgs))) {
        relationLabelResolved = true;
      }

      value = getFieldDisplayValue({ ...getFieldArgs, locale });
    }

    // If the field is `title` and the value is empty, use the fallback summary if available
    if (keyPath === 'title' && !value) {
      value = fallbackSummary;
    }
  }

  if (value === undefined) {
    return '';
  }

  if (value instanceof Date && !transformations.length) {
    const { year, month, day } = getDateTimeParts({ date: value });

    return `${year}-${month}-${day}`;
  }

  if (transformations.length) {
    value = applyTransformations({
      fieldConfig: getTarget().fieldConfig,
      value,
      transformations,
      locale,
      forDisplay: true,
    });
  }

  return String(value);
};

/**
 * Cache of formatted entry summaries, keyed by the `Entry` and `InternalCollection` objects, then
 * by the remaining inputs. Object identity is used for the two outer keys so the cache is
 * invalidated for free: the entry store always receives freshly-built objects when entries are
 * loaded or saved, and {@link getCollection} returns a stable object per collection. The entries
 * are garbage-collected along with the objects they belong to.
 * @type {WeakMap<Entry, WeakMap<InternalCollection, Map<string, CachedSummary>>>}
 */
const summaryCacheMap = new WeakMap();
/**
 * Last seen `allEntries` array, used to detect changes for {@link getEntriesGeneration}.
 * @type {Entry[] | undefined}
 */
let lastAllEntries;
/**
 * Number of times `allEntries` has changed. Recorded with a cached summary containing a Relation
 * field label, so it’s regenerated when the referenced entries change, which does not necessarily
 * replace the referencing entry itself. Other summaries only depend on their own entry, so they
 * survive a change to the rest of the store, such as a save or a remote refresh.
 */
let entriesGeneration = 0;

/**
 * Get the current `allEntries` generation, incrementing it when the store’s array is replaced.
 * @returns {number} Generation number.
 */
const getEntriesGeneration = () => {
  const entries = allEntries.current;

  if (entries !== lastAllEntries) {
    lastAllEntries = entries;
    entriesGeneration += 1;
  }

  return entriesGeneration;
};

/**
 * Get the label and the `summary` template of the collection file or index file the given entry
 * is, which are used in place of the collection’s.
 * @param {InternalCollection} collection Entry’s collection.
 * @param {Entry} entry Entry.
 * @param {string} [fileName] Collection file name. File collection only.
 * @returns {{ collectionFile?: InternalCollectionFile, isIndexFile: boolean, label?: string,
 * template?: string }} The collection file, whether the entry is the index file, and its label and
 * template. The label is `undefined` for a regular entry.
 */
const getOwnSummaryOptions = (collection, entry, fileName) => {
  const collectionFile = getCollectionFile(collection, fileName);

  if (collectionFile) {
    return {
      collectionFile,
      isIndexFile: false,
      label: getCollectionFileLabel(collectionFile),
      template: collectionFile.summary,
    };
  }

  const isIndexFile = isCollectionIndexFile(collection, entry);
  const { label, summary: template } = (isIndexFile && getIndexFile(collection)) || {};

  return { isIndexFile, label, template };
};

/**
 * Create the context to replace the tags of a template with an entry’s values, using
 * {@link replace}. The entry may lack the requested locale, e.g. one only written in another
 * locale, whose content is then used instead.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Entry’s collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File collection only.
 * @param {boolean} args.isIndexFile Whether the entry is the collection’s index file.
 * @param {Entry} args.entry Entry.
 * @param {InternalLocaleCode} [args.locale] Requested locale. Default: the default locale.
 * @returns {ReplaceContext} Context, without a fallback summary.
 */
export const createReplaceContext = ({
  collection,
  collectionFile,
  isIndexFile,
  entry,
  locale,
}) => {
  // A collection file has an i18n configuration of its own
  const config = collectionFile ?? collection;

  const { _file: { basePath, fullPathRegEx } = {} } =
    collection._type === 'entry' ? collection : {};

  const { locales, slug, commitDate, commitAuthor } = entry;
  const localeCodes = Object.keys(locales);
  const requestedLocale = locale ?? config._i18n.defaultLocale;

  const contentLocale = Object.hasOwn(locales, requestedLocale)
    ? requestedLocale
    : (localeCodes[0] ?? requestedLocale);

  const { content = {}, path: entryPath = '' } = locales[contentLocale] ?? {};

  return {
    content,
    collectionName: collection.name,
    fileName: collectionFile?.name,
    isIndexFile,
    replaceSubContext: {
      slug,
      entryPath,
      basePath,
      fullPathRegEx,
      locales: localeCodes,
      localeSuffixes: getFileNameLocaleSuffixes(config),
      commitDate,
      commitAuthor,
    },
    locale: contentLocale,
  };
};

/**
 * Format the given entry’s summary. This is the uncached implementation of
 * {@link getEntrySummary}.
 * @param {InternalCollection} collection Entry’s collection.
 * @param {Entry} entry Entry.
 * @param {object} [options] Options.
 * @param {InternalLocaleCode} [options.locale] Target locale. The default locale is used if
 * omitted.
 * @param {boolean} [options.useTemplate] Whether to use the collection’s `summary` template if
 * available.
 * @param {boolean} [options.allowMarkdown] Whether to allow Markdown and return HTML string.
 * @param {boolean} [options.sanitized] Whether to remove the Markdown syntax and HTML tags from a
 * formatted template. Default: `true`. Turn it off to compare the result with other values, e.g. a
 * folder named `__drafts__`, rather than to display it as a summary.
 * @param {string} [options.template] Summary template that overrides the collection’s `summary`
 * option.
 * @param {boolean} [options.useIndexFileLabel] Whether to use the label of the collection’s index
 * file as its summary. Default: `true`.
 * @param {boolean} [options.useFolderTemplate] Whether the `summary` of the folder listing the
 * entry comes before the collection’s, in a collection with nested entries. Default: `true`.
 * @param {string} [options.fileName] Name of the collection file the entry belongs to. File
 * collection only.
 * @returns {string} Formatted entry summary.
 */
const formatEntrySummary = (
  collection,
  entry,
  {
    locale,
    useTemplate = false,
    allowMarkdown = false,
    sanitized = true,
    template,
    useIndexFileLabel = true,
    useFolderTemplate = true,
    fileName,
  } = {},
) => {
  const { _type } = collection;

  const {
    collectionFile,
    isIndexFile,
    label,
    template: ownTemplate,
  } = getOwnSummaryOptions(collection, entry, fileName);

  const useOwnTemplate = useTemplate && template === undefined && !!ownTemplate;

  // A collection file or index file is labelled unless its own summary template is requested. A
  // given template, such as `nested.summary` for the tree folder labels, doesn’t apply to it
  if ((collectionFile || (isIndexFile && useIndexFileLabel)) && !useOwnTemplate) {
    return /** @type {string} */ (label);
  }

  // A folder of a nested collection can have its own template for the entries it lists
  const { summary: collectionSummaryTemplate } =
    _type === 'entry'
      ? /** @type {InternalEntryCollection} */ (
          useFolderTemplate ? getEntryFolderCollection(collection, entry) : collection
        )
      : {};

  const identifierField = getIdentifierFieldName(_type === 'entry' ? collection : undefined);
  const summaryTemplate = template ?? ownTemplate ?? collectionSummaryTemplate;
  const context = createReplaceContext({ collection, collectionFile, isIndexFile, entry, locale });

  const fallbackSummary =
    getEntrySummaryFromContent(context.content, { identifierField }) ||
    label ||
    entry.slug.replaceAll('-', ' ');

  if (!useTemplate || !summaryTemplate) {
    return sanitizeEntrySummary(fallbackSummary, { allowMarkdown });
  }

  const replaceContext = { ...context, fallbackSummary };

  const summary = replaceTemplateTags(summaryTemplate, (_match, placeholder) =>
    replace(placeholder, replaceContext),
  );

  return sanitized ? sanitizeEntrySummary(summary, { allowMarkdown }) : summary.trim();
};

/**
 * Get the given entry’s summary that can be displayed in the entry list and other places. Format it
 * with the summary template if necessary, or simply use the `title` or similar field in the entry.
 *
 * The result is memoized, because formatting always ends with a Markdown parse and an HTML
 * sanitization pass, and the entry list, the search results and the `_summary` sort all call this
 * once per entry — the list cells on every re-render.
 * @param {InternalCollection} collection Entry’s collection.
 * @param {Entry} entry Entry.
 * @param {object} [options] Options.
 * @param {InternalLocaleCode} [options.locale] Target locale. The default locale is used if
 * omitted.
 * @param {boolean} [options.useTemplate] Whether to use the collection’s `summary` template if
 * available. In a nested collection, the template of the folder listing the entry comes first.
 * @param {boolean} [options.allowMarkdown] Whether to allow Markdown and return HTML string.
 * @param {boolean} [options.sanitized] Whether to remove the Markdown syntax and HTML tags from a
 * formatted template. Default: `true`. Turn it off to compare the result with other values, e.g. a
 * folder named `__drafts__`, rather than to display it as a summary.
 * @param {string} [options.template] Summary template that overrides the collection’s `summary`
 * option. Used for the folder labels in the tree of nested entries, which have their own
 * `nested.summary` option, and the template columns of the entry list’s table view.
 * @param {boolean} [options.useIndexFileLabel] Whether to use the label of the collection’s index
 * file as its summary, instead of formatting it. Default: `true`. A table view column showing a
 * template, such as `{{filename}}`, formats it for the index file too. With `useTemplate`, the
 * index file’s own `summary` template is used instead of the label if defined.
 * @param {boolean} [options.useFolderTemplate] Whether the `summary` of the folder listing the
 * entry comes before the collection’s, in a collection with nested entries. Default: `true`.
 * @param {string} [options.fileName] Name of the collection file the entry belongs to. File
 * collection only. The file’s label is returned, or with `useTemplate`, the file’s own `summary`
 * template is formatted with its fields if defined.
 * @returns {string} Formatted entry summary.
 * @see https://decapcms.org/docs/configuration-options/#summary
 * @see https://sveltiacms.app/docs/collections/entries/listings#summaries
 */
export const getEntrySummary = (collection, entry, options = {}) => {
  const {
    locale,
    useTemplate = false,
    allowMarkdown = false,
    sanitized = true,
    template,
    useIndexFileLabel = true,
    useFolderTemplate = true,
    fileName,
  } = options;

  const optionCache = getOrCreate(
    getOrCreate(summaryCacheMap, entry, () => new WeakMap()),
    collection,
    () => new Map(),
  );

  // The app locale is part of the key because a summary can contain a localized index file label
  // or Relation field label
  const cacheKey = [
    locale ?? '',
    useTemplate ? '1' : '0',
    allowMarkdown ? '1' : '0',
    sanitized ? '1' : '0',
    template ?? '',
    useIndexFileLabel ? '1' : '0',
    useFolderTemplate ? '1' : '0',
    fileName ?? '',
    // `Array.join()` turns an unset locale into an empty string
    appLocale.current,
  ].join('\n');

  const generation = getEntriesGeneration();
  const cached = optionCache.get(cacheKey);

  if (cached && (cached.generation === undefined || cached.generation === generation)) {
    return cached.summary;
  }

  // Resolving a Relation field label may format a summary of the referenced entry, so the flag is
  // saved and restored around this one, passing on whether it has been set
  const outerFlag = relationLabelResolved;

  relationLabelResolved = false;

  const summary = formatEntrySummary(collection, entry, options);
  const dependsOnEntries = relationLabelResolved;

  relationLabelResolved = outerFlag || dependsOnEntries;
  optionCache.set(cacheKey, { summary, generation: dependsOnEntries ? generation : undefined });

  return summary;
};

/**
 * Get the summary of a file in a file collection, formatted with the file’s own `summary` template
 * to be displayed in the file list.
 * @param {InternalCollection} collection File collection.
 * @param {string} fileName Collection file name.
 * @returns {string | undefined} Summary as HTML, which can contain Markdown formatting, or
 * `undefined` if the file has no `summary` template or doesn’t exist in the repository yet, so the
 * file label is displayed instead.
 */
export const getCollectionFileSummary = (collection, fileName) => {
  if (!getCollectionFile(collection, fileName)?.summary) {
    return undefined;
  }

  const entry = getCollectionFileEntry(collection.name, fileName);

  return entry
    ? getEntrySummary(collection, entry, { fileName, useTemplate: true, allowMarkdown: true })
    : undefined;
};
