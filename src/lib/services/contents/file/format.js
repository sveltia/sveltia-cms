import { Document, isMap, visit } from 'yaml';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import {
  BUILTIN_FILE_FORMATS,
  FRONTMATTER_DELIMITER_MAP,
  FRONTMATTER_FORMATS,
  getFormatSyntax,
  TOML_FORMATS,
  YAML_1_1_LINE_BREAK_REGEX,
} from '$lib/services/contents/file/constants';
import {
  getSavedIntegerSource,
  hasUnsafeIntegerSources,
  restoreBigInts,
  withIntegerSources,
} from '$lib/services/contents/file/integers';
import { prependLeadingComment } from '$lib/services/contents/file/leading-comments';
import { loadTomlLibraryFor, tomlLibrary } from '$lib/services/contents/file/toml';
import { restoreTomlValueSources } from '$lib/services/contents/file/toml-sources';
import {
  getJSONSourceText,
  restoreValueSources,
  SourcedValue,
  sourcedValueYAMLTag,
} from '$lib/services/contents/file/value-sources';

/**
 * @import { Scalar, ScalarTag, Tags, ToStringOptions } from 'yaml';
 * @import { FormatSyntax } from '$lib/services/contents/file/constants';
 * @import { FileConfig, FileState, InternalLocaleCode } from '$lib/types/private';
 * @import {
 * FieldKeyPath,
 * FileFormatterContext,
 * JsonFormatOptions,
 * RawEntryContent,
 * YamlFormatOptions,
 * } from '$lib/types/public';
 */

/**
 * Get `JSON.rawJSON()`, which TypeScript doesn’t know yet.
 * @returns {((text: string) => any) | undefined} Function, or `undefined` in a browser without it.
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/rawJSON
 */
const getRawJSON = () => /** @type {{ rawJSON?: (text: string) => any }} */ (JSON).rawJSON;

/**
 * Create a `JSON.stringify()` replacer that writes a {@link SourcedValue} as its source text, and
 * an integer read from a file, which a `number` can’t represent exactly, as it was read. The
 * replacer is given what `toJSON()` returns, so a {@link SourcedValue} is looked up in the holder.
 * @param {(text: string) => any} rawJSON `JSON.rawJSON()`.
 * @returns {(this: any, key: string, value: any) => any} Replacer.
 */
const createReplacer = (rawJSON) =>
  // eslint-disable-next-line func-names
  function (key, value) {
    const original = this[key];

    const source =
      original instanceof SourcedValue ? getJSONSourceText(original) : getSavedIntegerSource(value);

    return source === undefined ? value : rawJSON(source);
  };

/**
 * Format the given object as a JSON document using the built-in method.
 * @param {Record<string, any>} obj Object to be formatted.
 * @param {JsonFormatOptions} [options] Options.
 * @returns {string} Formatted document.
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify
 */
export const formatJSON = (obj, options = cmsConfig.current?.output?.json ?? {}) => {
  const {
    indent_style: indentStyle = 'space',
    indent_size: indentSize = indentStyle === 'tab' ? 1 : 2,
  } = options;

  const rawJSON = getRawJSON();

  return JSON.stringify(
    obj,
    // Write a value that hasn’t changed since it was read, e.g. a float that is a whole number, as
    // it was read, and so an integer that a `number` can’t represent exactly. A browser without
    // `JSON.rawJSON()` writes the number
    rawJSON ? createReplacer(rawJSON) : undefined,
    indentStyle === 'tab' ? '\t'.repeat(indentSize) : indentSize,
  ).trim();
};

/**
 * Format the given object as a TOML document using a library.
 * @param {Record<string, any>} obj Object to be formatted.
 * @returns {string} Formatted document.
 * @see https://github.com/squirrelchat/smol-toml
 */
export const formatTOML = (obj) =>
  // Write an integer that a `number` can’t represent exactly as it was read
  tomlLibrary
    .get()
    .stringify(hasUnsafeIntegerSources() ? restoreBigInts(obj) : obj)
    .trim();

/**
 * Add the given comments to the keys of a YAML map and the maps nested in it, like Netlify/Decap
 * CMS does with the `comment` field option. Items of a sequence are left alone, as the comment
 * belongs to the field rather than to each item.
 * @param {any} node YAML node.
 * @param {Record<FieldKeyPath, string>} comments Comments keyed by field key path.
 * @param {string} [prefix] Key path of the node.
 * @see https://decapcms.org/docs/configuration-options/#fields
 */
