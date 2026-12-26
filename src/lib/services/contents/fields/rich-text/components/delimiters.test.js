import { describe, expect, test } from 'vitest';

import { createDelimitedPattern, findDelimitedMatches } from './delimiters';

const DETAILS = /^<details>\s*<summary>(.*?)<\/summary>\n\n(.*?)\n<\/details>$/ms;
const DETAILS_DELIMITERS = { open: '<details>', close: '</details>' };
/**
 * Write a `<details>` element.
 * @param {string} title Summary.
 * @param {string} body Content.
 * @returns {string} Source.
 */
const details = (title, body) => `<details>\n<summary>${title}</summary>\n\n${body}\n</details>`;

/**
 * Get the sources of the instances of a component.
 * @param {string} text Text.
 * @param {RegExp} [pattern] Component pattern.
 * @param {any} [delimiters] Delimiters.
 * @returns {string[]} Sources.
 */
const find = (text, pattern = DETAILS, delimiters = DETAILS_DELIMITERS) =>
  findDelimitedMatches(text, pattern, delimiters).map(([source]) => source);

describe('findDelimitedMatches()', () => {
  test('matches a component nested in itself, two and three deep', () => {
    const inner = details('B', 'b');
    const outer = details('A', `${inner}\n\nafter`);
    const [match] = findDelimitedMatches(outer, DETAILS, DETAILS_DELIMITERS);

    expect([...match]).toEqual([outer, 'A', `${inner}\n\nafter`]);
    expect(find(details('A', details('B', details('C', 'c'))))).toHaveLength(1);
  });

  test('matches siblings, and siblings within an instance', () => {
    const a = details('A', 'a');
    const b = details('B', 'b');

    expect(find(`${a}\n\n${b}`)).toEqual([a, b]);
    expect(find(details('C', `${a}\n\n${b}`))).toEqual([details('C', `${a}\n\n${b}`)]);
  });

  test('stops a greedy pattern from reaching a sibling', () => {
    const pattern = /^{{% column size="(.*)" break="(.*)" %}}([\s\S]*){{% \/column %}}$/m;
    const delimiters = { open: '{{% column', close: '{{% /column %}}' };

    /**
     * Write a column.
     * @param {string} size Size.
     * @param {string} body Content.
     * @returns {string} Source.
     */
    const column = (size, body) =>
      `{{% column size="${size}" break="md" %}}\n${body}\n{{% /column %}}`;

    const nested = column('6', column('12', 'x'));
    const text = `${nested}\n\n${column('4', 'y')}`;
    const matches = findDelimitedMatches(text, pattern, delimiters);

    expect(matches.map(([source]) => source)).toEqual([nested, column('4', 'y')]);
    expect(matches[0].slice(1)).toEqual(['6', 'md', `\n${column('12', 'x')}\n`]);
  });

  test('leaves an unclosed instance as is, but finds a valid one within it', () => {
    const inner = details('B', 'b');

    expect(find(`<details>\n<summary>A</summary>\n\n${inner}`)).toEqual([inner]);
    expect(find('<details>\n<summary>A</summary>')).toEqual([]);
    expect(find('</details>')).toEqual([]);
  });

  test('leaves an instance the pattern doesn’t fit, but finds one within it', () => {
    const inner = details('B', 'b');

    expect(find(`<details>\n${inner}\n</details>`)).toEqual([inner]);
    // The pattern has to start where the instance does
    expect(find(details('A', 'a'), /<summary>(.*?)<\/summary>.*<\/details>/s)).toEqual([]);
  });

  test('ignores delimiters within a fenced code block or a code span', () => {
    const fenced = details('A', '```html\n</details>\n```');
    const spanned = details('A', 'Use `</details>` to close, not `<details>`.');

    expect(find(fenced)).toEqual([fenced]);
    expect(find(spanned)).toEqual([spanned]);
    // An instance within code is literal text
    expect(find(`\`\`\`\n${details('A', 'a')}\n\`\`\``)).toEqual([]);
    expect(find('`<details></details>`', /<details><\/details>/)).toEqual([]);
  });

  test('matches a component that is itself a fenced code block', () => {
    const pattern = /^~~~note\n(.*?)\n~~~$/ms;
    const delimiters = { open: /^~~~note$/m, close: /^~~~$/m };
    const nested = '~~~note\n~~~note\na\n~~~\n~~~';

    expect(find(nested, pattern, delimiters)).toEqual([nested]);
  });

  test('takes the earlier of overlapping delimiters, then the longer, then the closing one', () => {
    const pattern = /^:::note\n([\s\S]*?)\n:::$/m;
    const delimiters = { open: ':::note', close: ':::' };
    const nested = ':::note\n:::note\na\n:::\n:::';

    expect(find(nested, pattern, delimiters)).toEqual([nested]);
    // Both match the same text, so it closes
    expect(find('::\na\n::', /::\n(.*)\n::/, { open: /::/, close: /::/ })).toEqual([]);
    // The one starting first wins, even if it’s shorter
    expect(find('ab bc', /ab bc/, { open: /a|b /, close: / bc/ })).toEqual([]);
    expect(find('[[[x[x', /\[\[\[x\[x/, { open: '[[[', close: '[x' })).toEqual(['[[[x[x']);
    // At the same index, the longer one wins
    expect(find('[[x]', /\[\[x\]/, { open: '[', close: ']' })).toEqual([]);
    expect(find('<<x>>', /<<x>>/, { open: /<<|</, close: '>>' })).toEqual(['<<x>>']);
  });

  test('supports regular expression delimiters, ignoring empty matches and flags', () => {
    const pattern = /<box( \w+="\w+")*>.*?<\/box>/s;
    const delimiters = { open: /<box[^>]*>/gy, close: /<\/box>|(?!)|x{0}/g };
    const nested = '<box id="a">\n<box id="b">\n</box>\n</box>';

    expect(find(`a\n${nested}\nb`, pattern, delimiters)).toEqual([nested]);
    expect(find(`a\n${nested}\nb`, pattern, delimiters)).toEqual([nested]);
    expect(delimiters.open.lastIndex).toBe(0);
    expect(delimiters.open.flags).toBe('gy');
  });

  test('matches a string delimiter literally', () => {
    expect(find('$(a)$', /\$\((.)\)\$/, { open: '$(', close: ')$' })).toEqual(['$(a)$']);
  });

  test('takes whole lines for a block component', () => {
    const source = details('A', 'a');

    expect(find(`Use ${source} now`)).toEqual([]);
    expect(find(`Use ${source}`)).toEqual([]);
    expect(find(`${source} now`)).toEqual([]);
    expect(find(`${source} \t\nnow`)).toEqual([source]);
    expect(find(`now\n${source}`)).toEqual([source]);
    // The closing delimiter can include the line break
    expect(find('<a>\n1\n</a>\nnow', /<a>[\s\S]*/, { open: '<a>', close: /<\/a>\n/ })).toEqual([
      '<a>\n1\n</a>\n',
    ]);
  });

  test('finds an instance within one that doesn’t take whole lines, if it does itself', () => {
    const delimiters = { open: '<a>', close: '</a>' };
    const pattern = /<a>[\s\S]*?<\/a>/;

    expect(find('x <a>\n<a>\n</a>\n</a>', pattern, delimiters)).toEqual(['<a>\n</a>']);
    expect(find('x <a>\n<a></a></a>', pattern, delimiters)).toEqual([]);
  });

  test('keeps an inline component within a line', () => {
    const delimiters = { open: '{', close: '}' };
    const pattern = /\{[^|]*\}/;

    expect(find('a {b} c {d}', pattern, delimiters)).toEqual(['{b}', '{d}']);
    expect(find('{\n{b}\n} {c\n} {d}', pattern, delimiters)).toEqual(['{b}', '{d}']);
  });

  test('counts the delimiters in the code starting an instance only for that instance', () => {
    const delimiters = { open: /^~~~(?:x|note)$/m, close: /^~~~$|^end$/m };
    const pattern = /~~~note\n[\s\S]*/;
    // The inner instance is left open in the fence, so it takes another closing delimiter
    const source = '~~~note\n~~~x\n~~~\n\ntext\nend';

    expect(find(source, pattern, delimiters)).toEqual([source]);

    // An outer instance counts the one starting the code, but none within it
    const outer = '<o>\n~~~note\n~~~\nend\n</o>';

    expect(
      find(outer, /<o>[\s\S]*<\/o>/, { open: /<o>|^~~~note$/m, close: /<\/o>|^end$/m }),
    ).toEqual([outer]);
  });

  test('closes an instance starting a code block within the code', () => {
    const delimiters = { open: /^~~~note$/m, close: /^end$/m };
    const source = '~~~note\n~~~note\nend\nend\n~~~';

    expect(find(source, /~~~note\n[\s\S]*end/, delimiters)).toEqual(['~~~note\n~~~note\nend\nend']);
  });

  test('balances an instance around one that closes within the code it starts', () => {
    const delimiters = { open: /<o>|^~~~note$/m, close: /<\/o>|^~~~$/m };
    const source = '<o>\n~~~note\na\n~~~\n</o>';

    expect(find(source, /<o>[\s\S]*<\/o>/, delimiters)).toEqual([source]);
  });

  test('takes about linear time', () => {
    const start = performance.now();

    expect(find('<details>\n'.repeat(100000))).toEqual([]);
    expect(
      find(`${'<details>\n'.repeat(50000)}${'`</details>`\n'.repeat(50000)}</details>`),
    ).toEqual([]);
    // A quadratic search would take minutes
    expect(performance.now() - start).toBeLessThan(4000);
  }, 60000);

  test('keeps named groups and backreferences', () => {
    const pattern = /<(?<tag>\w+)>(x*)<\/\k<tag>>(?:\2)/;
    const [match] = findDelimitedMatches('- <a>x</a>x', pattern, { open: '<a>', close: '</a>x' });

    expect(match[0]).toBe('<a>x</a>x');
    expect(match.groups?.tag).toBe('a');
    expect(match[2]).toBe('x');
    expect([match.index, match.input]).toEqual([2, '- <a>x</a>x']);
  });

  test('takes components sharing a pattern or delimiters', () => {
    const delimiters = { open: '[', close: ']' };

    expect(find('[a] [b]', /\[a\]/, delimiters)).toEqual(['[a]']);
    expect(find('[a] [b]', /\[b\]/, delimiters)).toEqual(['[b]']);
    expect(find('[a] [b]', /\[b\]/g, delimiters)).toEqual(['[b]']);

    const pattern = /[[(]a[\])]/;

    expect(find('[a] (a)', pattern, delimiters)).toEqual(['[a]']);
    expect(find('[a] (a)', pattern, { open: '(', close: ')' })).toEqual(['(a)']);
  });
});

describe('createDelimitedPattern()', () => {
  test('keeps the flags and source, and returns the same pattern for the same definition', () => {
    const pattern = createDelimitedPattern(DETAILS, DETAILS_DELIMITERS);

    expect(pattern.source).toBe(DETAILS.source);
    expect(pattern.flags).toBe('ms');
    expect(createDelimitedPattern(DETAILS, DETAILS_DELIMITERS)).toBe(pattern);
    expect(createDelimitedPattern(/a/gy, DETAILS_DELIMITERS).flags).toBe('');
  });

  test('matches a block component only at the start', () => {
    const pattern = createDelimitedPattern(DETAILS, DETAILS_DELIMITERS);
    const source = details('A', details('B', 'b'));

    expect(`${source}\n\nmore`.match(pattern)?.[0]).toBe(source);
    expect(pattern.exec(source)?.[0]).toBe(source);
    expect(`a\n${source}`.match(pattern)).toBeNull();
    expect('<details>\n'.match(pattern)).toBeNull();
    // The closing delimiter isn’t an opening one
    expect('</details>'.match(pattern)).toBeNull();
    expect(details('A', 'a').replace('<summary>', '<b>').match(pattern)).toBeNull();
  });

  test('matches with the matcher it has created', () => {
    const pattern = createDelimitedPattern(DETAILS, DETAILS_DELIMITERS);

    expect(find(details('A', 'a'), pattern)).toEqual([details('A', 'a')]);
    expect(createDelimitedPattern(pattern, DETAILS_DELIMITERS)).toBe(pattern);
  });

  test('doesn’t search for the delimiters without a closing one', () => {
    const pattern = createDelimitedPattern(DETAILS, DETAILS_DELIMITERS);

    expect('<details>\n<details>'.match(pattern)).toBeNull();
  });

  test('reads further until the delimiters balance', () => {
    const pattern = createDelimitedPattern(DETAILS, DETAILS_DELIMITERS);
    const filler = Array(500).fill('text').join('\n\n');
    // The first paragraphs read end within a fenced code block with a closing delimiter
    const source = details('A', `\`\`\`\n${filler}\n</details>\n\`\`\`\n\n${filler}`);

    expect(`${source}\n\n${filler}`.match(pattern)?.[0]).toBe(source);
    expect(`<details>\n\n${filler}\n\n\`</details>\``.match(pattern)).toBeNull();
  });

  test('doesn’t take an opening delimiter that loses to a longer closing one', () => {
    const pattern = createDelimitedPattern(/:::[\s\S]*/, { open: ':', close: ':::' });

    expect(':::'.match(pattern)).toBeNull();
    expect(':::\n:::'.match(pattern)).toBeNull();
  });

  test('finds an inline component anywhere in a text', () => {
    const pattern = createDelimitedPattern(/\{b (.*?)\}(?=)$/, { open: '{b ', close: '}' });

    expect('a {b {b c}} d'.match(pattern)?.[0]).toBe('{b {b c}}');
    expect('a {b {b c}} d'.match(pattern)?.index).toBe(2);
    expect('none'.match(pattern)).toBeNull();
  });
});
