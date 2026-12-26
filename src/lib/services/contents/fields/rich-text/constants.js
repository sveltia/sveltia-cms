/**
 * Pattern matching the alt text of a Markdown image, which can contain balanced brackets, e.g.
 * `Photo [1]` in `![Photo [1]](photo.jpg)`, as CommonMark allows. See {@link IMAGE_REGEX}.
 */
const ALT_PATTERN = [
  String.raw`(?:[^\][\\!]|\\(?!!\[).|!(?!\[)`,
  String.raw`|\[(?:[^\][\\!]|\\(?!!\[).|!(?!\[))*\])*`,
].join('');

/**
 * Pattern matching the source of a Markdown image. See {@link IMAGE_REGEX}.
 */
const SRC_PATTERN = [
  String.raw`(?:[^"()\\!]|\\(?!!\[).|!(?!\[)`,
  String.raw`|\((?:[^)!]|!(?!\[))*\)|"(?:[^"!]|!(?!\[))*")*?`,
].join('');

/**
 * Get the pattern matching the title of a Markdown image between the given delimiters, without
 * them. Neither delimiter can appear in the title unescaped.
 * @param {string} delimiters Double quote, single quote, or both parentheses.
 * @returns {string} Pattern.
 */
const getTitlePattern = (delimiters) => String.raw`(?:[^${delimiters}\\!]|\\(?!!\[).|!(?!\[))*`;

/**
 * Get the pattern matching a Markdown image, with the named groups suffixed as given, so the
 * pattern can be used twice in one regular expression.
 * @param {string} [suffix] Suffix of the group names.
 * @returns {string} Pattern.
 */
export const getImagePattern = (suffix = '') =>
  [
    // Whitespace around the source isn’t part of it, as in CommonMark
    String.raw`!\[(?<alt${suffix}>${ALT_PATTERN})\]\(\s*(?<src${suffix}>(?!\s)${SRC_PATTERN})`,
    String.raw`(?:(?<![^\\]\s)\s+(?:"(?<title${suffix}>${getTitlePattern('"')})"`,
    String.raw`|'(?<singleQuotedTitle${suffix}>${getTitlePattern("'")})'`,
    String.raw`|\((?<parenthesizedTitle${suffix}>${getTitlePattern('()')})\)))?`,
    String.raw`(?:(?<![^\\]\s)\s+)?\)`,
  ].join('');

/**
 * Delimiters of a Markdown image title, keyed by the name of the group capturing it in
 * {@link getImagePattern}.
 * @type {Record<string, [string, string]>}
 */
const IMAGE_TITLE_DELIMITERS = {
  title: ['"', '"'],
  singleQuotedTitle: ["'", "'"],
  parenthesizedTitle: ['(', ')'],
};

/**
 * Get the title of a Markdown image matched with {@link getImagePattern}, as written, with the
 * delimiters it’s written in, so it can be written back the same way. An empty title counts as no
 * title.
 * @param {Record<string, string | undefined>} groups Named groups of the match.
 * @param {string} [suffix] Suffix of the group names given to {@link getImagePattern}.
 * @returns {{ title: string, delimiters: [string, string] } | undefined} Title and delimiters, or
 * `undefined` if the image has no title.
 */
export const getImageTitle = (groups, suffix = '') => {
  const entry = Object.entries(IMAGE_TITLE_DELIMITERS).find(([name]) => groups[name + suffix]);

  return entry
    ? { title: /** @type {string} */ (groups[entry[0] + suffix]), delimiters: entry[1] }
    : undefined;
};

/**
 * Regular expression to match Markdown images, including those with spaces and brackets in the src,
 * e.g. `![alt text](image.jpg "Image title")`. It also matches images with empty alt text, e.g.
 * `![](image.jpg)`, images with parentheses in the filename, e.g. `![alt](image (1).jpg)`, alt text
 * with balanced brackets, e.g. `![Photo [1]](image.jpg)`, and supports escaped characters like
 * `![alt](image\(1\).jpg)` and titles with escaped quotes. The title can be in double quotes,
 * single quotes or parentheses, as CommonMark allows, captured as `title`, `singleQuotedTitle` or
 * `parenthesizedTitle`. Parentheses after a space that end the image, as in `![alt](image (1))`,
 * are read as a title, as CommonMark does, while those followed by more of the source, as in
 * `![alt](image (1).jpg)`, are read as part of the source.
 *
 * The pattern runs on untrusted Markdown, so it’s written to match in linear time, like
 * `MARKDOWN_IMAGE_REGEX` in `rich-text/previews/media-sources`, which shares the pattern. Every
 * part can only be matched one
 * way, and none of the alt text, source, parenthesized or quoted parts of the source, or title can
 * contain `![`, so a failed match at one `![` doesn’t read the text after the next one again. A
 * title is only looked for at the start of a run of whitespace after the source, so the run isn’t
 * read again from each of its characters. An image nested in another one is matched on its own.
 * @type {RegExp}
 */
