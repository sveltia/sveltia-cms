import { describe, expect, it } from 'vitest';

import { parseMediaType } from '$lib/services/utils/media-type';

describe('parseMediaType', () => {
  it.each([
    ['image/png', 'image/png'],
    [' Text/HTML ; charset=utf-8', 'text/html'],
    ['', ''],
    [null, ''],
    [undefined, ''],
  ])('should turn %j into %j', (contentType, type) => {
    expect(parseMediaType(contentType)).toBe(type);
  });
});
