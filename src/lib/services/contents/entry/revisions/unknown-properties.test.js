import { describe, expect, it } from 'vitest';

import { dropUnknownProperties } from './unknown-properties';

/**
 * @import { Field } from '$lib/types/public';
 */

/** @type {Field[]} */
const fields = /** @type {any} */ ([
  { name: 'title', widget: 'string' },
  { name: 'meta', widget: 'object', fields: [{ name: 'a', widget: 'string' }] },
  { name: 'pairs', widget: 'keyvalue' },
  { name: 'open', widget: 'object' },
  { name: 'authors', widget: 'list', fields: [{ name: 'name', widget: 'string' }] },
  {
    name: 'links',
    widget: 'list',
    field: { name: 'link', widget: 'object', fields: [{ name: 'url', widget: 'string' }] },
  },
  {
    name: 'blocks',
    widget: 'list',
    typeKey: 'kind',
    types: [{ name: 'quote', fields: [{ name: 'text', widget: 'string' }] }, { name: 'rule' }],
  },
  {
    name: 'hero',
    widget: 'object',
    types: [{ name: 'image', fields: [{ name: 'src', widget: 'image' }] }],
  },
]);

/**
 * Run the function on a copy of the given content.
 * @param {Record<string, any>} content Content.
 * @param {Record<string, any>} [currentContent] Current content.
 * @returns {{ content: Record<string, any>, dropped: string[] }} Result.
 */
const run = (content, currentContent = {}) => {
  const copy = { ...content };
  const dropped = dropUnknownProperties({ content: copy, currentContent, fields });

  return { content: copy, dropped };
};

describe('dropUnknownProperties', () => {
  it('removes the properties no subfield describes, naming each once', () => {
    const { content, dropped } = run({
      'meta.a': '1',
      'meta.b': '2',
      'authors.0.name': 'x',
      'authors.0.twitter': '@x',
      'authors.1.twitter': '@y',
      'links.0.url': '/',
      'links.0.rel': 'me',
    });

    expect(content).toEqual({ 'meta.a': '1', 'authors.0.name': 'x', 'links.0.url': '/' });
    expect(dropped).toEqual(['meta.b', 'authors.twitter', 'links.rel']);
  });

  it('follows the variable type named in the content', () => {
    const { content, dropped } = run({
      'blocks.0.kind': 'quote',
      'blocks.0.text': 'a',
      'blocks.0.cite': 'b',
      'blocks.1.kind': 'rule',
      'blocks.1.text': 'c',
      'hero.type': 'image',
      'hero.src': 'a.png',
      'hero.alt': 'A',
    });

    expect(Object.keys(content)).toEqual([
      'blocks.0.kind',
      'blocks.0.text',
      'blocks.1.kind',
      'hero.type',
      'hero.src',
    ]);
    expect(dropped).toEqual(['blocks.cite', 'blocks.text', 'hero.alt']);
  });

  it('keeps what the configuration says nothing about', () => {
    const source = {
      unknown: 'a',
      'unknown.b': 'b',
      'title.x': 'c',
      'pairs.key': 'd',
      'open.key': 'e',
      'blocks.0.kind': 'gone',
      'blocks.0.text': 'f',
    };

    expect(run(source)).toEqual({ content: source, dropped: [] });
  });

  it('keeps a property the current content has, in any item', () => {
    const source = { 'authors.1.twitter': '@y' };

    expect(run(source, { 'authors.0.twitter': '@x' })).toEqual({ content: source, dropped: [] });
  });

  it('removes an empty property without naming it', () => {
    expect(run({ 'meta.b': '' })).toEqual({ content: {}, dropped: [] });
  });
});
