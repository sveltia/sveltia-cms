import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  additionsSetup,
  closeSetup,
  connectGitHost,
  connectGitHub,
  rekeyDataKey,
  rewrapDataKey,
  rotateDataKey,
  saveAdmin,
  unlockSetup,
} from '$lib/services/additions/setup.svelte';
import { listTenants } from '$lib/services/additions/tenants';
import { cmsConfig } from '$lib/services/config';

import SetupWizard from './setup-wizard.svelte';

// The wizard talks to Sveltia CMS Additions; the state is real, the requests are not
vi.mock('$lib/services/additions/setup.svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  unlockSetup: vi.fn(),
  saveAdmin: vi.fn(),
  connectGitHub: vi.fn(),
  connectGitHost: vi.fn(),
  rewrapDataKey: vi.fn(),
  rekeyDataKey: vi.fn(),
  rotateDataKey: vi.fn(),
  closeSetup: vi.fn(),
}));

// The Other Sites view is tested on its own; by default, the service doesn’t offer it
vi.mock('$lib/services/additions/tenants', async (importOriginal) => ({
  ...(await importOriginal()),
  listTenants: vi.fn(async () => null),
}));

/**
 * Setup status the wizard shows once unlocked.
 * @param {Record<string, any>} [overrides] Values to change.
 * @returns {any} Status.
 */
const createStatus = (overrides = {}) => ({
  site_id: 'site',
  admin_secret: 'ok',
  data_key: 'ok',
  admins: 0,
  allowed_domains: [],
  github_app: null,
  installation: null,
  ...overrides,
});

