import { describe, expect, test } from 'vitest';

import {
  getPairedListKeyPaths,
  hasDuplicatedSubField,
  hasLocalizedSubField,
  isPairedList,
} from './pairing';

describe('Test hasLocalizedSubField()', () => {
  test('should find a subfield with a value of its own in each locale at any depth', () => {
    ['translate', true, 'duplicate_if_empty', 'duplicate_keys'].forEach((i18n) => {
      const subField = { name: 'a', widget: 'keyvalue', i18n };

      /** @type {any[]} */
      const fieldConfigs = [
        { field: subField },
        { fields: [{ name: 'b', widget: 'object', fields: [subField] }] },
        { types: [{ name: 'c' }, { name: 'd', fields: [subField] }] },
      ];

      fieldConfigs.forEach((fieldConfig) => {
        expect(hasLocalizedSubField(fieldConfig)).toBe(true);
      });
    });
  });

  test('should ignore the field itself and shared or default locale only subfields', () => {
    ['duplicate', 'sync', false, undefined].forEach((i18n) => {
      expect(
        hasLocalizedSubField(
          /** @type {any} */ ({ i18n: true, fields: [{ name: 'a', widget: 'string', i18n }] }),
        ),
      ).toBe(false);
    });
  });
});

describe('Test hasDuplicatedSubField()', () => {
  /** @type {any} */
  const duplicated = { name: 'name', widget: 'string', i18n: 'duplicate' };
  /** @type {any} */
  const translatable = { name: 'description', widget: 'text', i18n: true };

  test('should find a duplicated subfield', () => {
    expect(hasDuplicatedSubField(/** @type {any} */ ({ fields: [translatable, duplicated] }))).toBe(
      true,
    );
    expect(hasDuplicatedSubField(/** @type {any} */ ({ field: duplicated }))).toBe(true);
    expect(
      hasDuplicatedSubField(
        /** @type {any} */ ({ types: [{ name: 'a' }, { name: 'b', fields: [duplicated] }] }),
      ),
    ).toBe(true);
  });

  test('should find a subfield using the `sync` strategy', () => {
    expect(
      hasDuplicatedSubField(
        /** @type {any} */ ({
          fields: [translatable, { name: 'url', widget: 'string', i18n: 'sync' }],
        }),
      ),
    ).toBe(true);
  });

  test('should find a subfield using the `duplicate_if_empty` strategy', () => {
    expect(
      hasDuplicatedSubField(
        /** @type {any} */ ({
          fields: [translatable, { name: 'caption', widget: 'string', i18n: 'duplicate_if_empty' }],
        }),
      ),
    ).toBe(true);
  });

  test('should ignore the `duplicate_if_empty` option of a subfield not supporting it', () => {
    // Such a subfield works like a translatable one, so the items aren’t paired
    expect(
      hasDuplicatedSubField(
        /** @type {any} */ ({
          fields: [
            translatable,
            { name: 'draft', widget: 'boolean', i18n: 'duplicate_if_empty' },
            {
              name: 'colors',
              widget: 'select',
              options: ['red'],
              multiple: true,
              i18n: 'duplicate_if_empty',
            },
            { name: 'photos', widget: 'image', multiple: true, i18n: 'duplicate_if_empty' },
          ],
        }),
      ),
    ).toBe(false);
  });

  test('should find a duplicated subfield nested in another subfield', () => {
    expect(
      hasDuplicatedSubField(
        /** @type {any} */ ({
          fields: [{ name: 'details', widget: 'object', fields: [duplicated] }],
        }),
      ),
    ).toBe(true);
  });

  test('should return false without a duplicated subfield', () => {
    expect(hasDuplicatedSubField(/** @type {any} */ ({ fields: [translatable] }))).toBe(false);
    expect(hasDuplicatedSubField(/** @type {any} */ ({ field: translatable }))).toBe(false);
    expect(hasDuplicatedSubField(/** @type {any} */ ({ name: 'tags', widget: 'list' }))).toBe(
      false,
    );
  });
});

describe('Test isPairedList() and getPairedListKeyPaths()', () => {
  /** @type {any} */
  const pairedList = {
    name: 'residences',
    widget: 'list',
    i18n: true,
    fields: [{ name: 'name', widget: 'string', i18n: 'duplicate' }],
  };

  test('should only accept a translatable List field with a duplicated subfield', () => {
    expect(isPairedList(pairedList)).toBe(true);
    expect(isPairedList({ ...pairedList, i18n: 'duplicate' })).toBe(false);
    expect(isPairedList({ ...pairedList, fields: [{ name: 'name', widget: 'string' }] })).toBe(
      false,
    );
    expect(isPairedList({ ...pairedList, widget: 'object' })).toBe(false);
  });

  test('should find the paired List fields, including those in an Object field', () => {
    /** @type {any[]} */
    const fields = [
      { name: 'title', widget: 'string' },
      pairedList,
      { name: 'details', widget: 'object', fields: [pairedList] },
      { name: 'blocks', widget: 'object', types: [{ name: 'a', fields: [pairedList] }] },
    ];

    expect(getPairedListKeyPaths(fields)).toEqual(['residences', 'details.residences']);
    expect(getPairedListKeyPaths([pairedList], 'details')).toEqual(['details.residences']);
  });
});
