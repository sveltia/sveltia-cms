import { describe, expect, it } from 'vitest';

import { parseLiteral, stringifyLiteral } from './jsx-literals.js';

describe('parseLiteral()', () => {
  it.each([
    ['5', 5],
    [' -1.5e3 ', -1500],
    ['.5', 0.5],
    ['true', true],
    ['false', false],
    ['null', null],
    ['"a"', 'a'],
    [String.raw`'it\'s\n'`, "it's\n"],
    ['`a`', 'a'],
    ['[]', []],
    ["[1, 'b', [true],]", [1, 'b', [true]]],
    ['{}', {}],
    ['{ a: 1, \'b-c\': "d", e: { f: [null] }, }', { a: 1, 'b-c': 'd', e: { f: [null] } }],
  ])('reads %s', (source, value) => {
    expect(parseLiteral(source)).toEqual({ value });
  });

  it.each([
    '',
    'a',
    'undefined',
    '1 + 1',
    '`a\n  b`',
    '5px',
    '"a" + b',
    '`a${b}`', // eslint-disable-line no-template-curly-in-string
    String.raw`"\u00e9"`,
    String.raw`'\x41'`,
    '[a]',
    '[1 2]',
    '[1',
    '[,]',
    '{ a }',
    '{ a: b }',
    '{ a: 1, a: 2 }',
    '{ __proto__: 1 }',
    '{ 1: 2 }',
    String.raw`{ "\u0061": 1 }`,
    '{ ...a }',
    '() => 1',
    ']',
  ])('leaves %s alone', (source) => {
    expect(parseLiteral(source)).toBeUndefined();
  });
});

describe('stringifyLiteral()', () => {
  it('writes a value on a single line', () => {
    expect(
      stringifyLiteral({ a: ['b"', 1, undefined], 'c-d': { e: true }, f: {}, g: undefined }),
    ).toBe('{ a: ["b\\"", 1, null], "c-d": { e: true }, f: {} }');
  });
});
