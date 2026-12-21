import { describe, expect, test } from 'vitest';

import { parseAnswer, parsePartialAnswer } from './answer';

describe('parseAnswer()', () => {
  test('splits the changes from the text', () => {
    const edits = [
      // The code block in the value is escaped
      { keyPath: 'body', value: '```js\nlet a;\n```\nText' },
      { locale: 'fr', keyPath: 'title', value: null },
    ];

    expect(
      parseAnswer(
        `Here:\r\n\r\n\`\`\`sveltia-edits\r\n${JSON.stringify(edits, null, 2)}\n\`\`\`\n`,
      ),
    ).toEqual({ text: 'Here:', proposals: edits, unreadable: false });
    expect(
      parseAnswer('```sveltia-edits\n{ "keyPath": "title", "value": "A" }\n```\n\nDone').proposals,
    ).toEqual([{ keyPath: 'title', value: 'A' }]);
  });

  test('tells about changes that can’t be read', () => {
    expect(parseAnswer('A\n```sveltia-edits\n[{ oops\n```')).toEqual({
      text: 'A',
      proposals: [],
      unreadable: true,
    });
    expect(
      parseAnswer(
        '```sveltia-edits\n[1, {"keyPath": "a"}, {"keyPath": 1, "value": 1}, ' +
          '{"keyPath": "a", "value": 1, "locale": 1}, {"keyPath": "b", "value": 2}]\n```',
      ),
    ).toEqual({ text: '', proposals: [{ keyPath: 'b', value: 2 }], unreadable: true });
  });

  test('reads changes whose code block isn’t closed on a line of its own', () => {
    const json = '[{"keyPath":"a","value":"```js\\nb\\n```"}]';
    const proposals = [{ keyPath: 'a', value: '```js\nb\n```' }];

    ['', '\n', '```', '``` \n'].forEach((end) => {
      expect(parseAnswer(`A\n\n\`\`\`sveltia-edits\n${json}${end}`)).toEqual({
        text: 'A',
        proposals,
        unreadable: false,
      });
    });
    expect(parseAnswer(`\`\`\`sveltia-edits\n${json}\`\`\`\n\nDone`)).toEqual({
      text: 'Done',
      proposals,
      unreadable: false,
    });
    expect(parseAnswer('A\n```sveltia-edits\n[{"keyPath":')).toEqual({
      text: 'A',
      proposals: [],
      unreadable: true,
    });
  });

  test('leaves other code blocks alone', () => {
    const text = 'A\n\n```json\n[]\n```';

    expect(parseAnswer(text)).toEqual({ text, proposals: [], unreadable: false });
  });
});

describe('parsePartialAnswer()', () => {
  test.each([
    ['Hi', 'Hi', false],
    ['Hi\n\n`', 'Hi', false],
    ['Hi\n\n```svel', 'Hi', false],
    ['Hi\n\n```js\nlet a;', 'Hi\n\n```js\nlet a;', false],
    ['Use `a`', 'Use `a`', false],
    ['Hi\n\n```sveltia-edits', 'Hi', true],
    ['Hi\n\n```sveltia-edits\n[{"keyPath":', 'Hi', true],
    ['Hi\n\n```sveltia-edits\n[{"keyPath":"a","value":"```', 'Hi', true],
    ['Hi\n\n```sveltia-edits\n[{"keyPath":"a","value":1}]\n```', 'Hi', true],
    ['Hi\n\n```sveltia-edits\n[{"keyPath":"a","value":1}]\n```\n\nDone', 'Hi\n\n\n\nDone', true],
  ])('hides changes that aren’t complete: %j', (answer, text, editing) => {
    expect(parsePartialAnswer(answer)).toEqual({ text, editing });
  });
});
