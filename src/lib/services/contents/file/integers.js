import { isObject } from '@sveltia/utils/object';

import {
  JSON_INTEGER_REGEX,
  rememberUniqueSource,
} from '$lib/services/contents/file/value-sources';
import { isPlainObject, mapValuesDeep } from '$lib/services/utils/object';

/**
 * Source text of the integers that a `number` can’t represent exactly, keyed by the number they’re
 * read as, e.g. `12345678901234567890` for `12345678901234567000`. The value is `null` if different
 * integers are read as the same number, so neither can be told from the other. This map covers
 * everything read, whether or not it’s on the configured branch, so a difference between two
 * versions of a file can be told. What a save writes is looked up in {@link savedIntegerSources}
 * instead, or in the map of the file being saved.
 *
 * Such an integer is read as the closest number rather than as a `BigInt`, which the entry draft,
 * its backup and the Number field can’t handle: they copy values with `JSON.stringify()`, which
 * throws on a `BigInt`. The formatters write the source text back instead of the number, so the
 * integer is saved exactly as long as it hasn’t been edited, which would give it another value.
 * @type {Map<number, string | null>}
 */
const unsafeIntegerSources = new Map();
/**
 * Like {@link unsafeIntegerSources}, but only covering what is read from the files on the branch
 * being worked on, so reading anything else, e.g. the files of a pull request, doesn’t change what
 * a save writes.
 * @type {Map<number, string | null>}
 */
const savedIntegerSources = new Map();
/**
 * Where to collect the integers read by the parser running now. See
 * {@link collectIntegerSources}.
 * @type {{ sources: Map<number, string | null>, detached: boolean } | undefined}
 */
let readContext;
/**
 * Source text of the integers of the file being written now. See {@link withIntegerSources}.
 * @type {Map<number, string | null> | undefined}
 */
let writeSources;
/**
 * Regular expression testing whether a document may hold an integer that a `number` can’t represent
 * exactly. Any such integer has more than 15 digits, as `2 ** 53` is `9007199254740992`. Testing
 * first saves parsing the document in a slower way, which is hardly ever needed.
 */
const LONG_DIGIT_RUN_REGEX = /\d{16}/;

/**
 * Check whether the given document may hold an integer that a `number` can’t represent exactly.
 * @param {string} str Document.
 * @returns {boolean} Result.
 */
export const mayHaveUnsafeInteger = (str) => LONG_DIGIT_RUN_REGEX.test(str);

/**
 * Remember the source text of an integer read as a number that is not a safe integer. The source
 * text of an integer that the number represents exactly is remembered as well, so another integer
 * read as the same number can’t be taken for it.
 * @param {number} number Number the integer is read as.
 * @param {string} source Source text of the integer.
 */
const rememberSource = (number, source) => {
  rememberUniqueSource(unsafeIntegerSources, number, source);

  if (!readContext?.detached) {
    rememberUniqueSource(savedIntegerSources, number, source);
  }

  if (readContext) {
    rememberUniqueSource(readContext.sources, number, source);
  }
};

/**
 * Run a parser, collecting the integers it reads that a `number` can’t represent exactly.
 * @template T
 * @param {object} args Arguments.
 * @param {Map<number, string | null>} args.sources Map to add the source text of the integers to.
 * @param {boolean} args.detached Whether what is read isn’t on the branch being worked on, so a
 * save of any other file doesn’t write the integers.
 * @param {() => T} parse Parser, which has to be synchronous.
 * @returns {T} Result of the parser.
 */
export const collectIntegerSources = (args, parse) => {
  readContext = args;

  try {
    return parse();
  } finally {
    readContext = undefined;
  }
};

/**
 * Run a formatter, writing the integers of the file being written as they were read from it.
 * @template T
 * @param {Map<number, string | null> | undefined} sources Source text of those integers.
 * @param {() => T} format Formatter, which has to be synchronous.
 * @returns {T} Result of the formatter.
 */
export const withIntegerSources = (sources, format) => {
  writeSources = sources;

  try {
    return format();
  } finally {
    writeSources = undefined;
  }
};

/**
 * Let a save write the integers of content that has become, or is being brought back to, the
 * content of the branch being worked on. What is known about a number already is kept.
 * @param {Map<number, string | null>} sources Source text of the integers.
 */
