import { describe, expect, test } from 'vitest';

import { getNestedObject, setNestedOptionValue } from './nested-options';

describe('setNestedOptionValue()', () => {
  test('sets a value and removes an empty one', () => {
    /** @type {Record<string, any>} */
    const object = { a: 1, b: 2, c: 3, d: 4, e: 5 };

    setNestedOptionValue(object, [], 'a', 'x');
    setNestedOptionValue(object, [], 'b', false);
    setNestedOptionValue(object, [], 'c', '');
    setNestedOptionValue(object, [], 'd', undefined);
    setNestedOptionValue(object, [], 'e', Number.NaN);
    setNestedOptionValue(object, [], 'f', null);

    expect(object).toEqual({ a: 'x', b: false });
  });

  test('creates the objects leading to a nested option, and removes those left empty', () => {
    /** @type {Record<string, any>} */
    const config = { i18n: { locales: ['en'] } };

    setNestedOptionValue(config, ['i18n', 'canonical_slug'], 'key', 'id');
    expect(config.i18n.canonical_slug).toEqual({ key: 'id' });
    setNestedOptionValue(config, ['i18n', 'canonical_slug'], 'key', '');
    expect(config.i18n).toEqual({ locales: ['en'] });
    setNestedOptionValue(config, ['i18n'], 'locales', undefined);
    expect(config).toEqual({});
    setNestedOptionValue(config, ['slug'], 'encoding', 'ascii');
    expect(config).toEqual({ slug: { encoding: 'ascii' } });
  });

  test('keeps the objects within the given depth when left empty', () => {
    /** @type {Record<string, any>} */
    const collection = { i18n: { canonical_slug: { key: 'id' } } };

    setNestedOptionValue(collection, ['i18n', 'canonical_slug'], 'key', undefined, 1);
    expect(collection).toEqual({ i18n: {} });
  });

  test('leaves the object as it is when nothing changes', () => {
    // A write to a frozen object throws
    const config = Object.freeze({ slug: Object.freeze({ encoding: 'ascii' }) });

    setNestedOptionValue(config, ['slug'], 'encoding', 'ascii');
    setNestedOptionValue(config, ['slug'], 'trim', undefined);
    expect(config.slug).toEqual({ encoding: 'ascii' });
  });

  test('replaces a value that isn’t an object on the way, and ignores a missing one', () => {
    /** @type {Record<string, any>} */
    const config = { logo: 'x' };

    setNestedOptionValue(config, ['editor'], 'preview', undefined);
    setNestedOptionValue(config, ['logo'], 'src', undefined);
    expect(config).toEqual({ logo: 'x' });
    setNestedOptionValue(config, ['logo'], 'src', 'a.svg');
    expect(config).toEqual({ logo: { src: 'a.svg' } });
  });
});

describe('getNestedObject()', () => {
  test('returns the object at the path, if it is one', () => {
    const config = { i18n: { canonical_slug: { key: 'id' } }, logo: 'x' };

    expect(getNestedObject(config, [])).toBe(config);
    expect(getNestedObject(config, ['i18n', 'canonical_slug'])).toEqual({ key: 'id' });
    expect(getNestedObject(config, ['logo'])).toBeUndefined();
    expect(getNestedObject(config, ['editor', 'x'])).toBeUndefined();
  });
});
