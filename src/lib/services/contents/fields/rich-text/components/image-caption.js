import { sanitizeRichTextHTML } from '$lib/services/contents/fields/rich-text/sanitize';

/**
 * Characters in a caption that could be read as Markdown or MDX, and the references they’re written
 * as instead. A caption within a paragraph is read as Markdown, where `](` can end a link and a
 * backtick can start a code span, and a brace starts an expression in MDX.
 * @type {[string, string][]}
 */
const CAPTION_REFERENCES = [
  ['{', '&#123;'],
  ['}', '&#125;'],
  ['`', '&#96;'],
  ['](', ']&#40;'],
];

/**
 * Write back the characters of a sanitized caption written as references, e.g. to show the caption
 * of an image in HTML content as it is in the field. Only do this for a caption that’s written as
 * HTML elements again, not as text.
 * @param {string} caption Caption HTML.
 * @returns {string} Caption.
 */
export const restoreImageCaption = (caption) =>
  CAPTION_REFERENCES.reduce((value, [char, ref]) => value.replaceAll(ref, char), caption);

/**
 * Regular expression matching a start tag of a void element closed with a slash, e.g. `<br />`,
 * with the tag without it as `start`. The time is linear, as the attributes can’t be confused with
 * each other.
 */
const VOID_SLASH_REGEX = new RegExp(
  String.raw`(?<start><(?:area|br|col|embed|hr|img|input|source|wbr)` +
    String.raw`(?:\s+[^\s"'<>=/]+(?:="[^"]*")?)*)\s*\/>`,
  'gi',
);

/**
 * Regular expression matching an `&` that isn’t a character reference.
 */
const BARE_AMPERSAND_REGEX = /&(?!(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);)/gi;

/**
 * Sanitize the caption of an image that comes from outside, e.g. a pasted element. A caption is
 * kept as written if it has no tag, or if sanitizing doesn’t change it, other than the slash of a
 * void element, which MDX requires, and a bare `&`. Anything else the parser does, like dropping
 * a `<body>` tag, could hide what another parser reads. The characters in
 * {@link CAPTION_REFERENCES} are always replaced.
 * @param {unknown} caption Caption HTML.
 * @returns {string} Safe caption, or an empty string if it’s not a string.
 */
export const sanitizeImageCaption = (caption) => {
  if (typeof caption !== 'string') {
    return '';
  }

  const sanitized = sanitizeRichTextHTML(caption, {}, { openLinksInNewTab: false });

  let result =
    !caption.includes('<') ||
    caption.replace(VOID_SLASH_REGEX, '$<start>>').replace(BARE_AMPERSAND_REGEX, '&amp;') ===
      sanitized
      ? caption
      : sanitized;

  const template = document.createElement('template');

  template.innerHTML = result;

  // A parser that doesn’t take a tag as one, e.g. because of an attribute name Markdown doesn’t
  // allow, would read the tags within its attribute values
  const riskyAttributes = [...template.content.querySelectorAll('*')].flatMap((element) =>
    [...element.attributes]
      .filter(({ name, value }) => value.includes('<') || !/^[a-z_:][\w.:-]*$/i.test(name))
      .map(({ name }) => ({ element, name })),
  );

  if (riskyAttributes.length) {
    riskyAttributes.forEach(({ element, name }) => element.removeAttribute(name));
    result = template.innerHTML;
  }

  return CAPTION_REFERENCES.reduce((value, [char, ref]) => value.replaceAll(char, ref), result);
};
