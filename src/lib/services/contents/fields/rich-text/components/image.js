import { _ } from '@sveltia/i18n';

import { createRichTextImageFields } from '$lib/services/config/image-fields';
import {
  escapeImageAttr,
  getImageAttributes,
  getImageTagEnd,
  getImageTagPattern,
  needsImageHTML,
  parseImageElement,
  toImageHTML,
} from '$lib/services/contents/fields/rich-text/components/image-attributes';
import {
  escapeAlt,
  escapeTitle,
  unescapeTitle,
} from '$lib/services/contents/fields/rich-text/components/utils';
import {
  getFigurePattern,
  getImageHTMLPattern,
  getImageTitle,
  IMAGE_OR_LINKED_IMAGE_REGEX,
  IMAGE_REGEX,
  LINK_TAG_PATTERN,
} from '$lib/services/contents/fields/rich-text/constants';
import { sanitizeRichTextHTML } from '$lib/services/contents/fields/rich-text/sanitize';
import { getOrCreate } from '$lib/services/utils/cache';
import { escapeAttr } from '$lib/services/utils/string';

/**
 * @import {
 * EditorComponentDefinition,
 * Field,
 * MarkdownField,
 * RichTextField,
 * } from '$lib/types/public';
 */

/**
 * `image_fields` option of a RichText or Markdown field.
 * @typedef {NonNullable<(MarkdownField | RichTextField)['image_fields']>} ImageFieldsOption
 */

/**
 * Get the image field values from an `<img>` element.
 * @param {Element} img Image element.
 * @returns {{ src: string, alt: string, title: string }} Values.
 */
const getImageProps = (img) => ({
  src: img.getAttribute('src') ?? '',
  alt: img.getAttribute('alt') ?? '',
  title: img.getAttribute('title') ?? '',
});

/**
 * Create an `<img>` element from the image field values. The values are set as attributes, so they
 * don’t have to be escaped.
 * @param {Record<string, any>} props Field values.
 * @returns {HTMLImageElement | string} Element, or an empty string if the source is not set.
 */
const createImageElement = ({ src = '', alt = '', title = '' }) => {
  if (!src) {
    return '';
  }

  const img = document.createElement('img');

  img.setAttribute('src', src);
  // The alt text is always there for accessibility, even if empty
  img.setAttribute('alt', alt);

  if (title) {
    img.setAttribute('title', title);
  }

  return img;
};

/**
 * Create the Markdown image syntax from the image field values.
 * @param {Record<string, any>} props Field values.
 * @returns {string} Markdown, or an empty string if the source is not set.
 */
const toImageMarkdown = ({ src = '', alt = '', title = '' }) =>
  src ? `![${escapeAlt(alt)}](${src}${title ? ` "${escapeTitle(title)}"` : ''})` : '';

/**
 * Create the HTML of an image preview from the image field values.
 * @param {Record<string, any>} props Field values.
 * @returns {string} HTML.
 */
const toImagePreview = ({ src = '', alt = '', title = '' }) =>
  `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" title="${escapeAttr(title)}">`;

/**
 * Get the image field values from a `<figure>` element holding an image, which can be wrapped in a
 * link, and its caption, e.g. `<figure><img src="a.jpg" alt=""><figcaption>…</figcaption>
 * </figure>`.
 * @param {Element} figure Figure element.
 * @param {object} [options] Options.
 * @param {boolean} [options.linked] Whether the image can be wrapped in a link.
 * @returns {Record<string, string> | undefined} Values, or `undefined` if the element doesn’t hold
 * just an image and a caption.
 */
const getFigureProps = (figure, { linked = false } = {}) => {
  const [content, figcaption, ...rest] = figure.children;

  // Text outside the image and the caption would be lost, so such a figure is left as it is
  const hasOtherText = [...figure.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim(),
  );

  if (!content || figcaption?.localName !== 'figcaption' || rest.length || hasOtherText) {
    return undefined;
  }

  const anchor =
    linked &&
    content.localName === 'a' &&
    content.children.length === 1 &&
    !content.textContent?.trim()
      ? content
      : undefined;

  const img = anchor ? anchor.children[0] : content;

  if (img.localName !== 'img') {
    return undefined;
  }

  const props = { ...getImageProps(img), caption: figcaption.innerHTML.trim() };

  return linked ? { ...props, link: anchor?.getAttribute('href') ?? '' } : props;
};

