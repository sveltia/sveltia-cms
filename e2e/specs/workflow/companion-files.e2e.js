import { parse } from 'yaml';

import { WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getCard, getEditor, getEntryRows, openBoard, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

test.use({
  config: {
    ...WORKFLOW_CONFIG,
    i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
    collections: [
      {
        name: 'applications',
        label: 'Applications',
        label_singular: 'Application',
        folder: 'content/applications',
        create: true,
        path: '{{slug}}/index',
        i18n: true,
        fields: [{ name: 'title', label: 'Title', i18n: true }],
        companion_files: [
          {
            name: 'validity',
            label: 'Validity',
            path: '{{slug}}/validity',
            format: 'yaml',
            extension: 'yaml',
            fields: [{ name: 'office', label: 'Office' }],
          },
        ],
      },
    ],
  },
});

const DIR = 'content/applications';

const PUBLISHED = {
  [`${DIR}/first/index.en.md`]: '---\ntitle: First\n---\n',
  [`${DIR}/first/index.fr.md`]: '---\ntitle: Premier\n---\n',
  [`${DIR}/first/validity.yaml`]: 'office: Geneva\n',
};

const BRANCH = 'cms/applications/first';

test.beforeEach(async ({ github }) => {
  github.commit(PUBLISHED);
});

/**
 * Save the open entry, leaving it as a draft.
 * @param {Page} page Page.
 */
const saveDraft = async (page) => {
  await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();
};

/**
 * Load the CMS again, so everything is read from the repository and its pull requests.
 * @param {Page} page Page.
 */
const reload = async (page) => {
  await page.goto(page.url().split('#')[0]);
  await page.reload();
};

/**
 * Change the value of the field in the companion file of the open entry.
 * @param {Page} page Page.
 * @param {string} value Value.
 */
const fillOffice = async (page, value) => {
  const editor = getEditor(page);

  await editor.getByRole('tab', { name: 'Validity' }).click();
  await editor.getByRole('textbox', { name: 'Office' }).fill(value);
};

/**
 * Check the values the open editor shows.
 * @param {Page} page Page.
 * @param {{ title: string, office: string }} values Expected values.
 */
const expectValues = async (page, { title, office }) => {
  const editor = getEditor(page);

  await editor.getByRole('tab', { name: 'Application' }).click();
  await expect(editor.getByRole('textbox', { name: 'Title' }).first()).toHaveValue(title);
  await editor.getByRole('tab', { name: 'Validity' }).click();
  await expect(editor.getByRole('textbox', { name: 'Office' })).toHaveValue(office);
};

test('saves a new entry and all of its files to one pull request', async ({
  cms,
  github,
  page,
}) => {
  const { oid: mainBefore } = github.head;

  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second');
  await editor
    .getByRole('group', { name: /Preview/ })
    .getByRole('radio', { name: 'French' })
    .click();
  await editor
    .getByRole('group', { name: /Edit.*French/ })
    .getByRole('textbox', { name: 'Title' })
    .fill('Deuxième');
  await fillOffice(page, 'Bern');
  await saveDraft(page);

  await expect.poll(() => github.pullRequests).toMatchObject([{ head: 'cms/applications/second' }]);

  const branch = 'cms/applications/second';

  expect(parse(github.readFile(`${DIR}/second/validity.yaml`, branch) ?? '')).toEqual({
    office: 'Bern',
  });
  expect(github.readFile(`${DIR}/second/index.en.md`, branch)).toContain('Second');
  expect(github.readFile(`${DIR}/second/index.fr.md`, branch)).toContain('Deuxième');
  expect(github.head.oid).toBe(mainBefore);

  // Read back from the pull request after a reload
  await reload(page);
  await expect(getEntryRows(page).filter({ hasText: 'Second' })).toHaveCount(1);
  await openEntry(page, 'Second', { checkTitle: false });
  await expectValues(page, { title: 'Second', office: 'Bern' });

  // A save that only changes the companion file leaves the main files as they are
  const before = github.received.length;

  await fillOffice(page, 'Basel');
  await saveDraft(page);
  await expect
    .poll(() => parse(github.readFile(`${DIR}/second/validity.yaml`, branch) ?? ''))
    .toEqual({ office: 'Basel' });
  expect(
    github.received
      .slice(before)
      .flatMap(({ fileChanges }) => fileChanges.additions ?? [])
      .map(({ path }) => path),
  ).toEqual([`${DIR}/second/validity.yaml`]);
  expect(github.pullRequests).toHaveLength(1);
});

test('edits, reviews and publishes a change to a companion file alone', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();
  await openEntry(page, 'First', { checkTitle: false });
  await fillOffice(page, 'Lausanne');
  await saveDraft(page);

  await expect
    .poll(() => parse(github.readFile(`${DIR}/first/validity.yaml`, BRANCH) ?? ''))
    .toEqual({ office: 'Lausanne' });
  expect(github.pullRequests).toMatchObject([{ head: BRANCH, state: 'open' }]);

  const changedFiles = github.getPullRequestFiles(github.pullRequests[0]);

  expect(changedFiles.map(({ path }) => path)).toEqual([`${DIR}/first/validity.yaml`]);

  // Loaded from the pull request, which holds no file of the main collection
  await reload(page);

  const board = await openBoard(page);

  await expect(getCard(board, 'First')).toHaveCount(1);
  await getCard(board, 'First').getByRole('button', { name: 'First' }).click();
  await expectValues(page, { title: 'First', office: 'Lausanne' });

  // Saving again while it’s in review updates the pull request
  await cms.changeStatus(/Status: .*Draft/, 'In Review');
  await fillOffice(page, 'Zurich');
  await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => parse(github.readFile(`${DIR}/first/validity.yaml`, BRANCH) ?? ''))
    .toEqual({ office: 'Zurich' });
  expect(github.pullRequests).toHaveLength(1);

  // Saving closes the editor, back to the board
  await getCard(board, 'First').getByRole('button', { name: 'First' }).click();
  await expectValues(page, { title: 'First', office: 'Zurich' });
  await cms.changeStatus(/Status: .*In Review/, 'Ready');
  await getEditor(page).getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect.poll(() => github.pullRequests[0].state).toBe('merged');
  expect(parse(github.readFile(`${DIR}/first/validity.yaml`) ?? '')).toEqual({ office: 'Zurich' });
  expect(github.readFile(`${DIR}/first/index.en.md`)).toBe(PUBLISHED[`${DIR}/first/index.en.md`]);

  // The published companion file is shown without a reload
  await page.getByRole('radio', { name: 'Contents' }).click();
  await openEntry(page, 'First', { checkTitle: false });
  await expectValues(page, { title: 'First', office: 'Zurich' });
});

