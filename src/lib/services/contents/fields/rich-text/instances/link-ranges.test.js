/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, test } from 'vitest';

import {
  findLinkAndTagMatches,
  findLinkAndTagRanges,
  findLinkDefinitionMatches,
  findMultilineLinkAndTagRanges,
} from './link-ranges';

describe('findLinkAndTagRanges()', () => {
  const find = (/** @type {string} */ value, /** @type {[number, number][]} */ codeRanges = []) =>
    findLinkAndTagRanges(value, codeRanges).map(([start, end]) =>
      value.slice(Math.max(start, 0), end),
    );

  test('finds link destinations, tags, comments and autolinks', () => {
    expect(find('[a](/b_(c) "d") ![e](/f.png) [g] (h)')).toEqual(['](/b_(c) "d")', '](/f.png)']);
    expect(find('<a href="/>" b=\'<\'>c</a> <!-- <d --> <br/>')).toEqual([
      '<a href="/>" b=\'<\'>',
      '</a>',
      '<!-- <d -->',
      '<br/>',
    ]);
    expect(find('</b > <!--> [a](<b> [c](d "e") [f](g\n)')).toEqual(['</b >', '<b>', '](d "e")']);
    expect(find("<https://a.com/it's> <me@a.com> 1 < 2 > 1")).toEqual([
      "<https://a.com/it's>",
      '<me@a.com>',
    ]);
  });

  test('finds a destination with spaces around it, and one after text in brackets', () => {
    expect(find('[a]( /b ) [c](\t/d "e" )')).toEqual([']( /b )', '](\t/d "e" )']);
    expect(find('[![a](/b)](/c) [[d]](/e) [\\[f](/g)')).toEqual([
      '](/b)',
      '](/c)',
      '](/e)',
      '](/g)',
    ]);
  });

  test('ignores escaped and unopened links and tags', () => {
    expect(find('\\[a](/b) c](/d) \\<https://a.com/> \\<b>')).toEqual([]);
    // An escaped backslash
    expect(find('\\\\[a](/b) \\\\<b>')).toEqual(['](/b)', '<b>']);
  });

  test('ignores what the editor reads as text', () => {
    // Shortcodes in a link or tag
    expect(find('[a]({{< ref "b" >}}) <a href="{{< ref "b" >}}">')).toEqual([]);
    expect(find('[a](see b) 1 <b and\n\n> c <!-- d\n-->')).toEqual([]);
  });

  test('ignores what starts in code', () => {
    expect(find('`<a` b > <i>', [[0, 4]])).toEqual(['<i>']);
  });

  test('finds the destination of a link whose text is on multiple lines', () => {
    expect(find('[a\nb](/c) ![a\nb](/d)')).toEqual(['](/c)', '](/d)']);
    expect(find('[a\n\nb](/c)')).toEqual([]);
  });

  test('finds destinations in angle brackets and all kinds of titles', () => {
    expect(find("[a](</b c> 'd') [e](/f (g))")).toEqual(["](</b c> 'd')", '](/f (g))']);
  });
});

describe('findMultilineLinkAndTagRanges()', () => {
  const find = (/** @type {string} */ value, /** @type {[number, number][]} */ codeRanges = []) =>
    findMultilineLinkAndTagRanges(value, codeRanges).map(([start, end]) =>
      value.slice(Math.max(start, 0), end),
    );

  test('finds destinations, tags and comments with line breaks', () => {
    expect(find('[a](\n/b\n"c\nd"\n)')).toEqual(['](\n/b\n"c\nd"\n)']);
    expect(find('<img\n  src="/a"\n  alt="b\nc"\n>')).toEqual([
      '<img\n  src="/a"\n  alt="b\nc"\n>',
    ]);
    expect(find('> <img\n> src=/a >')).toEqual(['<img\n> src=/a >']);
    expect(find('a <!-- b\n\nc --> d')).toEqual(['<!-- b\n\nc -->']);
  });

  test('ignores what has a blank line, or starts in code', () => {
    expect(find('[a](\n\n/b) <img\n\nsrc="/a"> <b c="\n\n">')).toEqual([]);
    expect(find('`<a\n`b>', [[0, 5]])).toEqual([]);
  });

  test('goes on after code that has the start of a tag', () => {
    expect(find('`<!--` a\n\n<!--\nb\n-->', [[0, 6]])).toEqual(['<!--\nb\n-->']);
  });

  test('finds the labels that have a definition', () => {
    expect(find('[a] ![b][A  c] [d]\n\n[a c]: /e\n[a]: /f')).toEqual([
      '[a c]: /e',
      '[a]: /f',
      // Including the character before each
      '[a]',
      '][A  c]',
      '\n[a c]',
      '\n[a]',
    ]);
  });

  test('finds link reference definitions', () => {
    expect(
      find('[a]: /b "c"\n> [d]: </e f>\n1. - [g]:\n  /h\n        [i]: /j').slice(0, 4),
    ).toEqual(['[a]: /b "c"', '[d]: </e f>', '[g]:\n  /h', '[i]: /j']);
    expect(find('[^a]: /b\nc [d]: /e\n[f]: g h')).toEqual([]);
  });
});

describe('findLinkAndTagMatches()', () => {
  test('gives the destination and text of each link, and tells an image', () => {
    const matches = findLinkAndTagMatches('[a](/b "t") ![c](</d>) \\![e](/f) <br>', []);

    expect(
      matches.map(({ 0: markup, groups }) => [
        markup,
        groups?.text,
        groups?.destination,
        groups?.image !== undefined,
      ]),
    ).toEqual([
      ['](/b "t")', 'a', '/b', false],
      ['](</d>)', 'c', '</d>', true],
      ['](/f)', 'e', '/f', false],
      ['<br>', undefined, undefined, false],
    ]);
  });

  test('ignores what starts in code', () => {
    expect(findLinkAndTagMatches('`<a\n`b>', [[0, 5]])).toEqual([]);
  });
});

describe('findLinkDefinitionMatches()', () => {
  test('gives the label and the destination of each definition', () => {
    const matches = findLinkDefinitionMatches('[a]: /b "c"\n> [d]: </e f>\n[^g]: /h', []);

    expect(matches.map((match) => [match[1], match.groups?.destination])).toEqual([
      ['a', '/b'],
      ['d', '</e f>'],
    ]);
  });

  test('ignores a definition in code', () => {
    expect(findLinkDefinitionMatches('```\n[a]: /b\n```', [[0, 15]])).toEqual([]);
  });
});
