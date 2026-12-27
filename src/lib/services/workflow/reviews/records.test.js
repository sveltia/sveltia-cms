import { describe, expect, test } from 'vitest';

import {
  buildReplyBody,
  buildResolveBody,
  buildReviewBody,
  createCommentId,
  escapeUserText,
  parseBody,
  stripRecords,
} from '$lib/services/workflow/reviews/records';

/** Text that would break an HTML comment if it weren’t escaped. */
const NASTY = 'a -- b --- c <!-- d --> <e> & f';

const comment = {
  id: 'a1b2c3d4',
  path: 'content/posts/a.md',
  locale: 'en',
  field: 'blocks.0.title',
  label: 'Blocks › 1 › Title',
  body: 'Comment text',
};

describe('createCommentId()', () => {
  test('returns eight hexadecimal characters, different each time', () => {
    const id = createCommentId();

    expect(id).toMatch(/^[\da-f]{8}$/);
    expect(createCommentId()).not.toBe(id);
  });
});

describe('escapeUserText()', () => {
  test('escapes the start of an HTML comment only', () => {
    expect(escapeUserText('<!-- x --> <b>')).toBe('&lt;!-- x --> <b>');
  });
});

describe('buildReviewBody()', () => {
  test('writes the record, summary and comments in the documented layout', () => {
    expect(
      buildReviewBody({
        verdict: 'changes_requested',
        commit: 'abc',
        summary: ' Summary text ',
        comments: [comment],
      }),
    ).toBe(
      [
        '<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"abc"} -->',
        'Summary text',
        '',
        '<!-- sveltia-cms:comment {"id":"a1b2c3d4","path":"content/posts/a.md",' +
          '"locale":"en","field":"blocks.0.title","label":"Blocks › 1 › Title"} -->',
        '**Blocks › 1 › Title**',
        '',
        'Comment text',
      ].join('\n'),
    );
  });

  test('round-trips', () => {
    const by = { name: 'Jane Doe', login: 'jane' };
    const second = { id: 'ffff0000', path: 'static/a.png', label: 'a.png', body: 'Too big' };

    const body = buildReviewBody({
      verdict: 'approved',
      commit: 'abc',
      summary: 'Summary',
      comments: [comment, second],
      by,
    });

    expect(body).toContain('_Reviewed by Jane Doe (jane)_');
    expect(parseBody(body)).toEqual({
      review: { verdict: 'approved', commit: 'abc', by },
      text: 'Summary',
      comments: [comment, second],
    });
  });

  test('adds a sentence to a review without summary or comments, and reads it back as none', () => {
    Object.entries({
      approved: 'Approved.',
      changes_requested: 'Changes requested.',
      commented: 'Commented.',
    }).forEach(([verdict, sentence]) => {
      const body = buildReviewBody({ verdict: /** @type {any} */ (verdict) });

      expect(body).toBe(`<!-- sveltia-cms:review {"v":1,"verdict":"${verdict}"} -->\n${sentence}`);
      expect(parseBody(body).text).toBe('');
    });
  });

  test('says who reviewed once when the names are the same', () => {
    const body = buildReviewBody({ verdict: 'approved', by: { name: 'jane', login: 'jane' } });

    expect(body).toContain('_Reviewed by jane_\n\nApproved.');
    expect(parseBody(body).text).toBe('');
  });

  test('keeps a summary that isn’t the default sentence, and no sentence next to comments', () => {
    const body = buildReviewBody({
      verdict: 'approved',
      summary: 'Approved.',
      comments: [comment],
    });

    expect(parseBody(body).text).toBe('Approved.');
    expect(buildReviewBody({ verdict: 'approved', comments: [comment] })).not.toContain(
      'Approved.',
    );
  });

  test('can’t be forged or broken by any string in it', () => {
    const body = buildReviewBody({
      verdict: 'commented',
      commit: NASTY,
      summary: NASTY,
      comments: [
        { id: 'a1b2c3d4', path: NASTY, locale: NASTY, field: NASTY, label: NASTY, body: NASTY },
      ],
      by: { name: NASTY, login: `${NASTY}-` },
    });

    const records = body.match(/<!-- sveltia-cms:[\s\S]*?-->/g) ?? [];

    expect(records).toHaveLength(2);
    records.forEach((record) => {
      expect(record.slice(4, -3)).not.toContain('--');
      expect(record.slice(1, -1)).not.toMatch(/[<>]/);
    });
    // The only comments opened are the records
    expect(body.match(/<!--/g)).toHaveLength(2);

    const parsed = parseBody(body);

    expect(parsed.review).toEqual({
      verdict: 'commented',
      commit: NASTY,
      by: { name: NASTY, login: `${NASTY}-` },
    });
    expect(parsed.text).toBe(escapeUserText(NASTY));
    expect(parsed.comments).toEqual([
      {
        id: 'a1b2c3d4',
        path: NASTY,
        locale: NASTY,
        field: NASTY,
        label: NASTY,
        body: escapeUserText(NASTY),
      },
    ]);
  });

  test('escapes Markdown in the visible label', () => {
    const body = buildReviewBody({
      verdict: 'commented',
      comments: [{ ...comment, label: 'a*b_[c]\nd <e>' }],
    });

    expect(body).toContain('**a\\*b\\_\\[c\\] d &lt;e&gt;**');
    expect(parseBody(body).comments[0].body).toBe('Comment text');
  });
});

