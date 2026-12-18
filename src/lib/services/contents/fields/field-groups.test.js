import { describe, expect, test } from 'vitest';

import { getShownFields, isInHiddenFieldGroup } from './field-groups';

describe('isInHiddenFieldGroup()', () => {
  test('tells a field of a hidden group', () => {
    expect(isInHiddenFieldGroup(/** @type {any} */ ({ name: 'a', _fieldGroupHidden: true }))).toBe(
      true,
    );
    expect(isInHiddenFieldGroup(/** @type {any} */ ({ name: 'a', _fieldGroup: 'meta' }))).toBe(
      false,
    );
    expect(isInHiddenFieldGroup({ name: 'a' })).toBe(false);
    expect(isInHiddenFieldGroup(undefined)).toBe(false);
  });
});

describe('getShownFields()', () => {
  test('leaves out the fields of the hidden groups', () => {
    const title = { name: 'title', _fieldGroup: 'content' };
    const legacy = { name: 'legacy', _fieldGroup: 'internal', _fieldGroupHidden: true };
    const date = { name: 'date' };

    expect(getShownFields(/** @type {any[]} */ ([title, legacy, date]))).toEqual([title, date]);
  });
});
