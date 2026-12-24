import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import FileViewerDialog from './file-viewer-dialog.svelte';

/**
 * @import { ViewableFile } from '$lib/services/contents/fields/file/viewer';
 */

/**
 * Render the dialog with a file.
 * @param {Record<string, any>} file Properties to override.
 */
const renderDialog = async (file) => {
  await render(FileViewerDialog, {
    open: true,
    title: 'a.pdf',
    file: /** @type {ViewableFile} */ ({
      name: 'a.pdf',
      kind: 'document',
      type: 'application/pdf',
      ...file,
    }),
  });
};

describe('FileViewerDialog', () => {
  test('shows the loading state until the URL is there', async () => {
    // eslint-disable-next-line jsdoc/require-jsdoc
    await renderDialog({ getURL: () => new Promise(() => {}) });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Loading…');
  });

  test('says the preview is unavailable if the file can’t be retrieved', async () => {
    // eslint-disable-next-line jsdoc/require-jsdoc
    await renderDialog({ getURL: async () => Promise.reject(new Error('Gone')) });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Preview Unavailable.');
  });
});
