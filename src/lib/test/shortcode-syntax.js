/**
 * A small syntax like the shortcodes of Hugo, to test the editor components written as tags of a
 * syntax other than MDX: `{{< name "positional" key=1 flag >}}` and `{{% name %}}` with the
 * closing `{{< /name >}}`, the same form on both sides.
 */

/**
 * @import { EditorSyntax } from '$lib/types/public';
 */

/**
 * Names of the shortcodes that come with a closing tag.
 */
const PAIRED_NAMES = new Set(['note', 'columns', 'column']);
/**
 * Regular expression to match the next argument of a shortcode, capturing the name, if any, and the
 * value, which is a string, a number or a word, i.e. A flag.
 */
const ARGUMENT_REGEX = /\s*(?:(\w+)=)?("[^"\n]*"|-?\d+(?:\.\d+)?\b|\w+)/y;
/**
 * Regular expression to match the opening tag of a shortcode, capturing the form, the slash of a
 * closing tag, the name and the arguments.
 */
const TAG_REGEX = /\{\{([<%])\s*(\/)?([\w-]+)((?:(?!\}\})[^])*?)\s*[>%]\}\}/y;

/**
 * Read the token of a shortcode at the given index.
 * @type {EditorSyntax['readToken']}
 */
const readToken = (text, index) => {
  if (!text.startsWith('{{', index)) {
    return null;
  }

  TAG_REGEX.lastIndex = index;

  const [source, , isClose, name] = TAG_REGEX.exec(text) ?? [];

  if (!source) {
    return undefined;
  }

  return {
    type: 'tag',
    start: index,
    end: index + source.length,
    name,
    kind: isClose ? 'close' : PAIRED_NAMES.has(name) ? 'open' : 'self-closing',
  };
};

/**
 * Read the source of a shortcode, with its closing tag for a paired one.
 * @type {NonNullable<EditorSyntax['tags']>['read']}
 */
const read = (source) => {
  TAG_REGEX.lastIndex = 0;

  const [open, variant, isClose, name, args] = TAG_REGEX.exec(source) ?? [];

  if (!open || isClose) {
    return undefined;
  }

  /** @type {Record<string, string | number | boolean>} */
  const attributes = {};
  let index = 0;
  let position = 0;

  while (args.slice(index).trim()) {
    ARGUMENT_REGEX.lastIndex = index;

    const [match, key, value] = ARGUMENT_REGEX.exec(args) ?? [];

    if (!match) {
      return undefined;
    }

    // A word alone, without a name, is a flag
    const isWord = /^[a-z]\w*$/i.test(value);

    attributes[key ?? (isWord ? value : String(position))] = isWord ? true : JSON.parse(value);
    position += key || isWord ? 0 : 1;
    index += match.length;
  }

  if (open === source) {
    return { name, kind: 'self-closing', attributes, variant };
  }

  const closing = `{{${variant} /${name} ${variant === '<' ? '>' : '%'}}}`;

  return source.endsWith(closing)
    ? {
        name,
        kind: 'open',
        attributes,
        variant,
        content: source.slice(open.length, -closing.length),
      }
    : undefined;
};

/**
 * Write a shortcode.
 * @type {NonNullable<EditorSyntax['tags']>['write']}
 */
const write = ({ name, attributes, children, inline = false, variant = '<' }) => {
  const args = Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) =>
      /^\d+$/.test(key)
        ? JSON.stringify(value)
        : value === true
          ? key
          : `${key}=${JSON.stringify(value)}`,
    );

  const end = variant === '<' ? '>' : '%';
  const open = `{{${variant} ${[name, ...args].join(' ')} ${end}}}`;
  const close = `{{${variant} /${name} ${end}}}`;

  if (!children) {
    return PAIRED_NAMES.has(name) ? `${open}${close}` : open;
  }

  return inline ? `${open}${children}${close}` : `${open}\n${children}\n${close}`;
};

/**
 * A syntax like the shortcodes of Hugo, to test what a syntax other than MDX gets.
 * @type {EditorSyntax & { name: string }}
 */
export const shortcodeSyntax = {
  name: 'shortcode',
  startCharacters: '{',
  escapeCharacters: '{',
  allowSplitTags: true,
  readToken,
  tags: { read, write },
};
