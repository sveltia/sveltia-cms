import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetBlob } from '$lib/services/assets/info';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { getImageFile } from '$lib/services/contents/fields/image/target';

import {
  applyGeneratedProperty,
  getImageBlob,
  getImageSource,
  getPropertyRequest,
  getPropertyValue,
} from './generate';

vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));
vi.mock('$lib/services/contents/draft/update', () => ({ updateFieldValue: vi.fn() }));
vi.mock('$lib/services/contents/fields/image/target', () => ({ getImageFile: vi.fn() }));

const altField = /** @type {any} */ ({ name: 'alt', i18n: true, _imageProperty: 'alt' });
const focusField = /** @type {any} */ ({ name: 'focus', i18n: true, _imageProperty: 'focus' });
const file = new File(['a'], 'a.png');

describe('getPropertyRequest()', () => {
  test('asks for the text in the locale, or the focal point', () => {
    expect(getPropertyRequest(altField, 'fr')).toEqual({ property: 'alt', locales: ['fr'] });
    expect(getPropertyRequest(focusField, 'fr')).toEqual({ property: 'focus' });
  });
});

describe('getImageSource()', () => {
  const args = /** @type {any} */ ({
    draft: {
      defaultLocale: 'en',
      currentValues: { en: { 'cover.src': '/en.png' }, fr: { 'cover.alt': '' }, de: {} },
    },
    valueStoreKey: 'currentValues',
    keyPath: 'cover.src',
  });

  test('finds the source in the locale, or else in the default one', () => {
    expect(getImageSource({ ...args, locale: 'en' })).toEqual({ src: '/en.png', locale: 'en' });
    expect(getImageSource({ ...args, locale: 'fr' })).toEqual({ src: '/en.png', locale: 'en' });

    args.draft.currentValues.de['cover.src'] = '';
    expect(getImageSource({ ...args, locale: 'de' })).toEqual({ src: '', locale: 'de' });
  });

  test('finds nothing without a draft, or a locale that’s turned off', () => {
    expect(getImageSource({ ...args, draft: null, locale: 'fr' }).src).toBeUndefined();
    expect(getImageSource({ ...args, keyPath: 'banner.src', locale: 'ja' }).src).toBeUndefined();
  });
});

describe('getPropertyValue()', () => {
  test('gets the text or the position', () => {
    const draft = /** @type {any} */ ({
      currentValues: { en: { alt: 'A', 'focus.x': 1, 'focus.y': 2 } },
    });

    const target = { draft, locale: 'en', valueStoreKey: /** @type {const} */ ('currentValues') };

    expect(getPropertyValue({ ...target, keyPath: 'alt' })[0]).toBe('A');
    expect(getPropertyValue({ ...target, keyPath: 'focus' })).toEqual([undefined, 1, 2]);
  });
});

describe('getImageBlob()', () => {
  const target = /** @type {any} */ ({});

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  test('gets an unsaved file, an asset, or an image on another site', async () => {
    vi.mocked(getImageFile).mockReturnValueOnce({ file });
    expect(await getImageBlob(target, 'blob:a')).toBe(file);

    const asset = /** @type {any} */ ({ path: 'a.png' });

    vi.mocked(getImageFile).mockReturnValueOnce({ asset });
    vi.mocked(getAssetBlob).mockResolvedValueOnce(file);
    expect(await getImageBlob(target, '/a.png')).toBe(file);
    expect(getAssetBlob).toHaveBeenCalledWith(asset);

    vi.mocked(getImageFile).mockReturnValueOnce({ url: 'https://example.com/a.png' });
    vi.mocked(fetch).mockResolvedValueOnce(
      /** @type {any} */ ({ ok: true, blob: vi.fn(async () => file) }),
    );
    expect(await getImageBlob(target, 'https://example.com/a.png')).toBe(file);
  });

  test('tells that the image can’t be loaded', async () => {
    vi.mocked(getImageFile).mockReturnValue({ url: 'https://example.com/a.png' });
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(getImageBlob(target, 'a')).rejects.toThrow('image_unavailable');

    vi.mocked(fetch).mockResolvedValueOnce(/** @type {any} */ ({ ok: false, status: 404 }));
    await expect(getImageBlob(target, 'a')).rejects.toThrow('image_unavailable');

    // An asset that has been deleted
    vi.mocked(getImageFile).mockReturnValue({});
    await expect(getImageBlob(target, 'a')).rejects.toThrow('image_unavailable');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('applyGeneratedProperty()', () => {
  const target = /** @type {any} */ ({
    draft: {},
    locale: 'fr',
    valueStoreKey: 'currentValues',
    keyPath: 'cover.alt',
  });

  test('writes the text of the locale', () => {
    applyGeneratedProperty(target, altField, { fr: 'Grange' });
    expect(updateFieldValue).toHaveBeenCalledWith({ ...target, i18n: true, value: 'Grange' });
  });

  test('writes the focal point, which is empty at the center', () => {
    applyGeneratedProperty(target, focusField, { x: 10, y: 20 });
    applyGeneratedProperty(target, focusField, { x: 50, y: 50 });
    expect(vi.mocked(updateFieldValue).mock.calls.map(([{ value }]) => value)).toEqual([
      { x: 10, y: 20 },
      null,
    ]);
  });

  test('writes a component’s value to its own locale only', () => {
    applyGeneratedProperty({ ...target, valueStoreKey: 'extraValues' }, altField, { fr: 'Grange' });
    expect(vi.mocked(updateFieldValue).mock.calls[0][0].i18n).toBeUndefined();
  });
});
