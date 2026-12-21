import { describe, expect, test } from 'vitest';

import { createImageFile } from './file';

describe('createImageFile()', () => {
  test.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/svg+xml', 'svg'],
  ])('names a file of the %s type', async (type, extension) => {
    const file = createImageFile(new Blob(['image'], { type }), 'photo');

    expect(file.name).toMatch(new RegExp(`^photo-\\d{8}-\\d{6}\\.${extension}$`));
    expect(file.type).toBe(type);
    expect(await file.text()).toBe('image');
  });
});
