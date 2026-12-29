import { escapeRegExp } from '@sveltia/utils/string';
import { parseDocument, stringify, visit } from 'yaml';

import { SCHEMA_COMMENT_PREFIXES } from '$lib/services/config/constants';
import { parseConfigText } from '$lib/services/config/loader';
import { tomlLibrary } from '$lib/services/contents/file/toml';

/**
 * Regular expression matching the first line of a YAML or TOML configuration file when it points an
 * editor to the JSON schema, e.g. `# yaml-language-server: $schema=…` or `#:schema …`. Such a line
 * anywhere else is an ordinary comment.
 */
const SCHEMA_COMMENT_REGEX = new RegExp(
  `^(?:${Object.values(SCHEMA_COMMENT_PREFIXES).map(escapeRegExp).join('|')})[^\\r\\n]*`,
);

/**
 * Parse a YAML document without resolving it, to look at how it’s written.
 * @param {string} text File content.
 * @returns {import('yaml').Document | undefined} Document, or `undefined` if it can’t be parsed.
 */
const parseYAMLDocument = (text) => {
  // The parser reports a syntax error rather than throwing
  const doc = parseDocument(text, { merge: true });

  return doc.errors.length ? undefined : doc;
};

/**
 * Check whether a YAML configuration file uses aliases, including merge keys like `<<: *defaults`.
 * Such a file can’t be written back as it is: each alias would become a copy of what it points to,
 * so the configuration editor leaves it alone.
 * @param {string} text File content.
 * @returns {boolean} Result.
 */
export const hasYAMLAliases = (text) => {
  const doc = parseYAMLDocument(text);
  let found = false;

  if (doc) {
    visit(doc, {
      /**
       * Stop at the first alias.
       * @returns {symbol} Signal to stop visiting.
       */
      Alias: () => {
        found = true;

        return visit.BREAK;
      },
    });
  }

  return found;
};

/**
 * Check whether a TOML file has comments other than the schema line: a `#` outside of a string,
 * which the TOML library can’t keep. Multi-line strings are rare in a configuration file, so a
 * line is scanned on its own.
 * @param {string} text File content.
 * @returns {boolean} Result.
 */
const hasTOMLComments = (text) =>
  text.split('\n').some((line, lineIndex) => {
    if (lineIndex === 0 && SCHEMA_COMMENT_REGEX.test(line)) {
      return false;
    }

    /** @type {string | undefined} */
    let quote = undefined;

    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];

      if (quote) {
        if (char === '\\' && quote === '"') {
          index += 1;
        } else if (char === quote) {
          quote = undefined;
        }
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '#') {
        return true;
      }
    }

    return false;
  });

/**
 * Check whether a YAML file has comments other than the schema line.
 * @param {string} text File content.
 * @returns {boolean} Result.
 */
const hasYAMLComments = (text) => {
  const doc = parseYAMLDocument(text.replace(SCHEMA_COMMENT_REGEX, ''));
  let found = !!doc?.commentBefore?.trim() || !!doc?.comment?.trim();

  if (doc && !found) {
    visit(doc, {
      /**
       * Stop at the first node with a comment.
       * @param {unknown} _key Key of the node in its parent.
       * @param {import('yaml').Node} node Node.
       * @returns {symbol | undefined} Signal to stop visiting, if the node has a comment.
       */
      Node: (_key, node) => {
        if (node.commentBefore?.trim() || node.comment?.trim()) {
          found = true;

          return visit.BREAK;
        }

        return undefined;
      },
      /**
       * Stop at the first key with a comment, which holds a comment written above the key.
       * @param {unknown} _key Key of the pair in its parent.
       * @param {import('yaml').Pair} pair Pair.
       * @returns {symbol | undefined} Signal to stop visiting, if the key has a comment.
       */
      Pair: (_key, { key: pairKey }) => {
        const key = /** @type {any} */ (pairKey);

        if (key?.commentBefore?.trim() || key?.comment?.trim()) {
          found = true;

          return visit.BREAK;
        }

        return undefined;
      },
    });
  }

  return found;
};

/**
 * Check whether a configuration file has comments, which are lost when the configuration editor
 * writes it, as the file is written anew. The line pointing an editor to the JSON schema is kept,
 * so it doesn’t count.
 * @param {string} text File content.
 * @param {string} type MIME type of the file.
 * @returns {boolean} Result.
 */
