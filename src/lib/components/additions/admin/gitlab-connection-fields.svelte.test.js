import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createGitLabFormValues } from '$lib/services/additions/gitlab-connection-form';
import { cmsConfig } from '$lib/services/config';

import GitLabConnectionFields from './gitlab-connection-fields.svelte';

describe('GitLabConnectionFields', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'gitlab',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example.com',
      },
    });
  });

  test('binds every field, and says what the OAuth application needs', async () => {
    const props = $state({
      values: createGitLabFormValues({ url: 'https://gitlab.com', project: 'acme/site' }),
    });

    await render(GitLabConnectionFields, props);

    const editorToken = page.getByLabelText('Editor Token', { exact: true });

    await expect
      .element(page.getByRole('textbox', { name: 'Instance URL' }))
      .toHaveValue('https://gitlab.com');
    await expect.element(page.getByRole('textbox', { name: 'Project' })).toHaveValue('acme/site');
    // The browser shouldn’t fill in the admin’s own password for a token
    await expect.element(editorToken).toHaveAttribute('autocomplete', 'off');
    await expect.element(editorToken).toHaveAttribute('type', 'password');

    await page.getByRole('textbox', { name: 'Instance URL' }).fill('https://git.example.com');
    await page.getByRole('textbox', { name: 'Project' }).fill('group/acme/site');
    await editorToken.fill('glpat-editor');
    await page.getByLabelText('Viewer Token', { exact: true }).fill('glpat-viewer');
    await page.getByRole('textbox', { name: 'Client ID' }).fill('client');
    await page.getByLabelText('Client secret', { exact: true }).fill('secret');

    expect(props.values).toEqual({
      url: 'https://git.example.com',
      project: 'group/acme/site',
      editorToken: 'glpat-editor',
      viewerToken: 'glpat-viewer',
      clientId: 'client',
      clientSecret: 'secret',
      removeOAuth: false,
    });
    await expect
      .element(page.getByRole('group', { name: 'OAuth Application (Optional)' }))
      .toHaveAccessibleDescription(
        /`api` and `read_user` scopes and the redirect URI \u2068https:\/\/additions\.example\.com\/v1\/auth\/callback\/gitlab\u2069/,
      );
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
  });

  test('offers to remove the OAuth application when replacing, and can be disabled', async () => {
    const props = $state({ values: createGitLabFormValues(), replacing: true, disabled: false });

    await render(GitLabConnectionFields, props);
    await page.getByRole('checkbox', { name: 'Remove the OAuth application' }).click();
    expect(props.values.removeOAuth).toBe(true);
    await expect.element(page.getByRole('textbox', { name: 'Client ID' })).toBeDisabled();

    props.disabled = true;
    await expect.element(page.getByRole('textbox', { name: 'Instance URL' })).toBeDisabled();
    await expect.element(page.getByRole('textbox', { name: 'Project' })).toBeDisabled();
    await expect.element(page.getByLabelText('Editor Token', { exact: true })).toBeDisabled();
    await expect.element(page.getByLabelText('Viewer Token', { exact: true })).toBeDisabled();
  });
});
