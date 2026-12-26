/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, test, vi } from 'vitest';

import { createDelimitedPattern } from '$lib/services/contents/fields/rich-text/components/delimiters';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

import {
  findBlockInstances,
  findInlineInstances,
  findSyntaxRanges,
  isWithinTable,
  matchBlockInstance,
} from './instances';

/** @type {any} */
const BLOCK = { id: 'x-box', pattern: /^<box>([^]*?)<\/box>\n*/ };
/** @type {any} */
const INLINE = { id: 'x-tag', pattern: /^\{(\w+)\}/ };
const isLiteral = () => false;

describe('findSyntaxRanges()', () => {
  test('finds the statements, expressions and tags', () => {
    const value = "import A from '@a/b'\n\nHi {f('@c')} <A b=\"@d\">@e</A>";

    expect(
      findSyntaxRanges(value, mdxEditorSyntax).ranges.map(([start, end]) =>
        value.slice(start, end).trim(),
      ),
    ).toEqual(["import A from '@a/b'", "{f('@c')}", '<A b="@d">', '</A>']);
  });

  test('tells if there is syntax that can’t be read', () => {
    expect(findSyntaxRanges('<A />', mdxEditorSyntax).hasError).toBe(false);
    expect(findSyntaxRanges('<A /> {', mdxEditorSyntax)).toEqual({
      ranges: [[0, 5]],
      hasError: true,
    });
  });
});

describe('isWithinTable()', () => {
  test('finds the rows of a table', () => {
    const check = (/** @type {string} */ value) => isWithinTable(value, value.indexOf('X'));

    expect(check('| X | b |')).toBe(true);
    expect(check('a\n\n> | X | b |')).toBe(true);
    // Without the pipes at both ends
    expect(check('a | X\n--- | :-:\n1 | 2\n\nb')).toBe(true);
    expect(check('b\n\na | b\n--- | ---\n1 | X')).toBe(true);
    expect(check('a | X | b')).toBe(false);
    expect(check('a | b\n--- | ---\n\nX\n\nc | d\n--- | ---')).toBe(false);
    expect(check('X\n---')).toBe(false);
  });
});

describe('matchBlockInstance()', () => {
  test('sets apart the newlines at the end of the match', () => {
    expect(matchBlockInstance('<box>a</box>\n\nb', BLOCK)).toMatchObject({
      core: '<box>a</box>',
      trailing: '\n\n',
    });
    expect(matchBlockInstance('a', BLOCK)).toBeUndefined();
  });
});

describe('findBlockInstances()', () => {
  test('finds a component nested in itself with `delimiters` as one instance', () => {
    const value = '<box>\n<box>\na\n</box>\n</box>\n\n<box>b</box>';

    const def = {
      ...BLOCK,
      pattern: /^<box>([^]*?)<\/box>\n*/m,
      delimiters: { open: '<box>', close: '</box>' },
    };

    const pattern = createDelimitedPattern(def.pattern, def.delimiters);

    const instances = findBlockInstances(value, [{ ...def, pattern }], {
      isLiteral,
      onSkip: vi.fn(),
    });

    expect(instances.map(({ match }) => match[1])).toEqual(['\n<box>\na\n</box>\n', 'b']);
  });

  test('finds the instances at the start of a line that aren’t literal', () => {
    const value = '<box>a\n<box></box>\nb <box>c</box>\n<box>d</box>';
    const onSkip = vi.fn();

    const find = (/** @type {any} */ options) =>
      findBlockInstances(value, [BLOCK], { isLiteral, onSkip, ...options }).map(({ index, end }) =>
        value.slice(index, end),
      );

    expect(find({})).toEqual(['<box>a\n<box></box>', '<box>d</box>']);
    expect(find({ isLiteral: (/** @type {number} */ index) => index === 0 })).toEqual([
      '<box></box>',
      '<box>d</box>',
    ]);
    expect(onSkip).not.toHaveBeenCalled();
  });

  test('reports an instance `fromBlock` throws on', () => {
    const onSkip = vi.fn();

    const def = {
      ...BLOCK,
      fromBlock: () => {
        throw new Error('No');
      },
    };

    expect(findBlockInstances('<box>a</box>', [def], { isLiteral, onSkip })).toEqual([]);
    expect(onSkip).toHaveBeenCalledWith(def);
  });
});

describe('findInlineInstances()', () => {
  test('finds an inline component nested in itself with `delimiters`', () => {
    const delimiters = { open: '{', close: '}' };
    const pattern = createDelimitedPattern(/^\{(.*)\}$/, delimiters);

    const instances = findInlineInstances('a {b {c}} d {e}', [{ ...INLINE, pattern, delimiters }], {
      isLiteral,
      blocks: [],
      rawLineRanges: [],
      cuts: [],
    });

    expect(instances.map(({ match }) => match[0])).toEqual(['{b {c}}', '{e}']);
  });

  test('matches the content of each line outside the block instances', () => {
    const value = '- {a}\n{b} {c}\n> # {d}';
    /** @type {any} */
    const blocks = [{ index: 6, end: 13 }];

    expect(
      findInlineInstances(value, [INLINE], {
        isLiteral,
        blocks: [],
        rawLineRanges: [],
        cuts: [],
      }).map(({ index }) => index),
    ).toEqual([2, 6, 18]);
    expect(
      findInlineInstances(value, [INLINE], { isLiteral, blocks, rawLineRanges: [], cuts: [] }),
    ).toHaveLength(2);
  });

  test('ignores an empty match', () => {
    const options = { isLiteral, blocks: [], rawLineRanges: [], cuts: [] };

    expect(
      findInlineInstances('a {b}', [{ ...INLINE, pattern: /(?:\{\w+\})?/ }], options),
    ).toHaveLength(1);
  });
});