const addYAMLComments = (node, comments, prefix = '') => {
  if (!isMap(node)) {
    return;
  }

  node.items.forEach(({ key: _key, value }) => {
    // A key created from an object is always a scalar
    const key = /** @type {Scalar} */ (_key);
    const keyPath = `${prefix}${key.value}`;
    // A key named after an `Object.prototype` member, e.g. `toString`, mustn’t pick up that member
    const comment = Object.hasOwn(comments, keyPath) ? comments[keyPath] : undefined;

    if (comment) {
      // A line break can be given as a real one or, like Netlify/Decap CMS, as an escaped `\n`. The
      // others are line breaks in YAML 1.1, where the rest of the line would be read as data
      key.commentBefore = comment
        .split(/\\n|[\n\u0085\u2028\u2029]/)
        .map((line) => ` ${line}`)
        .join('\n');
    }

    addYAMLComments(value, comments, `${keyPath}.`);
  });
};

/**
 * Regular expression matching a string that a YAML 1.1 parser, like Psych used by Jekyll or go-yaml
 * v2 used by older Hugo releases, reads as a boolean, e.g. `yes`, `No` or `off`, the “Norway
 * problem”.
 * @see https://yaml.org/type/bool.html
 */
const YAML_1_1_BOOL_REGEX =
  /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;

/**
 * Regular expression matching a string that a YAML 1.1 parser reads as a number: an integer or a
 * float with underscores, a binary or octal integer, or a sexagesimal number like `1:20` (80),
 * as well as an integer or a float with commas, which Psych also accepts. A date isn’t included, as
 * it’s meant to be read as one.
 * @see https://yaml.org/type/int.html
 * @see https://yaml.org/type/float.html
 * @see https://github.com/ruby/psych/blob/master/lib/psych/scalar_scanner.rb
 */
const YAML_1_1_NUMBER_REGEX = new RegExp(
  [
    '^[-+]?(?:',
    [
      // Binary, octal and hexadecimal integers
      '0b[01_,]+',
      '0[0-7_,]+',
      '0x[\\da-fA-F_,]+',
      // Decimal integers and floats
      '(?:\\d[\\d_,]*)?\\.[\\d_,]*(?:[eE][-+]?\\d+)?',
      '\\d[\\d_,]*',
      // Sexagesimal integers and floats
      '\\d[\\d_]*(?::[0-5]?\\d)+(?:\\.[\\d_]*)?',
    ].join('|'),
    ')$',
  ].join(''),
);

/**
 * Escape sequence of each YAML 1.1 line break in a double-quoted string.
 * @type {Record<string, string>}
 */
const YAML_1_1_LINE_BREAK_ESCAPES = { '\u0085': '\\N', '\u2028': '\\L', '\u2029': '\\P' };

/**
 * YAML tag for a string holding a YAML 1.1 line break, which only a double-quoted string can have
 * escaped. The string is written on a single line, as JSON, which is valid YAML: the library would
 * write a long one on multiple lines, and turn a line of a single space into a backslash.
 * @type {ScalarTag}
 */
const lineBreakStringYAMLTag = {
  tag: 'tag:yaml.org,2002:str',
  default: true,
  /**
   * Check whether the given value is such a string.
   * @param {unknown} value Value.
   * @returns {boolean} Result.
   */
  identify: (value) => typeof value === 'string' && YAML_1_1_LINE_BREAK_REGEX.test(value),
  /* v8 ignore start -- required by the type, but the tag is only used for writing */
  /**
   * Read the text of a scalar node.
   * @param {string} str Text.
   * @returns {string} Text.
   */
  resolve: (str) => str,
  /* v8 ignore stop */
  /**
   * Write the string.
   * @param {Scalar} node Scalar node.
   * @returns {string} Double-quoted string.
   */
  stringify: ({ value }) =>
    JSON.stringify(value).replace(
      new RegExp(YAML_1_1_LINE_BREAK_REGEX, 'g'),
      (char) => YAML_1_1_LINE_BREAK_ESCAPES[char],
    ),
};

/**
 * Check whether the given string would be read as something else than a string by a YAML 1.1
 * parser if written as a plain scalar. The `yaml` library follows YAML 1.2, which only quotes a
 * string that a YAML 1.2 parser would misread, like `true` or `1.5`.
 * @param {string} value String.
 * @returns {boolean} Result.
 */
export const isAmbiguousYAMLString = (value) =>
  YAML_1_1_BOOL_REGEX.test(value) || YAML_1_1_NUMBER_REGEX.test(value);

