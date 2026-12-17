import { describe, expect, it } from 'vitest';

import { escapeText, unescapeText } from './jsx-text.js';

describe('escapeText() and unescapeText()', () => {
  it.each([
    ['a *b*', 'a *b*'],
    ['{a} <b> \\c', '\\{a\\} \\<b> \\\\c'],
    ['export it', '&#101;xport it'],
    ['a\n\nimport b\nexport c', 'a\n\n&#105;mport b\nexport c'],
    ['exports, important', 'exports, important'],
    ['```\n{a}\n```', '\\`\\`\\`\n\\{a\\}\n\\`\\`\\`'],
    ['a ```\nb\n```', 'a \\`\\`\\`\nb\n\\`\\`\\`'],
    ['a\n ~~~', 'a\n \\~\\~\\~'],
    ['\\```', '\\\\\\`\\`\\`'],
    ['a `{b}` {c} ``d`{``', 'a `{b}` \\{c\\} ``d`{``'],
    ['`{', '\\`\\{'],
    ['`a\n\n{b}`', '\\`a\n\n\\{b\\}\\`'],
    ['\\`{a}`', '\\\\`{a}`'],
  ])('escapes %j', (text, escapedText) => {
    expect(escapeText(text)).toBe(escapedText);
    expect(unescapeText(escapedText)).toBe(text);
  });

  it('leaves any other character reference alone', () => {
    expect(unescapeText('&#101;xtra a')).toBe('&#101;xtra a');
  });

  it('leaves a statement alone in a paragraph', () => {
    expect(escapeText('export {a}', { inline: true })).toBe('export \\{a\\}');
  });
});
