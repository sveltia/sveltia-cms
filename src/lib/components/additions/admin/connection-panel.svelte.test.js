import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadConnectionStatus, replaceConnection } from '$lib/services/additions/site-settings';
import { additionsUsers } from '$lib/services/additions/users.svelte';
import { cmsConfig } from '$lib/services/config';

import ConnectionPanel from './connection-panel.svelte';

// The panel talks to Sveltia CMS Additions; the state is real, the requests aren’t
vi.mock('$lib/services/additions/site-settings', async (importOriginal) => ({
  ...(await importOriginal()),
  loadConnectionStatus: vi.fn(),
  replaceConnection: vi.fn(),
}));

/**
 * Connection status the service reports.
 * @param {Record<string, any>} [overrides] Values to change.
 * @returns {any} Status.
 */
const createStatus = (overrides = {}) => ({
  status: 'ok',
  url: 'https://git.example.com',
  repository: 'acme/site',
  repository_tokens: true,
  bots: { editor: 'acme-editor', viewer: 'acme-viewer' },
  oauth: true,
  default_branch: 'main',
  ...overrides,
});

/**
 * Make the status checks return the given status.
 * @param {Record<string, any>} [overrides] Values to change.
 */
const respond = (overrides = {}) => {
  vi.mocked(loadConnectionStatus).mockImplementation(async () => {
    additionsUsers.connection = createStatus(overrides);
  });
};

/**
 * Get the username or password field of a bot account.
 * @param {string} group Name of the group, e.g. `Editor Bot`.
 * @param {'Username' | 'Password'} label Label of the field.
 * @returns {import('vitest/browser').Locator} Field.
 */
const getBotField = (group, label) =>
  page.getByRole('group', { name: group }).getByLabelText(label, { exact: true });

