import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fillAltText, getAltTextField } from '$lib/services/contents/fields/file/alt';
import { addImageProperties, fillImageProperties } from '$lib/services/contents/fields/image/fill';
import { getImageInfo } from '$lib/services/contents/fields/image/info';

import { applySelection, prepareSelection } from './selection';

vi.mock('$lib/services/contents/fields/file/alt', () => ({
  fillAltText: vi.fn(),
  getAltTextField: vi.fn(),
}));
vi.mock('$lib/services/contents/fields/image/fill', () => ({
  addImageProperties: vi.fn(),
  fillImageProperties: vi.fn(),
}));
vi.mock('$lib/services/contents/fields/image/info', () => ({ getImageInfo: vi.fn() }));

const target = /** @type {any} */ ({
  draft: {},
  locale: 'en',
  keyPath: 'cover.src',
  fieldConfig: { name: 'src', widget: 'image', _imageProperty: 'src' },
});

const plainTarget = { ...target, fieldConfig: { name: 'cover', widget: 'image' } };

const result = /** @type {any} */ ({
  value: '/b.jpg',
  values: ['/a.jpg', '/b.jpg'],
  credit: 'Jane',
});

const imageInfo = { dimensions: { width: 4, height: 3 } };

describe('prepareSelection()', () => {
  const file = new File(['b'], 'b.jpg');

  const args = /** @type {any} */ ({
    target,
    // eslint-disable-next-line jsdoc/require-jsdoc
    locate: () => 'cover.src',
    selectedResources: [
      { file: new File(['a'], 'a.jpg') },
      { file },
      { file: new File([''], 'c') },
    ],
    resources: [{ value: '/a.jpg' }, { value: '/b.jpg' }, { value: undefined }],
    result,
    previousValue: '/old.jpg',
  });

  beforeEach(() => {
    vi.mocked(getImageInfo).mockResolvedValue(imageInfo);
  });

  test('loads the last image that can be used for its properties', async () => {
    expect(await prepareSelection(args)).toEqual({ target, result, imageInfo });
    expect(getImageInfo).toHaveBeenCalledWith(target, {
      value: '/b.jpg',
      previousValue: '/old.jpg',
      originalFile: file,
      credit: 'Jane',
    });
  });

  test('loads nothing for any other field, or without a usable image', async () => {
    expect(await prepareSelection({ ...args, target: plainTarget })).toEqual({
      target: plainTarget,
      result,
    });
    expect(
      await prepareSelection({ ...args, result: { ...result, values: [] } }),
    ).not.toHaveProperty('imageInfo');
    expect(getImageInfo).not.toHaveBeenCalled();
  });

  test('follows the list item the field is in', async () => {
    const locate = vi
      .fn()
      .mockReturnValueOnce('gallery.1.src')
      .mockReturnValueOnce('gallery.2.src');

    expect((await prepareSelection({ ...args, locate }))?.target.keyPath).toBe('gallery.2.src');
    expect(vi.mocked(getImageInfo).mock.calls[0][0].keyPath).toBe('gallery.1.src');
  });

  test('gives nothing if the list item has been removed', async () => {
    const locate = vi.fn().mockReturnValueOnce('gallery.0.src').mockReturnValueOnce(undefined);

    // While the image is being loaded
    expect(await prepareSelection({ ...args, locate })).toBeUndefined();
    expect(getImageInfo).toHaveBeenCalledOnce();
    // While the files were being processed
    expect(await prepareSelection({ ...args, locate })).toBeUndefined();
    expect(getImageInfo).toHaveBeenCalledOnce();
  });
});

describe('applySelection()', () => {
  const writeValue = vi.fn();

  test('fills in the properties once the image is written', () => {
    vi.mocked(fillImageProperties).mockReturnValue(true);
    expect(applySelection({ target, result, imageInfo }, writeValue)).toBe('');

    const [[add], [write], [fill]] = [addImageProperties, writeValue, fillImageProperties].map(
      (fn) => vi.mocked(fn).mock.invocationCallOrder,
    );

    expect(add).toBeLessThan(write);
    expect(write).toBeLessThan(fill);
    expect(getAltTextField).not.toHaveBeenCalled();
  });

  test('gives the credit if it’s not one of the properties', () => {
    vi.mocked(fillImageProperties).mockReturnValue(false);
    expect(applySelection({ target, result, imageInfo }, writeValue)).toBe('Jane');
  });

  test('fills in the Alt field next to any other field', () => {
    const altField = /** @type {any} */ ({ keyPath: 'alt' });
    const alt = { en: 'Barn' };
    const selection = { target: plainTarget, result: { ...result, alt } };

    vi.mocked(getAltTextField).mockReturnValue(altField);
    expect(applySelection(selection, writeValue)).toBe('Jane');
    expect(writeValue).toHaveBeenCalledOnce();
    expect(fillAltText).toHaveBeenCalledWith({ draft: {}, locale: 'en', target: altField, alt });
    expect(addImageProperties).not.toHaveBeenCalled();
  });

  test('leaves the alternative text without a field or a text', () => {
    vi.mocked(getAltTextField).mockReturnValue(undefined);
    applySelection({ target: plainTarget, result: { ...result, alt: { en: 'A' } } }, writeValue);
    applySelection({ target: plainTarget, result }, writeValue);
    expect(getAltTextField).toHaveBeenCalledOnce();
    expect(fillAltText).not.toHaveBeenCalled();
  });
});
