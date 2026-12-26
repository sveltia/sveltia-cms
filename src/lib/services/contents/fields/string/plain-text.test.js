import { describe, expect, test } from 'vitest';

import { holdsPlainText } from './plain-text';

describe('holdsPlainText()', () => {
  test('accepts a String field without a data type, and a Text field', () => {
    expect(holdsPlainText({ name: 'a' })).toBe(true);
    expect(holdsPlainText({ name: 'a', widget: 'string', type: 'text' })).toBe(true);
    expect(holdsPlainText({ name: 'a', widget: 'text' })).toBe(true);
    expect(holdsPlainText(/** @type {any} */ ({ name: 'a', widget: 'string', type: 'url' }))).toBe(
      false,
    );
    expect(holdsPlainText({ name: 'a', widget: 'markdown' })).toBe(false);
  });
});
