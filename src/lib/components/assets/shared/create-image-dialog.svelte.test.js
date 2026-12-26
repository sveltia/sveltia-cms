import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { env } from '$lib/services/user/env.svelte';
import { createMockVideoStream } from '$lib/test/capture';

import CreateImageDialog from './create-image-dialog.svelte';

const dialog = page.getByRole('dialog', { name: 'Create Image' });

/**
 * Render the dialog.
 * @param {string[]} [names] Names of the methods.
 * @returns {Promise<any>} Props.
 */
const renderDialog = async (names = ['qr_code']) => {
  const props = $state({
    open: true,
    methods: /** @type {any[]} */ (names.map((name) => ({ name, icon: 'image' }))),
    onCreate: vi.fn(),
  });

  await render(CreateImageDialog, props);

  return props;
};

afterEach(() => {
  env.isSmallScreen = false;
});

describe('CreateImageDialog', () => {
  // Load the chunk up front, so the parts in it are there as soon as they’re needed
  beforeAll(async () => {
    await imageToolsChunk.load();
  }, 30000);

  test('hands over the image once the dialog is closed', async () => {
    const props = await renderDialog();

    await expect
      .element(dialog.getByRole('option', { name: 'QR Code' }))
      .toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('textbox').fill('https://example.com');
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await dialog.getByRole('button', { name: 'Done' }).click();

    await vi.waitFor(() => expect(props.onCreate).toHaveBeenCalledOnce());
    expect(props.open).toBe(false);
    expect(props.onCreate.mock.calls[0][0].type).toBe('image/svg+xml');

    // The image isn’t handed over again
    props.open = true;
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(props.onCreate).toHaveBeenCalledOnce();
  });

  test('switches between the methods', async () => {
    const props = await renderDialog(['qr_code', 'screenshot']);

    await dialog.getByRole('option', { name: 'Screenshot' }).click();
    await expect.element(dialog.getByRole('button', { name: 'Select' })).toBeVisible();

    // The first method is selected again once the dialog is closed
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    props.open = true;
    await expect.element(dialog.getByRole('textbox')).toBeVisible();
  });

  test('leaves the camera for the user to turn on', async () => {
    const getUserMedia = vi.spyOn(navigator.mediaDevices, 'getUserMedia');

    await renderDialog(['camera', 'screenshot']);
    await expect
      .element(dialog.getByRole('option', { name: 'Screenshot' }))
      .toHaveAttribute('aria-selected', 'true');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  test('turns the camera off if it’s closed while the photo is being edited', async () => {
    const { stream, track } = createMockVideoStream();

    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(stream);

    const props = await renderDialog(['camera']);

    await dialog.getByRole('button', { name: 'Take Photo' }).click();
    await dialog.getByRole('button', { name: 'Edit Image' }).click();

    const editDialog = page.getByRole('dialog', { name: /^Edit .*photo-/ });

    await expect.element(editDialog).toBeVisible();
    expect(track.readyState).toBe('live');

    // E.g. the user has moved to another folder
    props.open = false;
    await expect.element(editDialog).not.toBeInTheDocument();
    expect(track.readyState).toBe('ended');
  });

  test('lists the methods in a drop-down list on a small screen', async () => {
    env.isSmallScreen = true;
    await renderDialog();
    await expect
      .element(dialog.getByRole('combobox', { name: 'Creation Methods' }))
      .toBeInTheDocument();
  });
});