export const hasComments = (text, type) => {
  if (type === 'application/json') {
    return false;
  }

  if (type === 'application/toml') {
    return hasTOMLComments(text);
  }

  return hasYAMLComments(text);
};

/**
 * Get the indentation of a JSON file.
 * @param {string} text File content.
 * @returns {string | number} Indentation: a tab, or a number of spaces.
 */
const getJSONIndent = (text) => {
  const indent = text.match(/^([ \t]+)["}\]]/m)?.[1];

  if (indent?.startsWith('\t')) {
    return '\t';
  }

  return indent?.length || 2;
};

/**
 * Check whether a YAML file indents the items of a list under a key, as in `key:\n  - item`,
 * rather than writing them flush with the key, as in `key:\n- item`.
 * @param {string} text File content.
 * @returns {boolean} Result. `true` if the file has no list under a key.
 */
const isYAMLSeqIndented = (text) => {
  const match = text.match(/^([ \t]*)[^\s#-][^\n]*:[ \t]*\n(?:[ \t]*(?:#[^\n]*)?\n)*([ \t]*)- /m);

  return !match || match[2].length > match[1].length;
};

/**
 * Options written last, as they’re usually the longest by far.
 */
const LAST_OPTIONS = ['singletons', 'collections', 'collection_groups'];

/**
 * Get the top-level option names of the current file, in their order.
 * @param {string} text File content, with Unix line breaks.
 * @param {string} type MIME type of the file.
 * @returns {string[]} Option names, or none if the file can’t be read.
 */
const getOriginalKeys = (text, type) => {
  try {
    // The parser throws on anything but an object
    return Object.keys(parseConfigText(text, type));
  } catch {
    return [];
  }
};

/**
 * Order the top-level options of a configuration to be written: those of the current file in their
 * order, so an option removed and added again, e.g. by emptying its input and typing again, stays
 * where it was, then the new ones, then the {@link LAST_OPTIONS}.
 * @param {Record<string, any>} config Configuration.
 * @param {string[]} originalKeys Top-level option names of the current file.
 * @returns {Record<string, any>} Configuration with its options in that order.
 */
export const orderConfigOptions = (config, originalKeys) => {
  const keys = Object.keys(config);

  const order = [
    ...originalKeys.filter((key) => keys.includes(key)),
    ...keys.filter((key) => !originalKeys.includes(key)),
  ].filter((key) => !LAST_OPTIONS.includes(key));

  return Object.fromEntries(
    [...order, ...LAST_OPTIONS.filter((key) => keys.includes(key))].map((key) => [
      key,
      config[key],
    ]),
  );
};

/**
 * Write a configuration anew in the format of its file, the way the file is written where it can
 * tell: the indentation of a JSON file, the indentation of the lists in a YAML file, the line
 * pointing an editor to the JSON schema at the top of a YAML or TOML file, the line breaks, and the
 * newline at the end. The top-level options keep their order, the collections last, see
 * {@link orderConfigOptions}. Comments are lost, see {@link hasComments}. A TOML file needs the
 * TOML library loaded first, with `tomlLibrary.load()`.
 * @param {Record<string, any>} rawConfig Configuration.
 * @param {object} args Arguments.
 * @param {string} args.type MIME type of the file.
 * @param {string} args.originalText Current file content.
 * @returns {string} New file content.
 */
export const serializeConfig = (rawConfig, { type, originalText }) => {
  // Looked at with Unix line breaks, and written with the file’s own
  const text = originalText.replaceAll('\r\n', '\n');
  const config = orderConfigOptions(rawConfig, getOriginalKeys(text, type));
  const newline = originalText.includes('\r\n') ? '\r\n' : '\n';
  const finalNewline = text === '' || text.endsWith('\n') ? '\n' : '';
  /** @type {string} */
  let output;

  if (type === 'application/json') {
    output = `${JSON.stringify(config, null, getJSONIndent(text))}${finalNewline}`;
  } else {
    const schemaComment = text.match(SCHEMA_COMMENT_REGEX)?.[0];

    const body =
      type === 'application/toml'
        ? tomlLibrary.get().stringify(config)
        : stringify(config, { lineWidth: 0, indentSeq: isYAMLSeqIndented(text) });

    output = `${schemaComment ? `${schemaComment}\n` : ''}${body.trimEnd()}${finalNewline}`;
  }

  return newline === '\n' ? output : output.replaceAll('\n', newline);
};
