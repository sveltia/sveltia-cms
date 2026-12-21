/* eslint-disable jsdoc/require-jsdoc */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';

import { getFieldSyntax } from './syntax.js';
import { mdxEditorSyntax } from './syntaxes/mdx';

/**
 * Create an entry draft for a file with the given configuration.
 * @param {Record<string, any>} file File configuration.
 * @param {Record<string, any>} [draft] Other draft properties.
 * @returns {any} Draft.
 */
const createDraft = (file, draft = {}) => ({ collection: { _file: file }, ...draft });

/**
 * Check a field.
 * @param {any} draft Entry draft.
 * @param {Record<string, any>} [config] Field options.
 * @param {string} [keyPath] Key path.
 * @returns {boolean} Whether the field keeps MDX intact.
 */
const check = (draft, config = {}, keyPath = 'body') =>
  getFieldSyntax({
    fieldConfig: /** @type {any} */ ({ name: 'body', widget: 'richtext', ...config }),
    keyPath,
    draft,
  }) === mdxEditorSyntax;

describe('getFieldSyntax()', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
  });

  it('follows the file extension for the body', () => {
    const mdx = createDraft({ extension: 'mdx' });

    expect(check(mdx)).toBe(true);
    expect(check(mdx, { widget: 'markdown' })).toBe(true);
    expect(check(mdx, {}, 'body:c12:text')).toBe(true);
    expect(check(mdx, {}, 'summary')).toBe(false);
    expect(check(createDraft({ extension: 'md' }))).toBe(false);
    expect(check({ collection: {} })).toBe(false);
    expect(check(undefined)).toBe(false);
  });

  it('follows the file extension if the field the component is in can’t be found', () => {
    const draft = createDraft({ extension: 'mdx' });

    expect(getFieldSyntax({ fieldConfig: undefined, keyPath: 'body:c1:a', draft })).toBe(
      mdxEditorSyntax,
    );
  });

  it('follows the key of the body field', () => {
    const draft = createDraft({ extension: 'mdx', bodyField: { key: 'content' } });

    expect(check(draft, {}, 'content')).toBe(true);
    expect(check(draft)).toBe(false);
  });

  it('follows the file of a collection, or the index file', () => {
    expect(
      check({ collection: { _file: {} }, collectionFile: { _file: { extension: 'mdx' } } }),
    ).toBe(true);

    const file = { extension: 'md', indexFile: { extension: 'mdx' } };

    expect(check(createDraft(file))).toBe(false);
    expect(check(createDraft(file, { isIndexFile: true }))).toBe(true);
    expect(check(createDraft({ extension: 'mdx' }, { isIndexFile: true }))).toBe(true);
  });

  it('prefers the format option', () => {
    const mdx = createDraft({ extension: 'mdx' });
    const md = createDraft({ extension: 'md' });

    expect(check(mdx, { format: 'markdown' })).toBe(false);
    expect(check(md, { format: 'mdx' }, 'summary')).toBe(true);
    expect(check(undefined, { format: 'mdx' })).toBe(true);
    // The Markdown field type doesn’t support the option
    expect(check(md, { widget: 'markdown', format: 'mdx' })).toBe(false);

    cmsConfig.current = /** @type {any} */ ({ field_defaults: { richtext: { format: 'mdx' } } });
    expect(check(md)).toBe(true);
    expect(check(md, { format: 'markdown' })).toBe(false);
  });
});

