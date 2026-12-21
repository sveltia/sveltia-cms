import { describe, expect, test } from 'vitest';

import {
  getEmptyImagePropertyValue,
  getImageProperty,
  getImageSrcKeyPath,
  isExpandedImageField,
  isGeneratedImageProperty,
  isImagePropertyName,
  isPropertyWithoutImage,
} from './properties';

const alt = { name: 'alt', _imageProperty: 'alt', _imageSrcName: 'url' };
const src = { name: 'url', _imageProperty: 'src', _imageSrcName: 'url' };

describe('image properties', () => {
  test('isImagePropertyName()', () => {
    expect(isImagePropertyName('alt')).toBe(true);
    expect(isImagePropertyName('url')).toBe(false);
    expect(isImagePropertyName(undefined)).toBe(false);
  });

  test('getImageProperty()', () => {
    expect(getImageProperty(src)).toBe('src');
    expect(getImageProperty({ name: 'alt' })).toBeUndefined();
    expect(getImageProperty(undefined)).toBeUndefined();
  });

  test('getEmptyImagePropertyValue()', () => {
    expect(getEmptyImagePropertyValue('width')).toBeNull();
    expect(getEmptyImagePropertyValue('focus')).toBeNull();
    expect(getEmptyImagePropertyValue('latitude')).toBeNull();
    expect(getEmptyImagePropertyValue('created_date')).toBe('');
    expect(getEmptyImagePropertyValue('alt')).toBe('');
    expect(getEmptyImagePropertyValue('link')).toBe('');
  });

  test('isExpandedImageField()', () => {
    expect(isExpandedImageField({ widget: 'object', _imageFields: ['src'] })).toBe(true);
    expect(isExpandedImageField({ widget: 'object', fields: [] })).toBe(false);
    expect(isExpandedImageField(undefined)).toBe(false);
  });

  test('isGeneratedImageProperty()', () => {
    expect(isGeneratedImageProperty({ ...alt, use_ai: true })).toBe(true);
    expect(isGeneratedImageProperty(alt)).toBe(false);
    expect(isGeneratedImageProperty({ ...alt, _imageProperty: 'title', use_ai: true })).toBe(false);
    expect(isGeneratedImageProperty({ name: 'alt', use_ai: true })).toBe(false);
  });

  test('getImageSrcKeyPath()', () => {
    expect(getImageSrcKeyPath(alt, 'cover.alt')).toBe('cover.url');
    expect(getImageSrcKeyPath(alt, 'body:c12:cover.alt')).toBe('body:c12:cover.url');
  });

  test('isPropertyWithoutImage()', () => {
    expect(isPropertyWithoutImage(alt, 'cover.alt', { 'cover.url': '' })).toBe(true);
    expect(isPropertyWithoutImage(alt, 'cover.alt', { 'cover.url': '/a.jpg' })).toBe(false);
    expect(isPropertyWithoutImage(src, 'cover.url', { 'cover.url': '' })).toBe(false);
    // Not localized
    expect(isPropertyWithoutImage(alt, 'cover.alt', { 'cover.alt': '' })).toBe(false);
    expect(isPropertyWithoutImage({ name: 'alt' }, 'cover.alt', {})).toBe(false);
  });
});
