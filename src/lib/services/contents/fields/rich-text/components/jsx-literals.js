/**
 * Reading and writing the JavaScript literals used as the attribute values of a JSX element, like
 * `{5}` or `{['a', 'b']}`. Any other expression is code, which the CMS never runs.
 */

/**
 * Regular expression to match the next piece of a literal, after any whitespace. A template literal
 * over lines isn’t matched, because MDX removes some of the indentation.
 */
const TOKEN_REGEX =
  /\s*(?:([[\]{}:,])|(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?![\w$.]))|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$\n]|\\.)*`)|([A-Za-z_$][\w$]*))/iy;

/**
 * Characters written with an escape other than the character itself.
 * @type {Record<string, string>}
 */
const ESCAPED_CHARS = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
/**
 * Values written as a word.
 * @type {Record<string, any>}
 */
const KEYWORDS = { true: true, false: false, null: null };

/**
 * Read a string literal, including a template literal without any expression.
 * @param {string} source Source with the quotes.
 * @returns {string | undefined} String, or `undefined` if it has an escape that isn’t supported.
 */
const readString = (source) => {
  const content = source.slice(1, -1);

  // Leave code points, e.g. `é`, octal escapes and line continuations alone
  if (/(?<!\\)(?:\\\\)*\\(?:[ux1-9\n\r]|0\d)/.test(content)) {
    return undefined;
  }

  return content.replace(/\\(.)/g, (_match, char) => ESCAPED_CHARS[char] ?? char);
};

/**
 * Parse a JavaScript literal: a string, a number, a boolean, `null`, or an array or object of
 * these.
 * @param {string} source Source, e.g. `['a', 'b']`.
 * @returns {{ value: any } | undefined} Value, or `undefined` if the source is anything else.
 */
export const parseLiteral = (source) => {
  let index = 0;

  /**
   * Read the next piece.
   * @returns {RegExpExecArray | null} Match of {@link TOKEN_REGEX}.
   */
  const next = () => {
    TOKEN_REGEX.lastIndex = index;

    const token = TOKEN_REGEX.exec(source);

    index = token ? TOKEN_REGEX.lastIndex : index;

    return token;
  };

  /**
   * Read the items up to the given closing bracket, with an optional comma after the last one.
   * @param {string} bracket Closing bracket.
   * @param {(token: RegExpExecArray) => boolean} readItem Function to read an item, given its first
   * piece. It returns `false` if the item can’t be read.
   * @returns {boolean} Whether all the items have been read.
   */
  const readItems = (bracket, readItem) => {
    let token = next();

    while (token && token[1] !== bracket) {
      if (!readItem(token)) {
        return false;
      }

      token = next();

      if (token?.[1] === ',') {
        token = next();
      } else if (token?.[1] !== bracket) {
        return false;
      }
    }

    return !!token;
  };

  /**
   * Read a value.
   * @param {RegExpExecArray | null} token First piece of the value.
   * @returns {{ value: any } | undefined} Value.
   */
  const readValue = (token) => {
    const [, bracket, number, string, word] = token ?? [];

    if (number !== undefined) {
      return { value: Number(number) };
    }

    if (string !== undefined) {
      const value = readString(string);

      return value === undefined ? undefined : { value };
    }

    if (word !== undefined) {
      return Object.hasOwn(KEYWORDS, word) ? { value: KEYWORDS[word] } : undefined;
    }

    if (bracket === '[') {
      /** @type {any[]} */
      const value = [];

      const complete = readItems(']', (itemToken) => {
        const item = readValue(itemToken);

        value.push(item?.value);

        return !!item;
      });

      return complete ? { value } : undefined;
    }

    if (bracket === '{') {
      /** @type {Map<string, any>} */
      const entries = new Map();

      const complete = readItems('}', ([, , , keyString, keyWord]) => {
        const key = keyString === undefined ? keyWord : readString(keyString);

        // A key given twice would be lost, and so would `__proto__`, which sets the prototype
        if (!key || key === '__proto__' || entries.has(key) || next()?.[1] !== ':') {
          return false;
        }

        const item = readValue(next());

        entries.set(key, item?.value);

        return !!item;
      });

      return complete ? { value: Object.fromEntries(entries) } : undefined;
    }

    return undefined;
  };

  const result = readValue(next());

  return result && !source.slice(index).trim() ? result : undefined;
};

/**
 * Write a value as a JavaScript literal on a single line.
 * @param {any} value String, number, boolean or `null`, or an array or object of these.
 * @returns {string} Source, e.g. `["a", "b"]`.
 */
export const stringifyLiteral = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stringifyLiteral(item ?? null)).join(', ')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(
        ([key, item]) =>
          `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${stringifyLiteral(item)}`,
      );

    return entries.length ? `{ ${entries.join(', ')} }` : '{}';
  }

  return JSON.stringify(value);
};