/**
 * Get the image field values from a Markdown image matched with `IMAGE_REGEX`, or a Markdown image
 * or linked image matched with `IMAGE_OR_LINKED_IMAGE_REGEX`.
 * @param {RegExpMatchArray} match Match.
 * @param {object} [options] Options.
 * @param {boolean} [options.linked] Whether the image can be wrapped in a link, which adds the
 * Link field.
 * @returns {Record<string, string>} Values.
 */
const getImageMatchProps = ({ groups = {} }, { linked = false } = {}) => {
  const suffix = groups.src2 !== undefined ? '2' : '';

  const props = {
    src: (groups[`src${suffix}`] ?? '').trim(),
    alt: unescapeTitle(groups[`alt${suffix}`] ?? '').trim(),
    title: unescapeTitle(getImageTitle(groups, suffix)?.title ?? '').trim(),
  };

  return linked ? { ...props, link: (groups.link ?? '').trim() } : props;
};

/**
 * Check whether an image in a `<figure>` element, or the link around it, has an attribute that the
 * image fields don’t cover, which would be lost once the element is written back.
 * @param {Element} figure Figure element.
 * @returns {boolean} Result.
 */
const hasOtherAttributes = (figure) =>
  [...figure.querySelectorAll(':scope > img, :scope > a, :scope > a > img')].some((element) =>
    [...element.attributes].some(
      ({ name }) =>
        !(element.localName === 'a' ? ['href'] : ['src', 'alt', 'title']).includes(name),
    ),
  );

/**
 * Get the image field values from a Markdown image, or a `<figure>` element matched with
 * {@link getFigurePattern}.
 * @param {RegExpMatchArray} match Match.
 * @param {object} [options] Options.
 * @param {boolean} [options.linked] Whether the image can be wrapped in a link.
 * @returns {Record<string, any>} Values.
 * @throws {Error} When the element has an attribute that would be lost, so it’s left as raw HTML.
 */
const getMatchProps = (match, { linked = false } = {}) => {
  if (match.groups?.figureContent === undefined) {
    return getImageMatchProps(match, { linked });
  }

  // The pattern makes sure the element holds an image and a caption
  const { body } = new DOMParser().parseFromString(match[0], 'text/html');
  const figure = /** @type {Element} */ (body.firstElementChild);

  if (hasOtherAttributes(figure)) {
    throw new Error('The image has an unsupported attribute');
  }

  const props = /** @type {Record<string, string>} */ (getFigureProps(figure, { linked }));

  // Keep the caption as written rather than as the parser serializes it, e.g. `&` as `&amp;`, so
  // the figure is written back unchanged
  return { ...props, caption: /** @type {string} */ (match.groups.caption) };
};

/**
 * Replace the line breaks in a caption with a space, as a figure is written on a single line.
 * @param {string} caption Caption HTML.
 * @returns {string} Caption on a single line.
 */
const toSingleLine = (caption) => String(caption).replace(/\s*\n\s*/g, ' ');

/**
 * Wrap the HTML of an image in a link and a `<figure>` element with a caption, if it has them.
 * @param {string} img HTML of the image.
 * @param {{ link?: string, caption?: string, html?: string }} props Field values.
 * @returns {string} HTML, on a single line.
 */
const wrapImageHTML = (img, { link, caption, html }) => {
  const content = link ? `<a href="${escapeImageAttr(link, { html })}">${img}</a>` : img;

  return caption
    ? `<figure>${content}<figcaption>${toSingleLine(caption)}</figcaption></figure>`
    : content;
};

/**
 * Create the HTML of an image with a caption, which Markdown has no syntax for.
 * @param {Record<string, any>} props Field values.
 * @returns {string} HTML.
 */
const toFigureHTML = ({ src = '', alt = '', title = '', link, caption }) =>
  wrapImageHTML(
    `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"${
      title ? ` title="${escapeAttr(title)}"` : ''
    }>`,
    { link, caption },
  );

/**
 * Wrap the given image or linked image element in a `<figure>` element with a caption.
 * @param {HTMLElement} content Image or link element.
 * @param {string} caption Caption HTML.
 * @returns {HTMLElement} Figure element.
 */
const createFigureElement = (content, caption) => {
  const figure = document.createElement('figure');
  const figcaption = document.createElement('figcaption');
  const template = document.createElement('template');

  // The caption is sanitized before being added to the document, where an image in it would load.
  // This element is saved as content with `toBlockHTML`, so its links are left as written
  template.innerHTML = sanitizeRichTextHTML(caption, {}, { openLinksInNewTab: false });
  figcaption.append(template.content);
  figure.append(content, figcaption);

  return figure;
};

