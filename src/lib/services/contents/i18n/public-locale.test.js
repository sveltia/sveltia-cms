import { describe, expect, test } from 'vitest';

import { getPublicLocale } from '$lib/services/contents/i18n/public-locale';

describe('Test getPublicLocale()', () => {
  test('returns a locale code as is', () => {
    expect(getPublicLocale('en')).toBe('en');
    expect(getPublicLocale('zh_Hans')).toBe('zh_Hans');
  });

  test('returns undefined when i18n is disabled', () => {
    expect(getPublicLocale('_default')).toBeUndefined();
    expect(getPublicLocale(undefined)).toBeUndefined();
  });
});
