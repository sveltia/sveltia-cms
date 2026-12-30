import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fillTemplate } from '$lib/services/common/template';

import { fillCanonicalSlug, getContentDateTimeParts } from './canonical-slug';

vi.mock('$lib/services/common/template', () => ({
  fillTemplate: vi.fn(() => 'filled'),
}));

describe('getContentDateTimeParts()', () => {
  const fields = /** @type {any[]} */ ([
    { name: 'updated', widget: 'datetime' },
    { name: 'publishDate', widget: 'datetime' },
  ]);

  test('reads the entry date', () => {
    const getContent = vi.fn().mockReturnValue({
      updated: '2025-05-05T05:05:05Z',
      publishDate: '2020-01-02T03:04:05Z',
    });

    expect(
      getContentDateTimeParts({
        fields,
        getContent,
        locale: 'en',
      }),
    ).toMatchObject({ year: '2020', month: '01', day: '02' });
  });

  test('returns undefined without a date to read', () => {
    const getContent = vi.fn();

    // The content isn’t read without a date field
    expect(getContentDateTimeParts({ getContent, locale: 'en' })).toBeUndefined();
    expect(getContent).not.toHaveBeenCalled();
    expect(getContentDateTimeParts({ fields, getContent, locale: 'en' })).toBeUndefined();
  });
});

describe('fillCanonicalSlug()', () => {
  const options = /** @type {any} */ ({ locale: 'en' });

  beforeEach(() => {
    vi.mocked(fillTemplate).mockClear();
  });

  test('returns the slug as is for the default template', () => {
    expect(fillCanonicalSlug({ template: '{{slug}}', slug: 'a/b', options })).toBe('a/b');
    expect(fillTemplate).not.toHaveBeenCalled();
  });

  test('fills any other template with the slug as the current one', () => {
    expect(fillCanonicalSlug({ template: '{{year}}-{{slug}}', slug: 'a', options })).toBe('filled');
    expect(fillTemplate).toHaveBeenCalledWith('{{year}}-{{slug}}', {
      locale: 'en',
      currentSlug: 'a',
    });
  });
});