describe('SetupWizard', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'github',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example.com',
      },
    });
    additionsSetup.status = undefined;
    additionsSetup.secret = '';
    vi.mocked(unlockSetup).mockReset();
    vi.mocked(rotateDataKey).mockReset();
  });

  test('asks for the admin secret first', async () => {
    await render(SetupWizard, {});

    const continueButton = page.getByRole('button', { name: 'Continue' });

    await expect
      .element(page.getByRole('region', { name: 'Set Up Sveltia CMS Additions' }))
      .toBeVisible();
    await expect.element(continueButton).toHaveAttribute('aria-disabled', 'true');
    await page.getByLabelText('Admin secret').fill('the secret');
    await continueButton.click();

    await vi.waitFor(() => expect(unlockSetup).toHaveBeenCalledWith('the secret'));
    // The secret isn’t left in the field
    await expect.element(page.getByLabelText('Admin secret')).toHaveValue('');
  });

  test('can generate a secret for the service, which isn’t filled in', async () => {
    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Generate a Secret' }).click();

    await expect.element(page.getByLabelText('Generated secret')).toBeVisible();
    await expect.element(page.getByLabelText('Admin secret')).toHaveValue('');
  });

  test('shows why the secret was refused', async () => {
    vi.mocked(unlockSetup).mockRejectedValue(
      new Error('Wrong', { cause: { message: 'The admin secret is wrong.' } }),
    );

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('wrong');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect.element(page.getByRole('alert')).toHaveTextContent('The admin secret is wrong.');
  });

  test('shows a generic message for an error without one', async () => {
    vi.mocked(unlockSetup).mockRejectedValue(new Error('Network'));

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('secret');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect.element(page.getByRole('alert')).toMatchTextContent(/unexpected error/);
  });

  test('creates the first admin, then connects to GitHub, one step at a time', async () => {
    additionsSetup.status = createStatus();
    vi.mocked(saveAdmin).mockImplementation(async () => {
      additionsSetup.status = createStatus({ admins: 1 });
    });

    await render(SetupWizard, {});

    const createButton = page.getByRole('button', { name: 'Create Admin' });

    await expect.element(page.getByText('Step 1 of 2')).toBeVisible();
    await expect.element(page.getByText(/Create the first admin account\./)).toBeVisible();
    // GitHub waits for the admin
    expect(page.getByRole('button', { name: 'Connect to GitHub' }).elements()).toHaveLength(0);
    await expect.element(createButton).toHaveAttribute('aria-disabled', 'true');

    await page.getByRole('textbox', { name: 'Username' }).fill(' Kohei ');
    await page.getByLabelText('New password', { exact: true }).fill('short');
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The password is too short. Use at least 12 characters.');
    await page.getByLabelText('New password', { exact: true }).fill('admin password 2026');
    await createButton.click();

    await vi.waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith({
        username: 'kohei',
        password: 'admin password 2026',
      }),
    );
    // The form makes way for the next step
    await expect.element(page.getByText('Step 2 of 2')).toBeVisible();
    await expect.element(page.getByRole('status')).toMatchTextContent(/The admin account is ready/);
    expect(page.getByLabelText('New password', { exact: true }).elements()).toHaveLength(0);
    // The focus isn’t lost with the button that was clicked
    await expect.element(page.getByRole('heading', { name: 'Admin Account' })).toHaveFocus();

    await page.getByRole('button', { name: 'Connect to GitHub' }).click();
    await vi.waitFor(() =>
      expect(connectGitHub).toHaveBeenCalledWith({ repo: 'acme/site', replace: false }),
    );
  });

  test('sums up a service that’s set up', async () => {
    additionsSetup.status = createStatus({
      admins: 1,
      github_app: {
        slug: 'sveltia-cms-site',
        owner: 'acme',
        html_url: 'https://github.com/apps/x',
      },
      installation: { owner: 'acme', name: 'site' },
    });

    await render(SetupWizard, {});

    await expect.element(page.getByText(/Setup is complete\./)).toBeVisible();
    await expect.element(page.getByText('An admin account exists.')).toBeVisible();
    await expect
      .element(page.getByRole('group', { name: 'GitHub' }))
      .toMatchTextContent(
        'Connected to the “\u2068acme/site\u2069” repository with the “\u2068sveltia-cms-site\u2069” GitHub App.',
      );
    expect(page.getByText(/^Step/).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Connect to GitHub' }).elements()).toHaveLength(0);
    expect(page.getByLabelText('New password', { exact: true }).elements()).toHaveLength(0);
  });

  test('resets an admin’s password on a view of its own', async () => {
    additionsSetup.status = createStatus({ admins: 1 });

    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Reset Admin Password' }).click();

    const form = page.getByRole('form', { name: 'Admin Account' });

    await expect.element(form.getByRole('heading', { name: 'Admin Account' })).toHaveFocus();
    await expect.element(form.getByText(/An admin account already exists/)).toBeVisible();
    expect(page.getByRole('button', { name: 'Back to Sign In' }).elements()).toHaveLength(0);
    await form.getByRole('textbox', { name: 'Username' }).fill('kohei');
    await form.getByLabelText('New password', { exact: true }).fill('a new admin password');
    await form.getByRole('button', { name: 'Save Admin' }).click();

    await vi.waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith({
        username: 'kohei',
        password: 'a new admin password',
      }),
    );
    // Back to the steps, with the outcome
    await expect.element(page.getByRole('status')).toMatchTextContent(/The admin account is ready/);
    await expect.element(page.getByRole('heading', { name: 'Admin Account' })).toHaveFocus();
    await expect.element(page.getByRole('button', { name: 'Back to Sign In' })).toBeVisible();
  });

  test('goes back from resetting a password without saving', async () => {
    additionsSetup.status = createStatus({ admins: 1 });

    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Reset Admin Password' }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await expect.element(page.getByText('An admin account exists.')).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Admin Account' })).toHaveFocus();
    expect(saveAdmin).not.toHaveBeenCalled();
  });

  test('leaves an error behind when switching views', async () => {
    additionsSetup.status = createStatus({ admins: 1 });
    vi.mocked(saveAdmin).mockRejectedValueOnce(
      new Error('Short', { cause: { message: 'The password is too short.' } }),
    );

    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Reset Admin Password' }).click();
    await page.getByRole('textbox', { name: 'Username' }).fill('kohei');
    await page.getByLabelText('New password', { exact: true }).fill('a new admin password');
    await page.getByRole('button', { name: 'Save Admin' }).click();
    await expect.element(page.getByRole('alert')).toHaveTextContent('The password is too short.');

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect.element(page.getByText('An admin account exists.')).toBeVisible();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('manages the other sites on a view of their own', async () => {
    vi.mocked(unlockSetup).mockImplementation(async () => {
      additionsSetup.status = createStatus({ admins: 1 });
    });
    vi.mocked(listTenants).mockResolvedValueOnce([
      {
        id: 'acme',
        name: 'Acme Inc.',
        created_at: '2026-11-21T00:00:00.000Z',
        url: 'https://additions.example.com/t/acme',
      },
    ]);

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('the secret');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Manage Other Sites' }).click();

    const sites = page.getByRole('group', { name: 'Other Sites' });

    await expect.element(sites.getByRole('heading', { name: 'Other Sites' })).toHaveFocus();
    await expect.element(sites.getByRole('listitem')).toMatchTextContent(/Acme Inc\./);
    expect(page.getByRole('button', { name: 'Back to Sign In' }).elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect.element(sites).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading', { name: 'Admin Account' })).toHaveFocus();
  });

  test('offers the other sites even with the stored secrets locked', async () => {
    vi.mocked(unlockSetup).mockImplementation(async () => {
      additionsSetup.status = createStatus({ data_key: 'locked', admins: 1 });
    });
    vi.mocked(listTenants).mockResolvedValueOnce([]);

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('the secret');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect.element(page.getByRole('heading', { name: 'Admin Secret Changed' })).toBeVisible();
    await page.getByRole('button', { name: 'Manage Other Sites' }).click();
    await expect.element(page.getByText('There are no other sites yet.')).toBeVisible();
  });

  test('doesn’t offer the other sites where they can’t be managed', async () => {
    vi.mocked(unlockSetup).mockImplementation(async () => {
      additionsSetup.status = createStatus();
    });

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('the secret');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect.element(page.getByText('Step 1 of 2')).toBeVisible();
    expect(listTenants).toHaveBeenCalledOnce();
    expect(page.getByRole('button', { name: 'Manage Other Sites' }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('shows why the other sites couldn’t be listed', async () => {
    vi.mocked(unlockSetup).mockImplementation(async () => {
      additionsSetup.status = createStatus();
    });
    vi.mocked(listTenants).mockRejectedValueOnce(
      new Error('Wrong', { cause: { message: 'Something went wrong.' } }),
    );

    await render(SetupWizard, {});
    await page.getByLabelText('Admin secret').fill('the secret');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect.element(page.getByRole('alert')).toHaveTextContent('Something went wrong.');
    // Setting up this site still works
    await expect.element(page.getByText('Step 1 of 2')).toBeVisible();
  });

  test('registers a new app when the previous one lost its installation', async () => {
    additionsSetup.status = createStatus({
      admins: 1,
      github_app: { slug: 'old', owner: 'acme', html_url: 'https://github.com/apps/old' },
    });

    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Connect to GitHub' }).click();

    await vi.waitFor(() =>
      expect(connectGitHub).toHaveBeenCalledWith({ repo: 'acme/site', replace: true }),
    );
  });

  test('recovers the stored secrets after the admin secret was changed', async () => {
    additionsSetup.status = createStatus({ data_key: 'locked', admins: 1 });

    await render(SetupWizard, {});

    await expect.element(page.getByRole('heading', { name: 'Admin Secret Changed' })).toBeVisible();
    // The other steps need the stored secrets, so they wait
    expect(page.getByRole('heading', { name: 'Admin Account' }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Connect to GitHub' }).elements()).toHaveLength(0);
    await page.getByLabelText('Previous admin secret').fill('old secret');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await vi.waitFor(() => expect(rewrapDataKey).toHaveBeenCalledWith('old secret'));

    await page.getByRole('button', { name: 'Start Over' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Start Over' });

    await expect.element(dialog).toMatchTextContent(/Passwords are kept/);
    await dialog.getByRole('button', { name: 'Start Over' }).click();
    await vi.waitFor(() => expect(rekeyDataKey).toHaveBeenCalledOnce());
  });

  /**
   * Press Rotate Data Key and confirm it in the dialog.
   * @returns {Promise<void>}
   */
  const rotateAndConfirm = async () => {
    await page.getByRole('button', { name: 'Rotate Data Key' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Rotate Data Key' });

    await expect.element(dialog).toMatchTextContent(/signs everyone out/);
    await dialog.getByRole('button', { name: 'Rotate Data Key' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  };

  test('rotates the data key once confirmed', async () => {
    additionsSetup.status = createStatus({ admins: 1 });

    await render(SetupWizard, {});
    expect(rotateDataKey).not.toHaveBeenCalled();
    await rotateAndConfirm();

    await vi.waitFor(() => expect(rotateDataKey).toHaveBeenCalledOnce());
    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/data key has been rotated, and everyone has been signed out/);
    expect(page.getByRole('button', { name: 'Try Again' }).elements()).toHaveLength(0);
  });

  test('offers to try again when something changed during the rotation', async () => {
    additionsSetup.status = createStatus({ admins: 1 });
    vi.mocked(rotateDataKey).mockRejectedValueOnce(
      new Error('Changed', {
        cause: { code: 'data_key_changed', message: 'Something changed. Please try again.' },
      }),
    );

    await render(SetupWizard, {});
    await rotateAndConfirm();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Something changed. Please try again.');
    await page.getByRole('button', { name: 'Try Again' }).click();

    await vi.waitFor(() => expect(rotateDataKey).toHaveBeenCalledTimes(2));
    await expect.element(page.getByRole('status')).toMatchTextContent(/has been rotated/);
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('stops offering to try again once another action fails', async () => {
    additionsSetup.status = createStatus({ admins: 1 });
    vi.mocked(rotateDataKey).mockRejectedValueOnce(
      new Error('Changed', {
        cause: { code: 'data_key_changed', message: 'Something changed. Please try again.' },
      }),
    );
    vi.mocked(connectGitHub).mockRejectedValueOnce(
      new Error('Refused', { cause: { message: 'GitHub refused.' } }),
    );

    await render(SetupWizard, {});
    await rotateAndConfirm();
    await expect.element(page.getByRole('button', { name: 'Try Again' })).toBeVisible();

    await page.getByRole('button', { name: 'Connect to GitHub' }).click();

    await expect.element(page.getByRole('alert')).toHaveTextContent('GitHub refused.');
    expect(page.getByRole('button', { name: 'Try Again' }).elements()).toHaveLength(0);
  });

  test('shows why the data key couldn’t be rotated, without offering to try again', async () => {
    additionsSetup.status = createStatus({ admins: 1 });
    vi.mocked(rotateDataKey).mockRejectedValueOnce(
      new Error('Locked', { cause: { code: 'data_key_locked', message: 'The key is locked.' } }),
    );

    await render(SetupWizard, {});
    await rotateAndConfirm();

    await expect.element(page.getByRole('alert')).toHaveTextContent('The key is locked.');
    expect(page.getByRole('button', { name: 'Try Again' }).elements()).toHaveLength(0);
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });

  test('doesn’t offer to rotate the data key while it’s locked or on a new service', async () => {
    additionsSetup.status = createStatus({ data_key: 'locked', admins: 1 });

    await render(SetupWizard, {});
    await expect.element(page.getByRole('button', { name: 'Start Over' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Rotate Data Key' }).elements()).toHaveLength(0);

    additionsSetup.status = createStatus();
    await expect.element(page.getByText('Step 1 of 2')).toBeVisible();
    expect(page.getByRole('button', { name: 'Rotate Data Key' }).elements()).toHaveLength(0);
  });

  test('doesn’t offer to rotate the data key with an older release of the service', async () => {
    additionsSetup.status = createStatus({ admins: 1, admin_secret: undefined });

    await render(SetupWizard, {});
    await expect.element(page.getByRole('button', { name: 'Reset Admin Password' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Rotate Data Key' }).elements()).toHaveLength(0);
  });

  test('warns about a weak admin secret, which can’t wrap a new data key', async () => {
    additionsSetup.status = createStatus({ admins: 1, admin_secret: 'weak' });

    await render(SetupWizard, {});

    await expect.element(page.getByText(/doesn’t look random\. It still works/)).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Generate a Secret' })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Rotate Data Key' }))
      .toHaveAttribute('aria-disabled', 'true');

    additionsSetup.status = createStatus({ admins: 1, admin_secret: 'ok' });
    await expect.element(page.getByText(/doesn’t look random/)).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: 'Generate a Secret' }))
      .not.toBeInTheDocument();
  });

  test('goes back to the sign-in form', async () => {
    await render(SetupWizard, {});
    await page.getByRole('button', { name: 'Back to Sign In' }).click();

    expect(closeSetup).toHaveBeenCalledOnce();
  });

  describe('with Gitea or Forgejo', () => {
    /**
     * Get the username or password field of a bot account.
     * @param {string} group Name of the group, e.g. `Editor Bot`.
     * @param {'Username' | 'Password'} label Label of the field.
     * @returns {import('vitest/browser').Locator} Field.
     */
    const getBotField = (group, label) =>
      page.getByRole('group', { name: group }).getByLabelText(label, { exact: true });

    /**
     * Configure the site for a backend of the `gitea` chunk.
     * @param {'gitea' | 'forgejo'} name Backend name.
     */
    const configure = (name) => {
      cmsConfig.current = /** @type {any} */ ({
        backend: {
          name,
          repo: 'acme/site',
          auth_type: 'additions',
          base_url: 'https://additions.example.com',
          api_root: 'https://git.example.com/api/v1',
        },
      });
    };

    beforeEach(() => {
      configure('gitea');
      vi.mocked(connectGitHost).mockReset();
    });

    test('connects with the bot accounts, filled in from the configuration', async () => {
      additionsSetup.status = createStatus({ admins: 1, gitea: null });
      vi.mocked(connectGitHost).mockImplementation(async () => {
        additionsSetup.status = createStatus({
          admins: 1,
          gitea: {
            url: 'https://git.example.com',
            repository: 'acme/site',
            bots: { editor: 'acme-editor', viewer: 'acme-viewer' },
            oauth: false,
          },
        });
      });

      await render(SetupWizard, {});

      const form = page.getByRole('form', { name: 'Gitea' });
      const connectButton = form.getByRole('button', { name: /^Connect to .Gitea.$/ });

      await expect.element(page.getByText('Step 2 of 2')).toBeVisible();
      await expect
        .element(form.getByText(/^Connect this site to the/))
        .toMatchTextContent(
          'Connect this site to the “\u2068acme/site\u2069” repository on \u2068Gitea\u2069 with two bot accounts',
        );
      await expect
        .element(form.getByRole('textbox', { name: 'Instance URL' }))
        .toHaveValue('https://git.example.com');
      await expect
        .element(form.getByRole('textbox', { name: 'Repository' }))
        .toHaveValue('acme/site');
      // The OAuth application can only be removed from a connection that’s being replaced
      expect(form.getByRole('checkbox').elements()).toHaveLength(0);
      // GitHub isn’t offered
      expect(page.getByRole('button', { name: 'Connect to GitHub' }).elements()).toHaveLength(0);
      await expect.element(connectButton).toHaveAttribute('aria-disabled', 'true');

      await getBotField('Editor Bot', 'Username').fill('acme-editor');
      await getBotField('Editor Bot', 'Password').fill('editor secret');
      await getBotField('Viewer Bot', 'Username').fill('acme-viewer');
      await getBotField('Viewer Bot', 'Password').fill('viewer secret');
      await connectButton.click();

      await vi.waitFor(() =>
        expect(connectGitHost).toHaveBeenCalledWith({
          url: 'https://git.example.com',
          repo: 'acme/site',
          editor: { login: 'acme-editor', password: 'editor secret' },
          viewer: { login: 'acme-viewer', password: 'viewer secret' },
        }),
      );
      await expect
        .element(page.getByRole('group', { name: 'Gitea' }))
        .toMatchTextContent(
          'Connected to the “\u2068acme/site\u2069” repository on \u2068https://git.example.com\u2069 with the bot accounts “\u2068acme-editor\u2069” and “\u2068acme-viewer\u2069”.',
        );
      await expect.element(page.getByText(/Setup is complete\./)).toBeVisible();
      expect(page.getByText(/^Step/).elements()).toHaveLength(0);
    });

    test('shows why connecting failed, keeping what was typed', async () => {
      additionsSetup.status = createStatus({ admins: 1 });
      vi.mocked(connectGitHost).mockRejectedValue(
        new Error('Refused', {
          cause: { message: 'A bot account can’t see the repository.' },
        }),
      );

      await render(SetupWizard, {});
      await getBotField('Editor Bot', 'Username').fill('acme-editor');
      await getBotField('Editor Bot', 'Password').fill('editor secret');
      await getBotField('Viewer Bot', 'Username').fill('acme-viewer');
      await getBotField('Viewer Bot', 'Password').fill('viewer secret');
      await page.getByRole('textbox', { name: 'Client ID' }).fill('client');
      await page.getByLabelText('Client secret', { exact: true }).fill('secret');
      await page.getByRole('button', { name: /^Connect to .Gitea.$/ }).click();

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('A bot account can’t see the repository.');
      expect(connectGitHost).toHaveBeenCalledWith(
        expect.objectContaining({ oauth: { client_id: 'client', client_secret: 'secret' } }),
      );
      await expect.element(getBotField('Editor Bot', 'Password')).toHaveValue('editor secret');
      await expect.element(page.getByText('Step 2 of 2')).toBeVisible();
    });

    test('sums up a service connected to Forgejo', async () => {
      configure('forgejo');
      additionsSetup.status = createStatus({
        admins: 1,
        forgejo: {
          url: 'https://git.example.com',
          repository: 'acme/site',
          bots: { editor: 'acme-editor', viewer: 'acme-viewer' },
          oauth: true,
        },
      });

      await render(SetupWizard, {});

      await expect
        .element(page.getByRole('group', { name: 'Forgejo' }))
        .toMatchTextContent(/Connected to the .+acme\/site.+ repository on/);
      await expect.element(page.getByText(/Setup is complete\./)).toBeVisible();
      expect(page.getByRole('form', { name: 'Forgejo' }).elements()).toHaveLength(0);
    });
  });

  describe('with GitLab', () => {
    beforeEach(() => {
      cmsConfig.current = /** @type {any} */ ({
        backend: {
          name: 'gitlab',
          repo: 'acme/site',
          auth_type: 'additions',
          base_url: 'https://additions.example.com',
        },
      });
      vi.mocked(connectGitHost).mockReset();
    });

    test('connects with the two tokens, filled in from the configuration', async () => {
      additionsSetup.status = createStatus({ admins: 1, gitlab: null });
      vi.mocked(connectGitHost).mockImplementation(async () => {
        additionsSetup.status = createStatus({
          admins: 1,
          gitlab: {
            url: 'https://gitlab.com',
            repository: 'acme/site',
            tokens: { editor: 'project_1_bot', viewer: 'project_1_bot_2' },
            oauth: false,
          },
        });
      });

      await render(SetupWizard, {});

      const form = page.getByRole('form', { name: 'GitLab' });
      const connectButton = form.getByRole('button', { name: /^Connect to .GitLab.$/ });

      await expect
        .element(form.getByText(/^Connect this site to the/))
        .toMatchTextContent(/the “\u2068acme\/site\u2069” project on GitLab with two tokens/);
      await expect
        .element(form.getByRole('textbox', { name: 'Instance URL' }))
        .toHaveValue('https://gitlab.com');
      await expect.element(form.getByRole('textbox', { name: 'Project' })).toHaveValue('acme/site');
      await expect.element(connectButton).toHaveAttribute('aria-disabled', 'true');

      await form.getByLabelText('Editor Token', { exact: true }).fill('glpat-editor');
      await form.getByLabelText('Viewer Token', { exact: true }).fill('glpat-viewer');
      await connectButton.click();

      await vi.waitFor(() =>
        expect(connectGitHost).toHaveBeenCalledWith({
          url: 'https://gitlab.com',
          project: 'acme/site',
          editor_token: 'glpat-editor',
          viewer_token: 'glpat-viewer',
        }),
      );
      await expect
        .element(page.getByRole('group', { name: 'GitLab' }))
        .toMatchTextContent(
          'Connected to the “\u2068acme/site\u2069” project on \u2068https://gitlab.com\u2069.',
        );
      await expect.element(page.getByText(/Setup is complete\./)).toBeVisible();
    });
  });
});
