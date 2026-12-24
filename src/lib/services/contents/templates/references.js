import { getBlobRegex } from '@sveltia/utils/file';

import { getImagePattern } from '$lib/services/contents/fields/rich-text/constants';
import {
  MARKDOWN_MEDIA_REGEX,
  parseMediaSource,
  rewriteMediaStartTag,
  updateMediaElementURLs,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';
import {
  MEDIA_TAG_REGEX,
  MEDIA_TAG_SELECTOR,
} from '$lib/services/contents/fields/rich-text/previews/media-urls';
import {
  isInsideTag,
  parseHTMLFragment,
  parseStartTag,
  updateStartTag,
} from '$lib/services/utils/html';

/**
 * @import { RichTextValueFormat } from '$lib/types/public';
 */

/**
 * Function telling whether the file a URL refers to has to be left out.
 * @typedef {(url: string) => boolean} IsUnsavableURL
 */

/**
 * Character standing in for something removed from a Markdown body, so that a link left without
 * any text can be told apart from one written that way.
 */
const REMOVED = '\u0000';
/**
 * Character surrounding the number of an image set aside while the links are processed.
 */
const PLACEHOLDER = '\u0001';
/**
 * Regular expression matching a placeholder, capturing its number.
 */
const PLACEHOLDER_REGEX = new RegExp(`${PLACEHOLDER}(\\d+)${PLACEHOLDER}`, 'g');
/**
 * Regular expression matching a Markdown link, which is written like an image without the `!`. It
 * can’t contain an image, so the images are set aside first.
 */
const MARKDOWN_LINK_REGEX = new RegExp(`(?<![!\\\\])${getImagePattern('Link').slice(1)}`, 'g');

/**
 * Regular expression matching a link written as raw HTML in a Markdown body, capturing its start
 * tag and content. The content can’t contain another link, so it matches in linear time.
 */
const HTML_LINK_REGEX =
  /(<a(?=[\s/>])(?:[^<>"']|"[^"<]*"|'[^'<]*')*>)((?:(?!<a[\s/>])[\s\S])*?)<\/a\s*>/gi;

/**
 * Check whether an image or source element has no file left to show.
 * @param {Element} element Element.
 * @returns {boolean} Result.
 */
const isEmptyElement = ({ localName, attributes }) =>
  ['img', 'source'].includes(localName) &&
  ![...attributes].some(({ name }) => name === 'src' || name === 'srcset');

/**
 * Remove the references to some files from a Markdown body: an image or media element is removed,
 * and a link is replaced with its text. Everything else is kept as written.
 * @param {string} value Markdown.
 * @param {IsUnsavableURL} isUnsavable Function telling which URLs to remove.
 * @returns {string} New value.
 */
const removeMarkdownReferences = (value, isUnsavable) => {
  /** @type {string[]} */
  const images = [];

  let result = value.replace(new RegExp(getImagePattern(), 'g'), (markup, ...args) => {
    const { src } = args.at(-1);

    if (src && isUnsavable(parseMediaSource(src, 'markdown').url)) {
      return REMOVED;
    }

    images.push(markup);

    return `${PLACEHOLDER}${images.length - 1}${PLACEHOLDER}`;
  });

  const withoutImages = result;

  result = result.replace(MARKDOWN_MEDIA_REGEX, (markup, ...args) => {
    const { tag } = args.at(-1);

    // Every image has been set aside, so only a tag can be left
    const element =
      tag &&
      rewriteMediaStartTag({
        value: withoutImages,
        tag,
        index: args.at(-3),
        /**
         * Remove a URL that has to be left out.
         * @param {string} url URL.
         * @returns {null | undefined} `null` to remove it.
         */
        callback: (url) => (isUnsavable(url) ? null : undefined),
      });

    if (!element) {
      return markup;
    }

    return isEmptyElement(element) ? REMOVED : updateStartTag(tag, element);
  });

  const withoutMedia = result;

  result = result.replace(HTML_LINK_REGEX, (markup, startTag, content, index) => {
    const href = parseStartTag(startTag).getAttribute('href');

    if (!href || isInsideTag(withoutMedia, index) || !isUnsavable(href)) {
      return markup;
    }

    return content;
  });

  result = result.replace(MARKDOWN_LINK_REGEX, (markup, ...args) => {
    const { altLink: text = '', srcLink: src } = args.at(-1);
    const emptied = text.includes(REMOVED) && !text.replaceAll(REMOVED, '').trim();
    const unsavable = !!src && isUnsavable(parseMediaSource(src, 'markdown').url);

    // A link around nothing but a removed image goes with it
    if (emptied) {
      return REMOVED;
    }

    return unsavable ? text : markup;
  });

  return result
    .replace(PLACEHOLDER_REGEX, (_match, index) => images[Number(index)])
    .replaceAll(REMOVED, '');
};

/**
 * Remove the references to some files from an HTML body: an image or media source is removed, and
 * a link is replaced with its content.
 * @param {string} value HTML.
 * @param {IsUnsavableURL} isUnsavable Function telling which URLs to remove.
 * @returns {string} New value, or the original one if nothing is removed, as the HTML is otherwise
 * serialized again, which may change its formatting.
 */
const removeHTMLReferences = (value, isUnsavable) => {
  if (!MEDIA_TAG_REGEX.test(value) && !/<a[\s/>]/i.test(value)) {
    return value;
  }

  const template = parseHTMLFragment(value);
  let changed = false;

  template.content.querySelectorAll(MEDIA_TAG_SELECTOR).forEach((element) => {
    if (!updateMediaElementURLs(element, (url) => (isUnsavable(url) ? null : undefined))) {
      return;
    }

    changed = true;

    if (isEmptyElement(element)) {
      const link = element.closest('a');

      element.remove();

      // A link around nothing but a removed image goes with it
      if (link && !link.children.length && !link.textContent?.trim()) {
        link.remove();
      }
    }
  });

  template.content.querySelectorAll('a[href]').forEach((link) => {
    if (isUnsavable(/** @type {string} */ (link.getAttribute('href')))) {
      link.replaceWith(...link.childNodes);
      changed = true;
    }
  });

  return changed ? template.innerHTML : value;
};

/**
 * Remove every blob URL left in a string, e.g. in the syntax of a custom editor component, as it
 * stands for a file that hasn’t been uploaded.
 * @param {string} value Value.
 * @returns {string} New value.
 */
export const removeBlobURLs = (value) => value.replace(getBlobRegex('g'), '');

/**
 * Remove the references to the files that can’t be part of a template from a Markdown or RichText
 * field value, without damaging the rest of the text.
 * @param {object} args Arguments.
 * @param {string} args.value Field value.
 * @param {RichTextValueFormat} args.format Value format, as returned by `getValueFormat()`.
 * @param {IsUnsavableURL} args.isUnsavable Function telling which URLs to remove.
 * @returns {string} New value, or the original one if there’s nothing to remove.
 */
export const removeRichTextReferences = ({ value, format, isUnsavable }) =>
  removeBlobURLs(
    format === 'html'
      ? removeHTMLReferences(value, isUnsavable)
      : removeMarkdownReferences(value, isUnsavable),
  );
