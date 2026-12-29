import { describe, expect, test } from 'vitest';

import { getPathInMovedFolder } from '$lib/services/contents/draft/save/moved-folders';

describe('getPathInMovedFolder()', () => {
  test('should swap the folder for the new one', () => {
    expect(getPathInMovedFolder('content/hello/photo.jpg', 'content/hello', 'content/bye')).toBe(
      'content/bye/photo.jpg',
    );
    expect(
      getPathInMovedFolder('content/hello/images/photo.jpg', 'content/hello', 'content/a/bye'),
    ).toBe('content/a/bye/images/photo.jpg');
  });

  test('should return undefined for a file outside the folder', () => {
    expect(getPathInMovedFolder('content/hello-world/photo.jpg', 'content/hello', 'x')).toBe(
      undefined,
    );
    expect(getPathInMovedFolder('content/hello', 'content/hello', 'x')).toBe(undefined);
  });
});
