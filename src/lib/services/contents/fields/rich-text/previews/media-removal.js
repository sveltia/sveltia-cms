import { LINK_TARGET_PATTERN } from '$lib/services/contents/fields/rich-text/constants';
import {
  MARKDOWN_MEDIA_REGEX,
  parseMediaSource,
  rewriteMediaStartTag,
  updateMediaElementURLs,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';
import { getMediaElements } from '$lib/services/contents/fields/rich-text/previews/media-urls';
import { parseHTMLFragment, updateStartTag } from '$lib/services/utils/html';

/**
 * @import { RichTextValueFormat } from '$lib/types/public';
 * @import { MediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';
 */

/**
 * Cut a piece of markup out of a Markdown string. Markup on a line of its own — an image in a
 * paragraph of its own, typically — takes the line with it, along with one of the blank lines
 * around it, so no empty paragraph is left behind. Nothing else is touched: the rest of the text,
 * including any blank lines in a code block, is the author’s.
 * @param {string} text Markdown.
 * @param {number} index Position of the markup.
 * @param {number} length Length of the markup.
 * @returns {string} Markdown without the markup.
 */
const cutMarkup = (text, index, length) => {
  const end = index + length;
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  const nextBreak = text.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;

  if (text.slice(lineStart, index).trim() || text.slice(end, lineEnd).trim()) {
    // The markup shares its line with something else
    return text.slice(0, index) + text.slice(end);
  }

  const before = text.slice(0, lineStart);
  // Everything from the line break ending the line, if any
  const after = text.slice(lineEnd);
  // A blank line on each side — or the start or end of the text — means one of the blank lines
  // would be in excess once the line is gone
  const blankBefore = !before || /\n[ \t]*\n$/.test(before);
  const blankAfter = !after || /^\n[ \t]*\n/.test(after);

  if (blankBefore && blankAfter) {
    return after
      ? // The line’s own break and the blank line after it
        before + after.replace(/^\n[ \t]*\n/, '')
      : // The blank line before the last line
        before.replace(/\n[ \t]*\n$/, '\n');
  }

  // The line’s own break goes, unless the line has none, in which case the preceding one does
  return after ? before + after.slice(1) : before.replace(/\n$/, '');
};

/**
 * Elements that are removed along with the media element they hold, once nothing else is left in
 * them, so no empty paragraph, figure or link is left behind.
 */
const MEDIA_WRAPPER_TAG_NAMES = ['a', 'div', 'figure', 'p', 'picture', 'span'];

/**
 * Check if a media element has nothing left to display once some of its URLs have been removed: an
 * image or a `<source>` without a `src` or `srcset`, or a video or audio without a `src` or a
 * `<source>`. A video keeps playing without its `poster`.
 * @param {Element} element Media element.
 * @returns {boolean} Result.
 */
const isMediaElementEmpty = (element) =>
  ['img', 'source'].includes(element.localName)
    ? !element.hasAttribute('src') && !element.hasAttribute('srcset')
    : !element.hasAttribute('src') && !element.querySelector(':scope > source');

/**
 * Remove a media element left with nothing to display from the parsed HTML, along with any wrapper
 * left empty. An image in a `<picture>` takes the picture with it, as its `<source>` elements
 * display nothing without one.
 * @param {Element} element Media element.
 */
const removeMediaElement = (element) => {
  /** @type {Element | null} */
  let target = element;

  if (element.localName === 'img' && element.parentElement?.localName === 'picture') {
    target = element.parentElement;
  }

  for (;;) {
    const parent = /** @type {Element | null} */ (target.parentElement);

    target.remove();

    if (
      !parent ||
      !MEDIA_WRAPPER_TAG_NAMES.includes(parent.localName) ||
      parent.childElementCount ||
      /** @type {string} */ (parent.textContent).trim()
    ) {
      break;
    }

    target = parent;
  }
};

/**
 * Remove media from an HTML string. A URL is removed from its element, e.g. a `srcset` candidate or
 * a video `poster`, and an element left with nothing to display goes, along with any wrapper left
 * empty.
 * @param {string} value HTML.
 * @param {(source: MediaSource) => boolean} isRemovable Function checking whether a URL, as parsed
 * by `parseMediaSource()`, has to be removed.
 * @returns {string} HTML without the media, or the original one if nothing is removed.
 */
const removeHTMLMedia = (value, isRemovable) => {
  const template = parseHTMLFragment(value);
  const elements = getMediaElements(template);

  const affected = new Set(
    elements.filter((element) =>
      updateMediaElementURLs(element, (_src, source) => (isRemovable(source) ? null : undefined)),
    ),
  );

  if (!affected.size) {
    return value;
  }

  // A `<source>` comes after its video or audio, so go backwards to have it removed first, then
  // see if the video or audio has anything left. An element that had nothing to display in the
  // first place is the author’s, and left as is
  elements.reverse().forEach((element) => {
    if (!affected.has(element) || !isMediaElementEmpty(element)) {
      return;
    }

    const { parentElement: parent } = element;

    if (element.localName === 'source' && parent && ['audio', 'video'].includes(parent.localName)) {
      affected.add(parent);
    }

    removeMediaElement(element);
  });

  return template.innerHTML;
};

/**
 * Pattern matching the whitespace around the content of a Markdown link. A blank line would end the
 * paragraph, so there’s no link then.
 */
const LINK_PADDING_PATTERN = String.raw`[^\S\n]*(?:\n[^\S\n]*)?`;
/**
 * Regular expression matching the start of a Markdown link right before its content.
 */
const LINK_START_REGEX = new RegExp(String.raw`(?<![!\\])\[${LINK_PADDING_PATTERN}$`);

/**
 * Sticky regular expression matching the end of a Markdown link right after its content.
 */
const LINK_END_REGEX = new RegExp(
  String.raw`${LINK_PADDING_PATTERN}\]\(${LINK_TARGET_PATTERN}\)`,
  'y',
);

/**
 * Cut an image out of a Markdown string, along with the link it’s the only content of, if any, e.g.
 * `[![a](a.png)](a.png)`, as the link has nothing left to display.
 * @param {string} text Markdown.
 * @param {number} index Position of the image.
 * @param {number} length Length of the image.
 * @returns {string} Markdown without the image.
 */
const cutImage = (text, index, length) => {
  const linkStart = text.slice(0, index).search(LINK_START_REGEX);

  LINK_END_REGEX.lastIndex = index + length;

  if (linkStart === -1 || !LINK_END_REGEX.test(text)) {
    return cutMarkup(text, index, length);
  }

  // The regular expression has moved to the end of the link
  return cutMarkup(text, linkStart, LINK_END_REGEX.lastIndex - linkStart);
};

/**
 * Remove media from a Markdown string: a Markdown image is cut out, along with the link it’s the
 * only content of, if any, and so is an image or a `<source>` written as raw HTML once it has
 * nothing left to display. The start tag of a video or audio written as raw HTML only loses the
 * URLs, as its content and end tag aren’t matched along with it.
 * @param {string} value Markdown.
 * @param {(source: MediaSource) => boolean} isRemovable Function checking whether a URL, as parsed
 * by `parseMediaSource()`, has to be removed.
 * @returns {string} Markdown without the media.
 */
const removeMarkdownMedia = (value, isRemovable) =>
  // Cut from the end, so the positions of the earlier matches stay valid
  [...value.matchAll(MARKDOWN_MEDIA_REGEX)].reduceRight((text, match) => {
    const { index, 0: markup, groups: { src = '', tag = undefined } = {} } = match;

    if (tag === undefined) {
      // An image without a source, e.g. `![a]()`, refers to no file
      return src && isRemovable(parseMediaSource(src, 'markdown'))
        ? cutImage(text, index, markup.length)
        : text;
    }

    const element = rewriteMediaStartTag({
      value,
      tag,
      index,
      /**
       * Remove a URL if needed.
       * @param {string} _url URL.
       * @param {MediaSource} source URL, as parsed by `parseMediaSource()`.
       * @returns {null | undefined} `null` to remove the URL, or `undefined` to leave it as is.
       */
      callback: (_url, source) => (isRemovable(source) ? null : undefined),
    });

    if (!element) {
      return text;
    }

    if (['img', 'source'].includes(element.localName) && isMediaElementEmpty(element)) {
      return cutImage(text, index, markup.length);
    }

    return text.slice(0, index) + updateStartTag(tag, element) + text.slice(index + markup.length);
  }, value);

/**
 * Remove some of the images and other media from a Markdown or RichText field value, without
 * leaving an empty paragraph or link behind.
 * @param {object} args Arguments.
 * @param {string} args.value Field value.
 * @param {RichTextValueFormat} args.format Value format, as returned by `getValueFormat()`.
 * @param {(source: MediaSource) => boolean} args.isRemovable Function checking whether a URL, as
 * parsed by `parseMediaSource()`, has to be removed.
 * @returns {string} Value without the media, or the original one if nothing is removed.
 */
export const removeRichTextMedia = ({ value, format, isRemovable }) =>
  format === 'html' ? removeHTMLMedia(value, isRemovable) : removeMarkdownMedia(value, isRemovable);
