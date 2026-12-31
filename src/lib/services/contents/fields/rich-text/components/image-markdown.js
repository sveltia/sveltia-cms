/**
 * Unescape the title of a Markdown image, like `T \"q\"` in `![a](/a.png "T \"q\"")`, so the
 * field shows `T "q"`. A backslash before an ASCII punctuation character escapes it, as anywhere
 * else in Markdown, while one before any other character is a literal backslash. The alt text,
 * like `Figure \[1` in `![Figure \[1](/a.png)`, is unescaped the same way.
 * The references {@link toImageMarkdown} writes a `<` that could start a tag and `{:` as are read
 * too, so the text is shown, and written back the same way.
 * @param {string} title Title or alt text as it appears in Markdown, between the quotes or the
 * brackets.
 * @returns {string} Unescaped title or alt text.
 * @see https://spec.commonmark.org/0.31.2/#link-title
 * @see https://spec.commonmark.org/0.31.2/#backslash-escapes
 */
export const unescapeTitle = (title) =>
  title.replace(
    /\\([!-/:-@[-`{-~])|&lt;(?=[a-zA-Z/!?])|&#123;(?=:)/g,
    (match, char) => char ?? (match === '&lt;' ? '<' : '{'),
  );

/**
 * Escape the title of a Markdown image, the counterpart of `unescapeTitle()`, so it can be put
 * between double quotes: a double quote is escaped, as well as a backslash that would otherwise
 * escape the next character or the closing quote.
 * @param {string} title Title.
 * @returns {string} Escaped title.
 */
export const escapeTitle = (title) =>
  title.replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\').replace(/"/g, '\\"');

/**
 * Escape the alt text of a Markdown image, the counterpart of `unescapeTitle()`, so it can be put
 * between the brackets of `![…]`: a bracket is escaped, so an unbalanced one doesn’t end the alt
 * text early or keep it open, as well as a backslash that would otherwise escape the next character
 * or the closing bracket.
 * @param {string} alt Alt text.
 * @returns {string} Escaped alt text.
 */
export const escapeAlt = (alt) =>
  alt.replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\').replace(/[[\]]/g, '\\$&');

/**
 * Replace each run of whitespace having a line break with a space. A blank line would end the
 * Markdown paragraph or HTML block an image is in.
 * @param {string} value Value.
 * @returns {string} Value on a single line.
 */
export const toSingleLine = (value) =>
  value.replace(/\s+/g, (space) => (/[\r\n]/.test(space) ? ' ' : space));

/**
 * Regular expression matching a `<` that could start an HTML tag, comment or autolink.
 */
const TAG_START_REGEX = /<[a-z/!?]/i;

/**
 * Pattern matching the name of an HTML element that affects what’s after it even with no attribute,
 * because its content isn’t read as HTML, it embeds content, or it changes the page.
 */
const RISKY_ELEMENT_PATTERN =
  '(?:script|style|title|textarea|xmp|plaintext|noscript|noembed|noframes|iframe|frame|frameset|' +
  'object|embed|applet|base|meta|link|template|svg|math|html|head|body|form|button|select|table|' +
  'details|dialog|marquee|audio|video|canvas)';

/**
 * Regular expression matching the opening delimiter of a Hugo shortcode written without a space,
 * e.g. `{{<ref "a.md">}}`, which can’t be read as an HTML tag. One without arguments, e.g.
 * `{{<toc>}}`, can, so the name can’t be that of a risky element then.
 */
const SHORTCODE_OPENER_REGEX = new RegExp(
  String.raw`\{\{<(?=\/?(?:(?!script\b)[\w.-]+\s+\\?["'\x60]|` +
    String.raw`(?!${RISKY_ELEMENT_PATTERN}(?![\w.-]))[\w.-]+\s*>\}\}))`,
  'gi',
);

/**
 * Regular expression matching a destination in angle brackets, e.g. `<my image.png>`.
 */
const BRACKETED_DESTINATION_REGEX = /^<(?:[^<>\\]|\\.)*>$/;

/**
 * Regular expression matching a destination in angle brackets that could be read as a comment, a
 * risky element, or a tag with an attribute value, e.g. `<b onclick=x>`. One like `<style.css>` or
 * `<my image.png?a=1>` is fine.
 */
const RISKY_BRACKETED_REGEX = new RegExp(
  String.raw`^<(?:[!?]|${RISKY_ELEMENT_PATTERN}(?=[\s/>])|` +
    String.raw`[a-z][a-z\d-]*(?=[\s/])[^<>]*?[\s/"'][a-z_:@][\w.:-]*\s*=)`,
  'i',
);

/**
 * Regular expression matching whitespace and control characters, which a destination not in angle
 * brackets can’t have.
 */
// eslint-disable-next-line no-control-regex
const DESTINATION_SPACE_REGEX = /[\u0000-\u0020\u007f]/;
/**
 * Regular expression matching a title at the end of a value, after a space.
 */
const TITLE_END_REGEX = /(?<=[ \t])(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\))$/;
/**
 * Regular expression matching template code, like `{{ a }}`, `{% a %}` or `{{< a >}}`. The time is
 * linear, as the code can’t have a brace.
 */
const TEMPLATE_CODE_REGEX = /(\{\{[^{}]*\}\}|\{%[^{}]*%\})/g;
/**
 * Regular expression matching a URL that has a closing parenthesis and nothing that could be live,
 * which can be the start of a URL with nested parentheses.
 */
const PARTIAL_URL_REGEX = /^[^<>`{}[\]\\)]*\)[^<>`{}[\]\\]*$/;

/**
 * Split a link into its URL and title, as written in Markdown, e.g. `/about "About"`.
 * @param {string} link Link on a single line.
 * @returns {{ url: string, separator: string, title: string }} Parts. The title includes its
 * delimiters, and is empty if the link has none.
 */
export const splitLinkTitle = (link) => {
  const title = link.match(TITLE_END_REGEX)?.[0] ?? '';
  const head = link.slice(0, link.length - title.length);
  const url = head.trimEnd();

  return { url, separator: head.slice(url.length), title };
};

/**
 * Get the depth of the pairs left open in the given value, not counting the escaped ones.
 * @param {string} value Value.
 * @param {RegExp} regex Regular expression matching an escaped character and both delimiters.
 * @param {string} opener Opening delimiter.
 * @returns {number} Depth, or `-1` if a pair is closed that hasn’t been opened.
 */
const getDepth = (value, regex, opener) =>
  (value.match(regex) ?? []).reduce((depth, token) => {
    // Once below zero, the depth stays there
    if (depth < 0 || token.length > 1) {
      return depth;
    }

    return depth + (token === opener ? 1 : -1);
  }, 0);

/**
 * Get the depth of the parentheses left open in the given value.
 * @param {string} value Value.
 * @returns {number} Depth. See {@link getDepth}.
 */
const getParenthesisDepth = (value) => getDepth(value, /\\.|[()]/g, '(');
/**
 * Check if the brackets in the given value are balanced.
 * @param {string} value Value.
 * @returns {boolean} Result.
 */
const hasBalancedBrackets = (value) => getDepth(value, /\\.|[[\]]/g, '[') === 0;

/**
 * Check if the given value has a backtick that doesn’t make a code span within it, so it could make
 * one with a backtick after the value.
 * @param {string} value Value.
 * @returns {boolean} Result.
 */
const hasUnmatchedBacktick = (value) => {
  let open = '';

  (value.match(/\\\\|\\?`+/g) ?? []).forEach((token) => {
    if (token === '\\\\') {
      return;
    }

    const escaped = token.startsWith('\\');
    const run = token.slice(escaped ? 1 : 0);

    if (open) {
      // A backslash is literal within a code span
      open = run === open ? '' : open;
    } else {
      open = run.slice(escaped ? 1 : 0);
    }
  });

  return !!open;
};

/**
 * Check if the given value could have a `<` starting an HTML tag, comment or autolink.
 * @param {string} value Value.
 * @returns {boolean} Result.
 */
const hasTagStart = (value) => TAG_START_REGEX.test(value.replace(SHORTCODE_OPENER_REGEX, '{{'));

/**
 * Check if the given template code can be left as it is within a destination: nothing in it would
 * be live if the destination is read as text.
 * @param {string} code Template code.
 * @returns {boolean} Result.
 */
const isIntactTemplateCode = (code) =>
  !code.includes('](') &&
  !code.includes('![') &&
  !hasTagStart(code) &&
  !hasUnmatchedBacktick(code) &&
  hasBalancedBrackets(code) &&
  // A space before any parenthesis means the destination can’t be ended by one
  (getParenthesisDepth(code) === 0 || /^[^()]*[ \t]/.test(code));

/**
 * Check if the given destination is read as text rather than as a destination because of a space.
 * One in angle brackets can have spaces.
 * @param {string} destination Destination.
 * @returns {boolean} Result.
 */
const isText = (destination) => {
  const trimmed = destination.trim();

  return !BRACKETED_DESTINATION_REGEX.test(trimmed) && DESTINATION_SPACE_REGEX.test(trimmed);
};

/**
 * Check if the given destination of a Markdown image or link could end it early or make anything
 * after it live Markdown or HTML.
 * @param {string} destination Destination, on a single line.
 * @param {boolean} unclosed Whether a parenthesis can be left open.
 * @returns {boolean} Result.
 */
const isUnsafeDestination = (destination, unclosed) => {
  if (destination.includes('](') || destination.includes('![')) {
    return true;
  }

  // Some parsers don’t read a destination in angle brackets, so it mustn’t be an HTML tag
  if (BRACKETED_DESTINATION_REGEX.test(destination)) {
    return RISKY_BRACKETED_REGEX.test(destination);
  }

  const rest = destination.replace(TEMPLATE_CODE_REGEX, (code) =>
    isIntactTemplateCode(code) ? 'x' : code,
  );

  const depth = getParenthesisDepth(rest);

  return (
    rest.startsWith('<') ||
    hasTagStart(rest) ||
    depth < 0 ||
    (depth > 0 && !unclosed) ||
    // An odd number of backslashes at the end escapes the closing parenthesis
    /(?<!\\)(?:\\\\)*\\$/.test(rest) ||
    // In text, a backtick could start a code span ending within code after the image, and a bracket
    // could end the link around the image early
    (isText(destination) &&
      (hasUnmatchedBacktick(destination) || !hasBalancedBrackets(destination)))
  );
};

/**
 * Percent-encode every character in the given destination that has a meaning in Markdown, other
 * than in intact template code.
 * @param {string} destination Destination.
 * @returns {string} Encoded destination.
 */
const encodeDestination = (destination) =>
  destination
    // The template code is at the odd positions
    .split(TEMPLATE_CODE_REGEX)
    .map((part, index) =>
      index % 2 && isIntactTemplateCode(part)
        ? part
        : part.replace(
            // eslint-disable-next-line no-control-regex
            /[\u0000-\u0020\u007f()<>[\]"`]/g,
            (char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}`,
          ),
    )
    .join('')
    .replace(/(?<!\\)((?:\\\\)*)\\$/, '$1%5C');

/**
 * Get the destination of an image or link to be written.
 * @param {string} value Source or link URL.
 * @param {object} [options] Options.
 * @param {boolean} [options.broken] Whether the value had a line break.
 * @param {boolean} [options.unclosed] Whether a parenthesis can be left open.
 * @returns {string} The value as is, or percent-encoded if it isn’t safe to write.
 */
const toDestination = (value, { broken = false, unclosed = false } = {}) => {
  const trimmed = toSingleLine(value).trim();

  const destination =
    broken ||
    // The end of the value would be read as a title
    TITLE_END_REGEX.test(trimmed) ||
    isUnsafeDestination(trimmed, unclosed)
      ? encodeDestination(trimmed)
      : value;

  // kramdown reads `{:` as the start of an attribute list, even after a destination it’s in
  return destination.replaceAll('{:', '%7B:');
};

/**
 * Regular expression matching what has to be written as a character reference in an alt text or
 * title: a `<` that could start a tag, and the `{:` starting an attribute list in kramdown, which
 * may have a backslash before them. An escaped backslash and the opening delimiter of a shortcode
 * are matched to be left as they are.
 */
const UNSAFE_TEXT_REGEX = new RegExp(
  String.raw`\\\\|${SHORTCODE_OPENER_REGEX.source}|\\?<(?=[a-z/!?])|\\?\{:`,
  'gi',
);

/**
 * Make a `<` or `{:` in an alt text or title inert however the Markdown is read. Kramdown, for one,
 * reads some images differently from CommonMark, so escaping with a backslash is not enough.
 * @param {string} value Alt text or title as written in Markdown.
 * @returns {string} Value.
 */
const toInertText = (value) =>
  value.replace(UNSAFE_TEXT_REGEX, (match) => {
    if (match.endsWith('{:')) {
      return '&#123;:';
    }

    return match === '<' || match === '\\<' ? '&lt;' : match;
  });

/**
 * Escape a backtick in a title that’s read as text, if it could start a code span going past the
 * title.
 * @param {string} title Title as written in Markdown.
 * @returns {string} Escaped title.
 */
const escapeTextTitle = (title) =>
  hasUnmatchedBacktick(title)
    ? title.replace(/\\.|`/g, (match) => (match === '`' ? '\\`' : match))
    : title;

/**
 * Escape the title of an image that’s read as text, like {@link escapeTextTitle}. A bracket with no
 * pair is escaped too, as it could end the link around the image early.
 * @param {string} title Title as written in Markdown.
 * @returns {string} Escaped title.
 */
const escapeTextImageTitle = (title) => {
  const escaped = escapeTextTitle(title);

  return hasBalancedBrackets(escaped)
    ? escaped
    : escaped.replace(/\\.|[[\]]/g, (match) => (match.length > 1 ? match : `\\${match}`));
};

/**
 * Keep a title from having `![`, which would be read as another image by the editor, or `](`, which
 * some parsers would read as the end of a link.
 * @param {string} title Title as written in Markdown.
 * @returns {string} Title.
 */
const escapeTitleSyntax = (title) => title.replaceAll('![', '!\\[').replaceAll('](', ']\\(');
/**
 * Regular expression matching an alt text whose backticks only make simple code spans, which every
 * parser reads the same way.
 */
const SIMPLE_CODE_SPANS_REGEX = /^[^`\\]*(?:`[^`\\<[\]()]+`(?!`)[^`\\]*)+$/;

/**
 * Escape the alt text of a Markdown image like {@link escapeAlt}, and also keep it from having an
 * HTML tag or a code span that goes past it.
 * @param {string} alt Alt text.
 * @returns {string} Escaped alt text.
 */
const escapeAltMarkdown = (alt) => {
  // Some parsers look for `](` even after an escaped bracket
  const escaped = toInertText(escapeAlt(alt).replaceAll('\\](', '\\]\\('));

  return SIMPLE_CODE_SPANS_REGEX.test(alt) ? escaped : escaped.replaceAll('`', '\\`');
};

/**
 * Create the Markdown syntax of an image, which can be wrapped in a link, so that nothing in the
 * values can end it early or become live Markdown or HTML. Ordinary values are written as they are.
 * A `<` that could start a tag and a `{:` are written in a form that’s inert in any parser.
 * A source or link URL that isn’t safe to write as is gets percent-encoded. One with a space, which
 * is common with template code, isn’t a valid destination, so the title is escaped then.
 * @param {object} props Values.
 * @param {string} [props.src] Source.
 * @param {string} [props.alt] Alt text.
 * @param {string} [props.title] Title.
 * @param {string} [props.link] Link URL, which can have a title.
 * @returns {string} Markdown, or an empty string if the source is not set.
 */
export const toImageMarkdown = ({ src = '', alt = '', title = '', link = '' }) => {
  if (!src.trim()) {
    return '';
  }

  const destination = toDestination(src, { broken: /[\r\n]/.test(src) });
  const imageIsText = isText(destination);
  const singleTitle = toSingleLine(title);

  // The brackets are escaped too, as some parsers look for `](` even after an escaped one
  const safeTitle = toInertText(
    escapeTitle(singleTitle).replaceAll('![', '!\\[').replaceAll('](', '\\]\\('),
  );

  const titlePart = singleTitle
    ? ` "${imageIsText ? escapeTextImageTitle(safeTitle) : safeTitle}"`
    : '';

  const image = `![${escapeAltMarkdown(toSingleLine(alt))}](${destination}${titlePart})`;

  if (!link) {
    return image;
  }

  const parts = splitLinkTitle(toSingleLine(link).trim());

  const url = toDestination(parts.url, {
    broken: !link.includes(parts.url),
    // The editor reads a link with nested parentheses only up to the first one closing them
    unclosed: PARTIAL_URL_REGEX.test(parts.url),
  });

  // The title is text if the URL isn’t valid
  const titleIsText = isText(url) || getParenthesisDepth(url) !== 0;
  const linkTitle = toInertText(escapeTitleSyntax(parts.title));

  return `[${image}](${url}${parts.separator}${
    titleIsText ? escapeTextTitle(linkTitle) : linkTitle
  })`;
};
