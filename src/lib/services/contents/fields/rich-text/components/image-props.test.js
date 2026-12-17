// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getImageInfo } from '$lib/services/contents/fields/image/info';

import { getComponentDef } from './definitions';
import { getCustomImageComponentId } from './image';
import { getInsertedImageProps } from './image-props';

vi.mock('$lib/services/contents/fields/image/info', async (importOriginal) => ({
  ...(await importOriginal()),
  getImageInfo: vi.fn(),
}));

/**
 * Get the values of an image being inserted.
 * @param {any[] | undefined} items `image_fields` option.
 * @returns {Promise<any>} Values.
 */
const getProps = (items) =>
  getInsertedImageProps({
    draft: /** @type {any} */ ({}),
    locale: 'en',
    component: /** @type {any} */ (
      getComponentDef(items ? getCustomImageComponentId(items) : 'linked-image')
    ),
    image: { src: '/a.png', alt: 'A', credit: 'Jane' },
  });

describe('getInsertedImageProps()', () => {
  beforeEach(() => {
    vi.mocked(getImageInfo).mockResolvedValue({
      metadata: { description: { en: 'D' }, focus: { x: 1, y: 2 } },
      credit: 'Jane',
      dimensions: { width: 40, height: 20 },
    });
  });

  test('fills in the properties the component has', async () => {
    expect(
      await getProps(['src', 'alt', 'width', 'focus', 'credit', 'description', 'created_date']),
    ).toEqual({
      src: '/a.png',
      alt: 'A',
      width: 40,
      focus: { x: 1, y: 2 },
      credit: 'Jane',
      description: 'D',
    });
    expect(getImageInfo).toHaveBeenCalledWith(
      expect.objectContaining({ keyPath: ':src', valueStoreKey: 'extraValues' }),
      { value: '/a.png', credit: 'Jane' },
    );
  });

  test('fills in the coordinates, even if they’re zero', async () => {
    vi.mocked(getImageInfo).mockResolvedValue({ coordinates: { latitude: 0, longitude: -73.6 } });
    expect(await getProps(['src', 'latitude', 'longitude'])).toEqual({
      src: '/a.png',
      alt: 'A',
      latitude: 0,
      longitude: -73.6,
    });
  });

  test('only gives the source and the text without the option', async () => {
    expect(await getProps(undefined)).toEqual({ src: '/a.png', alt: 'A' });
    expect(getImageInfo).not.toHaveBeenCalled();
  });

  test('copes without any metadata', async () => {
    vi.mocked(getImageInfo).mockResolvedValue({});
    expect(await getProps(['src', 'focus', 'description', 'credit'])).toEqual({
      src: '/a.png',
      alt: 'A',
    });
  });
});