describe('getFieldSyntax() with a registered syntax', () => {
  const liquid = { name: 'liquid', startCharacters: '{', readToken: () => null };
  const md = createDraft({ extension: 'md' });
  const mdx = createDraft({ extension: 'mdx' });

  /**
   * Get the syntax of a field.
   * @param {Record<string, any>} config Field options.
   * @param {any} [draft] Entry draft.
   * @param {string} [widget] Field type.
   * @returns {any} Syntax.
   */
  const getSyntax = (config, draft = md, widget = 'richtext') =>
    getFieldSyntax({
      fieldConfig: /** @type {any} */ ({ name: 'body', widget, ...config }),
      keyPath: 'body',
      draft,
    });

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
    customEditorSyntaxRegistry.clear();
    customEditorSyntaxRegistry.set('liquid', liquid);
  });

  afterEach(() => {
    customEditorSyntaxRegistry.clear();
    vi.restoreAllMocks();
  });

  it('returns the syntax registered with the name', () => {
    expect(getSyntax({ format: 'liquid' })).toBe(liquid);
    expect(getSyntax({ format: 'liquid' }, undefined)).toBe(liquid);
  });

  it('finds a syntax registered after the first lookup', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    customEditorSyntaxRegistry.delete('liquid');
    expect(getSyntax({ format: 'liquid' })).toBeUndefined();
    customEditorSyntaxRegistry.set('liquid', liquid);
    expect(getSyntax({ format: 'liquid' })).toBe(liquid);
  });

  it('takes the format from the field defaults', () => {
    cmsConfig.current = /** @type {any} */ ({ field_defaults: { richtext: { format: 'liquid' } } });
    expect(getSyntax({})).toBe(liquid);
    expect(getSyntax({ format: 'mdx' })).toBe(mdxEditorSyntax);
    expect(getSyntax({ format: 'html' })).toBeUndefined();
  });

  it('prefers the format to the extension of the file', () => {
    expect(getSyntax({}, mdx)).toBe(mdxEditorSyntax);
    expect(getSyntax({ format: 'liquid' }, mdx)).toBe(liquid);
    expect(getSyntax({ format: 'markdown' }, mdx)).toBeUndefined();
    expect(getSyntax({ format: 'html' }, mdx)).toBeUndefined();
  });

  it('ignores the option for the Markdown field type', () => {
    expect(getSyntax({ format: 'liquid' }, md, 'markdown')).toBeUndefined();
  });

  it('warns once about an unknown syntax and falls back to plain Markdown', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(getSyntax({ format: 'unknown' })).toBeUndefined();
    expect(getSyntax({ format: 'unknown' }, mdx)).toBeUndefined();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'The “unknown” format of a RichText field isn’t a syntax registered with ' +
        '`CMS.registerEditorSyntax()`, so the field is edited as plain Markdown',
    );
  });
});

describe('getFieldSyntax() with the `extensions` option of a syntax', () => {
  const mdsvex = {
    name: 'mdsvex',
    startCharacters: '{',
    readToken: () => null,
    extensions: ['svx'],
  };

  const svx = createDraft({ extension: 'svx' });

  /**
   * Get the syntax of a field.
   * @param {any} draft Entry draft.
   * @param {Record<string, any>} [config] Field options.
   * @param {string} [keyPath] Key path.
   * @returns {any} Syntax.
   */
  const getSyntax = (draft, config = {}, keyPath = 'body') =>
    getFieldSyntax({
      fieldConfig: /** @type {any} */ ({ name: 'body', widget: 'richtext', ...config }),
      keyPath,
      draft,
    });

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
    customEditorSyntaxRegistry.clear();
  });

  afterEach(() => {
    customEditorSyntaxRegistry.clear();
  });

  it('gives the body of a file with the extension the syntax', () => {
    customEditorSyntaxRegistry.set('mdsvex', mdsvex);

    expect(getSyntax(svx)).toBe(mdsvex);
    expect(getSyntax(svx, { widget: 'markdown' })).toBe(mdsvex);
    expect(getSyntax(svx, {}, 'body:c12:text')).toBe(mdsvex);
    expect(getSyntax(svx, {}, 'summary')).toBeUndefined();
    expect(getSyntax(createDraft({ extension: 'md' }))).toBeUndefined();
    expect(
      getSyntax(createDraft({ bodyField: { key: 'text' }, extension: 'svx' }), {}, 'text'),
    ).toBe(mdsvex);
  });

  it('follows the file of a collection and the index file', () => {
    customEditorSyntaxRegistry.set('mdsvex', mdsvex);

    const file = { extension: 'md', indexFile: { extension: 'svx' } };

    expect(getSyntax(createDraft(file))).toBeUndefined();
    expect(getSyntax(createDraft(file, { isIndexFile: true }))).toBe(mdsvex);
    expect(
      getSyntax({ collection: { _file: {} }, collectionFile: { _file: { extension: 'svx' } } }),
    ).toBe(mdsvex);
  });

  it('is found even if the syntax is registered after a lookup, or replaced', () => {
    expect(getSyntax(svx)).toBeUndefined();

    customEditorSyntaxRegistry.set('mdsvex', mdsvex);

    expect(getSyntax(svx)).toBe(mdsvex);

    customEditorSyntaxRegistry.set('mdsvex', { ...mdsvex, extensions: ['other'] });

    expect(getSyntax(svx)).toBeUndefined();
  });

  it('gives way to the format option of the field, and to MDX', () => {
    customEditorSyntaxRegistry.set('mdsvex', { ...mdsvex, extensions: ['svx', 'mdx'] });
    customEditorSyntaxRegistry.set('liquid', {
      name: 'liquid',
      startCharacters: '{',
      readToken: () => null,
    });

    expect(getSyntax(svx, { format: 'markdown' })).toBeUndefined();
    expect(getSyntax(svx, { format: 'mdx' })).toBe(mdxEditorSyntax);
    expect(getSyntax(svx, { format: 'liquid' })?.name).toBe('liquid');
    expect(getSyntax(createDraft({ extension: 'mdx' }))).toBe(mdxEditorSyntax);
  });
});
