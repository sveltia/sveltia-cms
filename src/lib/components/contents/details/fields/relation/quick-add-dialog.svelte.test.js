import { beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import { trackPendingFieldUpdate } from '$lib/services/contents/editor/pending';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { createPendingEntry } from '$lib/services/contents/fields/relation/quick-add/create';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { waitForToastsToHide } from '$lib/test/toast';

import QuickAddDialog from './quick-add-dialog.svelte';

/**
 * @import { Entry, InternalEntryCollection, PendingEntry, QuickAddHost } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

vi.mock('$lib/services/contents/draft/backup/restore', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return { ...original, restoreBackup: vi.fn(original.restoreBackup) };
});

vi.mock('$lib/services/contents/fields/relation/quick-add/create', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  createPendingEntry: vi.fn(),
}));

/** @type {RelationField} */
const fieldConfig = { name: 'tags', widget: 'relation', collection: 'tags', multiple: true };

/**
 * Build a pending entry.
 * @param {string} collectionName Collection name.
 * @param {string} slug Slug.
 * @returns {PendingEntry} Pending entry.
 */
const createPending = (collectionName, slug) => ({
  collectionName,
  entry: /** @type {any} */ ({ id: `id-${slug}`, slug, subPath: slug, locales: {} }),
  changes: [],
  savingAssets: [],
  values: [slug],
});

/**
 * Build a saved tag.
 * @param {string} slug Slug.
 * @param {string} title Title.
 * @returns {Entry} Entry.
 */
const createTag = (slug, title) =>
  /** @type {any} */ ({
    id: `id-${slug}`,
    slug,
    subPath: slug,
    locales: { _default: { slug, path: `content/tags/${slug}.md`, content: { title } } },
  });

/**
 * Build the values of a quick-add draft, kept on a pending entry to open it again.
 * @param {Record<string, any>} values Field values.
 * @returns {any} Draft values.
 */
const createSource = (values) => ({
  currentLocales: { _default: true },
  currentSlugs: {},
  currentValues: { _default: values },
  files: {},
});

/**
 * Render the dialog.
 * @param {object} [options] Options.
 * @param {string} [options.collectionName] Name of the collection to create an entry in.
 * @param {PendingEntry[]} [options.pendingEntries] Entries pending on the parent draft.
 * @param {QuickAddHost} [options.quickAddHost] Host entry of the parent draft, when that’s the
 * draft of another quick-add dialog.
 * @param {Entry} [options.entry] Entry to edit.
 * @param {Record<string, any>} [options.context] Additional component context, e.g. that of a rich
 * text editor component the Relation field is in.
 * @returns {Promise<{ draft: any, props: any, onAdd: any }>} Parent draft, props and the `onAdd`
 * callback.
 */
const renderDialog = async ({
  collectionName = 'tags',
  pendingEntries = [],
  quickAddHost = undefined,
  entry = undefined,
  context = {},
} = {}) => {
  const draft = createMockDraft({
    fields: [fieldConfig],
    draft: { pendingEntries, ...(quickAddHost ? { quickAddHost } : {}) },
  });

  const onAdd = vi.fn();

  const props = $state({
    open: true,
    collection: /** @type {InternalEntryCollection} */ (getCollection(collectionName)),
    fieldConfig: { ...fieldConfig, collection: collectionName },
    entry,
    onAdd,
  });

  // Wait for the dialog of the previous test to be gone, so the locators don’t pick it up
  await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
  await renderWithDraft(QuickAddDialog, { draft, props, context });
  // The dialog moves the focus to its first input shortly after opening
  await expect.element(page.getByRole('dialog').getByRole('textbox').first()).toHaveFocus();

  return { draft, props, onAdd };
};

describe('QuickAddDialog', () => {
  beforeAll(async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'tags',
          label: 'Tags',
          label_singular: 'Tag',
          folder: 'content/tags',
          fields: [
            { name: 'title', label: 'Title', widget: 'string' },
            { name: 'description', label: 'Description', widget: 'text', required: false },
          ],
        },
        {
          name: 'languages',
          label: 'Languages',
          label_singular: 'Language',
          folder: 'content/languages',
          // The slug is only given with the slug editor
          slug: { editable: true },
          fields: [{ name: 'title', label: 'Title', widget: 'string' }],
        },
        {
          name: 'categories',
          label: 'Categories',
          label_singular: 'Category',
          folder: 'content/categories',
          i18n: true,
          fields: [{ name: 'title', label: 'Title', widget: 'string', i18n: true }],
        },
        {
          name: 'topics',
          label: 'Topics',
          label_singular: 'Topic',
          folder: 'content/topics',
          // A new entry only has the default locale enabled
          i18n: { initial_locales: 'default' },
          fields: [{ name: 'title', label: 'Title', widget: 'string', i18n: true }],
        },
      ],
    });
  });

  beforeEach(() => {
    vi.mocked(createPendingEntry).mockReset();
    allEntries.current = [];
  });

  test('opens a new entry pending on the parent draft again, and replaces it', async () => {
    const earlier = {
      ...createPending('tags', 'svelte'),
      source: createSource({ title: 'Svelte', description: 'All about Svelte' }),
    };

    const react = createPending('tags', 'react');

    const { draft, props, onAdd } = await renderDialog({
      pendingEntries: [earlier, react],
      entry: earlier.entry,
    });

    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });
    const changed = { ...createPending('tags', 'svelte'), values: ['svelte-5'] };

    vi.mocked(createPendingEntry).mockResolvedValue(changed);

    await expect
      .element(dialog.getByText(/Your changes to the .*Tag.* will be saved along with the entry/))
      .toBeInTheDocument();
    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Svelte');
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte 5');
    await dialog.getByRole('button', { name: 'Update' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        // It keeps its ID, so it takes the place of its earlier version
        draft: expect.objectContaining({
          id: 'id-svelte',
          isNew: true,
          currentValues: { _default: { title: 'Svelte 5', description: 'All about Svelte' } },
        }),
      }),
    );
    // The earlier version is left as it was
    expect(earlier.source.currentValues._default.title).toBe('Svelte');
    expect(draft.pendingEntries).toEqual([changed, react]);
    expect(onAdd).toHaveBeenCalledWith(changed, earlier.entry);
  });

  test('edits an existing entry', async () => {
    const entry = createTag('react', 'React');
    const { draft, props, onAdd } = await renderDialog({ entry });
    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });
    const pendingEntry = { ...createPending('tags', 'react'), baseEntry: entry };

    vi.mocked(createPendingEntry).mockResolvedValue(pendingEntry);

    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('React');
    await dialog.getByRole('textbox', { name: 'Title' }).fill('React 19');
    await dialog.getByRole('button', { name: 'Update' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          id: 'id-react',
          isNew: false,
          originalEntry: entry,
          currentValues: { _default: { title: 'React 19', description: '' } },
        }),
      }),
    );
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(draft.pendingEntries).toEqual([pendingEntry]);
    expect(onAdd).toHaveBeenCalledWith(pendingEntry, entry);
  });

  test('edits an existing entry from a Relation field in a rich text editor component', async () => {
    const entry = createTag('react', 'React');

    // The component stores the values of its fields in `extraValues`, which the dialog’s fields
    // must not follow, as they edit the entry itself
    const context = {
      'field-editor': { valueStoreKey: 'extraValues', parentComponentNames: ['booking'] },
    };

    const { props } = await renderDialog({ entry, context });
    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });

    vi.mocked(createPendingEntry).mockResolvedValue({
      ...createPending('tags', 'react'),
      baseEntry: entry,
    });

    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('React');
    await dialog.getByRole('textbox', { name: 'Title' }).fill('React 19');
    await dialog.getByRole('button', { name: 'Update' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          currentValues: { _default: { title: 'React 19', description: '' } },
        }),
      }),
    );
  });

  test('waits for a field update in flight before telling whether the entry has changed', async () => {
    const entry = createTag('react', 'React');
    const { props, onAdd } = await renderDialog({ entry });
    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });
    const pendingEntry = { ...createPending('tags', 'react'), baseEntry: entry };
    /** @type {PromiseWithResolvers<void>} */
    const { promise, resolve } = Promise.withResolvers();

    // Settle the update even if the test fails, so it doesn’t hold up the tests that follow
    onTestFinished(() => resolve());

    vi.mocked(createPendingEntry).mockResolvedValue(pendingEntry);

    // A change still on its way to the draft, e.g. text typed in a rich text editor, which converts
    // its content with a short delay
    trackPendingFieldUpdate(promise);
    await dialog.getByRole('button', { name: 'Update' }).click();
    await dialog.getByRole('textbox', { name: 'Title' }).fill('React 19');
    expect(props.open).toBe(true);
    resolve();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          currentValues: { _default: { title: 'React 19', description: '' } },
        }),
      }),
    );
    expect(onAdd).toHaveBeenCalledWith(pendingEntry, entry);
  });

  test('adds nothing once closed while waiting for a field update in flight', async () => {
    const { draft, props, onAdd } = await renderDialog({ entry: createTag('react', 'React') });
    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });
    /** @type {PromiseWithResolvers<void>} */
    const { promise, resolve } = Promise.withResolvers();

    // Settle the update even if the test fails, so it doesn’t hold up the tests that follow
    onTestFinished(() => resolve());

    // The button stays in the closed dialog, and is enabled again once the entry is dealt with
    const updateButton = dialog.getByRole('button', { name: 'Update' }).element();

    trackPendingFieldUpdate(promise);
    await dialog.getByRole('textbox', { name: 'Title' }).fill('React 19');
    await dialog.getByRole('button', { name: 'Update' }).click();
    expect(updateButton.getAttribute('aria-disabled')).toBe('true');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => props.open).toBe(false);
    resolve();
    await expect.poll(() => updateButton.getAttribute('aria-disabled')).toBe('false');

    expect(createPendingEntry).not.toHaveBeenCalled();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();
  });

  test('closes without adding an existing entry left as it was', async () => {
    const { draft, props, onAdd } = await renderDialog({ entry: createTag('react', 'React') });

    await page.getByRole('dialog').getByRole('button', { name: 'Update' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).not.toHaveBeenCalled();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();
  });

  test('opens an edited entry again on top of its latest version', async () => {
    const baseEntry = createTag('react', 'React');
    const latest = createTag('react', 'React (updated)');

    const earlier = {
      ...createPending('tags', 'react'),
      baseEntry,
      source: createSource({ title: 'React 19', description: '' }),
    };

    allEntries.current = [latest];

    await renderDialog({ pendingEntries: [earlier], entry: earlier.entry });

    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });

    vi.mocked(createPendingEntry).mockResolvedValue(earlier);

    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('React 19');
    // The change made by someone else is reported, as the user’s changes would undo it
    await expect
      .element(dialog.getByText(/has been changed by someone else since you edited it/))
      .toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => vi.mocked(createPendingEntry).mock.calls.length).toBe(1);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({ draft: expect.objectContaining({ originalEntry: latest }) }),
    );

    // An entry deleted since is edited from the version it was edited from
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    allEntries.current = [];
    vi.mocked(createPendingEntry).mockClear();
    await renderDialog({ pendingEntries: [earlier], entry: earlier.entry });
    expect(page.getByText(/has been changed by someone else/).elements()).toHaveLength(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => vi.mocked(createPendingEntry).mock.calls.length).toBe(1);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({ draft: expect.objectContaining({ originalEntry: baseEntry }) }),
    );
  });

  test('refuses changes that would move an existing entry', async () => {
    const entry = createTag('react', 'React');
    const { draft, props, onAdd } = await renderDialog({ entry });
    const dialog = page.getByRole('dialog', { name: /Editing.*Tag/ });

    vi.mocked(createPendingEntry).mockResolvedValue({
      ...createPending('tags', 'react'),
      baseEntry: entry,
      changes: [/** @type {any} */ ({ action: 'move', path: 'b.md', previousPath: 'a.md' })],
    });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('React 19');
    await dialog.getByRole('button', { name: 'Update' }).click();

    await expect
      .element(page.getByRole('alert').filter({ hasText: /move/ }))
      .toMatchTextContent(/These changes would move the .*Tag.* to another location/);
    expect(props.open).toBe(true);
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();

    await waitForToastsToHide();
  });

  test('reports a failure to prepare the changes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(createPendingEntry).mockRejectedValue(new Error('Oops'));

    await renderDialog({ entry: createTag('react', 'React') });
    await page.getByRole('dialog').getByRole('textbox', { name: 'Title' }).fill('React 19');
    await page.getByRole('dialog').getByRole('button', { name: 'Update' }).click();

    await expect
      .element(page.getByRole('alert').filter({ hasText: /be applied/ }))
      .toMatchTextContent(/The changes to the .*Tag.* couldn’t be applied\./);

    await waitForToastsToHide();
  });

  test('reports a failure to open a pending entry again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(restoreBackup).mockRejectedValueOnce(new Error('Oops'));

    const earlier = {
      ...createPending('tags', 'svelte'),
      source: createSource({ title: 'Svelte' }),
    };

    const draft = createMockDraft({ fields: [fieldConfig], draft: { pendingEntries: [earlier] } });

    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await renderWithDraft(QuickAddDialog, {
      draft,
      props: {
        open: true,
        collection: /** @type {InternalEntryCollection} */ (getCollection('tags')),
        fieldConfig,
        entry: earlier.entry,
        onAdd: vi.fn(),
      },
    });

    await expect
      .element(page.getByRole('alert').filter({ hasText: /be applied/ }))
      .toBeInTheDocument();
    expect(page.getByRole('dialog').getByRole('textbox').elements()).toHaveLength(0);

    await waitForToastsToHide();
  });

  test('doesn’t show a pending entry opened again once the dialog is closed meanwhile', async () => {
    /**
     * Let the restore finish.
     * @type {(value?: any) => void}
     */
    let resolve = () => {};

    vi.mocked(restoreBackup).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );

    const earlier = {
      ...createPending('tags', 'svelte'),
      source: createSource({ title: 'Svelte' }),
    };

    const draft = createMockDraft({ fields: [fieldConfig], draft: { pendingEntries: [earlier] } });

    const props = $state({
      open: true,
      collection: /** @type {InternalEntryCollection} */ (getCollection('tags')),
      fieldConfig,
      entry: /** @type {Entry | undefined} */ (earlier.entry),
      onAdd: vi.fn(),
    });

    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await renderWithDraft(QuickAddDialog, { draft, props });
    await expect.poll(() => vi.mocked(restoreBackup).mock.calls.length).toBe(1);
    props.open = false;
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    resolve();
    await new Promise((r) => {
      setTimeout(r, 100);
    });

    // Opened again to create an entry, which the late draft doesn’t replace
    props.entry = undefined;
    props.open = true;
    await expect
      .element(
        page
          .getByRole('dialog', { name: /Creating.*Tag/ })
          .getByRole('textbox')
          .first(),
      )
      .toHaveValue('');
  });

  test('waits for the default value providers', async () => {
    const { promise, resolve } = Promise.withResolvers();

    onTestFinished(() => {
      defaultValueProviderRegistry.clear();
    });
    defaultValueProviderRegistry.add({
      collection: 'tags',
      getValues: vi.fn(() => /** @type {any} */ (promise)),
    });

    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    // `renderDialog()` waits for an input, which isn’t there yet
    await renderWithDraft(QuickAddDialog, {
      draft: createMockDraft({ fields: [fieldConfig] }),
      props: { open: true, collection: getCollection('tags'), fieldConfig, onAdd: vi.fn() },
    });

    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await expect.element(dialog.getByText('Loading entry…')).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Add' })).toBeDisabled();
    resolve({ title: 'Provided' });
    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Provided');
    await expect.element(dialog.getByRole('button', { name: 'Add' })).toBeEnabled();
    await expect.element(dialog.getByText('Loading entry…')).not.toBeInTheDocument();
  });

  test('edits a new entry of the collection and adds it to the parent draft', async () => {
    const { draft, props, onAdd } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await expect
      .element(
        dialog.getByText(/The new .*Tag.* will be saved along with the entry you’re editing\./),
      )
      .toBeInTheDocument();
    // Single locale, so there’s no locale switcher
    expect(dialog.getByRole('radio').elements()).toHaveLength(0);

    const pendingEntry = createPending('tags', 'svelte');

    vi.mocked(createPendingEntry).mockResolvedValue(pendingEntry);

    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
    await dialog.getByRole('textbox', { name: 'Description' }).fill('All about Svelte');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith({
      draft: expect.objectContaining({
        collectionName: 'tags',
        isNew: true,
        currentValues: { _default: { title: 'Svelte', description: 'All about Svelte' } },
      }),
      parentDraft: draft,
      fieldConfig: props.fieldConfig,
    });
    expect(draft.pendingEntries).toEqual([pendingEntry]);
    expect(onAdd).toHaveBeenCalledWith(pendingEntry, undefined);
  });

  test('lets the slug be given, as there’s no Slug panel in the dialog', async () => {
    const { props } = await renderDialog({ collectionName: 'languages' });
    const dialog = page.getByRole('dialog', { name: /Creating.*Language/ });
    const slugInput = dialog.getByRole('textbox', { name: 'Slug' });

    vi.mocked(createPendingEntry).mockResolvedValue(createPending('languages', 'de'));

    await expect.element(slugInput).toBeRequired();
    await dialog.getByRole('textbox', { name: 'Title' }).fill('German');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(slugInput).toHaveAttribute('aria-invalid', 'true');
    expect(createPendingEntry).not.toHaveBeenCalled();

    await slugInput.fill('de');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ currentSlugs: { _default: 'de' } }),
      }),
    );
    await waitForToastsToHide();
  });

  test('carries the entries pending on the parent over to the new entry and back', async () => {
    const inherited = createPending('tags', 'react');
    const { draft, props } = await renderDialog({ pendingEntries: [inherited] });
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });
    // An entry created from a Relation field of the new entry with a nested dialog, which the
    // new entry refers to
    const nested = createPending('authors', 'jane');
    const pendingEntry = createPending('tags', 'svelte');

    vi.mocked(createPendingEntry).mockImplementation(async ({ draft: subDraft }) => {
      // The new entry’s draft starts with the parent’s pending entries, so its own Relation
      // fields can offer them, and a nested dialog can count them
      expect(subDraft.pendingEntries).toEqual([inherited]);
      subDraft.pendingEntries.push(nested);
      subDraft.currentValues._default.author = 'jane';

      return pendingEntry;
    });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => props.open).toBe(false);
    // The inherited entry isn’t added again, the nested one comes along
    expect(draft.pendingEntries).toEqual([inherited, nested, pendingEntry]);
  });

  test('tells the new entry which entry it’s saved along with', async () => {
    // It decides what can be added from the Relation fields of the new entry in turn
    // @see https://github.com/sveltia/sveltia-cms/issues/1112
    /** @type {QuickAddHost | undefined} */
    let quickAddHost;

    vi.mocked(createPendingEntry).mockImplementation(async ({ draft: subDraft }) => {
      ({ quickAddHost } = subDraft);

      return createPending('tags', 'svelte');
    });

    const { draft, props } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.poll(() => props.open).toBe(false);
    // The parent draft is the entry being edited, so it’s the host
    expect(quickAddHost).toEqual({
      collectionName: draft.collectionName,
      workflow: false,
      branch: undefined,
      entryIds: [draft.id],
    });

    // A nested dialog passes on the host it has been given, along with the entry it’s opened from
    const host = {
      collectionName: 'posts',
      workflow: true,
      branch: 'cms/posts/hello',
      entryIds: ['hello'],
    };

    const nested = await renderDialog({ quickAddHost: host });
    const nestedDialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await nestedDialog.getByRole('textbox', { name: 'Title' }).fill('React');
    await nestedDialog.getByRole('button', { name: 'Add' }).click();
    await expect.poll(() => nested.props.open).toBe(false);
    expect(quickAddHost).toEqual({ ...host, entryIds: ['hello', nested.draft.id] });
  });

  test('reports the invalid fields instead of adding the entry', async () => {
    const { draft, props, onAdd } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    // The title is required
    await dialog.getByRole('button', { name: 'Add' }).click();

    // The field’s own error is an alert as well
    await expect
      .element(page.getByRole('alert').filter({ hasText: /has an error/ }))
      .toHaveTextContent(
        'error Error One field has an error. Please correct it to save the entry.',
      );
    await expect
      .element(dialog.getByRole('textbox', { name: 'Title' }))
      .toHaveAttribute('aria-invalid', 'true');
    expect(props.open).toBe(true);
    expect(createPendingEntry).not.toHaveBeenCalled();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();

    await waitForToastsToHide();
  });

  test('reports a failure to prepare the entry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(createPendingEntry).mockRejectedValue(new Error('Oops'));

    const { draft, props, onAdd } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect
      .element(page.getByRole('alert').filter({ hasText: /be added/ }))
      .toMatchTextContent(
        /The .*Tag.* couldn’t be added\. Check the browser console for details\./,
      );
    expect(props.open).toBe(true);
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();

    await waitForToastsToHide();
  });

  test('throws the draft away when cancelled', async () => {
    const { draft, props, onAdd } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });

    await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await expect.poll(() => props.open).toBe(false);
    expect(createPendingEntry).not.toHaveBeenCalled();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();

    // Opening it again starts from scratch
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    props.open = true;
    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('');
  });

  test('doesn’t add the entry once the dialog is closed while it’s being prepared', async () => {
    const { draft, props, onAdd } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: /Creating.*Tag/ });
    /**
     * Resolve the entry being prepared.
     * @type {(entry: PendingEntry) => void}
     */
    let resolve = () => {};

    vi.mocked(createPendingEntry).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );

    /**
     * Click the Add button, and close the dialog with the Escape key while the entry is being
     * prepared: the footer buttons are disabled, but the key still closes the dialog.
     */
    const addAndClose = async () => {
      await dialog.getByRole('textbox', { name: 'Title' }).fill('Svelte');
      await dialog.getByRole('button', { name: 'Add' }).click();
      await expect.poll(() => vi.mocked(createPendingEntry).mock.calls.length).toBeGreaterThan(0);
      vi.mocked(createPendingEntry).mockClear();
      await userEvent.keyboard('{Escape}');
      await expect.poll(() => props.open).toBe(false);
    };

    /**
     * Let the entry be prepared, and wait for the dialog to handle it.
     */
    const finishPreparing = async () => {
      resolve(createPending('tags', 'svelte'));
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    };

    await addAndClose();
    await finishPreparing();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();

    // The same once the dialog is opened again
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    props.open = true;
    await addAndClose();
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    props.open = true;
    await expect.element(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('');
    await finishPreparing();
    expect(draft.pendingEntries).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();
    expect(props.open).toBe(true);
  });

  test('switches between the locales of a localized collection', async () => {
    entryEditorSettings.current = { showPreview: true };
    await renderDialog({ collectionName: 'categories' });

    const dialog = page.getByRole('dialog', { name: /Creating.*Category/ });
    const title = dialog.getByRole('textbox', { name: 'Title' });

    /**
     * Get the locale the fields are marked with, which a rich text editor component, mounted
     * outside the component tree, reads through the DOM.
     * @returns {string | undefined} Locale.
     */
    const getFieldsLocale = () =>
      /** @type {HTMLElement | null} */ (title.element().closest('[data-locale]'))?.dataset.locale;

    await title.fill('Travel');
    expect(getFieldsLocale()).toBe('en');
    // The dialog has nowhere to show a preview
    expect(dialog.getByRole('radio', { name: /^Preview/ }).elements()).toHaveLength(0);
    await dialog.getByRole('radio', { name: 'French' }).click();
    await expect.element(title).toHaveValue('');
    expect(getFieldsLocale()).toBe('fr');
    await title.fill('Voyage');

    vi.mocked(createPendingEntry).mockResolvedValue(createPending('categories', 'travel'));

    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => vi.mocked(createPendingEntry).mock.calls.length).toBe(1);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          currentValues: { en: { title: 'Travel' }, fr: { title: 'Voyage' } },
        }),
      }),
    );
  });

  test('offers to enable a disabled locale instead of showing its fields', async () => {
    await renderDialog({ collectionName: 'topics' });

    const dialog = page.getByRole('dialog', { name: /Creating.*Topic/ });
    const title = dialog.getByRole('textbox', { name: 'Title' });

    await title.fill('Travel');
    // The locale is marked as disabled in the switcher
    await dialog.getByRole('radio', { name: /^French \S/ }).click();
    // Values typed in a disabled locale couldn’t be stored, so its fields aren’t offered
    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('The \u2068French\u2069 content has been disabled.');
    expect(title.elements()).toHaveLength(0);

    await dialog.getByRole('button', { name: 'Enable \u2068French\u2069' }).click();
    await expect.element(title).toHaveValue('');
    await title.fill('Voyage');
    // The locale is no longer marked as disabled in the switcher
    await expect.element(dialog.getByRole('radio', { name: 'French', exact: true })).toBeVisible();
    await dialog.getByRole('radio', { name: 'English' }).click();
    await expect.element(title).toHaveValue('Travel');

    vi.mocked(createPendingEntry).mockResolvedValue(createPending('topics', 'travel'));

    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => vi.mocked(createPendingEntry).mock.calls.length).toBe(1);
    expect(createPendingEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          currentLocales: { en: true, fr: true },
          currentValues: { en: { title: 'Travel' }, fr: { title: 'Voyage' } },
        }),
      }),
    );
  });
});