/**
 * Format the given object as a YAML document using a library.
 * @param {Record<string, any>} obj Object to be formatted.
 * @param {YamlFormatOptions} [options] Options.
 * @param {Record<FieldKeyPath, string>} [comments] Comments to add before the keys, keyed by field
 * key path.
 * @returns {string} Formatted document.
 * @see https://eemeli.org/yaml/#tostring-options
 */
export const formatYAML = (obj, options = cmsConfig.current?.output?.yaml ?? {}, comments = {}) => {
  const {
    indent_size: indent = 2,
    indent_sequences: indentSeq = true,
    quote = 'none',
    block_quote: blockQuote = true,
  } = options;

  /** @type {ToStringOptions} */
  const toStringOptions = {
    indent,
    indentSeq,
    blockQuote,
    lineWidth: 0,
    defaultKeyType: 'PLAIN',
    defaultStringType:
      quote === 'double' ? 'QUOTE_DOUBLE' : quote === 'single' ? 'QUOTE_SINGLE' : 'PLAIN',
    singleQuote: quote !== 'double',
  };

  // Write a value that hasn’t changed since it was read, e.g. a float that is a whole number, as it
  // was read
  const doc = new Document(obj, {
    /**
     * Add the custom tags. The first tag identifying a value is used, so the one for strings has to
     * come before the default one.
     * @param {Tags} tags Default tags.
     * @returns {Tags} Tags.
     */
    customTags: (tags) => [lineBreakStringYAMLTag, ...tags, sourcedValueYAMLTag],
  });

  // Quote the strings, including keys, that a YAML 1.1 parser would read as a boolean or a number,
  // which a YAML 1.2 parser doesn’t, so the `yaml` library writes them plain. Don’t use the
  // `version: '1.1'` option instead, as it would also quote dates
  visit(doc, {
    /**
     * Quote a string scalar if needed, and restore an integer that a `number` can’t represent.
     * @param {unknown} _key Key of the node in its parent.
     * @param {Scalar} node Scalar node.
     */
    Scalar: (_key, node) => {
      if (typeof node.value === 'string' && isAmbiguousYAMLString(node.value)) {
        node.type = toStringOptions.singleQuote ? 'QUOTE_SINGLE' : 'QUOTE_DOUBLE';
      }

      // Write an integer that a `number` can’t represent exactly as it was read
      const source = getSavedIntegerSource(node.value);

      if (source !== undefined) {
        node.value = BigInt(source);
      }
    },
  });

  addYAMLComments(doc.contents, comments);

  return doc.toString(toStringOptions).trim();
};

/**
 * Formatter for each syntax, taking the content and the comments to add.
 * @type {Record<FormatSyntax, (content: RawEntryContent,
 * comments?: Record<FieldKeyPath, string>) => string>}
 */
const FORMATTERS = {
  /**
   * Format the given content as YAML, with the comments.
   * @param {RawEntryContent} content Content.
   * @param {Record<FieldKeyPath, string>} [comments] Comments.
   * @returns {string} Formatted document.
   */
  yaml: (content, comments) => formatYAML(content, undefined, comments),
  /**
   * Format the given content as TOML.
   * @param {RawEntryContent} content Content.
   * @returns {string} Formatted document.
   */
  toml: (content) => formatTOML(content),
  /**
   * Format the given content as JSON.
   * @param {RawEntryContent} content Content.
   * @returns {string} Formatted document.
   */
  json: (content) => formatJSON(content),
};

/**
 * Format the given content in the given syntax, with the comments. The comments at the top of the
 * file being overwritten are kept in YAML and TOML; JSON has no comments.
 * @param {object} args Arguments.
 * @param {FormatSyntax} args.syntax Syntax.
 * @param {RawEntryContent} args.content Content.
 * @param {Record<FieldKeyPath, string>} [args.comments] Comments to add before the keys, keyed by
 * field key path. YAML only.
 * @param {string} [args.leadingComment] Comments at the top of the file being overwritten, or of
 * its front matter.
 * @returns {string} Formatted document.
 */
const formatSyntax = ({ syntax, content, comments, leadingComment }) => {
  const str = FORMATTERS[syntax](content, comments);

  return syntax === 'json' ? str : prependLeadingComment(str, leadingComment);
};

/**
 * Check whether the given format is written as front matter followed by a body, including the
 * `frontmatter` format, in which a new file gets YAML front matter.
 * @param {string} format File format.
 * @returns {boolean} Result.
 */
