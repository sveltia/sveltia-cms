import { describe, expect, test } from 'vitest';

import { isImageTooLarge } from './size';

/**
 * Create a file of 10 bytes.
 * @param {string} type Media type.
 * @returns {File} File.
 */
const createFile = (type) => new File(['0123456789'], 'image', { type });
const photo = createFile('image/jpeg');
const screenshot = createFile('image/png');
const drawing = createFile('image/svg+xml');

describe('isImageTooLarge()', () => {
  test('compares the size with the limit, if any', () => {
    expect(isImageTooLarge(photo, {})).toBe(false);
    expect(isImageTooLarge(photo, { max_file_size: 10 })).toBe(false);
    expect(isImageTooLarge(photo, { max_file_size: 9 })).toBe(true);
  });

  test('leaves an image to be transformed alone', () => {
    const raster = { max_file_size: 9, transformations: { raster_image: { width: 100 } } };
    const png = { max_file_size: 9, transformations: { png: { width: 100 } } };
    const svg = { max_file_size: 9, transformations: { svg: { optimize: true } } };
    const none = { max_file_size: 9, transformations: { svg: { optimize: false } } };

    expect(isImageTooLarge(photo, raster)).toBe(false);
    expect(isImageTooLarge(drawing, raster)).toBe(true);
    expect(isImageTooLarge(photo, png)).toBe(true);
    expect(isImageTooLarge(screenshot, png)).toBe(false);
    expect(isImageTooLarge(photo, svg)).toBe(true);
    expect(isImageTooLarge(drawing, svg)).toBe(false);
    expect(isImageTooLarge(drawing, none)).toBe(true);
  });

  test('checks an image whose format is left out of the transformation', () => {
    /**
     * Get the options with the given transformation for PNG images.
     * @param {any} png Transformation.
     * @returns {object} Options.
     */
    const getOptions = (png) => ({
      max_file_size: 9,
      transformations: { raster_image: { width: 100 }, png },
    });

    expect(isImageTooLarge(screenshot, getOptions(false))).toBe(true);
    // An empty YAML key
    expect(isImageTooLarge(screenshot, getOptions(null))).toBe(false);
  });
});
