import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import SelectionFeedbackDialogs from './selection-feedback-dialogs.svelte';

/**
 * @import { RejectedFileNames } from '$lib/services/contents/fields/file/resources';
 */

/** @type {RejectedFileNames} */
const NO_REJECTIONS = { oversizedFileNames: [], invalidFileNames: [], mismatchedFileNames: [] };

/**
 * Render the dialogs for an Image field within a draft.
 * @returns {Promise<any>} Component instance.
 */
const renderDialogs = async () => {
  const draft = createMockDraft({
    fields: [{ name: 'image', widget: 'image' }],
    values: { _default: {} },
  });

  const { component } = await renderWithDraft(SelectionFeedbackDialogs, {
    draft,
    props: {
      maxSize: 1024,
      locale: '_default',
      keyPath: 'image',
      valueStoreKey: 'currentValues',
    },
  });

  return component;
};

describe('SelectionFeedbackDialogs', () => {
  beforeEach(async () => {
    await initTestConfig({ collections: [] });
  });

  test('shows nothing when no file is rejected and no photo has a credit', async () => {
    const dialogs = await renderDialogs();

    dialogs.report({ rejected: NO_REJECTIONS, credit: '' });
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('shows the photo credits', async () => {
    const dialogs = await renderDialogs();

    dialogs.report({ rejected: NO_REJECTIONS, credit: 'Photo by A' });

    const dialog = page.getByRole('alertdialog', { name: 'Photo Credit' });

    await expect.element(dialog.getByRole('textbox')).toHaveValue('Photo by A');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('reports the rejected files', async () => {
    const dialogs = await renderDialogs();

    dialogs.report({
      rejected: { ...NO_REJECTIONS, oversizedFileNames: ['huge.png'] },
      credit: '',
    });

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog).toMatchTextContent(/huge\.png/);
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });
});
