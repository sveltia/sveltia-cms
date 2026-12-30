// @ts-nocheck
import { describe, expect, test, vi } from 'vitest';

import { getPreviewPath } from '$lib/services/contents/entry';
import {
  getLinkPath,
  getSitePath,
  normalizeSitePath,
} from '$lib/services/contents/entry/site-path';

vi.mock('$lib/services/contents/entry', () => ({
  getPreviewPath: vi.fn(),
}));

describe('Test getSitePath()', () => {
  test('should add a leading slash', () => {
    vi.mocked(getPreviewPath).mockReturnValue('posts/foo/');

    expect(getSitePath({ slug: 'foo' })).toBe('/posts/foo/');
    expect(getPreviewPath).toHaveBeenCalledWith({ slug: 'foo' });
  });

  test('should not double a leading slash', () => {
    vi.mocked(getPreviewPath).mockReturnValue('/posts/foo');

    expect(getSitePath({})).toBe('/posts/foo');
  });

  test('should return `undefined` if the path is not available', () => {
    vi.mocked(getPreviewPath).mockReturnValue(undefined);

    expect(getSitePath({})).toBeUndefined();
  });
});

describe('Test getLinkPath()', () => {
  test('should use the `link_path` option as it is', () => {
    vi.mocked(getPreviewPath).mockReturnValue('@/docs/foo.md');

    const args = { collection: { link_path: '@/docs/{{slug}}.md' }, slug: 'foo' };

    expect(getLinkPath(args)).toBe('@/docs/foo.md');
    expect(getPreviewPath).toHaveBeenCalledWith({ ...args, option: 'link_path' });
  });

  test('should prefer the option of the collection file', () => {
    vi.mocked(getPreviewPath).mockReturnValue('x');

    getLinkPath({ collection: {}, collectionFile: { link_path: 'x' } });

    expect(getPreviewPath).toHaveBeenCalledWith(expect.objectContaining({ option: 'link_path' }));
  });

  test('should fall back to the site path', () => {
    vi.mocked(getPreviewPath).mockReturnValue('posts/foo');

    expect(getLinkPath({ collection: {}, slug: 'foo' })).toBe('/posts/foo');
  });
});

describe('Test normalizeSitePath()', () => {
  test('should trim each segment', () => {
    expect(normalizeSitePath(' /posts / foo /')).toBe('/posts/foo/');
  });

  test('should return `undefined` as is', () => {
    expect(normalizeSitePath(undefined)).toBeUndefined();
  });
});