const isFrontMatterFormat = (format) =>
  format === 'frontmatter' || FRONTMATTER_FORMATS.includes(/** @type {any} */ (format));

/**
 * Format front matter for the given entry content.
 * @param {object} args Arguments.
 * @param {RawEntryContent} args.content Entry content.
 * @param {FileConfig} args._file File configuration.
 * @param {Record<FieldKeyPath, string>} [args.comments] Comments to add before the keys, keyed by
 * field key path. YAML only.
 * @param {string} [args.leadingComment] Comments at the top of the front matter being overwritten.
 * YAML and TOML only.
 * @returns {string} Formatted front matter.
 * @throws {Error} When the format is not a front matter format, or the content could not be
 * formatted.
 */
export const formatFrontMatter = ({ content, _file, comments, leadingComment }) => {
  const {
    format,
    fmDelimiters,
    bodyField: { key: bodyKey = 'body', inline: bodyInline = false } = {},
  } = _file;

  const [sd, ed] = fmDelimiters ?? FRONTMATTER_DELIMITER_MAP['yaml-frontmatter'];
  let body = '';

  if (!bodyInline && Object.hasOwn(content, bodyKey)) {
    const value = content[bodyKey];

    // Only text can go below the front matter. Any other value, e.g. an object in a file not
    // written by the CMS, stays in the front matter rather than being thrown away; a missing value
    // is just an empty body
    if (typeof value === 'string' || value === null || value === undefined) {
      body = value ?? '';
      delete content[bodyKey];
    }
  }

  // Support Markdown without a front matter block, particularly for VitePress. A body starting with
  // a delimiter line would be read back as front matter, though, so it gets an empty block above
  // it. Any default delimiter counts, as the `frontmatter` format is detected from the first line.
  // The parser skips any whitespace before the block, so the first line is the first one after
  // that, e.g. a thematic break below a blank line, but the body is written as is. The blank line
  // inside the block keeps the parser from taking the body’s delimiter as the end
  if (!Object.keys(content).length) {
    // A block holding nothing but comments is kept as is
    if (leadingComment) {
      return `${sd}\n${leadingComment}\n${ed}\n${body ? `\n${body}\n` : ''}`;
    }

    const firstLine = body.trimStart().split('\n', 1)[0].trimEnd();
    const delimiters = [sd, ...Object.values(FRONTMATTER_DELIMITER_MAP).map(([d]) => d)];

    return delimiters.includes(firstLine) ? `${sd}\n\n${ed}\n\n${body}\n` : `${body}\n`;
  }

  const syntax = isFrontMatterFormat(format) ? getFormatSyntax(format) : undefined;

  if (!syntax) {
    throw new Error(`Unsupported front matter format: ${format}`);
  }

  let head = formatSyntax({ syntax, content, comments, leadingComment });

  // Like Netlify/Decap CMS, strip the outer braces of the object when they double as the
  // delimiters, so the front matter block is the object itself rather than one wrapped in another
  // pair of braces
  if (syntax === 'json' && sd === '{' && ed === '}') {
    head = head.slice(1, -1).replace(/^\n/, '').replace(/\n$/, '');
  }

  return `${sd}\n${head}\n${ed}\n${!bodyInline && body ? `\n${body}\n` : ''}`;
};

/**
 * Format raw entry content with the built-in formatter for its format.
 * @param {object} entry File entry.
 * @param {RawEntryContent | Record<InternalLocaleCode, RawEntryContent>} entry.content Content
 * object. Note that this method may modify the `content` (the `body` property will be removed if
 * exists) so it shouldn’t be a reference to an existing object.
 * @param {FileConfig} entry._file Entry file configuration.
 * @param {Record<FieldKeyPath, string>} [entry.comments] Comments to add before the keys, keyed by
 * field key path, from the `comment` field option. YAML only, like Netlify/Decap CMS.
 * @param {FileState} [entry.state] What is remembered about the file being overwritten: the source
 * text of the values, to write the ones that haven’t changed as they were, and the comments at the
 * top, to keep in YAML and TOML.
 * @returns {string} Formatted string.
 * @throws {Error} When the content could not be formatted.
 */
