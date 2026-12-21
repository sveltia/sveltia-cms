/* eslint-disable jsdoc/require-jsdoc */

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { applySelection } from '$lib/services/contents/fields/file/selection';
import { getImageInfo } from '$lib/services/contents/fields/image/info';

import { addListImages } from './list';

vi.mock('$lib/services/contents/fields/file/selection', () => ({ applySelection: vi.fn() }));
vi.mock('$lib/services/contents/fields/image/info', () => ({ getImageInfo: vi.fn() }));

const file = new File(['a'], 'a.png');
const addNewItems = vi.fn();

/**
 * Add images to a list.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.values] Values in the draft.
 * @param {any[]} [options.resources] Processed resources.
 * @param {string} [options.valueStoreKey] Value store key.
 * @param {Record<string, any>} [options.args] Other arguments.
 * @returns {Promise<{ result: string | undefined, values: Record<string, any> }>} Result and the
 * values in the draft.
 */
const add = async ({
  values = { 'gallery.0.url': '/z.png' },
  resources = [{ value: '/a b.png', credit: 'A' }, { value: undefined }, { value: '/c.png' }],
  valueStoreKey = 'currentValues',
  args = {},
} = {}) => {
  const result = await addListImages({
    target: /** @type {any} */ ({
      draft: { [valueStoreKey]: { en: values } },
      locale: 'en',
      valueStoreKey,
      keyPath: 'gallery',
      fieldConfig: { name: 'url' },
    }),
    locate: () => 'gallery',
    selectedResources: resources.map((_resource, i) => (i ? {} : { file })),
    resources,
    max: Infinity,
    isCurrent: () => true,
    addNewItems,
    ...args,
  });

  return { result, values };
};

describe('addListImages()', () => {
  beforeEach(() => {
    vi.mocked(getImageInfo).mockImplementation(
      async (_target, { value }) => /** @type {any} */ ({ value }),
    );
    vi.mocked(applySelection).mockImplementation(({ result }, writeValue) => {
      writeValue();

      return result.credit;
    });
  });

  test('adds an item for each usable image, after the existing ones', async () => {
    const { result, values } = await add();

    expect(getImageInfo).toHaveBeenCalledTimes(2);
    expect(getImageInfo).toHaveBeenNthCalledWith(1, expect.anything(), {
      value: '/a b.png',
      originalFile: file,
      credit: 'A',
    });
    expect(addNewItems).toHaveBeenCalledExactlyOnceWith({
      locale: 'en',
      keyPath: 'gallery',
      index: 1,
      count: 2,
    });
    expect(values).toEqual({
      'gallery.0.url': '/z.png',
      'gallery.1.url': '/a b.png',
      'gallery.2.url': '/c.png',
    });
    expect(applySelection).toHaveBeenLastCalledWith(
      expect.objectContaining({
        target: expect.objectContaining({ keyPath: 'gallery.2.url' }),
        imageInfo: { value: '/c.png' },
      }),
      expect.any(Function),
    );
    expect(result).toBe('A');
  });

  test('gives no credit saved as a property', async () => {
    vi.mocked(applySelection).mockReturnValue('');

    const { result } = await add({
      values: {},
      resources: [{ value: '/a b.png', credit: 'A' }],
      valueStoreKey: 'extraValues',
    });

    expect(addNewItems).toHaveBeenCalledWith(expect.objectContaining({ index: 0, count: 1 }));
    // Encoded for a rich text editor component
    expect(getImageInfo).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ value: '/a%20b.png' }),
    );
    expect(result).toBe('');
  });

  test('adds no more images than the field takes', async () => {
    const { values } = await add({ args: { max: 2 } });

    expect(addNewItems).toHaveBeenCalledWith(expect.objectContaining({ count: 1 }));
    expect(values).not.toHaveProperty(['gallery.2.url']);
  });

  test('follows the list if it has been moved', async () => {
    const { values } = await add({ values: {}, args: { locate: () => 'items.1.gallery' } });

    expect(values).toHaveProperty(['items.1.gallery.0.url'], '/a b.png');
    // The field is no longer found where it was
    expect(getImageInfo).toHaveBeenCalledWith(
      expect.objectContaining({ keyPath: 'items.1.gallery.0.url' }),
      expect.anything(),
    );
  });

  test('adds nothing once the list or the entry is gone', async () => {
    expect((await add({ args: { locate: () => undefined } })).result).toBeUndefined();
    expect((await add({ args: { isCurrent: () => false } })).result).toBeUndefined();
    expect(getImageInfo).not.toHaveBeenCalled();

    // Removed while the images are loaded
    const locate = vi.fn().mockReturnValueOnce('gallery').mockReturnValueOnce(undefined);

    expect((await add({ args: { locate } })).result).toBeUndefined();
    expect(getImageInfo).toHaveBeenCalled();
    expect(addNewItems).not.toHaveBeenCalled();
  });
});
