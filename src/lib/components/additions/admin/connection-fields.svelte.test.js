import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getConnectionForm } from '$lib/services/additions/connection-form';
import { cmsConfig } from '$lib/services/config';

import ConnectionFields from './connection-fields.svelte';

/**
 * @import { GitLabFormValues } from '$lib/services/additions/gitlab-connection-form';
 */

/**
 * Configure a site on a Git host that signs in with Sveltia CMS Additions.
 * @param {string} name Backend name, e.g. `gitlab`.
 */
const setBackend = (name) => {
  cmsConfig.current = /** @type {any} */ ({
    backend: {
      name,
      repo: 'acme/site',
      auth_type: 'additions',
      base_url: 'https://additions.example.com',
    },
  });
};

describe('ConnectionFields', () => {
  test('shows GitLab’s token fields, and binds them', async () => {
    setBackend('gitlab');

    const props = $state({ values: getConnectionForm('gitlab').create({ repository: 'a/b' }) });

    await render(ConnectionFields, props);

    await expect.element(page.getByRole('textbox', { name: 'Project' })).toHaveValue('a/b');
    await expect.element(page.getByRole('group', { name: 'Editor Bot' })).not.toBeInTheDocument();
    // An existing connection isn’t being replaced
    await expect
      .element(page.getByRole('checkbox', { name: 'Remove the OAuth application' }))
      .not.toBeInTheDocument();

    await page.getByLabelText('Editor Token', { exact: true }).fill('glpat-editor');

    expect(/** @type {GitLabFormValues} */ (props.values).editorToken).toBe('glpat-editor');
  });

  test('shows Gitea’s bot account fields, and passes on replacing and disabled', async () => {
    setBackend('gitea');

    const props = $state({
      values: getConnectionForm('gitea').create({ repository: 'a/b' }),
      replacing: true,
      disabled: true,
    });

    await render(ConnectionFields, props);

    await expect.element(page.getByRole('textbox', { name: 'Repository' })).toHaveValue('a/b');
    await expect.element(page.getByRole('group', { name: 'Editor Bot' })).toBeInTheDocument();
    await expect.element(page.getByRole('textbox', { name: 'Repository' })).toBeDisabled();
    await expect
      .element(page.getByRole('checkbox', { name: 'Remove the OAuth application' }))
      .toBeInTheDocument();
  });
});
