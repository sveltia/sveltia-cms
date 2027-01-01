import {
  addScripts,
  expect,
  GITEA_CONFIG,
  GITHUB_CONFIG,
  GITLAB_CONFIG,
  test,
} from '../../fixtures/test.js';
import { getEditor, getOpenedURL, openBoard } from '../../fixtures/ui.js';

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
 * Get the name of the branch of a change set in a contributor’s fork.
 * @param {string} branch Branch of the set as {@link createChangeSet} gives it.
 * @param {string} owner Owner of the fork.
 * @param {string} repo Name of the fork.
 * @returns {string} Branch name.
 */
const toForkSetBranch = (branch, owner, repo) =>
  branch.replace('cms/=changes/', `cms/${owner}/${repo}/=changes/`);

/**
 * Hand the change set over for review from its review page, then take it back, as an Open
 * Authoring contributor who can’t publish it.
 * @param {Page} page Page.
 */
const handOverAndTakeBack = async (page) => {
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('button', { name: 'Hello', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Status:/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Mark as Ready' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Send for Review' }).click();
  await expect(page.getByRole('button', { name: /^Status:.*In Review/ })).toBeEnabled();
  await page.getByRole('button', { name: /^Status:/ }).click();
  await page.getByRole('menuitem', { name: 'Return to Draft' }).click();
  await expect(page.getByRole('button', { name: /^Status:.*Draft/ })).toBeEnabled();
};

/**
 * Discard the change set from its review page.
 * @param {Page} page Page.
 */
const discardChangeSet = async (page) => {
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page).not.toHaveURL(/changes=/);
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
 * Skip from one check of the deploy preview to the next until the button on the review page has the
 * given name. A single skip does nothing while a check is in flight or yet to be scheduled.
 * @param {Page} page Page.
 * @param {string} name Name of the button.
 */
const waitForPreviewButton = async (page, name) => {
  await expect(async () => {
    await page.clock.fastForward('00:06');
    await expect(page.getByRole('button', { name })).toBeVisible({ timeout: 1000 });
  }).toPass();
};

/**
 * Publish the change set from its review.
 * @param {Page} page Page.
 */
const publishChangeSet = async (page) => {
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('button', { name: 'Hello', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guides', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Status:/ }).click();
  await page.getByRole('menuitem', { name: 'Mark as Ready' }).click();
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

  test('refuses to publish content the CMS doesn’t show', async ({ cms, github, page }) => {
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    // The text below the front matter isn’t read if there is a `body` property
    github.commit(
      { [POST_PATH]: '---\ntitle: Hello\nsection: guides\nbody: Shown\n---\nHidden\n' },
      { branch },
    );
    await page.reload();
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('button', { name: 'Hello', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitem', { name: 'Mark as Ready' }).click();
    // The `body` property has no field
    await page
      .getByRole('alertdialog', { name: 'Mark as Ready' })
      .getByRole('button', { name: 'Mark as Ready' })
      .click();
    await expect(page.getByRole('button', { name: /^Status:.*Ready/ })).toBeEnabled();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Change Set' })
      .getByRole('button', { name: 'Publish' })
      .click();
    await expect(
      page.getByText('it comes with changes the CMS can’t show you', { exact: false }).first(),
    ).toBeVisible();
    expect(github.readFile(POST_PATH)).toBeUndefined();
    expect(github.pullRequests[0].state).toBe('open');
  });

  test('lists the values the editor doesn’t show before they are published', async ({
    cms,
    github,
    page,
  }) => {
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    const text = '---\ntitle: Hello\nsection: guides\nlayout: other\n---\n';

    github.commit({ [POST_PATH]: text }, { branch });
    await page.reload();
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'layout' })).toHaveText(
      /Post: Hello ›\s*layout\s*:\s*"other"/,
    );
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitem', { name: 'Mark as Ready' }).click();

    const readyDialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

    await expect(readyDialog.getByRole('listitem')).toContainText('layout');
    await readyDialog.getByRole('button', { name: 'Mark as Ready' }).click();
    await expect(page.getByRole('button', { name: /^Status:.*Ready/ })).toBeEnabled();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();

    const publishDialog = page.getByRole('alertdialog', { name: 'Publish Change Set' });

    await expect(publishDialog.getByRole('listitem')).toContainText('layout');
    await publishDialog.getByRole('button', { name: 'Publish' }).click();
    await expect(page).not.toHaveURL(/changes=/);
    expect(github.readFile(POST_PATH)).toBe(text);
  });

  test('commits the changes of `prePublish` listeners to the set in one commit', async ({
    cms,
    github,
    page,
  }) => {
    await addScripts(page, {
      after: `
        CMS.registerEventListener({
          name: 'prePublish',
          handler: ({ entry }) =>
            entry.get('data').set('title', entry.getIn(['data', 'title']) + ' (Live)'),
        });
      `,
    });
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    const { oid: head } = github.getHead(branch);

    await publishChangeSet(page);
    expect(github.readFile(POST_PATH)).toBe(POST.replace('Hello', 'Hello (Live)'));
    expect(github.readFile(SECTION_PATH)).toBe(SECTION.replace('Guides', 'Guides (Live)'));

    const commit = github.getCommit(github.pullRequests[0].lastHead);

    expect(commit.parents).toEqual([head]);
    expect([...commit.paths].sort()).toEqual([POST_PATH, SECTION_PATH]);
  });

  test('follows the build of the preview on the review screen', async ({ cms, github, page }) => {
    // Never reach a deploy preview
    await page.context().route('https://*.example.com/**', (route) => route.fulfill({ body: '' }));
    await page.clock.install();
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    const { oid: sha } = github.getHead(branch);

    github.reportBuild(sha, { deployments: [{ environment: 'Preview', state: 'IN_PROGRESS' }] });
    await page.getByRole('button', { name: 'Review' }).click();
    await waitForPreviewButton(page, 'Building Preview…');
    await expect(page.getByRole('button', { name: 'Building Preview…' })).toBeDisabled();

    github.reportBuild(sha, { deployments: [{ environment: 'Preview', state: 'FAILURE' }] });
    await waitForPreviewButton(page, 'Check for Preview');
    await expect(page.getByText('The preview couldn’t be built.', { exact: false })).toBeVisible();

    // The build is run again, which the CMS only finds when asked to check
    github.reportBuild(sha, {
      deployments: [
        {
          environment: 'Preview',
          state: 'SUCCESS',
          environmentUrl: 'https://spring.preview.example.com',
        },
      ],
    });
    await page.getByRole('button', { name: 'Check for Preview' }).click();

    expect(await getOpenedURL(page, page.getByRole('button', { name: 'Open Preview' }))).toBe(
      'https://spring.preview.example.com/',
    );
  });
});

