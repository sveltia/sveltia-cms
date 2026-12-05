import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

import BackendSettings from './backend-settings.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

const SCHEMA = {
  definitions: {
    Backend: { anyOf: [{ $ref: '#/definitions/GitHubBackend' }] },
    GitHubBackend: {
      type: 'object',
      properties: {
        name: { type: 'string', const: 'github' },
        repo: { type: 'string' },
        branch: { type: 'string' },
        private_config: { type: 'string' },
      },
    },
  },
};

describe('BackendSettings', () => {
  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('edits the backend options once the warning is confirmed', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);

    /** @type {Record<string, any>} */
    const config = $state({ backend: { name: 'github', repo: 'acme/site' } });

    await render(BackendSettings, { config });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/which repository to use and how to sign in/);
    await expect.element(page.getByRole('textbox', { name: 'repo' })).not.toBeInTheDocument();

    const editButton = page.getByRole('button', { name: 'Edit Backend Options' });
    const dialog = page.getByRole('alertdialog', { name: 'Edit Backend Options' });

    // Nothing changes if the warning is cancelled
    await editButton.click();
    await expect.element(dialog).toMatchTextContent(/including you, from signing in/);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(page.getByRole('textbox', { name: 'repo' })).not.toBeInTheDocument();

    await editButton.click();
    await dialog.getByRole('button', { name: 'Edit' }).click();

    const repo = page.getByRole('textbox', { name: 'repo' });

    await expect.element(repo).toHaveValue('acme/site');
    // The backend name and the private configuration file aren’t offered
    await expect.element(page.getByRole('combobox', { name: 'name' })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('textbox', { name: 'private_config' }))
      .not.toBeInTheDocument();

    await page.getByRole('textbox', { name: 'branch' }).fill('main');
    expect(config.backend).toEqual({ name: 'github', repo: 'acme/site', branch: 'main' });
  });

  test('tells when the backend can’t be edited', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
    await render(BackendSettings, { config: { backend: { name: 'bitbucket' } } });

    await expect.element(page.getByText('There is nothing to edit here.')).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Edit Backend Options' }))
      .not.toBeInTheDocument();
  });
});
