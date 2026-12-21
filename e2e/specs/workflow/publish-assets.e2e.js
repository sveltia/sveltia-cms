import { openEntryPullRequest, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getCard, openBoard, openEntry } from '../../fixtures/ui.js';

/**
 * Publishing merges the whole pull request, so the CMS refuses one that changes a file the entry
 * doesn’t display, or a file whose type doesn’t suit the field displaying it, like a script the
 * site serves from a media folder at its root.
 */

const collections = [
  {
    name: 'posts',
    label: 'Posts',
    label_singular: 'Post',
    folder: 'content/posts',
    create: true,
    fields: [
      { name: 'title', label: 'Title' },
      { name: 'cover', label: 'Cover', widget: 'image', required: false },
      { name: 'attachment', label: 'Attachment', widget: 'file', required: false },
      { name: 'data', label: 'Data', widget: 'file', accept: '.json', required: false },
      { name: 'body', label: 'Body', widget: 'richtext' },
    ],
  },
];

const PUBLIC_CONFIG = {
  ...WORKFLOW_CONFIG,
  media_folder: 'static',
  public_folder: '/',
  collections,
};

const ROOT_CONFIG = { ...PUBLIC_CONFIG, media_folder: '' };

/**
 * Pull requests to publish. The file at `path` is published already unless it’s `added`.
 * @type {{
 * name: string,
 * path: string,
 * body?: string,
 * fields?: string,
 * config?: object,
 * added?: boolean,
 * allowed?: boolean,
 * }[]}
 */
const CASES = [
  { name: 'a script the entry doesn’t use', path: 'static/app.js' },
  { name: 'a script in a comment', path: 'static/app.js', body: '<!-- ![](/app.js) -->' },
  { name: 'a script in a code block', path: 'static/app.js', body: '```\n![](/app.js)\n```' },
  { name: 'a script in a code span', path: 'static/app.js', body: 'Use `![](/app.js)`' },
  { name: 'a script as an image', path: 'static/app.js', body: '![](/app.js)' },
  { name: 'a script in an Image field', path: 'static/app.js', fields: 'cover: /app.js' },
  { name: 'a script in a File field', path: 'static/app.js', fields: 'attachment: /app.js' },
  { name: 'a new script', path: 'static/app.js', body: '![](/app.js)', added: true },
  { name: 'an image in a comment', path: 'static/a.png', body: '<!-- ![](/a.png) -->' },
  {
    name: 'the admin page',
    path: 'static/admin/index.html',
    body: '<!-- ![](/admin/index.html) -->',
  },
  {
    name: 'a package manifest at the root',
    path: 'package.json',
    body: '<!-- ![](/package.json) -->',
    config: ROOT_CONFIG,
  },
  {
    name: 'a TypeScript configuration file at the root',
    path: 'vite.config.ts',
    body: '<video src="/vite.config.ts"></video>',
    config: ROOT_CONFIG,
  },
  { name: 'a new image', path: 'static/a.png', body: '![](/a.png)', added: true, allowed: true },
  { name: 'a replaced image', path: 'static/a.png', fields: 'cover: /a.png', allowed: true },
  {
    name: 'a video',
    path: 'static/a.mp4',
    body: '<video src="/a.mp4"></video>',
    added: true,
    allowed: true,
  },
  {
    name: 'a document in a File field',
    path: 'static/a.pdf',
    fields: 'attachment: /a.pdf',
    added: true,
    allowed: true,
  },
  {
    name: 'a file the field explicitly accepts',
    path: 'static/a.json',
    fields: 'data: /a.json',
    added: true,
    allowed: true,
  },
];

CASES.forEach(
  ({ name, path, body = '', fields, config = PUBLIC_CONFIG, added = false, allowed = false }) => {
    test.describe(name, () => {
      test.use({ config });

      test(`${allowed ? 'is published' : 'isn’t published'} along with the entry`, async ({
        cms,
        github,
        page,
      }) => {
        if (!added) {
          github.commit({ [path]: 'original' });
        }

        const pullRequest = openEntryPullRequest(github, {
          slug: 'hello',
          files: {
            'content/posts/hello.md': `---\ntitle: Hello\n${
              fields ? `${fields}\n` : ''
            }---\n\nAn ordinary post.\n\n${body}\n`,
            [path]: 'changed',
          },
          status: 'pending_publish',
        });

        await cms.open();

        const board = await openBoard(page);

        await getCard(board.getByRole('list', { name: 'Ready' }), 'Hello')
          .getByRole('button', { name: 'Publish Entry' })
          .click();

        const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

        // The file is listed either way, for the reviewer to notice
        await expect(dialog.getByRole('listitem')).toHaveText([
          `${path} ${added ? 'New' : 'Replaces the published file'}`,
        ]);
        await dialog.getByRole('button', { name: 'Publish', exact: true }).click();

        if (allowed) {
          await expect.poll(() => pullRequest.state).toBe('merged');
          expect(github.readFile(path)).toBe('changed');
        } else {
          await expect(
            page
              .getByRole('alert')
              .filter({ hasText: 'comes with other changes the CMS can’t show you' }),
          ).toBeVisible();
          expect(pullRequest.state).toBe('open');
          expect(github.readFile(path)).toBe(added ? undefined : 'original');
        }
      });
    });
  },
);

test.describe('in the editor', () => {
  test.use({ config: PUBLIC_CONFIG });

  test('lists the files and refuses a script in a comment', async ({ cms, github, page }) => {
    github.commit({ 'static/app.js': 'original' });

    const pullRequest = openEntryPullRequest(github, {
      slug: 'hello',
      files: {
        'content/posts/hello.md': '---\ntitle: Hello\n---\n\nHi\n\n<!-- ![](/app.js) -->\n',
        'static/app.js': 'changed',
      },
      status: 'pending_publish',
    });

    await cms.open();
    await openEntry(page, 'Hello');
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

    await expect(dialog.getByRole('listitem')).toHaveText([
      'static/app.js Replaces the published file',
    ]);
    await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'comes with other changes the CMS can’t show you' }),
    ).toBeVisible();
    expect(pullRequest.state).toBe('open');
  });
});