const formatWithBuiltInFormatter = ({ content, _file, comments, state = {} }) => {
  const { valueSources, integerSources, leadingComment } = state;
  const { format } = _file;

  if (format === 'raw') {
    return typeof content.body === 'string' ? `${content.body}\n` : '';
  }

  // Write the values that haven’t changed as they were, e.g. a float that is a whole number rather
  // than as an integer, or a TOML date rather than as a string
  if (valueSources) {
    content = TOML_FORMATS.includes(format)
      ? restoreTomlValueSources(content, valueSources)
      : restoreValueSources(content, valueSources);
  }

  try {
    // An integer a `number` can’t represent exactly is written as the file has it
    return withIntegerSources(integerSources, () => {
      if (isFrontMatterFormat(format)) {
        return formatFrontMatter({ content, _file, comments, leadingComment });
      }

      // A built-in format other than `raw` has a syntax
      const syntax = /** @type {FormatSyntax} */ (getFormatSyntax(format));

      return `${formatSyntax({ syntax, content, comments, leadingComment })}\n`;
    });
  } catch (/** @type {any} */ ex) {
    throw new Error(`The entry could not be formatted due to ${ex.name}: ${ex.message}`, {
      cause: ex,
    });
  }
};

/**
 * Format raw entry content, with the custom formatter registered for its format if any, or with the
 * built-in one. A custom formatter can call the built-in one with the `serialize` function it’s
 * given, e.g. to run the output through a code formatter.
 * @param {object} entry File entry.
 * @param {RawEntryContent | Record<InternalLocaleCode, RawEntryContent>} entry.content Content
 * object. Note that this method may modify the `content` (the `body` property will be removed if
 * exists) so it shouldn’t be a reference to an existing object.
 * @param {FileConfig} entry._file Entry file configuration.
 * @param {Record<FieldKeyPath, string>} [entry.comments] Comments to add before the keys, keyed by
 * field key path, from the `comment` field option. YAML only, like Netlify/Decap CMS.
 * @param {FileState} [entry.state] What is remembered about the file being overwritten: the source
 * text of the values, to write the ones that haven’t changed as they were, and the comments at the
 * top, to keep in YAML and TOML.
 * @returns {Promise<string>} Formatted string.
 * @throws {Error} When the format has no formatter, neither a custom one nor a built-in one, or the
 * content could not be formatted. Writing an empty file instead would wipe the entry’s content.
 */
export const formatEntryFile = async ({ content, _file, comments, state }) => {
  await loadTomlLibraryFor(_file.format);

  // An existing file of a collection in the `frontmatter` format is saved in the front matter
  // format it was read in, but the custom formatter is registered under the configured format. Fall
  // back to one registered for the detected format, which is what was used before
  const { format, configuredFormat = format } = _file;
  const configuredFormatter = customFileFormatRegistry.get(configuredFormat)?.formatter;
  const customFormat = configuredFormatter ? configuredFormat : format;

  const customFormatter =
    configuredFormatter ?? customFileFormatRegistry.get(customFormat)?.formatter;

  const hasBuiltInFormatter = BUILTIN_FILE_FORMATS.includes(format);

  if (!customFormatter) {
    if (!hasBuiltInFormatter) {
      throw new Error(
        customFileFormatRegistry.has(format)
          ? `Entries in the custom “${format}” format can’t be saved, as no \`toFile\` method ` +
              'was registered for it with `CMS.registerCustomFormat()`'
          : `Entries in the unknown “${format}” format can’t be saved`,
      );
    }

    return formatWithBuiltInFormatter({ content, _file, comments, state });
  }

  /** @type {FileFormatterContext} */
  const context = {
    /**
     * Format the given content with the built-in formatter.
     * @param {any} data Entry content.
     * @returns {Promise<string>} Formatted string.
     * @throws {Error} When the format has no built-in formatter, or the content could not be
     * formatted.
     */
    serialize: async (data) => {
      // Formatting an empty object instead would wipe the entry’s content
      if (typeof data !== 'object' || data === null) {
        throw new TypeError('The `serialize` function must be given the entry content');
      }

      if (!hasBuiltInFormatter) {
        throw new Error(
          `Entries in the custom “${format}” format can’t be serialized, as there’s no built-in ` +
            'formatter for it',
        );
      }

      return formatWithBuiltInFormatter({
        // Copy the content, as the built-in formatter takes the body out of it
        content: Array.isArray(data) ? [...data] : { ...data },
        _file,
        comments,
        state,
      });
    },
  };

  const output = await customFormatter(content, context);

  if (typeof output !== 'string') {
    throw new TypeError(
      `The \`toFile\` method registered for the custom “${customFormat}” format must return ` +
        'a string',
    );
  }

  return `${output.trim()}\n`;
};