test.describe('GitHub with Open Authoring, as a maintainer', () => {
  const backend = { ...GITHUB_CONFIG.backend, open_authoring: true };

  test.use({ config: { ...GITHUB_CONFIG, ...OPTIONS, backend } });

  test('publishes a change set of the repository', async ({ cms, github, page }) => {
    await cms.open();

    const branch = await createChangeSet(page);

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    await expect.poll(() => github.pullRequests.length).toBe(1);
    expect(github.fork).toBeUndefined();

    await publishChangeSet(page);
    expect(github.readFile(POST_PATH)).toBe(POST);
  });
});

test.describe('GitHub with Open Authoring, as a contributor', () => {
  const backend = { ...GITHUB_CONFIG.backend, open_authoring: true };

  test.use({ config: { ...GITHUB_CONFIG, ...OPTIONS, backend } });

  test('hands over, takes back and discards a change set', async ({ cms, github, page }) => {
    github.canWrite = false;
    github.createFork();

    const { oid: mainBefore } = github.head;

    await cms.open();

    const id = await createChangeSet(page);
    const branch = github.forkBranch(toForkSetBranch(id, github.user.login, 'e2e-site'));

    await addSectionAndPost(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBe(POST);
    expect(github.readFile(SECTION_PATH, branch)).toBe(SECTION);
    expect(github.head.oid).toBe(mainBefore);
    expect(github.pullRequests).toEqual([]);

    await handOverAndTakeBack(page);
    expect(github.pullRequests).toMatchObject([{ head: branch, title: 'Spring Launch' }]);

    await discardChangeSet(page);
    await expect.poll(() => github.readFile(POST_PATH, branch)).toBeUndefined();
    expect(github.head.oid).toBe(mainBefore);
  });
});

test.describe('GitLab with Open Authoring, as a contributor', () => {
  const backend = { ...GITLAB_CONFIG.backend, open_authoring: true };

  test.use({ config: { ...GITLAB_CONFIG, ...OPTIONS, backend } });

  test('hands over, takes back and discards a change set', async ({ cms, gitlab, page }) => {
    gitlab.canWrite = false;
    gitlab.createFork();

    const { oid: mainBefore } = gitlab.head;

    await cms.open();

    const id = await createChangeSet(page);
    const branch = gitlab.forkBranch(toForkSetBranch(id, gitlab.user.login, 'e2e-site'));

    // The branch is only created with the first commit
    expect(gitlab.getWorkflowBranches({ includeFork: true })).toEqual([]);
    await addSectionAndPost(page);
    await expect.poll(() => gitlab.readFile(POST_PATH, branch)).toBe(POST);
    expect(gitlab.readFile(SECTION_PATH, branch)).toBe(SECTION);
    expect(gitlab.head.oid).toBe(mainBefore);
    expect(gitlab.mergeRequests).toEqual([]);

    await handOverAndTakeBack(page);
    expect(gitlab.mergeRequests).toMatchObject([
      { title: expect.stringContaining('Spring Launch'), sourceProjectId: gitlab.forkProjectId },
    ]);

    await discardChangeSet(page);
    await expect.poll(() => gitlab.readFile(POST_PATH, branch)).toBeUndefined();
    expect(gitlab.head.oid).toBe(mainBefore);
  });
});

test.describe('Gitea with Open Authoring, as a contributor', () => {
  const backend = { ...GITEA_CONFIG.backend, open_authoring: true };

  test.use({ config: { ...GITEA_CONFIG, ...OPTIONS, backend } });

  test('hands over, takes back and discards a change set', async ({ cms, gitea, page }) => {
    gitea.canWrite = false;
    gitea.createFork();

    const { oid: mainBefore } = gitea.head;

    await cms.open();

    const id = await createChangeSet(page);
    const headBranch = toForkSetBranch(id, gitea.user.login, gitea.repo);
    const branch = gitea.forkBranch(headBranch);

    await addSectionAndPost(page);
    await expect.poll(() => gitea.readFile(POST_PATH, branch)).toBe(POST);
    expect(gitea.readFile(SECTION_PATH, branch)).toBe(SECTION);
    expect(gitea.head.oid).toBe(mainBefore);
    expect(gitea.pullRequests).toEqual([]);

    await handOverAndTakeBack(page);
    expect(gitea.pullRequests).toMatchObject([
      { headBranch, title: expect.stringContaining('Spring Launch') },
    ]);

    await discardChangeSet(page);
    await expect.poll(() => gitea.readFile(POST_PATH, branch)).toBeUndefined();
    expect(gitea.head.oid).toBe(mainBefore);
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
