// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, it } from 'vitest';

import { callWithEmptyProps, createPastedElementImporter, getTagName } from './dom-import.js';

/**
 * Create an element from the given HTML.
 * @param {string} html HTML.
 * @returns {HTMLElement} Element.
 */
const createElement = (html) => {
  const template = document.createElement('template');

  template.innerHTML = html;

  return /** @type {HTMLElement} */ (template.content.firstElementChild);
};

describe('getTagName', () => {
  it('should get the tag of an element preview', () => {
    expect(getTagName(document.createElement('figure'), undefined)).toBe('figure');
  });

  it('should get the tag of a string preview', () => {
    expect(getTagName(' <img src="">', '![]()')).toBe('img');
  });

  it('should fall back to the tag of the block', () => {
    expect(getTagName('Preview', '<aside></aside>')).toBe('aside');
    expect(getTagName('Preview', undefined)).toBeUndefined();
  });

  it('should return undefined for a React element or no preview', () => {
    expect(getTagName({ type: 'div', props: {} }, '<div></div>')).toBeUndefined();
    expect(getTagName(undefined, '<div></div>')).toBeUndefined();
  });
});

describe('callWithEmptyProps', () => {
  it('should call the method with empty values and the other arguments', () => {
    expect(callWithEmptyProps((props, a) => [props, a], [1])).toEqual([{}, 1]);
  });

  it('should return undefined for a missing or throwing method', () => {
    expect(callWithEmptyProps(undefined)).toBeUndefined();
    expect(callWithEmptyProps((props) => props.missing.trim())).toBeUndefined();
  });
});

describe('createPastedElementImporter', () => {
  // The File Link example in the documentation, which has no HTML syntax (#1225)
  const fileLinkDef = {
    id: 'file-link',
    label: 'File Link',
    fields: [
      { name: 'file', label: 'File', widget: 'file' },
      { name: 'text', label: 'Text to Display' },
    ],
    pattern: /<a href="([^"]+?)" data-file-link>([^\n]+?)<\/a>/,
    fromBlock: (match) => ({ file: decodeURI(match[1]), text: match[2] }),
    toBlock: (data) => `<a href="${data.file}" data-file-link>${data.text}</a>`,
    toPreview: (data) => `<a href="${data.file}" data-file-link>${data.text}</a>`,
  };

  it('should return undefined if the element cannot be guessed', () => {
    expect(
      createPastedElementImporter({ ...fileLinkDef, toPreview: () => 'Text', toBlock: () => '' }),
    ).toBeUndefined();
  });

  it('should leave a plain link to the editor', () => {
    const { tagName, getProps } = createPastedElementImporter(fileLinkDef);

    expect(tagName).toBe('a');
    expect(getProps(createElement('<a href="https://example.com/">Example</a>'))).toBeUndefined();
  });

  it('should get the values of an element whose whole HTML matches the pattern', () => {
    // Without the HTML syntax, the pattern has to match the HTML as the browser serializes it
    const { getProps } = createPastedElementImporter({
      ...fileLinkDef,
      pattern: /<a href="([^"]+?)" data-file-link="">([^\n]+?)<\/a>/gy,
    });

    const element = createElement('<a href="/my%20report.pdf" data-file-link>Report</a>');

    expect(getProps(element)).toEqual({ file: '/my report.pdf', text: 'Report' });
    // The pattern is neither global nor sticky, so it matches again
    expect(getProps(element)).toEqual({ file: '/my report.pdf', text: 'Report' });
    // An element that only contains a match is not an instance
    expect(getProps(createElement(`<span>${element.outerHTML}</span>`))).toBeUndefined();
  });

  it('should get the values from the primitive properties of the element', () => {
    const { tagName, getProps } = createPastedElementImporter({
      id: 'photo',
      label: 'Photo',
      fields: [
        { name: 'alt', label: 'Alt' },
        { name: 'width', label: 'Width', widget: 'number' },
        { name: 'hidden', label: 'Hidden', widget: 'boolean' },
      ],
      pattern: /!\[(.*?)\]\((.*?)\)/,
      toBlock: ({ alt }) => `![${alt}]()`,
      toPreview: () => '<img alt="">',
    });

    expect(tagName).toBe('img');
    expect(getProps(createElement('<img alt="A" width="10">'))).toEqual({
      alt: 'A',
      width: 10,
      hidden: false,
    });
  });

  it('should not take a method or an object of the element as a field value', () => {
    const def = {
      id: 'box',
      label: 'Box',
      fields: [{ name: 'title', label: 'Title' }],
      pattern: /^:::box$/,
      toBlock: () => ':::box',
      toPreview: () => '<div></div>',
    };

    const element = createElement('<div title="T">Text</div>');

    expect(createPastedElementImporter(def).getProps(element)).toEqual({ title: 'T' });

    ['click', 'style'].forEach((name) => {
      expect(
        createPastedElementImporter({
          ...def,
          fields: [...def.fields, { name, label: name }],
        }).getProps(element),
      ).toBeUndefined();
    });
  });

  it('should not convert an element to a component without fields', () => {
    const { getProps } = createPastedElementImporter({
      id: 'divider',
      label: 'Divider',
      fields: [],
      pattern: /^---divider---$/,
      toBlock: () => '---divider---',
      toPreview: () => '<div class="divider"></div>',
    });

    expect(getProps(createElement('<div>Pasted text</div>'))).toBeUndefined();
  });

  it('should leave an element to the editor if fromBlock throws', () => {
    const { getProps } = createPastedElementImporter({
      ...fileLinkDef,
      pattern: /<a href="([^"]+?)">([^\n]+?)<\/a>/,
    });

    expect(getProps(createElement('<a href="/a%E0.pdf">A</a>'))).toBeUndefined();
  });
});
