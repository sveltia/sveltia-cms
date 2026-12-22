import { expect, GITEA_CONFIG, GITHUB_CONFIG, GITLAB_CONFIG, test } from '../../fixtures/test.js';
import { getEditor, openBoard } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

/**
 * Posts that belong to a section, on Editorial Workflow with change sets.
 * @see https://github.com/sveltia/sveltia-cms/issues/1013
 */
const OPTIONS = {
  publish_mode: { type: 'editorial_workflow', change_sets: true },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'section',
          label: 'Section',
          widget: 'relation',
          collection: 'sections',
          value_field: '{{slug}}',
          search_fields: ['title'],
          display_fields: ['title'],
        },
      ],
    },
    {
      name: 'sections',
      label: 'Sections',
      label_singular: 'Section',
      folder: 'content/sections',
      create: true,
      fields: [{ name: 'title', label: 'Title' }],
    },
  ],
};

const SECTION_PATH = 'content/sections/guides.md';
const POST_PATH = 'content/posts/hello.md';
const SECTION = '---\ntitle: Guides\n---\n';
const POST = '---\ntitle: Hello\nsection: guides\n---\n';

/**
 * Create a change set from the Editorial Workflow page, which reopens the CMS on it.
 * @param {Page} page Page.
 * @returns {Promise<string>} Branch of the change set.
 */
const createChangeSet = async (page) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'New Change Set' }).click();
  await page.getByRole('textbox', { name: 'Change set name' }).fill('Spring Launch');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page).toHaveURL(/changes=spring-launch-/);
  await expect(page.getByText('No changes yet', { exact: false })).toBeVisible();

  return `cms/=changes/${new URL(page.url()).searchParams.get('changes')}`;
};

/**
 * Add a section, then a post in it, saving each of them.
 * @param {Page} page Page.
 */
const addSectionAndPost = async (page) => {
  const editor = getEditor(page);

  await page.getByRole('radio', { name: 'Contents' }).click();
  await page.getByRole('treeitem', { name: /^Sections/ }).click();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Guides');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();

  await page.getByRole('treeitem', { name: /^Posts/ }).click();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
  await editor.getByRole('radio', { name: 'Guides' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
};

/**
 * Publish the change set from its review.
 * @param {Page} page Page.
 */
const publishChangeSet = async (page) => {
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('button', { name: 'Hello' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible();
  await page.getByRole('button', { name: /^Status:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Ready' }).click();
  await expect(page.getByRole('button', { name: /^Status:.*Ready/ })).toBeEnabled();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Change Set' })
    .getByRole('button', { name: 'Publish' })
    .click();
  await expect(page).not.toHaveURL(/changes=/);
};

test.describe('GitHub', () => {
  test.use({ config: { ...GITHUB_CONFIG, ...OPTIONS } });

  test('publishes a new entry and the entry selecting it together', async ({
    cms,
    github,
    page,
  }) => {
    const { oid: mainBefore } = github.head;

    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    expect(github.readFile(SECTION_PATH, branch)).toBe(SECTION);
    expect(github.head.oid).toBe(mainBefore);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    await publishChangeSet(page);
    expect(github.readFile(POST_PATH)).toBe(POST);
    expect(github.readFile(SECTION_PATH)).toBe(SECTION);
  });
});

test.describe('GitHub without a configured branch', () => {
  const { branch: _branch, ...backend } = GITHUB_CONFIG.backend;

  test.use({ config: { ...GITHUB_CONFIG, ...OPTIONS, backend } });

  test('commits to the set, not the default branch', async ({ cms, github, page }) => {
    const { oid: mainBefore } = github.head;

    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    expect(github.head.oid).toBe(mainBefore);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    await publishChangeSet(page);
    expect(github.readFile(POST_PATH)).toBe(POST);
  });
});

test.describe('GitLab', () => {
  test.use({ config: { ...GITLAB_CONFIG, ...OPTIONS } });

  test('publishes a new entry and the entry selecting it together', async ({
    cms,
    gitlab,
    page,
  }) => {
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => gitlab.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => gitlab.mergeRequests.length).toBe(1);

    await publishChangeSet(page);
    expect(gitlab.readFile(POST_PATH)).toBe(POST);
    expect(gitlab.readFile(SECTION_PATH)).toBe(SECTION);
  });
});

test.describe('Gitea', () => {
  test.use({ config: { ...GITEA_CONFIG, ...OPTIONS } });

  test('publishes a new entry and the entry selecting it together', async ({
    cms,
    gitea,
    page,
  }) => {
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => gitea.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => gitea.pullRequests.length).toBe(1);

    await publishChangeSet(page);
    expect(gitea.readFile(POST_PATH)).toBe(POST);
    expect(gitea.readFile(SECTION_PATH)).toBe(SECTION);
  });
});
