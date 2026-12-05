import { describe, expect, test } from 'vitest';

import { getKeptDraft, keepDraft } from './draft';

const file = { path: 'static/admin/config.yml', text: 'a: 1\n', matched: true };

describe('keepDraft() and getKeptDraft()', () => {
  test('keeps the changes made to a file until they’re forgotten', () => {
    expect(getKeptDraft(file)).toBeUndefined();

    keepDraft(file, { a: 2 });
    expect(getKeptDraft(file)).toEqual({ a: 2 });
    expect(getKeptDraft({ ...file })).toEqual({ a: 2 });

    keepDraft(file, undefined);
    expect(getKeptDraft(file)).toBeUndefined();
  });

  test('doesn’t give the changes for another file, or a file changed since', () => {
    keepDraft(file, { a: 2 });

    expect(getKeptDraft({ ...file, path: 'public/admin/config.yml' })).toBeUndefined();
    expect(getKeptDraft({ ...file, text: 'a: 3\n' })).toBeUndefined();
  });
});
