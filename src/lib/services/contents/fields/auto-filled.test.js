import { describe, expect, test } from 'vitest';

import { isAutoFilledField } from './auto-filled';

describe('Test isAutoFilledField()', () => {
  test.each([
    { widget: 'compute', value: '' },
    { widget: 'hidden' },
    { widget: 'uuid' },
    { widget: 'datetime', auto_now: true },
    { widget: 'number', auto_increment: true },
  ])('should return true for $widget', (config) => {
    expect(isAutoFilledField(/** @type {any} */ ({ name: 'test', ...config }))).toBe(true);
  });

  test.each([{}, { widget: 'string' }, { widget: 'datetime' }, { widget: 'number' }])(
    'should return false for %o',
    (config) => {
      expect(isAutoFilledField(/** @type {any} */ ({ name: 'test', ...config }))).toBe(false);
    },
  );
});
