import { describe, expect, test } from 'vitest';

import { createMockAsset } from '$lib/test/factories';

import { getImageReplacements } from './image-references';

const file = new File(['new'], 'a.png', { type: 'image/png' });

describe('getImageReplacements()', () => {
  test('finds the images being replaced', () => {
    const image = createMockAsset({ name: 'a.png' });
    const newImage = createMockAsset({ name: 'b.png' });
    const movedImage = createMockAsset({ name: 'c.png' });
    const text = createMockAsset({ name: 'd.txt' });

    expect(
      getImageReplacements({
        changes: [
          { action: 'update', path: image.path, data: file },
          { action: 'create', path: newImage.path, data: file },
          { action: 'move', path: movedImage.path, data: file },
          { action: 'update', path: text.path, data: file },
          { action: 'update', path: 'content/posts/a.md', data: 'title: A' },
        ],
        savingAssets: [image, newImage, movedImage, text],
      }),
    ).toEqual([{ asset: image, file }]);
  });
});
