import { getBlobRegex } from '@sveltia/utils/file';

import { getImagePattern } from '$lib/services/contents/fields/rich-text/constants';
import { removeRichTextMedia } from '$lib/services/contents/fields/rich-text/previews/media-removal';
import {
  MARKDOWN_IMAGE_REGEX,
  parseMediaSource,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';
import { isInsideTag, parseHTMLFragment, parseStartTag } from '$lib/services/utils/html';

/**
 * @import { MediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';
 * @import { RichTextValueFormat } from '$lib/types/public';
 */

/**
 * Function telling whether the file a URL refers to has to be left out.
 * @typedef {(url: string) => boolean} IsUnsavableURL
 */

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
 * Replace the links to some files in a Markdown body with their text. Everything else is kept as
 * written.
 * @param {string} value Markdown.
 * @param {IsUnsavableURL} isUnsavable Function telling which links to replace.
 * @returns {string} New value.
 */
const removeMarkdownLinks = (value, isUnsavable) => {
  /** @type {string[]} */
  const images = [];

  const withoutImages = value.replace(MARKDOWN_IMAGE_REGEX, (markup) => {
    images.push(markup);

    return `${PLACEHOLDER}${images.length - 1}${PLACEHOLDER}`;
  });

  return withoutImages
    .replace(HTML_LINK_REGEX, (markup, startTag, content, index) => {
      const href = parseStartTag(startTag).getAttribute('href');

      return href && !isInsideTag(withoutImages, index) && isUnsavable(href) ? content : markup;
    })
    .replace(MARKDOWN_LINK_REGEX, (markup, ...args) => {
      const { altLink: text, srcLink: src } = args.at(-1);

      return src && isUnsavable(parseMediaSource(src, 'markdown').url) ? text : markup;
    })
    .replace(PLACEHOLDER_REGEX, (_match, index) => images[Number(index)]);
};

/**
 * Replace the links to some files in an HTML body with their content.
 * @param {string} value HTML.
 * @param {IsUnsavableURL} isUnsavable Function telling which links to replace.
 * @returns {string} New value, or the original one if there’s no such link, as the HTML is
 * otherwise serialized again, which may change its formatting.
 */
const removeHTMLLinks = (value, isUnsavable) => {
  if (!/<a[\s/>]/i.test(value)) {
    return value;
  }

  const template = parseHTMLFragment(value);

  const links = [...template.content.querySelectorAll('a[href]')].filter((link) =>
    isUnsavable(/** @type {string} */ (link.getAttribute('href'))),
  );

  links.forEach((link) => {
    link.replaceWith(...link.childNodes);
  });

  return links.length ? template.innerHTML : value;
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
 * field value: an image or other media is removed, and a link is replaced with its text.
 * @param {object} args Arguments.
 * @param {string} args.value Field value.
 * @param {RichTextValueFormat} args.format Value format, as returned by `getValueFormat()`.
 * @param {IsUnsavableURL} args.isUnsavable Function telling which URLs to remove.
 * @returns {string} New value, or the original one if there’s nothing to remove.
 */
export const removeRichTextReferences = ({ value, format, isUnsavable }) => {
  // The links go first, as an image cut between a `!` and a link would turn the link into an image
  const withoutLinks =
    format === 'html'
      ? removeHTMLLinks(value, isUnsavable)
      : removeMarkdownLinks(value, isUnsavable);

  return removeBlobURLs(
    removeRichTextMedia({
      value: withoutLinks,
      format,
      /**
       * Check whether a media URL has to be left out.
       * @param {MediaSource} source Media URL.
       * @returns {boolean} Result.
       */
      isRemovable: ({ url }) => isUnsavable(url),
    }),
  );
};