test('shows a companion file changed in a pull request made elsewhere', async ({
  cms,
  github,
  page,
}) => {
  github.createBranch(BRANCH, github.head.oid);
  github.commit(
    { [`${DIR}/first/validity.yaml`]: 'office: Lugano\n' },
    { branch: BRANCH, author: github.user, message: 'Update Application “first”' },
  );
  github.openPullRequest({
    title: 'Update Application “first”',
    head: BRANCH,
    draft: true,
    labels: ['sveltia-cms/draft'],
    author: github.user,
  });

  await cms.open();
  await openEntry(page, 'First', { checkTitle: false });
  await expectValues(page, { title: 'First', office: 'Lugano' });
});

test('renames every file of an entry within its pull request', async ({ cms, github, page }) => {
  await cms.open();
  await openEntry(page, 'First', { checkTitle: false });
  await fillOffice(page, 'Lausanne');
  await saveDraft(page);
  await expect.poll(() => github.pullRequests).toHaveLength(1);
  await reload(page);
  await openEntry(page, 'First', { checkTitle: false });
  await expectValues(page, { title: 'First', office: 'Lausanne' });
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  await panel.getByRole('button', { name: 'Edit Slug' }).click();
  await panel.getByRole('textbox', { name: 'Slug' }).fill('renamed');
  await panel.getByRole('textbox', { name: 'Slug' }).press('Enter');
  await saveDraft(page);

  await expect
    .poll(() => github.readFile(`${DIR}/renamed/validity.yaml`, BRANCH) ?? '')
    .toContain('office: Lausanne');
  expect(github.readFile(`${DIR}/renamed/index.fr.md`, BRANCH)).toContain('Premier');
  expect(github.readFile(`${DIR}/first/validity.yaml`, BRANCH)).toBeUndefined();

  await reload(page);
  await openEntry(page, 'First', { checkTitle: false });
  await expectValues(page, { title: 'First', office: 'Lausanne' });
  await expect(getEditor(page).getByRole('tab')).toHaveCount(2);
});

test('deletes every file of an entry through a pull request', async ({ cms, github, page }) => {
  await cms.open();
  await openEntry(page, 'First', { checkTitle: false });
  await getEditor(page).getByRole('button', { name: 'Show Editor Options' }).click();
  await page.getByRole('menuitem', { name: 'Delete Entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect.poll(() => github.pullRequests).toHaveLength(1);
  await expect.poll(() => github.pullRequests[0].labels).toEqual(['sveltia-cms/pending_deletion']);

  Object.keys(PUBLISHED).forEach((path) => {
    expect(github.readFile(path, BRANCH)).toBeUndefined();
    expect(github.readFile(path)).toBeDefined();
  });

  // The editor is closed or stays on the entry, so go back to the list
  await reload(page);
  await openEntry(page, 'First', { checkTitle: false });
  await getEditor(page).getByRole('button', { name: 'Delete Entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect.poll(() => github.pullRequests[0].state).toBe('merged');
  Object.keys(PUBLISHED).forEach((path) => {
    expect(github.readFile(path)).toBeUndefined();
  });
  await expect(getEntryRows(page).filter({ hasText: 'First' })).toHaveCount(0);
});
