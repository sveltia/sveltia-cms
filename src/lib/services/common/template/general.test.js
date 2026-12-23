import { describe, expect, test } from 'vitest';

import { getAuthorTagValues, getGeneralTagValue, handleUuidTag } from './general';

/** @type {any} */
const context = {
  locale: 'fr',
  account: { email: 'a@example.com', login: 'alice', name: 'Alice' },
  date: new Date('2023-06-15T10:30:45.123Z'),
};

describe('getAuthorTagValues()', () => {
  test('should return the values, empty for a missing property', () => {
    expect(getAuthorTagValues(/** @type {any} */ ({ login: 'alice' }))).toEqual({
      'author-email': '',
      'author-login': 'alice',
      'author-name': '',
    });
  });
});

describe('getGeneralTagValue()', () => {
  test('should resolve each general tag', () => {
    expect(getGeneralTagValue('locale', context)).toBe('fr');
    expect(getGeneralTagValue('datetime', context)).toBe('2023-06-15T10:30:00.000Z');
    expect(getGeneralTagValue('author-email', context)).toBe('a@example.com');
    expect(getGeneralTagValue('author-login', context)).toBe('alice');
    expect(getGeneralTagValue('author-name', context)).toBe('Alice');
  });

  test('should return undefined for another tag', () => {
    expect(getGeneralTagValue('uuid', context)).toBeUndefined();
    expect(getGeneralTagValue('fields.locale', context)).toBeUndefined();
  });
});

describe('handleUuidTag()', () => {
  test('should return UUID for uuid tag', () => {
    const result = handleUuidTag('uuid');

    expect(result).toBeDefined();
    expect(typeof result).toBe('string');
    expect(result?.length).toBeGreaterThan(0);
  });

  test('should return short UUID for uuid_short tag', () => {
    const result = handleUuidTag('uuid_short');

    expect(result).toBeDefined();
    expect(typeof result).toBe('string');
    expect(result?.length).toBeGreaterThan(0);
  });

  test('should return shorter UUID for uuid_shorter tag', () => {
    const result = handleUuidTag('uuid_shorter');

    expect(result).toBeDefined();
    expect(typeof result).toBe('string');
    expect(result?.length).toBeGreaterThan(0);
  });

  test('should return undefined for non-UUID tags', () => {
    expect(handleUuidTag('slug')).toBeUndefined();
    expect(handleUuidTag('title')).toBeUndefined();
    expect(handleUuidTag('unknown')).toBeUndefined();
    expect(handleUuidTag('toString')).toBeUndefined();
  });
});