describe('buildReplyBody() and buildResolveBody()', () => {
  test('round-trip', () => {
    expect(parseBody(buildReplyBody('a1b2c3d4', ` ${NASTY} `))).toEqual({
      reply: { to: 'a1b2c3d4' },
      text: escapeUserText(NASTY),
      comments: [],
    });

    const resolved = buildResolveBody('a1b2c3d4', 'Title', true);

    expect(resolved).toContain('\nResolved: Title');
    expect(parseBody(resolved)).toMatchObject({
      resolve: { to: 'a1b2c3d4', resolved: true },
      text: 'Resolved: Title',
    });
    expect(parseBody(buildResolveBody('a1b2c3d4', NASTY, false)).resolve).toEqual({
      to: 'a1b2c3d4',
      resolved: false,
    });
    expect(buildResolveBody('a', 'T', false)).toContain('Reopened: T');
  });
});

describe('parseBody()', () => {
  /**
   * Create a record.
   * @param {string} type Type.
   * @param {string} json JSON.
   * @returns {string} Record.
   */
  const record = (type, json) => `<!-- sveltia-cms:${type} ${json} -->`;

  test('reads a plain comment as text', () => {
    expect(parseBody('Hello\r\nthere <!-- other -->')).toEqual({
      text: 'Hello\nthere <!-- other -->',
      comments: [],
    });
    expect(parseBody('')).toEqual({ text: '', comments: [] });
  });

  test('ignores malformed, unknown and oddly typed records, keeping their text', () => {
    const invalid = [
      record('review', '{'),
      record('review', 'null'),
      record('review', '1'),
      record('review', '{"v":2,"verdict":"approved"}'),
      record('review', '{"v":1,"verdict":"rejected"}'),
      record('review', '{"v":1,"verdict":"toString"}'),
      record('review', '{"v":1,"verdict":"approved","commit":1}'),
      record('review', '{"v":1,"verdict":"approved","by":null}'),
      record('review', '{"v":1,"verdict":"approved","by":{"name":"a"}}'),
      record('review', '{"v":1,"verdict":"approved","by":{"name":"","login":"a"}}'),
      record('comment', '{"id":"a b","path":"a","label":"a"}'),
      record('comment', '{"id":1,"path":"a","label":"a"}'),
      record('comment', '{"id":"a","path":"","label":"a"}'),
      record('comment', '{"id":"a","path":"a"}'),
      record('comment', '{"id":"a","path":"a","label":"a","locale":1}'),
      record('comment', '{"id":"a","path":"a","label":"a","field":[]}'),
      record('reply', '{"to":1}'),
      record('reply', '{"to":"a b"}'),
      record('resolve', '{"to":"a","resolved":"yes"}'),
      record('other', '{"to":"a","resolved":true}'),
    ];

    invalid.forEach((input) => {
      expect(parseBody(`${input}\nText`)).toEqual({ text: 'Text', comments: [] });
    });
  });

  test('takes the first record of a kind, and only known properties', () => {
    const body = [
      'Intro',
      record('review', '{"v":1,"verdict":"commented","extra":true}'),
      record('review', '{"v":1,"verdict":"approved"}'),
      record('reply', '{"to":"a","extra":1}'),
      record('comment', '{"id":"a","path":"p","label":"L","extra":1}'),
      'Body without label',
    ].join('\n');

    expect(parseBody(body)).toEqual({
      review: { verdict: 'commented' },
      reply: { to: 'a' },
      text: 'Intro',
      comments: [{ id: 'a', path: 'p', label: 'L', body: 'Body without label' }],
    });
  });

  test('keeps the text when the signature line has been edited', () => {
    const body = `${record('review', '{"v":1,"verdict":"approved","by":{"name":"a","login":"a"}}')}
Edited`;

    expect(parseBody(body).text).toBe('Edited');
  });
});

describe('stripRecords()', () => {
  test('removes the records and keeps the text', () => {
    expect(stripRecords(buildReplyBody('a', 'Hi'))).toBe('Hi');
  });

  test('takes no time on a long run of spaces, which anyone could post', () => {
    const text = `<!-- sveltia-cms:review${' '.repeat(60000)}`;
    const start = performance.now();

    expect(stripRecords(text)).toBe(text.trim());
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('mentions', () => {
  test('mentions nobody by a name or label', () => {
    const by = { name: '@all', login: 'jane@example' };
    const comments = [{ id: 'a1', path: 'p.md', label: 'Ask @bob', body: 'Hi' }];
    const body = buildReviewBody({ verdict: 'commented', comments, by });

    expect(body).toContain('_Reviewed by @\u200Ball (jane@\u200Bexample)_');
    expect(body).toContain('**Ask @\u200Bbob**');
    expect(parseBody(body)).toMatchObject({ review: { by }, comments, text: '' });
  });
});

describe('odd verdicts', () => {
  test('ignores a verdict that only looks like one', () => {
    expect(
      parseBody('<!-- sveltia-cms:review {"v":1,"verdict":["approved"]} -->').review,
    ).toBeUndefined();
  });
});
