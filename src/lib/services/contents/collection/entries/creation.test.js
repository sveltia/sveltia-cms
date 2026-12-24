import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isReadonly } from '$lib/services/config/readonly';
import { countQuotaEntries } from '$lib/services/contents/collection/entries/count';
import { canCreateEntry } from '$lib/services/contents/collection/entries/creation';

vi.mock('$lib/services/config/readonly', () => ({ isReadonly: vi.fn() }));
vi.mock('$lib/services/contents/collection/entries/count', () => ({ countQuotaEntries: vi.fn() }));

/** @type {any} */
const collection = { name: 'posts', folder: 'content/posts', fields: [] };

describe('canCreateEntry()', () => {
  beforeEach(() => {
    vi.mocked(isReadonly).mockReturnValue(false);
    vi.mocked(countQuotaEntries).mockReturnValue(2);
  });

  test('allows creation by default, without counting the entries', () => {
    expect(canCreateEntry(collection)).toBe(true);
    expect(countQuotaEntries).not.toHaveBeenCalled();
  });

  test('takes a blank option as left out', () => {
    expect(canCreateEntry({ ...collection, create: null, limit: null })).toBe(true);
  });

  test('respects the `create` option', () => {
    expect(canCreateEntry({ ...collection, create: true })).toBe(true);
    expect(canCreateEntry({ ...collection, create: false })).toBe(false);
  });

  test('refuses a read-only collection', () => {
    vi.mocked(isReadonly).mockReturnValue(true);
    expect(canCreateEntry(collection)).toBe(false);
    expect(isReadonly).toHaveBeenCalledWith({ collection });
  });

  test('respects the limit', () => {
    expect(canCreateEntry({ ...collection, limit: 3 })).toBe(true);
    expect(canCreateEntry({ ...collection, limit: 2 })).toBe(false);
    vi.mocked(countQuotaEntries).mockReturnValue(0);
    expect(canCreateEntry({ ...collection, limit: 0 })).toBe(false);
  });
});
