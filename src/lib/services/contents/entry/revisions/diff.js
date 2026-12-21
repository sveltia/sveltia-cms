import { getBlobRegex } from '@sveltia/utils/file';
import { diffArrays } from 'diff';

import { INTERNAL_PROP_REGEX } from '$lib/services/contents/draft';
import { getField, getTypedKeyPath } from '$lib/services/contents/entry/fields';
import { getTopLevelKey } from '$lib/services/contents/entry/key-paths';
import { getFieldLabel } from '$lib/services/contents/i18n/options';

/**
 * @import {
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * TypedFieldKeyPath,
 * } from '$lib/types/private';
 * @import { Field, MediaField } from '$lib/types/public';
 */

/**
 * A part of a line in a diff.
 * @typedef {object} DiffSegment
 * @property {string} text Text.
 * @property {boolean} [changed] Whether the text was removed (on the left) or added (on the right).
 */

/**
 * A line on one side of a split diff.
 * @typedef {object} DiffLine
 * @property {'unchanged' | 'removed' | 'added' | 'empty'} type Line type. An `empty` line pads a
 * side that has fewer lines than the other at the same place.
 * @property {DiffSegment[]} segments Parts of the line.
 */

/**
 * A row of a split diff, holding a line of each side.
 * @typedef {object} DiffRow
 * @property {DiffLine} left Line of the older side.
 * @property {DiffLine} right Line of the newer side.
 */

/**
 * The difference of a value between two revisions.
 * @typedef {object} ValueDiff
 * @property {string} keyPath Key path of the value.
 * @property {string[]} labels Labels of the field and the fields it’s in, e.g. `['Authors', '2',
 * 'Name']`, or the property names if no field describes the value now.
 * @property {boolean} known Whether a field describes the value now.
 * @property {boolean} changed Whether the value is different.
 * @property {DiffRow[]} rows Rows of the split diff.
 * @property {MediaDiff} [media] The file each side refers to, if the value is that of a File or
 * Image field, so they can be shown.
 */

/**
 * The files a File or Image field refers to in two revisions.
 * @typedef {object} MediaDiff
 * @property {MediaField} field Field configuration.
 * @property {TypedFieldKeyPath} typedKeyPath Typed key path, for a field-level media folder.
 * @property {string} [from] Value of the older side, if it’s a non-empty string.
 * @property {string} [to] Value of the newer side, if it’s a non-empty string.
 */

/**
 * Field types whose value is a file.
 */
const MEDIA_FIELD_TYPES = ['image', 'file'];
/**
 * Field types whose value is shown line by line, as it typically has many lines.
 */
const MULTILINE_FIELD_TYPES = ['markdown', 'richtext', 'text', 'code'];

/**
 * Convert a value to the text shown in a diff.
 * @param {any} value Value.
 * @returns {string} Text. An empty list or object placeholder, as well as `null`, gives an empty
 * string.
 */
export const toDiffText = (value) => {
  if (value === undefined || value === null) {
    return '';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }

  if (typeof value === 'object') {
    return Object.keys(value).length ? JSON.stringify(value) : '';
  }

  return String(value);
};

/**
 * Get a word segmenter for the given locale, which tells the words apart in a language written
 * without spaces, such as Japanese, for a word diff.
 * @param {string} [locale] Content locale.
 * @returns {Intl.Segmenter | undefined} Segmenter, or `undefined` if the locale isn’t valid.
 */
const getSegmenter = (locale) => {
  try {
    return new Intl.Segmenter(locale && locale !== '_default' ? locale : undefined, {
      granularity: 'word',
    });
  } catch {
    return undefined;
  }
};

/**
 * Regular expression matching a token of a text: a run of whitespace, a word or any other
 * character.
 */
const TOKEN_REGEX = /\s+|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu;
/**
 * Maximum number of differing tokens to look for in a text. Comparing two long paragraphs with
 * little in common takes very long, and highlighting what they share says nothing.
 */
const MAX_TOKEN_EDITS = 1000;

/**
 * Split a text into tokens, which make up the text when joined.
 * @param {string} text Text.
 * @param {Intl.Segmenter} [segmenter] Word segmenter.
 * @returns {string[]} Tokens.
 */
const tokenize = (text, segmenter) =>
  segmenter
    ? [...segmenter.segment(text)].map(({ segment }) => segment)
    : (text.match(TOKEN_REGEX) ?? []);

