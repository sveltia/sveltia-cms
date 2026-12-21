import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { assetCommitToast, assetUpdatesToast } from '$lib/services/assets/data';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/contents/collection/data';
import { waitForToastsToHide } from '$lib/test/toast';

import AssetUpdatesToast from './asset-updates-toast.svelte';

describe('AssetUpdatesToast', () => {
  test('reports saved assets', async () => {
    await render(AssetUpdatesToast, {});

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, saved: true, count: 2 };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success 2 assets saved.');

    // The toast goes away on its own, resetting the state
    await waitForToastsToHide();
    expect(assetUpdatesToast.current.saved).toBe(false);

    // Saving with Editorial Workflow publishes the assets right away
    assetUpdatesToast.current = {
      ...UPDATE_TOAST_DEFAULT_STATE,
      saved: true,
      published: true,
      count: 1,
    };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Asset saved and published.');
  }, 20000);

  test('reports assets submitted for review', async () => {
    await render(AssetUpdatesToast, {});

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, submitted: true, count: 2 };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success 2 assets submitted for review.');
    await waitForToastsToHide();
    expect(assetUpdatesToast.current.submitted).toBe(false);
  }, 15000);

  test('reports a created folder', async () => {
    await render(AssetUpdatesToast, {});

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, folderCreated: true };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Folder created.');
    await waitForToastsToHide();
    expect(assetUpdatesToast.current.folderCreated).toBe(false);
  }, 15000);

  test('reports a renamed or deleted folder', async () => {
    await render(AssetUpdatesToast, {});

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, folderRenamed: true };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Folder renamed.');
    await waitForToastsToHide();

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, folderDeleted: true };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Folder deleted.');
    await waitForToastsToHide();
    expect(assetUpdatesToast.current.folderDeleted).toBe(false);
  }, 20000);

  test('reports a moved, renamed or deleted asset', async () => {
    await render(AssetUpdatesToast, {});

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, moved: true, count: 1 };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Asset moved.');
    await waitForToastsToHide();

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, renamed: true, count: 1 };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Asset renamed.');
    await waitForToastsToHide();

    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, deleted: true, count: 3 };
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success 3 assets deleted.');
    await waitForToastsToHide();
    expect(assetUpdatesToast.current.deleted).toBe(false);
  }, 30000);

  test('reports a commit under way, and one that has failed', async () => {
    await render(AssetUpdatesToast, {});

    assetCommitToast.current.progress = 'creating_folder';
    assetCommitToast.current.pending = 1;
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('info Information Creating the folder…');

    assetCommitToast.current.pending = 0;
    assetCommitToast.current.failure = 'creating_folder_failed';
    assetCommitToast.current.failed = true;
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t create the folder.');

    assetCommitToast.current.reason = 'connection_error.offline';
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error Couldn’t create the folder. You’re offline. Check your internet connection.',
      );
    assetCommitToast.current.reason = undefined;

    // The failure toast goes away on its own, resetting the state
    await waitForToastsToHide();
    expect(assetCommitToast.current.failed).toBe(false);
  }, 15000);
});