/**
 * Wrap an image element in a link and a `<figure>` element with a caption, if it has them.
 * @param {HTMLImageElement} img Image element.
 * @param {{ link?: string, caption?: string }} props Field values.
 * @returns {HTMLElement} Element.
 */
const wrapImageElement = (img, { link, caption }) => {
  /** @type {HTMLElement} */
  let content = img;

  if (link) {
    content = document.createElement('a');
    content.setAttribute('href', link);
    content.append(img);
  }

  return caption ? createFigureElement(content, caption) : content;
};

/**
 * English labels of the built-in image components, localized in `getImageComponentDefs()`.
 * @type {Record<string, string>}
 */
const IMAGE_COMPONENT_LABELS = {
  image: 'Image',
  src: 'Source',
  alt: 'Alt Text',
  title: 'Title',
  link: 'Link',
  caption: 'Caption',
};

/**
 * Get the English label of the built-in image components or one of their fields.
 * @param {string} key Key in {@link IMAGE_COMPONENT_LABELS}.
 * @returns {string} Label.
 */
const getEnglishImageLabel = (key) => IMAGE_COMPONENT_LABELS[key];

/**
 * Get the ID of a built-in image component.
 * @param {object} args Arguments.
 * @param {boolean} args.linked Whether the image can be wrapped in a link.
 * @param {boolean} args.captioned Whether the image can have a caption.
 * @returns {string} ID: `image`, `linked-image`, `uncaptioned-image` or `uncaptioned-linked-image`.
 */
export const getImageComponentId = ({ linked, captioned }) =>
  `${captioned ? '' : 'uncaptioned-'}${linked ? 'linked-image' : 'image'}`;

/**
 * Variants of the built-in image components.
 */
const IMAGE_COMPONENT_VARIANTS = [false, true].flatMap((captioned) =>
  [false, true].map((linked) => ({ linked, captioned })),
);

/**
 * IDs of all the built-in image components.
 */
export const IMAGE_COMPONENT_IDS = IMAGE_COMPONENT_VARIANTS.map(getImageComponentId);

/**
 * Create the definition of a built-in image component. The linked image component, enabled with
 * the `linked_images` option, is the image component with a link around the image. The uncaptioned
 * components, enabled by disabling the `captioned_images` option, have no Caption field and leave
 * an HTML `<figure>` element as it is.
 * @param {object} args Arguments.
 * @param {boolean} args.linked Whether the image can be wrapped in a link.
 * @param {boolean} [args.captioned] Whether the image can have a caption.
 * @param {(key: string) => string} args.getLabel Function to get the label of the component or a
 * field, given its key in {@link IMAGE_COMPONENT_LABELS}.
 * @returns {EditorComponentDefinition} Definition.
 */
const createImageComponentDef = ({ linked, captioned = true, getLabel }) => ({
  /* eslint-disable jsdoc/require-jsdoc */
  id: getImageComponentId({ linked, captioned }),
  label: getLabel('image'),
  fields: [
    { name: 'src', label: getLabel('src'), widget: 'image' },
    { name: 'alt', label: getLabel('alt'), required: false },
    { name: 'title', label: getLabel('title'), required: false },
    ...(linked ? [{ name: 'link', label: getLabel('link'), required: false }] : []),
    ...(captioned ? [{ name: 'caption', label: getLabel('caption'), required: false }] : []),
  ],
  pattern: new RegExp(
    [
      ...(captioned ? [getFigurePattern({ linked })] : []),
      (linked ? IMAGE_OR_LINKED_IMAGE_REGEX : IMAGE_REGEX).source,
    ].join('|'),
  ),
  fromBlock: (match) => getMatchProps(match, { linked }),
  toBlock: (props) => {
    const link = linked ? (props.link ?? '') : '';
    const img = toImageMarkdown(props);

    if (img && props.caption) {
      return toFigureHTML({ ...props, link });
    }

    return img && link ? `[${img}](${link})` : img;
  },
  toPreview: (props) => {
    const link = linked ? (props.link ?? '') : '';

    if (props.src && props.caption) {
      return toFigureHTML({ ...props, link });
    }

    return wrapImageHTML(toImagePreview(props), { link });
  },
  // An image with a caption, an image within a link that has nothing else, or a bare image
  htmlSelector: [
    ...(captioned ? ['figure'] : []),
    ...(linked ? ['a:has(> img:only-child)'] : []),
    'img',
  ].join(', '),
  fromBlockHTML: (element) => {
    if (element.localName === 'figure') {
      return getFigureProps(element, { linked });
    }

    if (element.localName === 'img') {
      return linked ? { ...getImageProps(element), link: '' } : getImageProps(element);
    }

    // A selector cannot tell if a link has any text besides the image
    if (element.textContent?.trim()) {
      return undefined;
    }

    return {
      // The selector makes sure the link has an image
      ...getImageProps(/** @type {Element} */ (element.querySelector('img'))),
      link: element.getAttribute('href') ?? '',
    };
  },
  toBlockHTML: (props) => {
    const link = linked ? (props.link ?? '') : '';
    const img = createImageElement(props);

    return img && wrapImageElement(/** @type {HTMLImageElement} */ (img), { ...props, link });
  },
  /* eslint-enable jsdoc/require-jsdoc */
});

