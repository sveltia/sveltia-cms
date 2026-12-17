import { beforeEach, describe, expect, it } from 'vitest';

import { cmsConfig } from '$lib/services/config';

import { isMdxField } from './mdx.js';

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
 * @returns {boolean} Result.
 */
const check = (draft, config = {}, keyPath = 'body') =>
  isMdxField({
    fieldConfig: /** @type {any} */ ({ name: 'body', widget: 'richtext', ...config }),
    keyPath,
    draft,
  });

describe('isMdxField()', () => {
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

    expect(isMdxField({ fieldConfig: undefined, keyPath: 'body:c1:a', draft })).toBe(true);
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
