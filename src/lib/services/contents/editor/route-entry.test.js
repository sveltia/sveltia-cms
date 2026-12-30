import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  findRouteEntry,
  findRouteUnpublishedEntry,
} from '$lib/services/contents/editor/route-entry';
import {
  getForkUnpublishedEntry,
  getRenamedUnpublishedEntry,
  getUnpublishedEntry,
} from '$lib/services/workflow';

vi.mock('$lib/services/contents/collection/entries', () => ({ getEntriesByCollection: vi.fn() }));
vi.mock('$lib/services/workflow', () => ({
  getForkUnpublishedEntry: vi.fn(),
  getRenamedUnpublishedEntry: vi.fn(),
  getUnpublishedEntry: vi.fn(),
}));

const route = { collectionName: 'posts', subPath: 'hello' };
const published = /** @type {any} */ ({ subPath: 'hello' });
const unpublished = /** @type {any} */ ({ subPath: 'hello', workflow: {} });

beforeEach(() => {
  vi.mocked(getEntriesByCollection).mockReturnValue([published]);
  vi.mocked(getUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getForkUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getRenamedUnpublishedEntry).mockReturnValue(undefined);
});

describe('findRouteUnpublishedEntry()', () => {
  test('only reports a missing entry if the route names a pull request', () => {
    expect(findRouteUnpublishedEntry(route)).toEqual({
      unpublishedEntry: undefined,
      missing: false,
    });
    expect(findRouteUnpublishedEntry({ ...route, pullRequestNumber: 7 })).toEqual({
      unpublishedEntry: undefined,
      missing: true,
    });
  });
});

describe('findRouteEntry()', () => {
  test('finds the published version, or the unpublished one if any', () => {
    expect(findRouteEntry(route)).toBe(published);
    expect(findRouteEntry({ ...route, subPath: 'gone' })).toBeUndefined();

    vi.mocked(getUnpublishedEntry).mockReturnValue(unpublished);
    expect(findRouteEntry(route)).toBe(unpublished);
  });

  test('finds the pending version that has renamed the published entry', () => {
    const renamed = /** @type {any} */ ({ subPath: 'renamed', workflow: {} });

    vi.mocked(getRenamedUnpublishedEntry).mockReturnValue(renamed);
    expect(findRouteEntry(route)).toBe(renamed);
    expect(getRenamedUnpublishedEntry).toHaveBeenCalledWith({
      collectionName: 'posts',
      entry: published,
    });
  });

  test('prefers an unpublished entry at the sub path to one renamed away from it', () => {
    vi.mocked(getUnpublishedEntry).mockReturnValue(unpublished);
    vi.mocked(getRenamedUnpublishedEntry).mockReturnValue(
      /** @type {any} */ ({ subPath: 'renamed', workflow: {} }),
    );
    expect(findRouteEntry(route)).toBe(unpublished);
  });

  test('finds nothing but the entry from the pull request the route names', () => {
    vi.mocked(getUnpublishedEntry).mockReturnValue(unpublished);
    expect(findRouteEntry({ ...route, pullRequestNumber: 7 })).toBeUndefined();

    const fork = /** @type {any} */ ({ subPath: 'hello', workflow: {} });

    vi.mocked(getForkUnpublishedEntry).mockReturnValue(fork);
    expect(findRouteEntry({ ...route, pullRequestNumber: 7 })).toBe(fork);
    expect(getForkUnpublishedEntry).toHaveBeenCalledWith({ ...route, number: 7 });
  });
});
