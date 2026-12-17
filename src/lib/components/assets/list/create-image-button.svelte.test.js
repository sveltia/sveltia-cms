import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { showCreateImageDialog } from '$lib/services/assets/view';
import { env } from '$lib/services/user/env.svelte';
import { initTestConfig } from '$lib/test/config';

import CreateImageButton from './create-image-button.svelte';

const button = page.getByRole('button', { name: 'New Image' });

describe('CreateImageButton', () => {
  beforeEach(async () => {
    await initTestConfig();
    env.isSmallScreen = false;
    showCreateImageDialog.current = false;
  });

  test('opens the Create Image dialog', async () => {
    await render(CreateImageButton);
    await expect.element(button).toMatchTextContent(/New/);
    await button.click();
    expect(showCreateImageDialog.current).toBe(true);
  });

  test('can be disabled', async () => {
    await render(CreateImageButton, { disabled: true });
    await expect.element(button).toBeDisabled();
  });

  test('has no label on a small screen', async () => {
    env.isSmallScreen = true;
    await render(CreateImageButton);
    await expect.element(button).toBeVisible();
    expect(button.element().querySelector('.label')).toBeNull();
  });

  test('is left out if the site turns off creating images', async () => {
    await initTestConfig({ media_libraries: { image_creation: false } });
    await render(CreateImageButton);
    expect(button.elements()).toHaveLength(0);
  });
});
