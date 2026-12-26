import { flushSync } from 'svelte';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { backend, backendName } from '$lib/services/backends';
import { fetchRevision } from '$lib/services/contents/entry/revisions/fetch';
import { prefs } from '$lib/services/user/prefs.svelte';
import { openNewTab } from '$lib/services/utils/window';
import { createMockEntry, initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import RevisionsDialog from './revisions-dialog.svelte';

/**
 * @import { Entry, EntryDraft, FileCommit, FlattenedEntryContent } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 */

vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({ fetchRevision: vi.fn() }));
vi.mock('$lib/services/utils/window', () => ({ openNewTab: vi.fn() }));

/** @type {Field[]} */
const fields = [
  { name: 'title', label: 'Title', widget: 'string' },
  { name: 'body', label: 'Body', widget: 'markdown' },
];

/**
 * Build a commit.
 * @param {string} sha Commit SHA.
 * @param {string} authorName Author name.
 * @param {number} day Day of January 2024.
 * @returns {FileCommit} Commit.
 */
const createCommit = (sha, authorName, day) => ({
  sha,
  message: `Commit ${sha}`,
  authorName,
  date: new Date(`2024-01-${String(day).padStart(2, '0')}T10:00:00Z`),
});

/** Commits, newest first, as the History panel lists them. */
const commits = [
  createCommit('c3', 'Carol', 3),
  createCommit('c2', 'Bob', 2),
  createCommit('c1', 'Alice', 1),
];

/**
 * Build a revision holding the given content.
 * @param {Record<string, FlattenedEntryContent>} content Content of each locale.
 * @returns {Revision} Revision.
 */
const createRevision = (content) => ({
  entry: createMockEntry({ slug: 'hello', content }),
  files: { 'content/posts/hello.md': '---\n---\n' },
  deleted: false,
  unparsable: false,
});

/** @type {Record<string, FlattenedEntryContent>} */
const contents = {
  c1: { title: 'First', body: 'One' },
  c2: { title: 'Second', body: 'One' },
  c3: { title: 'Third', body: 'Two' },
};

/**
 * Make `fetchRevision` return the revisions in the given map, keyed by commit SHA.
 * @param {Record<string, Revision | Promise<Revision> | Error>} revisions Revisions. An error is
 * thrown as a failure.
 */
const mockRevisions = (revisions) => {
  vi.mocked(fetchRevision).mockImplementation(async ({ sha }) => {
    const revision = revisions[sha];

    if (revision instanceof Error) {
      throw revision;
    }

    return revision;
  });
};

/**
 * The default revisions, built from {@link contents}.
 * @returns {Record<string, Revision>} Revisions.
 */
const getDefaultRevisions = () =>
  Object.fromEntries(
    Object.entries(contents).map(([sha, content]) => [sha, createRevision({ _default: content })]),
  );

/**
 * Render the dialog, open, for an entry whose saved content is that of the newest commit.
 * @param {object} [options] Options.
 * @param {string} [options.sha] SHA of the commit to show first.
 * @param {boolean} [options.showDraft] Whether to show the saved draft first.
 * @param {FileCommit[]} [options.commitList] Commits.
 * @param {Field[]} [options.fieldList] Fields.
 * @param {Record<string, FlattenedEntryContent>} [options.values] Saved content of each locale.
 * @param {Partial<EntryDraft>} [options.draft] Any other draft property.
 * @param {Partial<import('$lib/types/private').InternalI18nOptions>} [options.i18n] I18n options.
 * @returns {Promise<{ props: { open: boolean, commits: FileCommit[], sha?: string,
 * showDraft: boolean, onRestored: () => void }, draft: EntryDraft, entry: Entry }>} Props, draft
 * and entry.
 */
const renderDialog = async ({
  sha = undefined,
  showDraft = false,
  commitList = commits,
  fieldList = fields,
  values = { _default: contents.c3 },
  draft: draftProps = {},
  i18n = {},
} = {}) => {
  const entry = createMockEntry({ slug: 'hello', content: values });

  const draft = createMockDraft({
    fields: fieldList,
    values: structuredClone(values),
    i18n,
    draft: { isNew: false, originalEntry: entry, ...draftProps },
  });

  const props = $state({ open: true, commits: commitList, sha, showDraft, onRestored: vi.fn() });

  await renderWithDraft(RevisionsDialog, { draft, props });

  return { props, draft, entry };
};

