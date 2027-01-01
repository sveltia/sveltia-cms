import { describe, expect, test } from 'vitest';

import { getUnchangedLocales } from '$lib/services/workflow/unchanged-locales';

describe('workflow/unchanged-locales', () => {
  const en = { slug: 'a', path: 'a.en.md', content: {} };
  const fr = { slug: 'a', path: 'a.fr.md', content: {} };
  const entry = /** @type {any} */ ({ locales: { en, fr } });

  test('leaves out the locales whose files are changed', () => {
    expect(getUnchangedLocales(entry, new Set())).toEqual({ en, fr });
    expect(getUnchangedLocales(entry, new Set(['a.fr.md', 'b.en.md']))).toEqual({ en });
  });

  test('gives no locales without an entry', () => {
    expect(getUnchangedLocales(undefined, new Set())).toEqual({});
  });
});
