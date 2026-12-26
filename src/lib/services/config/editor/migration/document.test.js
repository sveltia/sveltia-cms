import { describe, expect, test } from 'vitest';

import { applyToDocument } from './document';

/**
 * Create a change.
 * @param {string} type Type.
 * @param {string} key Property name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Change.
 */
const change = (type, key, props = {}) => ({
  id: `${type}:${key}`,
  type,
  key,
  collectionName: 'posts',
  path: [],
  label: key,
  ...props,
});

/**
 * Create an i18n configuration.
 * @param {Record<string, boolean>} structureMap Structure.
 * @returns {any} Configuration.
 */
const i18n = (structureMap) => ({
  i18nEnabled: true,
  allLocales: ['en', 'fr'],
  defaultLocale: 'en',
  structureMap,
});

/** Configuration without i18n. */
const none = /** @type {any} */ ({ i18nEnabled: false });
const rename = change('rename', 'a', { newKey: 'b' });

describe('applyToDocument()', () => {
  test('applies to the content without i18n', () => {
    const result = applyToDocument({
      content: { a: 1 },
      options: { changes: [rename], i18n: none, isToml: false },
    });

    expect(result.content).toEqual({ b: 1 });
    expect(result.changed).toBe(true);
    expect(result.bodyField).toBe(false);
  });

  test('applies to the file of a locale', () => {
    const field = { name: 'c', widget: 'string', default: 'x', i18n: true };

    const result = applyToDocument({
      content: { a: 1 },
      options: {
        changes: [change('fill', 'c', { field })],
        i18n: i18n({ i18nMultiFile: true }),
        locale: 'fr',
        isToml: false,
      },
    });

    expect(result.content).toEqual({ a: 1, c: 'x' });
  });

  test('adds nothing for a change without a field', () => {
    const content = { a: 1 };

    const result = applyToDocument({
      content,
      options: { changes: [change('fill', 'c')], i18n: none, isToml: false },
    });

    expect(result.content).toBe(content);
  });

  test('applies to every locale of a single file', () => {
    const result = applyToDocument({
      content: { en: { a: 1 }, fr: { a: 2 }, other: { a: 3 } },
      options: { changes: [rename], i18n: i18n({ i18nSingleFile: true }), isToml: false },
    });

    expect(result.content).toEqual({ en: { b: 1 }, fr: { b: 2 }, other: { a: 3 } });
    expect(result.moves).toEqual([
      { from: ['en', 'a'], to: ['en', 'b'] },
      { from: ['fr', 'a'], to: ['fr', 'b'] },
    ]);
  });

  test('keeps a single file that isn’t an object', () => {
    const content = ['x'];

    const result = applyToDocument({
      content,
      options: { changes: [rename], i18n: i18n({ i18nSingleFile: true }), isToml: false },
    });

    expect(result.content).toBe(content);
  });

  test('applies to the default locale at the top and the others below it', () => {
    const result = applyToDocument({
      content: { lang: ['en', 'fr'], a: 1, fr: { a: 2 } },
      options: {
        changes: [rename, change('rename', 'lang', { newKey: 'x' })],
        i18n: i18n({ i18nSingleFileDefaultRoot: true }),
        isToml: false,
      },
    });

    expect(result.content).toEqual({ lang: ['en', 'fr'], b: 1, fr: { b: 2 } });
  });

  test('keeps a default-root file that isn’t an object', () => {
    const content = 'text';

    const result = applyToDocument({
      content,
      options: {
        changes: [rename],
        i18n: i18n({ i18nSingleFileDefaultRoot: true }),
        isToml: false,
      },
    });

    expect(result.content).toBe(content);
  });

  test('works without a structure', () => {
    const result = applyToDocument({
      content: { a: 1 },
      options: {
        changes: [rename],
        i18n: /** @type {any} */ ({ i18nEnabled: true, allLocales: [], defaultLocale: 'en' }),
        locale: 'en',
        isToml: false,
      },
    });

    expect(result.content).toEqual({ b: 1 });
  });

  test('tells a change to the body apart', () => {
    /**
     * Apply a change to a Markdown file.
     * @param {any} content Content.
     * @param {any} c Change.
     * @returns {any} Result.
     */
    const apply = (content, c) =>
      applyToDocument({
        content,
        options: { changes: [c], i18n: none, isToml: false, bodyKey: 'body' },
      });

    const fromBody = change('rename', 'body', { newKey: 'text' });
    const toBody = change('rename', 'a', { newKey: 'body' });

    expect(apply({ body: 'Hi' }, fromBody).bodyField).toBe(true);
    expect(apply({ body: 'Hi' }, change('remove', 'body')).bodyField).toBe(true);
    expect(apply({ a: '', body: '' }, toBody).bodyField).toBe(true);

    [{ body: '' }, { body: undefined }, {}, 'text'].forEach((content) => {
      const result = apply(content, fromBody);

      expect(result.bodyField).toBe(false);
      expect(result.changed).toBe(false);
    });

    expect(apply({ body: 'Hi' }, toBody).bodyField).toBe(false);
    expect(apply({ a: 1, body: 'Hi' }, rename).content).toEqual({ b: 1, body: 'Hi' });
    expect(
      apply(
        { meta: { body: 1 } },
        change('rename', 'body', {
          newKey: 'x',
          path: [{ key: 'meta', kind: 'object' }],
        }),
      ).content,
    ).toEqual({ meta: { x: 1 } });
    expect(apply({ a: 1 }, change('fill', 'body')).bodyField).toBe(false);
  });

  test('reports a conflict', () => {
    const result = applyToDocument({
      content: { a: 1, b: 2 },
      options: { changes: [rename], i18n: none, isToml: false },
    });

    expect(result.conflict).toBe(true);
  });
});
