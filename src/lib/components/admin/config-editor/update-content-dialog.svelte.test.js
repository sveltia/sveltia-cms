import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
import { planMigration } from '$lib/services/config/editor/migration/plan';
import { ContentChangedError } from '$lib/services/config/editor/migration/save';
import { ConfigFileConflictError } from '$lib/services/config/editor/save';
import { allUnpublishedEntries } from '$lib/services/workflow';

import UpdateContentDialog from './update-content-dialog.svelte';

/**
 * @import { ContentFieldChange, MigrationPlan } from '$lib/types/private';
 */

vi.mock('$lib/services/backends/remote-check', () => ({ tryCheckForRemoteChanges: vi.fn() }));
vi.mock('$lib/services/config/editor/migration/plan', () => ({
  planMigration: vi.fn(),
  isSamePlan: vi.fn(),
}));
vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn((name) => {
    if (name.startsWith('gone')) {
      return undefined;
    }

    // A companion file’s collection is given the labels of its parent
    return name === 'posts>validity'
      ? { name: 'posts', _companion: { label: 'Validity' } }
      : { name };
  }),
  getCollectionLabel: vi.fn(({ name }) => name.toUpperCase()),
}));
vi.mock('$lib/services/contents/collection/files', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollectionFile: vi.fn((_collection, name) => (name === 'about' ? { label: 'About' } : {})),
}));

/**
 * Create a change.
 * @param {string} id ID.
 * @param {Partial<ContentFieldChange>} [props] Properties.
 * @returns {ContentFieldChange} Change.
 */
const createChange = (id, props = {}) => ({
  id,
  type: 'rename',
  collectionName: 'posts',
  path: [],
  key: id,
  label: id,
  ...props,
});

const changes = [
  createChange('author', { newKey: 'writer', newLabel: 'writer' }),
  createChange('block', { type: 'rename_type', newLabel: 'box', fileName: 'about' }),
  createChange('old', { type: 'remove', collectionName: 'gone', fileName: 'main' }),
  createChange('new', { type: 'fill', isIndexFile: true }),
];

/**
 * Create a plan.
 * @param {Partial<MigrationPlan>} [props] Properties.
 * @returns {MigrationPlan} Plan.
 */
const createPlan = (props = {}) => ({
  changes: [
    { action: 'update', path: 'content/a.md', data: 'a' },
    { action: 'update', path: 'content/b.md', data: 'b' },
  ],
  collections: [{ name: 'posts', label: 'Posts', count: 2 }],
  fileCount: 2,
  skipped: [],
  ...props,
});

const onSaveContent = vi.fn();
const onSaveConfig = vi.fn();
const props = { open: true, changes, configPath: 'admin/config.yml', onSaveContent, onSaveConfig };
const dialog = page.getByRole('dialog', { name: 'Update Content' });
const saveButton = dialog.getByRole('button', { name: 'Save and Update Content' });
const configOnlyButton = dialog.getByRole('button', { name: 'Save Configuration Only' });
const summary = dialog.getByText(/^\s*\W?2\W? content files will be updated\.\s*$/);

