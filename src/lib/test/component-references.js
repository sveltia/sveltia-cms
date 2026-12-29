/* eslint-disable jsdoc/require-jsdoc */

/**
 * Fixtures for the tests of the references that editor components make.
 */

import { customComponentRegistry } from '$lib/services/api/registries';

/**
 * Register editor components.
 * @param {...any} definitions Definitions.
 */
export const registerComponents = (...definitions) => {
  definitions.forEach((definition) => {
    customComponentRegistry.set(definition.id, definition);
  });
};

/** A block component referencing an author. */
export const AUTHOR_CARD = {
  id: 'author-card',
  label: 'Author Card',
  fields: [{ name: 'author', label: 'Author', widget: 'relation', collection: 'authors' }],
  pattern: /^::author\[(?<author>[\w-]*)\]$/m,
  toBlock: (/** @type {any} */ { author = '' }) => `::author[${author}]`,
};

/** An inline component referencing an author. */
export const MENTION = {
  id: 'mention',
  label: 'Mention',
  fields: [{ name: 'author', label: 'Mentioned', widget: 'relation', collection: 'authors' }],
  pattern: /@\((?<author>[\w-]+)\)/,
  toBlock: (/** @type {any} */ { author = '' }) => `@(${author})`,
};

/** A component holding a rich text field, without a Relation field of its own. */
export const BOX = {
  id: 'box',
  label: 'Box',
  fields: [{ name: 'body', label: 'Body', widget: 'markdown' }],
  pattern: /^<box>\n(?<body>[\s\S]*?)\n<\/box>$/m,
  toBlock: (/** @type {any} */ { body = '' }) => `<box>\n${body}\n</box>`,
};

/** A component with HTML syntax referencing an author. */
export const HTML_CARD = {
  id: 'html-card',
  label: 'HTML Card',
  fields: [{ name: 'author', label: 'Author', widget: 'relation', collection: 'authors' }],
  pattern: /^<x-card data-author="(?<author>[\w-]*)"><\/x-card>$/m,
  toBlock: (/** @type {any} */ { author = '' }) => `<x-card data-author="${author}"></x-card>`,
  htmlSelector: 'x-card',
  fromBlockHTML: (/** @type {HTMLElement} */ element) => ({ author: element.dataset.author }),
  toBlockHTML: (/** @type {any} */ { author = '' }) => `<x-card data-author="${author}"></x-card>`,
};
