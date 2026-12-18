import { describe, expect, it } from 'vitest';

import { canHoldValue, getAttributeValue } from './tag-attributes.js';

describe('canHoldValue()', () => {
  it.each(
    /** @type {[any, any[], any[]][]} */ ([
      [{}, ['a'], [1, true, null, ['a']]],
      [{ widget: 'image' }, ['a'], [{ src: 'a' }]],
      [{ widget: 'image', multiple: true }, [['a']], ['a']],
      [{ widget: 'number' }, [1], ['1']],
      [{ widget: 'number', value_type: 'int/string' }, ['1'], [1]],
      [{ widget: 'boolean' }, [true, false], ['true']],
      [{ widget: 'select' }, ['a', 1, true], [['a']]],
      [{ widget: 'list' }, [['a']], ['a', { a: 1 }]],
      [{ widget: 'object' }, [{ a: 1 }], ['a', ['a']]],
      [{ widget: 'code' }, [{ code: 'a' }], ['a']],
      [{ widget: 'code', output_code_only: true }, ['a'], [{ code: 'a' }]],
      [{ widget: 'hidden' }, ['a', 1, { a: 1 }], []],
    ]),
  )('checks the type %j saves', (field, accepted, rejected) => {
    expect(accepted.every((value) => canHoldValue({ name: 'a', ...field }, value))).toBe(true);
    expect(rejected.some((value) => canHoldValue({ name: 'a', ...field }, value))).toBe(false);
  });
});

describe('getAttributeValue()', () => {
  it('gets a value to write', () => {
    /** @type {any} */
    const field = { name: 'a' };

    expect(getAttributeValue(field, 'b')).toBe('b');
    expect(getAttributeValue(field, 0)).toBe(0);
    expect(getAttributeValue(field, true)).toBe(true);
    expect(getAttributeValue(field, { b: [1] })).toEqual({ b: [1] });
  });

  it('leaves out an empty value, and `false` unless it’s not the default', () => {
    ['', null, undefined, [], {}, false].forEach((value) => {
      expect(getAttributeValue({ name: 'a' }, value)).toBeUndefined();
    });
    expect(getAttributeValue({ name: 'a', widget: 'boolean', default: true }, false)).toBe(false);
  });
});
