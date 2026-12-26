import { describe, expect, test } from 'vitest';

import {
  getFieldsInGroup,
  getShownFieldGroups,
  getShownFields,
  hasAnyHiddenGroup,
  hasFieldGroupTabs,
  isInHiddenFieldGroup,
} from './field-groups';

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

describe('hasAnyHiddenGroup()', () => {
  const hidden = { name: 'x', _fieldGroupHidden: true };

  test('finds a field in a hidden group at any depth', () => {
    /** @type {any[][]} */
    const lists = [
      [hidden],
      [{ name: 'o', fields: [hidden] }],
      [{ name: 'l', field: { name: 'o', fields: [hidden] } }],
      [{ name: 't', types: [{ name: 'a' }, { name: 'b', fields: [hidden] }] }],
    ];

    lists.forEach((list) => {
      expect(hasAnyHiddenGroup(list)).toBe(true);
      // Cached
      expect(hasAnyHiddenGroup(list)).toBe(true);
    });
  });

  test('returns `false` without one', () => {
    expect(hasAnyHiddenGroup(undefined)).toBe(false);
    expect(hasAnyHiddenGroup(/** @type {any[]} */ ([null, { name: 'a', _fieldGroup: 'g' }]))).toBe(
      false,
    );
  });
});

describe('getShownFieldGroups() and getFieldsInGroup()', () => {
  const groups = [
    { name: 'a', label: 'a', hidden: false, readonly: false },
    { name: 'empty', label: 'empty', hidden: false, readonly: false },
    { name: 'h', label: 'h', hidden: true, readonly: false },
  ];

  const fields = /** @type {any[]} */ ([
    { name: 'x', _fieldGroup: 'a' },
    { name: 'y', _fieldGroup: 'h', _fieldGroupHidden: true },
  ]);

  test('returns the shown groups with a field', () => {
    expect(getShownFieldGroups(fields, groups)).toEqual([groups[0]]);
    expect(getShownFieldGroups(fields, undefined)).toEqual([]);
  });

  test('returns the fields of a group, or every shown field', () => {
    expect(getFieldsInGroup(fields, 'a')).toEqual([fields[0]]);
    expect(getFieldsInGroup(fields, 'h')).toEqual([]);
    expect(getFieldsInGroup(fields)).toEqual([fields[0]]);
  });
});

describe('hasFieldGroupTabs()', () => {
  /**
   * Make a group.
   * @param {string} name Name.
   * @returns {any} Group.
   */
  const group = (name) => ({ name, label: name, hidden: false, readonly: false });
  const groups = [group('a'), group('b')];

  const fields = /** @type {any[]} */ ([
    { name: 'x', _fieldGroup: 'a' },
    { name: 'y', _fieldGroup: 'b' },
  ]);

  const tabbed = { name: 'o', fields, _fieldGroups: groups };

  test('tells whether any fields are shown in tabs', () => {
    expect(hasFieldGroupTabs(fields, groups)).toBe(true);
    expect(hasFieldGroupTabs([fields[0]], groups)).toBe(false);

    /** @type {any[][]} */
    const lists = [
      [tabbed],
      [{ name: 'l', field: tabbed }],
      [{ name: 't', types: [{ name: 'a' }, { name: 'b', fields, _fieldGroups: groups }] }],
    ];

    lists.forEach((list) => {
      expect(hasFieldGroupTabs(list)).toBe(true);
    });
    expect(hasFieldGroupTabs([/** @type {any} */ ({ name: 'z' })])).toBe(false);
    expect(hasFieldGroupTabs([/** @type {any} */ ({ ...tabbed, _fieldGroupHidden: true })])).toBe(
      false,
    );
  });
});
