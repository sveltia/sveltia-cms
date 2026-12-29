import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
import { initTestConfig } from '$lib/test/config';

import EditMetadataDialogLoader from './edit-metadata-dialog-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('EditMetadataDialogLoader', () => {
  beforeAll(async () => {
    await initTestConfig({ media_folder: 'static/uploads' });
  });

  test('renders the dialog from the `assets` chunk once it’s opened', async () => {
    assetsChunk.reset();
    vi.mocked(loadChunk).mockResolvedValueOnce(await import('$lib/chunks/assets'));

    await render(EditMetadataDialogLoader, {
      open: true,
      form: new AssetMetadataForm({ metadata: {} }),
      okLabel: 'Done',
      onSave: vi.fn(),
    });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets');
  }, 30000);
});
