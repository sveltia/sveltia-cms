import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { initTestConfig } from '$lib/test/config';

import ActiveFilesWarning from './active-files-warning.svelte';

/**
 * @import { WorkflowFile } from '$lib/types/private';
 */

describe('ActiveFilesWarning', () => {
  beforeEach(async () => {
    await initTestConfig({ media_folder: 'static' });
  });

  test('lists the files that aren’t ordinary media or documents', async () => {
    await render(ActiveFilesWarning, {
      files: /** @type {WorkflowFile[]} */ ([
        { path: 'static/a.png' },
        { path: 'static/page.html' },
      ]),
    });

    await expect.element(page.getByRole('listitem')).toHaveTextContent('static/page.html');
  });

  test('is absent with ordinary files only', async () => {
    await render(ActiveFilesWarning, {
      files: /** @type {WorkflowFile[]} */ ([{ path: 'static/a.png' }]),
    });

    await expect.element(page.getByRole('list')).not.toBeInTheDocument();
  });
});
