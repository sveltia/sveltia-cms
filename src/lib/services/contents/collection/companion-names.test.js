import { describe, expect, test } from 'vitest';

import {
  getBaseCollectionName,
  getCompanionCollectionName,
  isCompanionCollectionName,
  parseCompanionCollectionName,
} from './companion-names';

describe('companion names', () => {
  test('builds and reads internal names', () => {
    const name = getCompanionCollectionName('application', 'validity');

    expect(name).toBe('application>validity');
    expect(parseCompanionCollectionName(name)).toEqual({
      parentName: 'application',
      companionName: 'validity',
    });
    expect(isCompanionCollectionName(name)).toBe(true);
    expect(getBaseCollectionName(name)).toBe('application');
  });

  test('leaves other names alone', () => {
    expect(parseCompanionCollectionName('posts')).toBeUndefined();
    expect(parseCompanionCollectionName(undefined)).toBeUndefined();
    expect(parseCompanionCollectionName('')).toBeUndefined();
    expect(isCompanionCollectionName('assets:icons')).toBe(false);
    expect(getBaseCollectionName('posts')).toBe('posts');
    expect(getBaseCollectionName(undefined)).toBeUndefined();
  });
});
