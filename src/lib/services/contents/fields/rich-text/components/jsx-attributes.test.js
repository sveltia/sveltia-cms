import { describe, expect, it } from 'vitest';

import { canHoldValue, readAttributes, readSyntax, writeAttribute } from './jsx-attributes.js';

describe('readSyntax()', () => {
  it('gets the syntax at the start of the text', () => {
    expect(readSyntax('<A b={">"} /> c')).toBe('<A b={">"} />');
    expect(readSyntax('{a} b')).toBe('{a}');
    expect(readSyntax('a {b}')).toBeUndefined();
    expect(readSyntax('')).toBeUndefined();
  });
});

describe('readAttributes()', () => {
  it('reads literal values', () => {
    expect(readAttributes('<A.B c="d &amp; e" f={[1]} g h-i=\'j\'>', 'A.B')).toEqual({
      c: 'd & e',
      f: [1],
      g: true,
      'h-i': 'j',
    });
    expect(readAttributes('<A/>', 'A')).toEqual({});
  });

  it.each(['<A {...b} />', '<A b={c} />', '<A b b />', '<A b="&copy;" />', '<A /* b */ />'])(
    'rejects %s',
    (tag) => {
      expect(readAttributes(tag, 'A')).toBeUndefined();
    },
  );
});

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

describe('writeAttribute()', () => {
  it('writes a value', () => {
    /** @type {any} */
    const field = { name: 'a' };

    expect(writeAttribute(field, 'b "c" &amp; d')).toBe(' a="b &quot;c&quot; &amp;amp; d"');
    expect(writeAttribute(field, 'b\nc')).toBe(' a={"b\\nc"}');
    expect(writeAttribute(field, 0)).toBe(' a={0}');
    expect(writeAttribute(field, true)).toBe(' a');
    expect(writeAttribute(field, { b: [1] })).toBe(' a={{ b: [1] }}');
  });

  it('leaves out an empty value, and `false` unless it’s not the default', () => {
    ['', null, undefined, [], {}, false].forEach((value) => {
      expect(writeAttribute({ name: 'a' }, value)).toBe('');
    });
    expect(writeAttribute({ name: 'a', widget: 'boolean', default: true }, false)).toBe(
      ' a={false}',
    );
  });
});