export const IMAGE_REGEX = new RegExp(getImagePattern());

/**
 * Pattern matching the target of a Markdown link, between its parentheses. It can contain one pair
 * of parentheses, which is looked for only from the first `(`, so it matches in linear time.
 */
export const LINK_TARGET_PATTERN = String.raw`[^()]*(?:\([^)]*\)[^)]*|\([^)]*)?`;

/**
 * Regular expression to match Markdown linked images, including those with spaces and brackets in
 * the src, e.g. `[![alt text](image.jpg "Image title")](link)`. It also matches linked images with
 * parentheses in the filename, e.g. `[![alt](image (1).jpg)](https://example.com)`. The image
 * part is matched like {@link IMAGE_REGEX}, in linear time, and the link can contain one pair of
 * parentheses, which is looked for only from the link’s first `(`.
 * @type {RegExp}
 */
export const LINKED_IMAGE_REGEX = new RegExp(
  String.raw`\[${getImagePattern('2')}\](?:\((?<link>${LINK_TARGET_PATTERN})\))`,
);

/**
 * Regular expression to match either a Markdown image or a linked image.
 * @type {RegExp}
 */
export const IMAGE_OR_LINKED_IMAGE_REGEX = new RegExp(
  `${IMAGE_REGEX.source}|${LINKED_IMAGE_REGEX.source}`,
);

/**
 * Pattern matching the attributes of an HTML start tag, each value in double quotes, as written by
 * the image components. A value can contain `>`, like an alt text, but not a double quote, which
 * is escaped. An attribute name can’t contain whitespace, so the pattern matches in linear time.
 */
const HTML_ATTRS_PATTERN = String.raw`(?:\s+[^\s"'<>=/]+(?:="[^"]*")?)*`;
/**
 * Pattern matching an HTML `<img>` element. See {@link getFigurePattern}.
 */
const HTML_IMAGE_PATTERN = String.raw`<img${HTML_ATTRS_PATTERN}\s*\/?>`;

/**
 * Regular expression matching the first HTML `<img>` element, with what comes after its last
 * attribute, e.g. ` />` or `>`, captured as `end`.
 * @type {RegExp}
 */
export const IMAGE_TAG_END_REGEX = new RegExp(String.raw`<img${HTML_ATTRS_PATTERN}(?<end>\s*\/?>)`);

/**
 * Pattern matching the start tag of an HTML link with nothing but a URL. One with an empty URL is
 * left out, as the image components write it as no link.
 */
export const LINK_TAG_PATTERN = String.raw`<a href="[^"\n]+">`;

/**
 * Get the pattern matching an image with a caption, written as an HTML `<figure>` element on a
 * single line, e.g. `<figure><img src="a.jpg" alt=""><figcaption>Caption</figcaption></figure>`.
 * Markdown has no syntax for a caption, so the built-in image components write one this way. The
 * image is captured as `figureContent`, and the caption HTML as `caption`.
 * @param {object} [options] Options.
 * @param {boolean} [options.linked] Whether the image can be wrapped in a link.
 * @param {string} [options.imagePattern] Pattern matching the `<img>` element. Default: one with
 * any attributes.
 * @param {string} [options.linkPattern] Pattern matching the start tag of the link. Default: one
 * with any attributes.
 * @returns {string} Pattern.
 */
export const getFigurePattern = ({
  linked = false,
  imagePattern = HTML_IMAGE_PATTERN,
  linkPattern = String.raw`<a${HTML_ATTRS_PATTERN}\s*>`,
} = {}) => {
  const content = linked
    ? String.raw`(?:${linkPattern}${imagePattern}<\/a>|${imagePattern})`
    : imagePattern;

  return [
    String.raw`<figure>(?<figureContent>${content})`,
    // The caption can’t close the figure, which the browser would take as the end of the caption.
    // Nor can it start another one, so the text after that isn’t read again from each unclosed one.
    // An empty caption is left out, as the image components write it as no figure
    String.raw`<figcaption>(?<caption>(?:[^<\n]|<(?!\/?fig(?:caption|ure)>))+)<\/figcaption>`,
    String.raw`<\/figure>`,
  ].join('');
};

/**
 * Get the pattern matching an image written as an HTML `<img>` element, which can be wrapped in a
 * link, as the image component with the `image_fields` option writes one Markdown has no syntax
 * for. The element is captured as `imageHTML`.
 * @param {string} imagePattern Pattern matching the `<img>` element.
 * @returns {string} Pattern.
 */
export const getImageHTMLPattern = (imagePattern) =>
  String.raw`(?<imageHTML>${LINK_TAG_PATTERN}${imagePattern}<\/a>|${imagePattern})`;

/**
 * Regular expression to match every HTML `<img>` element. See {@link HTML_IMAGE_PATTERN}.
 * @type {RegExp}
 */
export const GLOBAL_IMAGE_TAG_REGEX = new RegExp(HTML_IMAGE_PATTERN, 'g');