export const adoptIntegerSources = (sources) => {
  sources.forEach((source, number) => {
    if (!savedIntegerSources.has(number)) {
      savedIntegerSources.set(number, source);
    }
  });
};

/**
 * Convert an integer to a `number`, remembering its source text if the number is not a safe
 * integer, as it may not represent the integer exactly.
 * @param {bigint} value Integer.
 * @returns {number} Number.
 */
export const toNumber = (value) => {
  const number = Number(value);

  if (!Number.isSafeInteger(number)) {
    rememberSource(number, String(value));
  }

  return number;
};

/**
 * Replace every `BigInt` in the given parsed document with a `number` using {@link toNumber}, and
 * remember the source text of any number that is an integer but not a safe one.
 * @param {any} value Parsed document or a value in it. Arrays and plain objects are updated in
 * place.
 * @returns {any} Value without a `BigInt`.
 */
export const replaceBigInts = (value) => {
  if (typeof value === 'bigint') {
    return toNumber(value);
  }

  // A parser may read an integer that the number represents exactly as a number
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    rememberSource(value, String(BigInt(value)));

    return value;
  }

  if (Array.isArray(value) || isObject(value)) {
    Object.entries(value).forEach(([key, val]) => {
      /** @type {Record<string, any>} */ (value)[key] = replaceBigInts(val);
    });
  }

  return value;
};

/**
 * A `JSON.parse()` reviver that reads an integer a `number` can’t represent exactly from its source
 * text with {@link toNumber}. A browser that doesn’t give the reviver the source text reads the
 * number as usual.
 * @param {string} _key Property name.
 * @param {any} value Parsed value.
 * @param {{ source?: string }} [context] Context, which holds the source text of a primitive value.
 * @returns {any} Value.
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse#the_reviver_parameter
 */
export const reviveUnsafeInteger = (_key, value, context) => {
  const source = context?.source;

  return typeof value === 'number' &&
    !Number.isSafeInteger(value) &&
    typeof source === 'string' &&
    JSON_INTEGER_REGEX.test(source)
    ? toNumber(BigInt(source))
    : value;
};

/**
 * Get the source text of the integer read as the given value, if a `number` can’t represent the
 * integer exactly.
 * @param {any} value Value.
 * @returns {string | undefined} Source text, or `undefined` if the value is not such a number or
 * its source text is not known for sure.
 */
export const getUnsafeIntegerSource = (value) =>
  typeof value === 'number' && !Number.isSafeInteger(value)
    ? (unsafeIntegerSources.get(value) ?? undefined)
    : undefined;

/**
 * Get the source text a save writes the integer read as the given value with: that in the file
 * being written, or else that in the other files on the branch being worked on.
 * @param {any} value Value.
 * @returns {string | undefined} Source text, or `undefined` if the value is not such a number or
 * its source text is not known for sure.
 */
export const getSavedIntegerSource = (value) => {
  if (typeof value !== 'number' || Number.isSafeInteger(value)) {
    return undefined;
  }

  const sources = writeSources?.has(value) ? writeSources : savedIntegerSources;

  return sources.get(value) ?? undefined;
};

/**
 * Check whether any integer that a `number` can’t represent exactly has been read, so a formatter
 * can skip looking for one.
 * @returns {boolean} Result.
 */
export const hasUnsafeIntegerSources = () => savedIntegerSources.size > 0 || !!writeSources?.size;

/**
 * Copy the given value, replacing every number read from an integer that a `number` can’t represent
 * exactly with a `BigInt` of the integer, for a formatter that writes a `BigInt` as an integer.
 * @param {any} value Value to be formatted.
 * @returns {any} Copy of arrays and plain objects; any other value as is.
 */
export const restoreBigInts = (value) =>
  // Leave class instances, such as a `TomlDate`, as they are
  mapValuesDeep(
    value,
    (item) => {
      const source = getSavedIntegerSource(item);

      return source !== undefined ? BigInt(source) : undefined;
    },
    isPlainObject,
  );

/**
 * Clear the source text of the integers read so far. Used in tests.
 */
export const _resetUnsafeIntegerSources = () => {
  unsafeIntegerSources.clear();
  savedIntegerSources.clear();
};