/**
 * Get the image field values from an element holding an image, for the image component with the
 * `image_fields` option: an `<img>` element, a link around one, or a `<figure>` element with a
 * caption.
 * @param {Element} element Element.
 * @param {string[]} properties Names of the component’s fields.
 * @returns {{ props: Record<string, any>, complete: boolean } | undefined} Values, and whether they
 * cover everything the element has. `undefined` if the element holds anything else.
 */
const getImageElementProps = (element, properties) => {
  const figureProps =
    element.localName === 'figure' ? getFigureProps(element, { linked: true }) : undefined;

  const img = element.localName === 'img' ? element : element.querySelector('img');

  if (
    !img ||
    (element.localName === 'figure' && !figureProps) ||
    // A selector cannot tell if a link has any text besides the image
    (element.localName === 'a' && element.textContent?.trim())
  ) {
    return undefined;
  }

  const closestAnchor = img.closest('a');
  // A link around the element itself isn’t part of it, like one holding some text as well
  const anchor = closestAnchor && element.contains(closestAnchor) ? closestAnchor : undefined;
  const { props, complete } = parseImageElement(img, properties);

  return {
    props: {
      ...props,
      link: anchor?.getAttribute('href') ?? '',
      caption: figureProps?.caption ?? '',
    },
    complete: complete && [...(anchor?.attributes ?? [])].every(({ name }) => name === 'href'),
  };
};

/**
 * Create the definition of the built-in image component for a field with the `image_fields` option.
 * An image is written in Markdown as long as it has a syntax for all the properties it has, so an
 * existing image stays as it is until one is added. One already in HTML stays in HTML.
 * @param {object} args Arguments.
 * @param {string} args.id Component ID.
 * @param {string} args.label Label.
 * @param {Field[]} args.fields Fields, named after the properties.
 * @returns {EditorComponentDefinition} Definition.
 */