/**
 * Get a checkbox of the dialog.
 * @param {string} name Name.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const checkbox = (name) => {
  const options = { name, exact: true };

  return dialog.getByRole('checkbox', options);
};

describe('UpdateContentDialog', () => {
  beforeEach(() => {
    vi.mocked(tryCheckForRemoteChanges).mockReset().mockResolvedValue(true);
    vi.mocked(planMigration).mockReset().mockResolvedValue(createPlan());
    onSaveContent.mockReset().mockResolvedValue(undefined);
    onSaveConfig.mockReset();
    allUnpublishedEntries.current = [];
  });

  test('chooses the renames by default and shows what would change', async () => {
    let resolve = /** @type {(plan: any) => void} */ (vi.fn());

    vi.mocked(planMigration).mockImplementationOnce(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );
    await render(UpdateContentDialog, props);

    await expect.element(dialog.getByText('Checking the content files…')).toBeVisible();
    await expect.element(saveButton).toBeDisabled();
    await expect.element(checkbox('POSTS: author → writer')).toBeChecked();
    await expect.element(checkbox('POSTS / About: block → box')).toBeChecked();
    await expect.element(checkbox('gone / main: old')).not.toBeChecked();
    await expect
      .element(dialog.getByRole('checkbox', { name: /POSTS.*\(index file\): new/ }))
      .not.toBeChecked();
    await expect.element(dialog.getByText('Renamed Fields')).toBeVisible();
    expect(tryCheckForRemoteChanges).toHaveBeenCalledOnce();
    await expect.poll(() => vi.mocked(planMigration).mock.calls.length).toBe(1);
    expect(vi.mocked(planMigration).mock.calls[0][0].map(({ id }) => id)).toEqual([
      'author',
      'block',
    ]);

    resolve(createPlan());

    await expect.element(summary).toBeVisible();
    await expect.element(dialog.getByText('Posts: 2')).toBeVisible();
    await expect
      .element(dialog.getByText(/Deleted values can’t be restored/))
      .not.toBeInTheDocument();
    await expect.element(dialog.getByText(/Unpublished entries/)).not.toBeInTheDocument();
    await saveButton.click();
    await expect.poll(() => onSaveContent.mock.calls.length).toBe(1);
    expect(onSaveContent.mock.calls[0][0].plan).toEqual(createPlan());
    expect(onSaveContent.mock.calls[0][0].changes.map((/** @type {any} */ c) => c.id)).toEqual([
      'author',
      'block',
    ]);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('checks again when the choice changes, without checking the repository again', async () => {
    await render(UpdateContentDialog, props);
    await expect.element(summary).toBeVisible();

    await checkbox('gone / main: old').click();
    await expect.element(dialog.getByText(/Deleted values can’t be restored/)).toBeVisible();
    await expect.poll(() => vi.mocked(planMigration).mock.calls.length).toBe(2);

    await checkbox('gone / main: old').click();
    await checkbox('POSTS: author → writer').click();
    await checkbox('POSTS / About: block → box').click();

    await expect.element(dialog.getByText(/Nothing is selected/)).toBeVisible();
    await expect.element(saveButton).toBeDisabled();
    expect(vi.mocked(planMigration).mock.calls).toHaveLength(4);
    expect(tryCheckForRemoteChanges).toHaveBeenCalledOnce();
  });

  test('ignores a result that is out of date', async () => {
    let resolveFirst = /** @type {(plan: any) => void} */ (vi.fn());
    let rejectSecond = /** @type {(reason: Error) => void} */ (vi.fn());

    vi.mocked(planMigration)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSecond = reject;
          }),
      );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(UpdateContentDialog, props);
    await expect.poll(() => vi.mocked(planMigration).mock.calls.length).toBe(1);
    await checkbox('POSTS: author → writer').click();
    await expect.poll(() => vi.mocked(planMigration).mock.calls.length).toBe(2);
    await checkbox('POSTS: author → writer').click();
    await expect.element(summary).toBeVisible();

    resolveFirst(createPlan({ changes: [] }));
    rejectSecond(new Error('No'));

    await expect.element(summary).toBeVisible();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
  });

  test('ignores a choice changed while the repository is being checked', async () => {
    let resolve = /** @type {(ok: boolean) => void} */ (vi.fn());

    vi.mocked(tryCheckForRemoteChanges).mockImplementation(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );
    await render(UpdateContentDialog, props);
    await checkbox('POSTS: author → writer').click();
    resolve(true);

    await expect.element(summary).toBeVisible();
    expect(planMigration).toHaveBeenCalledOnce();
  });

  test('reports a failed check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(planMigration).mockRejectedValue(new Error('No'));
    await render(UpdateContentDialog, props);

    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The content files couldn’t be checked.');
    await expect.element(saveButton).toBeDisabled();
  });

  test('tells when no files need to be changed', async () => {
    vi.mocked(planMigration).mockResolvedValue(createPlan({ changes: [], collections: [] }));
    await render(UpdateContentDialog, props);

    await expect.element(dialog.getByText('No content files need to be changed.')).toBeVisible();
    await expect.element(saveButton).toBeDisabled();
  });

  test('leaves out the configuration file', async () => {
    vi.mocked(planMigration).mockResolvedValue(
      createPlan({ changes: [{ action: 'update', path: 'admin/config.yml', data: 'a' }] }),
    );
    await render(UpdateContentDialog, props);

    await expect
      .element(dialog.getByText(/The configuration file is also a content file/))
      .toBeVisible();
    await expect.element(saveButton).toBeDisabled();
  });

  test('lists the skipped files by reason, cut with a count', async () => {
    vi.mocked(planMigration).mockResolvedValue(
      createPlan({
        skipped: [
          ...Array.from({ length: 12 }, (_value, i) => ({
            path: `content/${i}.md`,
            reason: /** @type {const} */ ('conflict'),
          })),
          { path: 'content/x.md', reason: 'failed' },
        ],
      }),
    );
    await render(UpdateContentDialog, props);

    const alert = dialog.getByRole('alert');

    await expect.element(alert).toMatchTextContent('files will be left as they are.');
    await expect.element(alert).toMatchTextContent('A value already exists under the new name.');
    await expect.element(alert).toMatchTextContent('The file couldn’t be checked.');
    await expect.element(dialog.getByText('content/9.md')).toBeVisible();
    await expect.element(dialog.getByText('content/10.md')).not.toBeInTheDocument();
    await expect.element(alert).toMatchTextContent(/…and \W?2\W? more files/);
  });

  test('lists the updated references and the comments warning', async () => {
    await render(UpdateContentDialog, {
      ...props,
      hasComments: true,
      references: [{ option: 'collections.posts.summary', from: '{{a}}', to: '{{b}}' }],
    });

    await expect.element(dialog.getByText('collections.posts.summary')).toBeVisible();
    await expect.element(dialog.getByText('{{b}}')).toBeVisible();
    await expect.element(dialog.getByText(/has comments, which will be lost/)).toBeVisible();
  });

  test('saves as usual when only the configuration has options to update', async () => {
    await render(UpdateContentDialog, {
      ...props,
      changes: [],
      references: [{ option: 'collections.posts.summary', from: 'a', to: 'b' }],
    });

    const simple = page.getByRole('dialog', { name: 'Save' });

    await expect.element(simple.getByText('collections.posts.summary')).toBeVisible();
    await expect
      .element(simple.getByRole('button', { name: 'Save Configuration Only' }))
      .not.toBeInTheDocument();
    expect(tryCheckForRemoteChanges).not.toHaveBeenCalled();
    await simple.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => onSaveConfig.mock.calls.length).toBe(1);
    expect(onSaveContent).not.toHaveBeenCalled();
  });

  test('saves the configuration only', async () => {
    await render(UpdateContentDialog, props);
    await configOnlyButton.click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(onSaveConfig).toHaveBeenCalledOnce();
    expect(onSaveContent).not.toHaveBeenCalled();
  });

  test('can be cancelled', async () => {
    await render(UpdateContentDialog, props);
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(onSaveConfig).not.toHaveBeenCalled();
    expect(onSaveContent).not.toHaveBeenCalled();
  });

  test('warns about unpublished entries of an affected collection', async () => {
    allUnpublishedEntries.current = /** @type {any} */ ([
      { workflow: { collectionName: 'news' } },
      { workflow: { collectionName: 'other', companions: [{ collectionName: 'posts' }] } },
    ]);
    await render(UpdateContentDialog, props);

    await expect.element(dialog.getByText(/Unpublished entries aren’t updated/)).toBeVisible();
  });

  test('names companion files by their labels, never by their internal names', async () => {
    allUnpublishedEntries.current = /** @type {any} */ ([
      { workflow: { collectionName: 'posts' } },
    ]);
    await render(UpdateContentDialog, {
      ...props,
      changes: [
        createChange('note', { collectionName: 'posts>validity' }),
        createChange('memo', { collectionName: 'gone>details' }),
      ],
    });

    await expect.element(checkbox('POSTS / Validity: note')).toBeVisible();
    await expect.element(checkbox('gone / details: memo')).toBeVisible();
    // Companion files are in the pull request of their entry
    await expect.element(dialog.getByText(/Unpublished entries aren’t updated/)).toBeVisible();
  });

  test('shows what would change now when the content has changed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    onSaveContent.mockRejectedValue(
      new ContentChangedError(createPlan({ collections: [{ name: 'p', label: 'New', count: 3 }] })),
    );
    await render(UpdateContentDialog, props);
    await expect.element(summary).toBeVisible();
    await saveButton.click();

    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The content has changed in the meantime.');
    await expect.element(dialog.getByText('New: 3')).toBeVisible();
    await expect.element(saveButton).toBeEnabled();
  });

  test('stays open if the files can’t be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    onSaveContent
      .mockRejectedValueOnce(new ConfigFileConflictError())
      .mockRejectedValueOnce(new Error('No'));
    await render(UpdateContentDialog, props);
    await expect.element(summary).toBeVisible();

    await saveButton.click();
    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('has changed in the repository since you opened it');

    await saveButton.click();
    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The configuration and content couldn’t be saved.');
    await expect.element(dialog).toBeVisible();
  });

  test('can’t be changed or closed while saving', async () => {
    let resolve = /** @type {(value?: any) => void} */ (vi.fn());

    onSaveContent.mockImplementation(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );
    await render(UpdateContentDialog, props);
    await expect.element(summary).toBeVisible();
    await saveButton.click();

    await expect.element(dialog.getByText('Saving the configuration…')).toBeVisible();
    await expect.element(checkbox('POSTS: author → writer')).toBeDisabled();
    await expect.element(configOnlyButton).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).toBeVisible();
    resolve();
    await expect.element(dialog).not.toBeInTheDocument();
  });
});
