import { describe, expect, test } from 'vitest';

import { getAllTagNames } from './tag-names';

describe('getAllTagNames()', () => {
  test('should include the tags in transformation arguments', () => {
    expect(getAllTagNames("{{fields.a | default('{{b | upper}}')}}-{{d | upper}}")).toEqual([
      'fields.a',
      'b',
      'd',
    ]);
  });

  test('should ignore escaped tags and plain text', () => {
    expect(getAllTagNames('\\{{a}} b')).toEqual([]);
  });
});
