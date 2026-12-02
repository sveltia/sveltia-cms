import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createGiteaFormValues } from '$lib/services/additions/gitea-connection-form';
import { cmsConfig } from '$lib/services/config';

import GiteaConnectionFields from './gitea-connection-fields.svelte';

/**
 * Get the username or password field of a bot account.
 * @param {string} group Name of the group, e.g. `Editor Bot`.
 * @param {'Username' | 'Password'} label Label of the field.
 * @returns {import('vitest/browser').Locator} Field.
 */
const getBotField = (group, label) =>
  page.getByRole('group', { name: group }).getByLabelText(label, { exact: true });

describe('GiteaConnectionFields', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'gitea',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example.com',
      },
    });
  });

  test('binds every field, and says where the OAuth application sends people back', async () => {
    const props = $state({
      values: createGiteaFormValues({ url: 'https://git.example.com', repo: 'acme/site' }),
    });

    await render(GiteaConnectionFields, props);

    await expect
      .element(page.getByRole('textbox', { name: 'Instance URL' }))
      .toHaveValue('https://git.example.com');
    await expect
      .element(page.getByRole('textbox', { name: 'Repository' }))
      .toHaveValue('acme/site');
    // The browser shouldn’t fill in the admin’s own credentials for a bot account
    await expect
      .element(getBotField('Editor Bot', 'Password'))
      .toHaveAttribute('autocomplete', 'off');

    await page.getByRole('textbox', { name: 'Instance URL' }).fill('https://forge.example.com');
    await page.getByRole('textbox', { name: 'Repository' }).fill('acme/web');
    await getBotField('Editor Bot', 'Username').fill('acme-editor');
    await getBotField('Editor Bot', 'Password').fill('editor secret');
    await getBotField('Viewer Bot', 'Username').fill('acme-viewer');
    await getBotField('Viewer Bot', 'Password').fill('viewer secret');
    await page.getByRole('textbox', { name: 'Client ID' }).fill('client');
    await page.getByLabelText('Client secret', { exact: true }).fill('secret');

    expect(props.values).toMatchObject({
      url: 'https://forge.example.com',
      repo: 'acme/web',
      editorLogin: 'acme-editor',
      editorPassword: 'editor secret',
      viewerLogin: 'acme-viewer',
      viewerPassword: 'viewer secret',
      clientId: 'client',
      clientSecret: 'secret',
    });

    const oauthGroup = page.getByRole('group', { name: 'OAuth Application (Optional)' });

    await expect
      .element(oauthGroup)
      .toHaveAccessibleDescription(
        /an account on \u2068Gitea\u2069 sign in.+redirect URI \u2068https:\/\/additions\.example\.com\/v1\/auth\/callback\/gitea\u2069/,
      );
    // The OAuth application can only be removed when replacing a connection
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
  });

  test('offers to remove the OAuth application when replacing a connection', async () => {
    const props = $state({ values: createGiteaFormValues(), replacing: true });

    await render(GiteaConnectionFields, props);

    const clientId = page.getByRole('textbox', { name: 'Client ID' });

    await expect.element(clientId).toBeEnabled();
    await page.getByRole('checkbox', { name: 'Remove the OAuth application' }).click();
    expect(props.values.removeOAuth).toBe(true);
    // There’s nothing to enter for an application that’s being removed
    await expect.element(clientId).toBeDisabled();
    await expect.element(page.getByLabelText('Client secret', { exact: true })).toBeDisabled();
  });

  test('disables every field, e.g. while a request is in progress', async () => {
    await render(GiteaConnectionFields, {
      values: createGiteaFormValues(),
      replacing: true,
      disabled: true,
    });

    await expect.element(page.getByRole('textbox', { name: 'Instance URL' })).toBeDisabled();
    await expect.element(page.getByRole('textbox', { name: 'Repository' })).toBeDisabled();
    await expect.element(getBotField('Viewer Bot', 'Username')).toBeDisabled();
    await expect.element(getBotField('Viewer Bot', 'Password')).toBeDisabled();
    await expect.element(page.getByRole('textbox', { name: 'Client ID' })).toBeDisabled();
    await expect
      .element(page.getByRole('checkbox', { name: 'Remove the OAuth application' }))
      .toBeDisabled();
  });
});