/**
 * Get the dialog.
 * @returns {import('vitest/browser').Locator} Dialog.
 */
const getDialog = () => page.getByRole('dialog', { name: 'Revisions of “\u2068Third\u2069”' });

/**
 * Render the dialog, opened to compare a draft saved twice with the published version.
 * @returns {ReturnType<typeof renderDialog>} Result of {@link renderDialog}.
 */
const renderSavedTwice = () => {
  const draftCommits = ['d2', 'd1'].map((sha) => ({
    ...commits[0],
    sha,
    unpublished: true,
    branch: 'cms/posts/hello',
  }));

  mockRevisions({
    ...getDefaultRevisions(),
    d1: getDefaultRevisions().c1,
    d2: getDefaultRevisions().c2,
  });

  return renderDialog({ showDraft: true, commitList: [...draftCommits, ...commits] });
};

describe('RevisionsDialog', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  beforeEach(async () => {
    // Wide enough for the navigation to fit on a line
    await page.viewport(1024, 768);
    mockRevisions(getDefaultRevisions());
  });

  test('opens on the given revision, compared with the one before it', async () => {
    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect.element(dialog).toBeVisible();

    const titleDiff = dialog.getByRole('region', { name: 'Title' });

    await expect.element(titleDiff).toBeVisible();
    expect(titleDiff.element().querySelector('del')).toHaveTextContent('First');
    expect(titleDiff.element().querySelector('ins')).toHaveTextContent('Second');
    // The default locale of a monolingual entry isn’t a language
    expect(titleDiff.element().querySelector('.rows')).not.toHaveAttribute('lang');
    // An unchanged value is hidden
    expect(dialog.getByRole('region', { name: 'Body' }).query()).toBeNull();
    // The summary of the revision
    await expect.element(dialog.getByText('Bob')).toBeVisible();
    expect(dialog.getByText('Commit c2').query()).not.toBeNull();
    expect(dialog.getByText('Current revision').query()).toBeNull();

    // The revisions next to it are fetched too, so Previous and Next show them at once
    const shas = vi.mocked(fetchRevision).mock.calls.map(([{ sha }]) => sha);

    expect(new Set(shas)).toEqual(new Set(['c1', 'c2', 'c3']));
    expect(fetchRevision).toHaveBeenCalledWith(
      expect.objectContaining({ sha: 'c2', fields, collection: expect.any(Object) }),
    );

    const slider = dialog.getByRole('slider', { name: 'Revision' });

    await expect.element(slider).toHaveAttribute('aria-valuenow', '1');
    await expect.element(slider).toHaveAttribute('aria-valuemax', '2');
    await expect.element(dialog.getByRole('button', { name: 'Previous' })).toBeEnabled();
    await expect.element(dialog.getByRole('button', { name: 'Next' })).toBeEnabled();
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeEnabled();
    // No notices for a revision with the same fields
    expect(dialog.getByRole('status').query()).toBeNull();
  });

  test('opens on the newest revision without a known SHA, which can’t be restored', async () => {
    await renderDialog({ sha: 'unknown' });

    const dialog = getDialog();

    await expect.element(dialog.getByText('Current revision')).toBeVisible();
    await expect.element(dialog.getByText('Carol')).toBeVisible();
    await expect
      .element(dialog.getByRole('slider', { name: 'Revision' }))
      .toHaveAttribute('aria-valuenow', '2');
    await expect.element(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    await expect.element(dialog.getByRole('region', { name: 'Body' })).toBeVisible();
  });

  test('moves between the revisions', async () => {
    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();
    const previous = dialog.getByRole('button', { name: 'Previous' });
    const next = dialog.getByRole('button', { name: 'Next' });
    const slider = dialog.getByRole('slider', { name: 'Revision' });

    await expect.element(dialog.getByText('Bob')).toBeVisible();

    await previous.click();
    await expect.element(slider).toHaveAttribute('aria-valuenow', '0');
    await expect.element(dialog.getByText('Alice')).toBeVisible();
    await expect.element(previous).toBeDisabled();
    await expect
      .element(dialog.getByText('This is the first revision of the entry.'))
      .toBeVisible();
    // The first revision is compared with nothing, so all its values are added
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    await expect.element(dialog.getByRole('region', { name: 'Body' })).toBeVisible();

    await next.click();
    await next.click();
    await expect.element(slider).toHaveAttribute('aria-valuenow', '2');
    await expect.element(dialog.getByText('Carol')).toBeVisible();
    await expect.element(next).toBeDisabled();

    // The slider moves too
    await slider.element().focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(dialog.getByText('Bob')).toBeVisible();
    await expect.element(previous).toBeEnabled();
  });

  test('compares any two revisions', async () => {
    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();
    const compareTwo = dialog.getByRole('switch', { name: 'Compare any two revisions' });

    await expect.element(dialog.getByText('Bob')).toBeVisible();
    await compareTwo.click();
    await expect.element(compareTwo).toBeChecked();

    // Two thumbs, and no Previous or Next
    const from = dialog.getByRole('slider', { name: 'From' });
    const to = dialog.getByRole('slider', { name: 'To' });

    await expect.element(from).toHaveAttribute('aria-valuenow', '0');
    await expect.element(to).toHaveAttribute('aria-valuenow', '1');
    expect(dialog.getByRole('button', { name: 'Previous' }).query()).toBeNull();
    expect(dialog.getByRole('button', { name: 'Next' }).query()).toBeNull();
    expect(dialog.getByRole('slider', { name: 'Revision' }).query()).toBeNull();

    // Both revisions are summarized, with a label
    const summaries = [...dialog.element().querySelectorAll('.summary')];

    expect(summaries).toHaveLength(2);
    expect(summaries[0].querySelector('.label')).toHaveTextContent('From');
    expect(summaries[0]).toMatchTextContent(/Alice/);
    expect(summaries[1].querySelector('.label')).toHaveTextContent('To');
    expect(summaries[1]).toMatchTextContent(/Bob/);

    // The older one is restored
    await expect
      .element(dialog.getByRole('button', { name: 'Restore “From” Revision' }))
      .toBeEnabled();

    // Moving the newer thumb to the current revision
    await to.element().focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(to).toHaveAttribute('aria-valuenow', '2');
    await expect.element(dialog.getByText('Current revision')).toBeVisible();
    await expect.element(dialog.getByRole('region', { name: 'Body' })).toBeVisible();

    // The older thumb stops short of the newer one
    await from.element().focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await expect.element(from).toHaveAttribute('aria-valuenow', '1');
    await expect.poll(() => dialog.element().querySelector('.summary')).toMatchTextContent(/Bob/);
    await expect
      .element(dialog.getByRole('button', { name: 'Restore “From” Revision' }))
      .toBeEnabled();

    // Back to one revision, the newer one of the two
    await compareTwo.click();
    await expect.element(compareTwo).not.toBeChecked();
    await expect
      .element(dialog.getByRole('slider', { name: 'Revision' }))
      .toHaveAttribute('aria-valuenow', '2');
    await expect.element(dialog.getByRole('button', { name: 'Previous' })).toBeVisible();
    expect(dialog.element().querySelectorAll('.summary')).toHaveLength(1);
  });

  test('compares the first two revisions when starting from the first one', async () => {
    await renderDialog({ sha: 'c1' });

    const dialog = getDialog();

    await expect
      .element(dialog.getByText('This is the first revision of the entry.'))
      .toBeVisible();
    await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();
    await expect
      .element(dialog.getByRole('slider', { name: 'From' }))
      .toHaveAttribute('aria-valuenow', '0');
    await expect
      .element(dialog.getByRole('slider', { name: 'To' }))
      .toHaveAttribute('aria-valuenow', '1');
    expect(dialog.getByText('This is the first revision of the entry.').query()).toBeNull();
  });

  test('shows the unchanged fields on request', async () => {
    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    expect(dialog.getByRole('region', { name: 'Body' }).query()).toBeNull();

    await dialog.getByRole('switch', { name: 'Show unchanged fields' }).click();
    await expect.element(dialog.getByRole('region', { name: 'Body' })).toBeVisible();
  });

  test('says when nothing has changed', async () => {
    mockRevisions({
      ...getDefaultRevisions(),
      c2: createRevision({ _default: contents.c1 }),
    });

    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect.element(dialog.getByText('Nothing has changed in the fields.')).toBeVisible();
    expect(dialog.getByRole('region').query()).toBeNull();

    // Not when the unchanged fields are shown
    await dialog.getByRole('switch', { name: 'Show unchanged fields' }).click();
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    expect(dialog.getByText('Nothing has changed in the fields.').query()).toBeNull();
  });

  test('shows a revision being loaded', async () => {
    const { promise, resolve } = Promise.withResolvers();

    mockRevisions({ ...getDefaultRevisions(), c2: /** @type {any} */ (promise) });

    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect.element(dialog.getByText('Loading revision…')).toBeVisible();
    // Nothing to restore yet
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();

    resolve(createRevision({ _default: contents.c2 }));
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    expect(dialog.getByText('Loading revision…').query()).toBeNull();
  });

  test('reports a failure, and tries again once reopened', async () => {
    mockRevisions({ ...getDefaultRevisions(), c1: new Error('Network error') });

    const { props } = await renderDialog({ sha: 'c2' });
    const dialog = getDialog();

    await expect.element(dialog.getByText('Failed to load the revision.')).toBeVisible();
    expect(dialog.getByRole('region').query()).toBeNull();

    mockRevisions(getDefaultRevisions());
    vi.mocked(fetchRevision).mockClear();

    props.open = false;
    await expect.element(dialog).not.toBeInTheDocument();

    props.open = true;
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    expect(dialog.getByText('Failed to load the revision.').query()).toBeNull();
    // Only the failed one is fetched again
    expect(vi.mocked(fetchRevision).mock.calls.map(([{ sha }]) => sha)).toEqual(['c1']);
  });

  test('says when the entry doesn’t exist in the revision', async () => {
    mockRevisions({
      ...getDefaultRevisions(),
      c2: { files: {}, deleted: true, unparsable: false },
    });

    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect
      .element(dialog.getByText('The entry doesn’t exist in this revision.'))
      .toBeVisible();
    // Its values were all removed
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    await expect.element(dialog.getByRole('region', { name: 'Body' })).toBeVisible();
    // There’s nothing to restore
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();
  });

  test('compares the text of files that can’t be parsed', async () => {
    mockRevisions({
      ...getDefaultRevisions(),
      c2: {
        files: { 'content/posts/hello.md': 'title = "Second"' },
        deleted: false,
        unparsable: true,
      },
    });

    await renderDialog({ sha: 'c2' });

    const dialog = getDialog();

    await expect
      .element(
        dialog.getByText(
          'The files of this revision can’t be read with the current configuration, so their ' +
            'text is compared instead.',
        ),
      )
      .toBeVisible();

    const raw = dialog.getByRole('region', { name: 'content/posts/hello.md' });

    await expect.element(raw).toBeVisible();
    expect(raw.element().querySelector('ins')).toMatchTextContent(/Second/);
    expect(dialog.getByRole('region', { name: 'Title' }).query()).toBeNull();
    expect(dialog.getByText('Nothing has changed in the fields.').query()).toBeNull();
  });

  test('tells what restoring a revision does where the configuration has changed', async () => {
    /** @type {Field[]} */
    const fieldList = [
      ...fields,
      { name: 'count', label: 'Count', widget: 'number' },
      { name: 'summary', label: 'Summary', widget: 'string' },
    ];

    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields: fieldList }],
    });

    mockRevisions({
      ...getDefaultRevisions(),
      // `count` can’t be converted to a number, `summary` didn’t exist yet, and `old` was removed
      c2: createRevision({ _default: { ...contents.c2, count: 'many', old: 'Gone' } }),
    });

    try {
      await renderDialog({
        sha: 'c2',
        fieldList,
        values: { _default: { ...contents.c3, count: 5, summary: 'Now' } },
      });

      const dialog = getDialog();
      const notices = dialog.getByRole('status');

      await expect.poll(() => notices.elements().length).toBe(3);
      await expect
        .element(notices.nth(0))
        .toMatchTextContent(
          'These fields were added after this revision, so restoring it keeps their current ' +
            'value: \u2068Summary\u2069',
        );
      await expect
        .element(notices.nth(1))
        .toMatchTextContent(
          'These fields have changed type since this revision, so restoring it keeps their ' +
            'current value: \u2068Count\u2069',
        );
      await expect
        .element(notices.nth(2))
        .toMatchTextContent(
          'These values aren’t held by any field now, so restoring the revision leaves them ' +
            'out: \u2068old\u2069',
        );

      // The value no field holds now comes last, under a heading of its own
      const others = dialog.getByRole('heading', { name: 'No longer in the configuration' });

      await expect.element(others).toBeVisible();

      const oldDiff = dialog.getByRole('region', { name: 'old' });

      await expect.element(oldDiff).toBeVisible();
      expect(
        [...dialog.element().querySelectorAll('h3, h4')].map((heading) => heading.textContent),
      ).toEqual(['Title', 'Count', 'No longer in the configuration', 'old']);
      expect(oldDiff.element().querySelector('ins')).toHaveTextContent('Gone');
    } finally {
      await initTestConfig({
        collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
      });
    }
  });

  test('restores a revision to the draft', async () => {
    const { props, draft } = await renderDialog({ sha: 'c2' });
    const dialog = getDialog();
    const restore = dialog.getByRole('button', { name: 'Restore This Revision' });

    await expect.element(restore).toBeEnabled();
    await restore.click();

    await expect.poll(() => props.open).toBe(false);
    expect(props.onRestored).toHaveBeenCalledOnce();
    expect(draft.currentValues._default).toEqual(contents.c2);
    // The saved entry is unchanged
    expect(draft.originalValues._default).toEqual(contents.c3);
    expect(page.getByRole('alertdialog').query()).toBeNull();
  });

  test('restores a revision with an empty list', async () => {
    const old = { title: 'Second', body: 'One', tags: [] };

    mockRevisions({ ...getDefaultRevisions(), c2: createRevision({ _default: old }) });

    const { draft } = await renderDialog({
      sha: 'c2',
      fieldList: [...fields, { name: 'tags', label: 'Tags', widget: 'list' }],
      values: { _default: { ...contents.c3, 'tags.0': 'a' } },
    });

    await getDialog().getByRole('button', { name: 'Restore This Revision' }).click();
    await expect.poll(() => draft.currentValues._default).toEqual(old);
  });

  test('restores the older revision when comparing any two', async () => {
    const { draft } = await renderDialog({ sha: 'c3' });
    const dialog = getDialog();

    await expect.element(dialog.getByText('Current revision')).toBeVisible();
    await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();

    const restore = dialog.getByRole('button', { name: 'Restore “From” Revision' });

    await expect.element(restore).toBeEnabled();
    await restore.click();
    await expect.poll(() => draft.currentValues._default).toEqual(contents.c2);
  });

  test('restores nothing to an entry shown for reference only', async () => {
    // Awaiting deletion. The same goes for a read-only entry and one someone else is editing
    await renderDialog({
      sha: 'c2',
      draft: {
        originalEntry: /** @type {any} */ ({
          ...createMockEntry({ slug: 'hello', content: { _default: contents.c3 } }),
          workflow: { status: 'pending_deletion' },
        }),
      },
    });

    const dialog = getDialog();

    // It can still be compared
    await expect.element(dialog.getByRole('region', { name: 'Title' })).toBeVisible();
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();
  });

  test('asks first when the draft has unsaved changes', async () => {
    const { props, draft } = await renderDialog({ sha: 'c2' });
    const dialog = getDialog();
    const restore = dialog.getByRole('button', { name: 'Restore This Revision' });

    draft.currentValues._default.title = 'Edited';
    flushSync();

    await expect.element(restore).toBeEnabled();
    await restore.click();

    const confirm = page.getByRole('alertdialog', { name: 'Restore Revision' });

    await expect.element(confirm).toBeVisible();
    await expect
      .element(confirm)
      .toMatchTextContent(
        /Restoring this revision replaces the unsaved changes you’ve made to the entry\./,
      );

    // Cancelled: nothing happens
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(confirm).not.toBeInTheDocument();
    expect(props.open).toBe(true);
    expect(draft.currentValues._default.title).toBe('Edited');
    expect(props.onRestored).not.toHaveBeenCalled();

    // Confirmed: the changes are replaced
    await restore.click();
    await expect.element(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Restore This Revision' }).click();
    await expect.poll(() => props.open).toBe(false);
    expect(props.onRestored).toHaveBeenCalledOnce();
    expect(draft.currentValues._default).toEqual(contents.c2);
  });

  test('compares the unsaved changes with the saved revisions', async () => {
    const { draft } = await renderDialog({ sha: 'c3' });
    const dialog = getDialog();
    const next = dialog.getByRole('button', { name: 'Next' });
    const restore = dialog.getByRole('button', { name: 'Restore This Revision' });

    // Without unsaved changes, the newest saved revision is the last one
    await expect.element(dialog).toMatchTextContent(/Current revision/);
    await expect.element(next).toBeDisabled();

    // Edits made in the editor come after the saved revisions
    draft.currentValues._default.title = 'Edited';
    flushSync();
    await expect.element(next).toBeEnabled();
    await next.click();
    await expect.element(dialog).toMatchTextContent(/Unsaved changes/);
    await expect.element(dialog).toMatchTextContent(/Your edits that haven’t been saved yet/);
    await expect.element(next).toBeDisabled();
    await expect
      .element(dialog.getByRole('region', { name: 'Title' }).getByRole('deletion'))
      .toHaveTextContent('Third');
    await expect
      .element(dialog.getByRole('region', { name: 'Title' }).getByRole('insertion'))
      .toHaveTextContent('Edited');
    // They’re already in the editor
    await expect.element(restore).toBeDisabled();

    // Compared with any saved revision, as the newer side
    await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();
    await expect.element(dialog).toMatchTextContent(/To.*Unsaved changes/);
  });

  test('compares the latest save of a draft with the published version', async () => {
    await renderSavedTwice();

    const dialog = getDialog();

    await expect
      .element(dialog.getByRole('switch', { name: 'Compare any two revisions' }))
      .toBeChecked();
    await expect.element(dialog).toMatchTextContent(/From.*To.*Unpublished/);
  });

  test('keeps comparing any two revisions once chosen, on the next opening', async () => {
    const { props } = await renderSavedTwice();
    const compareTwo = getDialog().getByRole('switch', { name: 'Compare any two revisions' });

    await expect.element(compareTwo).toBeChecked();
    // Turned off and on again by the user
    await compareTwo.click();
    await compareTwo.click();
    props.open = false;
    await expect.element(getDialog()).not.toBeInTheDocument();
    props.showDraft = false;
    props.open = true;
    await expect.element(compareTwo).toBeChecked();
  });

  test('keeps the user’s choice after an opening that needed comparing two', async () => {
    const { props } = await renderSavedTwice();
    const compareTwo = getDialog().getByRole('switch', { name: 'Compare any two revisions' });

    /**
     * Open the dialog again.
     * @param {boolean} showDraft Whether to show the saved draft first.
     */
    const reopen = async (showDraft) => {
      props.open = false;
      await expect.element(getDialog()).not.toBeInTheDocument();
      props.showDraft = showDraft;
      props.open = true;
    };

    // Chosen on an opening that doesn’t need it
    await reopen(false);
    await expect.element(compareTwo).not.toBeChecked();
    await compareTwo.click();
    await reopen(true);
    await expect.element(compareTwo).toBeChecked();
    await reopen(false);
    await expect.element(compareTwo).toBeChecked();
  });

  test('compares the saved draft of an unpublished entry with the published version', async () => {
    const originalEntry = /** @type {any} */ (
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Drafted', body: 'Two' } } })
    );

    originalEntry.workflow = {
      pullRequest: {
        author: { name: 'Dana', email: 'dana@example.com' },
        updatedDate: new Date('2024-01-04T10:00:00Z'),
      },
    };

    await renderDialog({
      showDraft: true,
      values: { _default: { title: 'Drafted', body: 'Two' } },
      draft: { originalEntry },
    });

    const dialog = page.getByRole('dialog', { name: 'Revisions of “\u2068Drafted\u2069”' });

    await expect.element(dialog.getByText('Dana')).toBeVisible();
    await expect.element(dialog.getByText('Unpublished changes')).toBeVisible();
    await expect
      .element(dialog.getByRole('slider', { name: 'Revision' }))
      .toHaveAttribute('aria-valuenow', '3');
    await expect
      .element(dialog.getByRole('region', { name: 'Title' }).getByRole('deletion'))
      .toHaveTextContent('Third');
    await expect
      .element(dialog.getByRole('region', { name: 'Title' }).getByRole('insertion'))
      .toHaveTextContent('Drafted');
    // It’s already in the editor
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();
  });

  test('links to the commit on the Git hosting service in developer mode only', async () => {
    backendName.current = 'github';

    // The repository info is filled in when the backend is initialized
    const repository = /** @type {any} */ (backend.current?.repository);
    const { commitBaseURL, label } = repository;

    Object.assign(repository, {
      commitBaseURL: 'https://github.com/me/site/commit',
      label: 'GitHub',
    });

    try {
      const { draft } = await renderDialog({ sha: 'c3' });
      const dialog = getDialog();
      const link = dialog.getByRole('link', { name: 'View on \u2068GitHub\u2069' });

      await expect
        .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
        .toBeVisible();
      expect(link.query()).toBeNull();

      prefs.devModeEnabled = true;
      await link.click();
      expect(openNewTab).toHaveBeenLastCalledWith('https://github.com/me/site/commit/c3');

      // The same revision the Restore button next to it applies to: the older one when comparing
      await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();
      await link.click();
      expect(openNewTab).toHaveBeenLastCalledWith('https://github.com/me/site/commit/c2');
      await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();

      // The unsaved changes have no commit
      draft.currentValues._default.title = 'Edited';
      flushSync();
      await dialog.getByRole('button', { name: 'Next' }).click();
      await expect.element(link).not.toBeInTheDocument();
    } finally {
      prefs.devModeEnabled = false;
      Object.assign(repository, { commitBaseURL, label });
      backendName.current = undefined;
    }
  });

  test('hides the navigation for a single revision', async () => {
    await renderDialog({ commitList: [commits[0]] });

    const dialog = getDialog();

    await expect.element(dialog.getByText('Carol')).toBeVisible();
    await expect
      .element(dialog.getByText('This is the first revision of the entry.'))
      .toBeVisible();
    expect(dialog.getByRole('slider').query()).toBeNull();
    expect(dialog.getByRole('button', { name: 'Previous' }).query()).toBeNull();
    expect(dialog.getByRole('button', { name: 'Next' }).query()).toBeNull();
    expect(dialog.getByRole('switch', { name: 'Compare any two revisions' }).query()).toBeNull();
    await expect
      .element(dialog.getByRole('switch', { name: 'Show unchanged fields' }))
      .toBeVisible();
  });

  test('fetches nothing without commits, e.g. once the history has failed to reload', async () => {
    await renderDialog({ commitList: [] });

    const dialog = getDialog();

    await expect.element(dialog.getByText('Loading revision…')).toBeVisible();
    expect(fetchRevision).not.toHaveBeenCalled();
    expect(dialog.element().querySelector('.summary')).toBeNull();
    await expect
      .element(dialog.getByRole('button', { name: 'Restore This Revision' }))
      .toBeDisabled();
  });

  test('shows the locales under headings of their own', async () => {
    const values = {
      en: { title: 'Third', body: 'Two' },
      fr: { title: 'Troisième', body: 'Deux' },
      de: { title: 'Dritte', body: 'Zwei' },
    };

    mockRevisions({
      c3: createRevision(values),
      // Only a value no field holds now has changed in French, and nothing in German
      c2: createRevision({
        en: { title: 'Second', body: 'Two' },
        fr: { ...values.fr, old: 'Ancien' },
        de: values.de,
      }),
      c1: createRevision({ en: contents.c1 }),
    });

    await renderDialog({
      sha: 'c3',
      values,
      i18n: {
        allLocales: ['en', 'fr', 'de'],
        initialLocales: ['en', 'fr', 'de'],
        defaultLocale: 'en',
      },
    });

    const dialog = getDialog();

    await expect.element(dialog.getByRole('heading', { name: 'English' })).toBeVisible();
    await expect.element(dialog.getByRole('heading', { name: 'French' })).toBeVisible();
    // A locale without changes has no heading
    expect(dialog.getByRole('heading', { name: 'German' }).query()).toBeNull();

    const title = dialog.getByRole('region', { name: 'Title' });

    await expect.element(title).toBeVisible();
    expect(title.element().querySelector('.rows')).toHaveAttribute('lang', 'en');

    const old = dialog.getByRole('region', { name: 'old' });

    await expect.element(old).toBeVisible();
    expect(old.element().querySelector('.rows')).toHaveAttribute('lang', 'fr');
    expect(old.element().querySelector('del')).toHaveTextContent('Ancien');

    // Every locale is shown along with the unchanged fields
    await dialog.getByRole('switch', { name: 'Show unchanged fields' }).click();
    await expect.element(dialog.getByRole('heading', { name: 'German' })).toBeVisible();
    await expect.poll(() => title.elements().length).toBe(3);
  });

  test('has a generic title without the saved entry', async () => {
    await renderDialog({ sha: 'c2', draft: { originalEntry: undefined } });

    await expect.element(page.getByRole('dialog', { name: 'Revisions' })).toBeVisible();
  });
});