const createCustomImageComponentDef = ({ id, label, fields }) => {
  const properties = fields.map(({ name }) => name);
  const imagePattern = getImageTagPattern(properties);
  // The labels aren’t used
  const defaultDef = createImageComponentDef({ linked: true, getLabel: getEnglishImageLabel });

  return {
    /* eslint-disable jsdoc/require-jsdoc */
    ...defaultDef,
    id,
    label,
    fields,
    pattern: new RegExp(
      [
        getFigurePattern({ linked: true, imagePattern, linkPattern: LINK_TAG_PATTERN }),
        getImageHTMLPattern(imagePattern),
        IMAGE_OR_LINKED_IMAGE_REGEX.source,
      ]
        // The first group of each pattern tells which one has matched
        .join('|'),
    ),
    fromBlock: (match) => {
      const { figureContent, imageHTML, caption } =
        /** @type {Record<string, string | undefined>} */ (match.groups);

      if (figureContent === undefined && imageHTML === undefined) {
        return getImageMatchProps(match, { linked: true });
      }

      const { body } = new DOMParser().parseFromString(match[0], 'text/html');

      const { props, complete } =
        // The pattern makes sure the element holds an image
        /** @type {NonNullable<ReturnType<typeof getImageElementProps>>} */ (
          getImageElementProps(/** @type {Element} */ (body.firstElementChild), properties)
        );

      // Leave the element as raw HTML rather than lose an attribute
      if (!complete) {
        throw new Error('The image has an unsupported attribute');
      }

      // Keep the caption as written rather than as the parser serializes it
      return { ...props, caption: caption ?? '', html: getImageTagEnd(match[0]) };
    },
    toBlock: (props) => {
      const { src, caption } = props;

      if (!src) {
        return '';
      }

      return caption || needsImageHTML(props)
        ? wrapImageHTML(toImageHTML(props), props)
        : defaultDef.toBlock(props);
    },
    toPreview: (props) => wrapImageHTML(toImageHTML(props), props),
    // Like any other attribute the editor doesn’t use in HTML, an unsupported one is dropped
    fromBlockHTML: (element) => getImageElementProps(element, properties)?.props,
    toBlockHTML: (props) => {
      if (!props.src) {
        return '';
      }

      const img = document.createElement('img');

      getImageAttributes(props).forEach(([name, value]) => {
        img.setAttribute(name, value);
      });

      return wrapImageElement(img, props);
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};

/**
 * `image_fields` options in use, each with a component of its own, keyed by the option in JSON. The
 * component ID is the position, as it’s all there is to find the definition by.
 * @type {Map<string, { id: string, items: ImageFieldsOption }>}
 */
const customImageComponents = new Map();

/**
 * Get the ID of the built-in image component for a field with the `image_fields` option. The fields
 * with the same option share the component.
 * @param {ImageFieldsOption} items Option value.
 * @returns {string} ID, e.g. `custom-image-1`.
 */
export const getCustomImageComponentId = (items) =>
  getOrCreate(
    customImageComponents,
    // A regular expression, given in a configuration in JavaScript, would otherwise be left out
    JSON.stringify(items, (_key, value) => (value instanceof RegExp ? String(value) : value)),
    () => ({ id: `custom-image-${customImageComponents.size + 1}`, items }),
  ).id;

/**
 * Check whether the given component is the built-in image component for a field with the
 * `image_fields` option.
 * @param {string} id Component ID.
 * @returns {boolean} Result.
 */
export const isCustomImageComponentId = (id) => /^custom-image-\d+$/.test(id);

/**
 * Check whether the given component is a built-in image component of any kind.
 * @param {string} id Component ID.
 * @returns {boolean} Result.
 */
export const isImageComponentId = (id) =>
  IMAGE_COMPONENT_IDS.includes(id) || isCustomImageComponentId(id);

/**
 * Built-in image component definition. The labels are localized in `getImageComponentDefs()`.
 * @type {EditorComponentDefinition}
 * @see https://decapcms.org/docs/widgets/#Markdown
 * @see https://sveltiacms.app/docs/fields/richtext
 */
export const IMAGE_COMPONENT = createImageComponentDef({
  linked: false,
  getLabel: getEnglishImageLabel,
});

/**
 * Built-in linked image component definition. The labels are localized in
 * `getImageComponentDefs()`.
 * @type {EditorComponentDefinition}
 */
export const LINKED_IMAGE_COMPONENT = createImageComponentDef({
  linked: true,
  getLabel: getEnglishImageLabel,
});

/**
 * Get the localized label of the built-in image components or one of their fields.
 * @param {string} key Key in {@link IMAGE_COMPONENT_LABELS}.
 * @returns {string} Label.
 */
const getLocalizedImageLabel = (key) => _(`editor_components.${key}`);

/**
 * Get the definitions of the built-in image components with localized labels.
 * @returns {EditorComponentDefinition[]} Definitions.
 */
export const getImageComponentDefs = () =>
  IMAGE_COMPONENT_VARIANTS.map((variant) => ({
    ...createImageComponentDef({ ...variant, getLabel: getLocalizedImageLabel }),
    icon: 'image',
    trigger: /** @type {'button'} */ ('button'),
  }));

/**
 * Get the definition of the built-in image component for a field with the `image_fields` option.
 * @param {string} id Component ID, as returned by {@link getCustomImageComponentId}.
 * @returns {EditorComponentDefinition | undefined} Definition with localized labels, or `undefined`
 * if there’s no such component.
 */
export const getCustomImageComponentDef = (id) => {
  const component = customImageComponents.values().find((c) => c.id === id);

  return component
    ? {
        ...createCustomImageComponentDef({
          id,
          label: getLocalizedImageLabel('image'),
          fields: createRichTextImageFields(component.items, (property) =>
            _(`image_properties.${property}`),
          ),
        }),
        icon: 'image',
        trigger: 'button',
      }
    : undefined;
};