/**
 * Diff two strings word by word. Whitespace counts, so a change in the indentation of a Markdown
 * list item is found, unlike with the `diffWords` function of the library, which ignores it.
 * @param {string} from Older text.
 * @param {string} to Newer text.
 * @param {Intl.Segmenter} [segmenter] Word segmenter.
 * @returns {{ left: DiffSegment[], right: DiffSegment[] }} Segments of each side.
 */
export const diffInline = (from, to, segmenter) => {
  const fromTokens = tokenize(from, segmenter);
  const toTokens = tokenize(to, segmenter);

  const changes = diffArrays(fromTokens, toTokens, { maxEditLength: MAX_TOKEN_EDITS }) ?? [
    { value: fromTokens, removed: true, added: false },
    { value: toTokens, removed: false, added: true },
  ];

  /** @type {DiffSegment[]} */
  const left = [];
  /** @type {DiffSegment[]} */
  const right = [];

  /**
   * Add a part of the text to a side, joined with the last one if both or neither have changed.
   * @param {DiffSegment[]} side Side.
   * @param {string} text Text.
   * @param {boolean} changed Whether the text has changed.
   */
  const addSegment = (side, text, changed) => {
    const last = side.at(-1);

    if (last && !!last.changed === changed) {
      last.text += text;
    } else {
      side.push(changed ? { text, changed } : { text });
    }
  };

  changes.forEach(({ value, added, removed }, index) => {
    const text = value.join('');
    const isEdge = index === 0 || index === changes.length - 1;
    // The spaces between words that have all changed are highlighted along with them
    const changed = added || removed || (!isEdge && !text.trim());

    if (!added) {
      addSegment(left, text, changed);
    }

    if (!removed) {
      addSegment(right, text, changed);
    }
  });

  return { left, right };
};

/**
 * Lay out a text next to the one that replaces it, with the words that differ marked. An empty text
 * leaves its side blank, as nothing has been removed from it or added to it.
 * @param {string} from Older text.
 * @param {string} to Newer text, different from the older one.
 * @param {Intl.Segmenter} [segmenter] Word segmenter.
 * @returns {DiffRow} Row.
 */
const createChangedRow = (from, to, segmenter) => {
  const { left, right } = diffInline(from, to, segmenter);

  return {
    left: from ? { type: 'removed', segments: left } : { type: 'empty', segments: [] },
    right: to ? { type: 'added', segments: right } : { type: 'empty', segments: [] },
  };
};

/**
 * Diff two strings line by line, then the lines that replace each other word by word, and lay the
 * result out side by side.
 * @param {string} from Older text.
 * @param {string} to Newer text.
 * @param {object} [options] Options.
 * @param {boolean} [options.multiline] Whether to diff line by line. Otherwise the whole text is
 * diffed word by word on a single row.
 * @param {string} [options.locale] Content locale, for the word segmentation.
 * @returns {DiffRow[]} Rows.
 */
export const diffText = (from, to, { multiline = false, locale } = {}) => {
  const segmenter = getSegmenter(locale);

  if (!multiline) {
    return [
      from === to
        ? {
            left: { type: 'unchanged', segments: [{ text: from }] },
            right: { type: 'unchanged', segments: [{ text: to }] },
          }
        : createChangedRow(from, to, segmenter),
    ];
  }

  // A line break written on Windows doesn’t make a difference
  const fromLines = from.replace(/\r\n?/g, '\n').split('\n');
  const toLines = to.replace(/\r\n?/g, '\n').split('\n');
  /** @type {DiffRow[]} */
  const rows = [];
  /** @type {string[]} */
  let removedLines = [];

  /**
   * Lay out the removed lines next to the added lines that replace them.
   * @param {string[]} addedLines Added lines.
   */
  const flush = (addedLines = []) => {
    const count = Math.max(removedLines.length, addedLines.length);

    for (let i = 0; i < count; i += 1) {
      const removed = removedLines[i];
      const added = addedLines[i];

      if (removed !== undefined && added !== undefined) {
        rows.push(createChangedRow(removed, added, segmenter));
      } else if (removed !== undefined) {
        rows.push({
          left: { type: 'removed', segments: [{ text: removed, changed: true }] },
          right: { type: 'empty', segments: [] },
        });
      } else {
        rows.push({
          left: { type: 'empty', segments: [] },
          right: {
            type: 'added',
            segments: [{ text: /** @type {string} */ (added), changed: true }],
          },
        });
      }
    }

    removedLines = [];
  };

  diffArrays(fromLines, toLines).forEach(({ value, added, removed }) => {
    if (removed) {
      flush();
      removedLines = value;
    } else if (added) {
      flush(value);
    } else {
      flush();
      value.forEach((line) => {
        rows.push({
          left: { type: 'unchanged', segments: [{ text: line }] },
          right: { type: 'unchanged', segments: [{ text: line }] },
        });
      });
    }
  });

  flush();

  return rows;
};

