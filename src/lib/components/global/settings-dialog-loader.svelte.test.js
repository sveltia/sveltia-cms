import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import SettingsDialog from '$lib/components/settings/settings-dialog.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { settingsChunk } from '$lib/services/app/settings-loader';
import { getShownToastText } from '$lib/test/toast';

import SettingsDialogLoader from './settings-dialog-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

const dialog = page.getByRole('dialog', { name: 'Settings' });

describe('SettingsDialogLoader', () => {
  beforeEach(() => {
    settingsChunk.reset();
  });

  test('loads the dialog when it’s first opened', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const onClose = vi.fn();
    const props = $state({ open: false, onClose });

    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(SettingsDialogLoader, props);
    expect(loadChunk).not.toHaveBeenCalled();

    props.open = true;
    await expect.poll(() => vi.mocked(loadChunk).mock.calls).toEqual([['settings']]);
    expect(dialog.elements()).toHaveLength(0);

    resolve({ SettingsDialog });
    await expect.element(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(props.open).toBe(false);

    // It stays loaded
    props.open = true;
    await expect.element(dialog).toBeVisible();
    expect(loadChunk).toHaveBeenCalledOnce();
  });

  test('opens a dialog that’s already loaded', async () => {
    vi.mocked(loadChunk).mockResolvedValueOnce({ SettingsDialog });
    await settingsChunk.load();
    await render(SettingsDialogLoader, { open: true });

    await expect.element(dialog).toBeVisible();
  });

  test('gives up and says so when the chunk can’t be loaded, and can try again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onClose = vi.fn();
    const props = $state({ open: true, onClose });

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ SettingsDialog });
    await render(SettingsDialogLoader, props);

    await expect
      .poll(() => getShownToastText('error'))
      .toBe('error Error Couldn’t load the settings. Please try again later.');
    expect(props.open).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();

    props.open = true;
    await expect.element(dialog).toBeVisible();
    consoleError.mockRestore();
  });
});