describe('ConnectionPanel', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'forgejo',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example.com',
        api_root: 'https://forgejo.example.com/api/v1',
      },
    });
    additionsUsers.connection = undefined;
    respond();
  });

  test('says it’s loading while the service checks the connection', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(loadConnectionStatus).mockImplementationOnce(async () => {
      await promise;
      additionsUsers.connection = createStatus();
    });

    await render(ConnectionPanel, { title: 'Git Host' });
    await expect.element(page.getByRole('status')).toHaveTextContent('Loading…');
    resolve(undefined);
    await expect.element(page.getByText('Loading…')).not.toBeInTheDocument();
    await expect.element(page.getByText('The connection works.')).toBeVisible();
  });

  test('shows the connection, and fills in the form but not the passwords', async () => {
    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByRole('main', { name: 'Git Host' })).toBeVisible();
    await expect.element(page.getByText('The connection works.')).not.toHaveClass('warning');
    await expect.element(page.getByText('https://git.example.com', { exact: true })).toBeVisible();
    await expect.element(page.getByText('acme/site', { exact: true })).toBeVisible();
    await expect
      .element(page.getByText(/^“\u2068acme-editor\u2069” for editors/))
      .toHaveTextContent(
        '“\u2068acme-editor\u2069” for editors, “\u2068acme-viewer\u2069” for viewers',
      );
    await expect.element(page.getByText('Set up', { exact: true })).toBeVisible();
    await expect
      .element(page.getByText('The tokens the service hands out are limited to the repository.'))
      .toBeVisible();

    await expect.element(page.getByRole('heading', { name: 'Replace Connection' })).toBeVisible();
    await expect
      .element(page.getByRole('textbox', { name: 'Instance URL' }))
      .toHaveValue('https://git.example.com');
    await expect
      .element(page.getByRole('textbox', { name: 'Repository' }))
      .toHaveValue('acme/site');
    await expect.element(getBotField('Editor Bot', 'Username')).toHaveValue('acme-editor');
    await expect.element(getBotField('Editor Bot', 'Password')).toHaveValue('');
    await expect.element(getBotField('Viewer Bot', 'Username')).toHaveValue('acme-viewer');
    await expect.element(getBotField('Viewer Bot', 'Password')).toHaveValue('');
    await expect
      .element(page.getByRole('checkbox', { name: 'Remove the OAuth application' }))
      .not.toBeChecked();
  });

  test('warns about a connection that doesn’t work, and checks it again', async () => {
    respond({
      status: 'credentials_rejected',
      oauth: false,
      repository_tokens: false,
      reason: 'invalid_bot_credentials',
    });

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByText(/doesn’t accept a bot account/)).toHaveClass('warning');
    await expect.element(page.getByText('Not set up', { exact: true })).toBeVisible();
    await expect
      .element(page.getByText(/can’t limit a token to one repository/))
      .toHaveTextContent(
        '\u2068Forgejo\u2069 can’t limit a token to one repository, so give the bot accounts access to this repository only.',
      );

    // What has been typed isn’t discarded by checking again
    await getBotField('Editor Bot', 'Password').fill('typed');
    respond();
    await page.getByRole('button', { name: 'Check Again' }).click();
    await expect.element(page.getByText('The connection works.')).toBeVisible();
    expect(loadConnectionStatus).toHaveBeenCalledTimes(2);
    await expect.element(getBotField('Editor Bot', 'Password')).toHaveValue('typed');
  });

  test('warns when the token limit couldn’t be confirmed', async () => {
    respond({ repository_tokens: false, repository_tokens_unverified: true });

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByText(/couldn’t confirm that the tokens/)).toHaveClass('warning');
    expect(page.getByText(/can’t limit a token to one repository/).elements()).toHaveLength(0);
    expect(
      page.getByText('The tokens the service hands out are limited to the repository.').elements(),
    ).toHaveLength(0);
  });

  test('says which bot account the instance doesn’t accept, and why', async () => {
    respond({ status: 'credentials_rejected', reason: 'bot_can_write' });

    const { unmount } = await render(ConnectionPanel, { title: 'Git Host' });

    await expect
      .element(page.getByText('The viewer bot needs read access to the repository only.'))
      .toHaveClass('warning');
    unmount();

    // Without a reason, only the status is shown
    respond({ status: 'credentials_rejected', reason: undefined });
    await render(ConnectionPanel, { title: 'Git Host' });
    await expect.element(page.getByText(/doesn’t accept a bot account/)).toBeVisible();
    expect(page.getByText(/needs read access/).elements()).toHaveLength(0);
    expect(page.getByText(/unexpected error/).elements()).toHaveLength(0);
  });

  test('fills in the configured instance when the passwords were lost', async () => {
    respond({
      status: 'credentials_missing',
      url: undefined,
      repository: undefined,
      repository_tokens: undefined,
      bots: undefined,
    });

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByText(/passwords were lost/)).toBeVisible();
    // Nothing to list without the instance
    expect(page.getByText('Instance', { exact: true }).elements()).toHaveLength(0);
    expect(page.getByText(/limited to the repository/).elements()).toHaveLength(0);
    await expect
      .element(page.getByRole('textbox', { name: 'Instance URL' }))
      .toHaveValue('https://forgejo.example.com');
    await expect.element(page.getByRole('textbox', { name: 'Repository' })).toHaveValue('');
    await expect.element(getBotField('Editor Bot', 'Username')).toHaveValue('');
  });

  test('lists the instance without the repository or the bots, if the service leaves them out', async () => {
    respond({ repository: undefined, bots: undefined });

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByText('Instance', { exact: true })).toBeVisible();
    expect([...document.querySelectorAll('dt')].map(({ textContent }) => textContent)).toEqual([
      'Instance',
      'OAuth Sign-In',
    ]);
  });

  test('leaves the setup to the wizard when the service isn’t connected yet', async () => {
    respond({
      status: 'not_connected',
      url: undefined,
      repository: undefined,
      repository_tokens: undefined,
      bots: undefined,
    });

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByText(/Run the setup wizard/)).toBeVisible();
    expect(page.getByRole('heading', { name: 'Replace Connection' }).elements()).toHaveLength(0);
  });

  test('replaces the connection, then forgets the passwords', async () => {
    vi.mocked(replaceConnection).mockImplementation(async () => {
      additionsUsers.connection = createStatus({
        bots: { editor: 'new-editor', viewer: 'acme-viewer' },
        oauth: false,
      });
    });

    await render(ConnectionPanel, { title: 'Git Host' });

    const replaceButton = page.getByRole('button', { name: 'Replace Connection' });

    await expect.element(replaceButton).toHaveAttribute('aria-disabled', 'true');
    await getBotField('Editor Bot', 'Username').fill('new-editor');
    await getBotField('Editor Bot', 'Password').fill('editor secret');
    await getBotField('Viewer Bot', 'Password').fill('viewer secret');
    await page.getByRole('checkbox', { name: 'Remove the OAuth application' }).click();
    await replaceButton.click();

    await vi.waitFor(() =>
      expect(replaceConnection).toHaveBeenCalledWith({
        url: 'https://git.example.com',
        repo: 'acme/site',
        editor: { login: 'new-editor', password: 'editor secret' },
        viewer: { login: 'acme-viewer', password: 'viewer secret' },
        oauth: null,
      }),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('The connection has been replaced.');
    await expect.element(page.getByText('Not set up', { exact: true })).toBeVisible();
    await expect.element(getBotField('Editor Bot', 'Username')).toHaveValue('new-editor');
    await expect.element(getBotField('Editor Bot', 'Password')).toHaveValue('');
    await expect
      .element(page.getByRole('checkbox', { name: 'Remove the OAuth application' }))
      .not.toBeChecked();

    // The message goes once the form is edited again
    await getBotField('Editor Bot', 'Password').fill('again');
    expect(page.getByText('The connection has been replaced.').elements()).toHaveLength(0);
  });

  test('shows why the connection couldn’t be replaced, keeping what was typed', async () => {
    vi.mocked(replaceConnection).mockRejectedValue(
      new Error('Refused', {
        cause: { message: 'The editor bot needs write access to the repository.' },
      }),
    );

    await render(ConnectionPanel, { title: 'Git Host' });
    await getBotField('Editor Bot', 'Password').fill('editor secret');
    await getBotField('Viewer Bot', 'Password').fill('viewer secret');
    await page.getByRole('button', { name: 'Replace Connection' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The editor bot needs write access to the repository.');
    await expect.element(getBotField('Editor Bot', 'Password')).toHaveValue('editor secret');
  });

  test('shows why the connection couldn’t be checked', async () => {
    vi.mocked(loadConnectionStatus).mockRejectedValue(new Error('Network'));

    await render(ConnectionPanel, { title: 'Git Host' });

    await expect.element(page.getByRole('alert')).toMatchTextContent(/unexpected error/);
    expect(page.getByRole('button', { name: 'Check Again' }).elements()).toHaveLength(0);
  });

  describe('with GitLab', () => {
    /**
     * Make the status checks return a GitLab connection.
     * @param {Record<string, any>} [overrides] Values to change.
     */
    const respondGitLab = (overrides = {}) => {
      vi.mocked(loadConnectionStatus).mockImplementation(async () => {
        additionsUsers.connection = /** @type {any} */ ({
          status: 'ok',
          url: 'https://gitlab.com',
          repository: 'acme/site',
          tokens: {
            editor: { username: 'project_1_bot', expires_at: '2027-03-01' },
            viewer: { username: 'project_1_bot_2', expires_at: null },
          },
          oauth: true,
          default_branch: 'main',
          default_branch_writable: true,
          ...overrides,
        });
      });
    };

    beforeEach(() => {
      cmsConfig.current = /** @type {any} */ ({
        backend: {
          name: 'gitlab',
          repo: 'acme/site',
          auth_type: 'additions',
          base_url: 'https://additions.example.com',
        },
      });
      respondGitLab();
    });

    test('shows the project and the tokens with their expiry, and fills in the form', async () => {
      await render(ConnectionPanel, { title: 'Git Host' });

      await expect.element(page.getByText('The connection works.')).toBeVisible();
      await expect.element(page.getByText('Project', { exact: true }).first()).toBeVisible();
      await expect
        .element(page.getByText(/^“\u2068project_1_bot\u2069”, expires/))
        .toHaveTextContent('“\u2068project_1_bot\u2069”, expires \u2068Mar 1, 2027\u2069');
      await expect
        .element(page.getByText(/^“\u2068project_1_bot_2\u2069”/))
        .toHaveTextContent('“\u2068project_1_bot_2\u2069”, no expiry date');
      expect(page.getByText(/can’t push to/).elements()).toHaveLength(0);
      await expect.element(page.getByText(/Enter the tokens again/)).toBeVisible();
      await expect
        .element(page.getByRole('textbox', { name: 'Instance URL' }))
        .toHaveValue('https://gitlab.com');
      await expect.element(page.getByRole('textbox', { name: 'Project' })).toHaveValue('acme/site');
      await expect.element(page.getByLabelText('Editor Token', { exact: true })).toHaveValue('');
    });

    test('warns when the editor token can’t push to the default branch', async () => {
      respondGitLab({ default_branch_writable: false });

      await render(ConnectionPanel, { title: 'Git Host' });

      await expect
        .element(page.getByText(/^The editor token can’t push to/))
        .toHaveTextContent(
          'The editor token can’t push to the “\u2068main\u2069” branch. On GitLab, allow Developers to push to it under Settings → Repository → Protected branches in the project.',
        );
      await expect
        .element(page.getByText(/^The editor token can’t push to/))
        .toHaveClass('warning');
    });

    test('says the tokens, rather than bot accounts, need entering again', async () => {
      respondGitLab({ status: 'credentials_rejected', reason: 'token_cannot_write' });

      const { unmount } = await render(ConnectionPanel, { title: 'Git Host' });

      await expect.element(page.getByText(/GitLab doesn’t accept a token/)).toHaveClass('warning');
      unmount();

      respondGitLab({ status: 'credentials_missing', url: undefined, tokens: undefined });
      await render(ConnectionPanel, { title: 'Git Host' });
      await expect
        .element(page.getByText(/^The tokens were lost when the admin secret was replaced/))
        .toBeVisible();
      await expect
        .element(page.getByRole('textbox', { name: 'Instance URL' }))
        .toHaveValue('https://gitlab.com');
    });

    test('replaces the connection with new tokens', async () => {
      vi.mocked(replaceConnection).mockImplementation(async () => {});

      await render(ConnectionPanel, { title: 'Git Host' });

      const replaceButton = page.getByRole('button', { name: 'Replace Connection' });

      await expect.element(replaceButton).toHaveAttribute('aria-disabled', 'true');
      await page.getByLabelText('Editor Token', { exact: true }).fill('glpat-editor');
      await page.getByLabelText('Viewer Token', { exact: true }).fill('glpat-viewer');
      await page.getByRole('checkbox', { name: 'Remove the OAuth application' }).click();
      await replaceButton.click();

      await vi.waitFor(() =>
        expect(replaceConnection).toHaveBeenCalledWith({
          url: 'https://gitlab.com',
          project: 'acme/site',
          editor_token: 'glpat-editor',
          viewer_token: 'glpat-viewer',
          oauth: null,
        }),
      );
      await expect
        .element(page.getByRole('status'))
        .toHaveTextContent('The connection has been replaced.');
      await expect.element(page.getByLabelText('Editor Token', { exact: true })).toHaveValue('');
    });
  });
});
