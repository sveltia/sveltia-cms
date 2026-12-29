import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { customComponentRegistry } from '$lib/services/api/registries';
import { AUTHOR_CARD, registerComponents } from '$lib/test/component-references';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import DeleteEntryDialog from './delete-entry-dialog.svelte';

/**
 * Render the dialog for an existing entry.
 * @param {Record<string, any>} props Props.
 * @returns {Promise<void>} Promise.
 */
const renderDialog = async (props) => {
  const draft = createMockDraft({
    fields: [{ name: 'title', widget: 'string' }],
    values: { _default: { title: 'Hello' } },
    draft: { isNew: false },
  });

  await renderWithDraft(DeleteEntryDialog, {
    draft,
    props: {
      open: true,
      discardsDraft: false,
      useWorkflow: false,
      withAssets: false,
      onOk: vi.fn(async () => {}),
      onClose: vi.fn(),
      ...props,
    },
  });
};

describe('DeleteEntryDialog', () => {
  test('confirms the deletion of an entry', async () => {
    const onOk = vi.fn(async () => {});

    await renderDialog({ onOk });

    const dialog = page.getByRole('alertdialog', { name: 'Delete Entry' });

    await expect
      .element(dialog)
      .toHaveTextContent('Delete Entry Are you sure you want to delete this entry? Delete Cancel');
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await vi.waitFor(() => expect(onOk).toHaveBeenCalledOnce());
  });

  test('mentions the assets deleted along with the entry', async () => {
    await renderDialog({ withAssets: true });

    await expect
      .element(page.getByRole('alertdialog'))
      .toMatchTextContent('Are you sure you want to delete this entry and associated assets?');
  });

  test('explains the deletion of an entry with Editorial Workflow', async () => {
    await renderDialog({ useWorkflow: true });

    await expect
      .element(page.getByRole('alertdialog'))
      .toMatchTextContent('It won’t be removed until the deletion is published.');
  });

  test('explains the deletion of an entry that has never been published', async () => {
    await renderDialog({ discardsDraft: true, useWorkflow: true });

    await expect
      .element(page.getByRole('alertdialog'))
      .toMatchTextContent(
        'This entry hasn’t been published yet, so deleting it will discard it completely.',
      );
  });

  test('refuses to delete an entry an editor component requires', async () => {
    registerComponents(AUTHOR_CARD);
    await initTestConfig({
      collections: [
        { name: 'authors', folder: 'content/authors', fields: [{ name: 'title' }] },
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'title' }, { name: 'body', label: 'Body', widget: 'markdown' }],
        },
      ],
    });

    const jane = createMockEntry({
      slug: 'jane',
      folder: 'content/authors',
      content: { _default: { title: 'Jane' } },
    });

    setEntries([
      jane,
      createMockEntry({
        slug: 'hello',
        content: { _default: { title: 'Hello', body: '::author[jane]' } },
      }),
    ]);

    await renderWithDraft(DeleteEntryDialog, {
      draft: createMockDraft({
        collectionName: 'authors',
        draft: { isNew: false, originalEntry: jane },
      }),
      props: {
        open: true,
        discardsDraft: false,
        useWorkflow: false,
        withAssets: false,
        onOk: vi.fn(async () => {}),
        onClose: vi.fn(),
      },
    });

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toMatchTextContent('Body › Author Card › Author');
    await expect.element(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    customComponentRegistry.clear();
  });
});