/**
 * Compare two versions of an entry locale’s content, value by value, in the order of the fields.
 * The values no field describes now, e.g. those of a field removed since, come last.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.from Older content.
 * @param {FlattenedEntryContent} args.to Newer content.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file.
 * @param {InternalLocaleCode} [args.locale] Content locale.
 * @param {Record<string, string>} [args.fileNames] Names of the files not saved yet, keyed by the
 * blob URL the draft refers to each of them with, to show in place of the URL.
 * @returns {ValueDiff[]} Differences.
 */
export const diffContent = ({
  from,
  to,
  fields,
  collectionName,
  fileName,
  isIndexFile,
  locale,
  fileNames = {},
}) => {
  const fieldNames = fields.map(({ name }) => name);

  /**
   * Get the position of a key path’s top-level field in the field list.
   * @param {string} keyPath Key path.
   * @returns {number} Index, or `Infinity` for a property no field describes, which comes last.
   */
  const getFieldIndex = (keyPath) => {
    const index = fieldNames.indexOf(getTopLevelKey(keyPath));

    return index === -1 ? Infinity : index;
  };

  // The newer content’s own order, which follows the fields, then what only the older one has. The
  // sort is stable, so the key paths of a field keep that order
  const keyPaths = [...new Set([...Object.keys(to), ...Object.keys(from)])]
    .filter((keyPath) => !INTERNAL_PROP_REGEX.test(keyPath))
    // Leave out a list or object placeholder, whose items are listed, if any
    .filter((keyPath) => toDiffText(from[keyPath]) !== '' || toDiffText(to[keyPath]) !== '')
    .sort((a, b) => {
      const indexA = getFieldIndex(a);
      const indexB = getFieldIndex(b);

      return indexA === indexB ? 0 : indexA - indexB;
    });

  return keyPaths.map((keyPath) => {
    const known = fieldNames.includes(getTopLevelKey(keyPath));
    const segments = keyPath.split('.');
    const valueMap = to[keyPath] !== undefined ? to : from;
    /** @type {Field | undefined} */
    let field;

    const labels = segments.map((segment, index) => {
      if (/^\d+$/.test(segment)) {
        return String(Number(segment) + 1);
      }

      field = known
        ? getField({
            collectionName,
            fileName,
            isIndexFile,
            valueMap,
            keyPath: segments.slice(0, index + 1).join('.'),
          })
        : undefined;

      return field ? getFieldLabel({ config: field, locale }) : segment;
    });

    const fromText = toDiffText(from[keyPath]);
    const toText = toDiffText(to[keyPath]);

    /**
     * Show the name of a file not saved yet in place of its blob URL.
     * @param {string} text Text.
     * @returns {string} Text to show.
     */
    const display = (text) =>
      text.replace(getBlobRegex('g'), (blobURL) => fileNames[blobURL] ?? blobURL);

    const fieldArgs = { collectionName, fileName, isIndexFile, valueMap, keyPath };
    // The item of a List field with a single subfield, or of a File/Image field with `multiple`,
    // is described by that field rather than the last named one
    const leafField = known ? (getField(fieldArgs) ?? field) : undefined;
    const widget = leafField?.widget ?? 'string';

    /** @type {ValueDiff} */
    const diff = {
      keyPath,
      labels,
      known,
      changed: fromText !== toText,
      rows: diffText(display(fromText), display(toText), {
        multiline: MULTILINE_FIELD_TYPES.includes(widget) || /\n/.test(fromText + toText),
        locale,
      }),
    };

    if (leafField && MEDIA_FIELD_TYPES.includes(widget)) {
      diff.media = {
        field: /** @type {MediaField} */ (leafField),
        typedKeyPath: getTypedKeyPath(fieldArgs),
        from: fromText.trim() || undefined,
        to: toText.trim() || undefined,
      };
    }

    return diff;
  });
};
