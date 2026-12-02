import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { saveSignInSettings, sendTestEmail } from '$lib/services/additions/site-settings';
import { TaskRunner } from '$lib/services/additions/task.svelte';
import { additionsUsers } from '$lib/services/additions/users.svelte';
import { cmsConfig } from '$lib/services/config';

import SignInForm from './sign-in-form.svelte';

// The settings are saved to Sveltia CMS Additions; the state is real, the request isn’t
vi.mock('$lib/services/additions/site-settings', async (importOriginal) => ({
  ...(await importOriginal()),
  saveSignInSettings: vi.fn(),
  sendTestEmail: vi.fn(async () => 'admin@example.com'),
}));

/**
 * Configure the site for a backend that works with Sveltia CMS Additions.
 * @param {string} name Backend name, which is also the provider ID.
 */
const configure = (name) => {
  cmsConfig.current = /** @type {any} */ ({ backend: { name, auth_type: 'additions' } });
};

describe('SignInForm', () => {
  beforeEach(() => {
    configure('github');
    Object.assign(additionsUsers, {
      signInMethods: { github: false },
      signUpRules: [{ id: 'r1', type: 'github_org', org: 'acme', role: 'editor' }],
      email: undefined,
      cmsPages: [],
    });
    vi.mocked(saveSignInSettings).mockImplementation(
      async ({ signInMethods, signUpRules, emailSender, cmsPage }) => {
        Object.assign(additionsUsers, {
          signInMethods,
          signUpRules: signUpRules.map((rule, index) => ({ id: `r${index + 1}`, ...rule })),
          ...(emailSender === undefined
            ? {}
            : { email: { ...additionsUsers.email, sender: emailSender } }),
          ...(cmsPage ? { cmsPages: [cmsPage] } : {}),
        });
      },
    );
  });

  test('warns that turning GitHub sign-in off locks out users without a password', async () => {
    Object.assign(additionsUsers, {
      signInMethods: { github: true },
      users: [
        { id: 'u1', disabled: false, github: { login: 'a' }, sign_in_methods: ['github'] },
        { id: 'u2', disabled: false, github: { login: 'b' }, sign_in_methods: ['github'] },
        // Can still sign in, or can’t anyway
        {
          id: 'u3',
          disabled: false,
          github: { login: 'c' },
          sign_in_methods: ['github', 'password'],
        },
        { id: 'u4', disabled: true, github: { login: 'd' }, sign_in_methods: ['github'] },
      ],
    });

    await render(SignInForm, { runner: new TaskRunner() });

    expect(page.getByRole('alert').elements()).toHaveLength(0);
    await page.getByRole('switch', { name: /^Allow signing in with .GitHub.$/ }).click();
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/2\u2069? users can only sign in with \u2068GitHub\u2069/);
    additionsUsers.users = [];
  });

  test('turns on signing in with GitHub and edits the sign-up rules', async () => {
    await render(SignInForm, { runner: new TaskRunner() });

    await page.getByRole('switch', { name: /^Allow signing in with .GitHub.$/ }).click();

    // Add a rule, then remove the first one
    await page.getByRole('button', { name: 'Add Rule' }).click();

    const newRule = page.getByRole('group', { name: /^.GitHub. organization$/ });
    const save = page.getByRole('button', { name: 'Save Sign-In Settings' });

    // Not until the new rule has an organization
    await expect.element(save).toHaveAttribute('aria-disabled', 'true');
    // Named for its organization once it has one
    await expect
      .element(newRule.getByRole('button', { name: 'Remove Rule', exact: true }))
      .toBeVisible();
    await newRule.getByRole('textbox', { name: /^.GitHub. organization$/ }).fill(' sveltia ');
    await expect
      .element(page.getByRole('button', { name: 'Remove Rule for \u2068sveltia\u2069' }))
      .toBeVisible();
    await page.getByRole('button', { name: 'Remove Rule for \u2068acme\u2069' }).click();
    await page.getByRole('combobox', { name: 'Role' }).click();
    await page.getByRole('option', { name: 'Editor' }).click();
    await save.click();

    await vi.waitFor(() =>
      expect(saveSignInSettings).toHaveBeenCalledWith({
        signInMethods: { github: true },
        signUpRules: [{ type: 'github_org', org: 'sveltia', role: 'editor' }],
      }),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('The sign-in settings have been saved.');

    // Editing again hides the message, as does turning GitHub sign-in off
    await page.getByRole('textbox', { name: /^.GitHub. organization$/ }).fill('sveltia-2');
    expect(page.getByRole('status').elements()).toHaveLength(0);
    await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();
    await expect.element(page.getByRole('status')).toBeVisible();
    await page.getByRole('switch', { name: /^Allow signing in with .GitHub.$/ }).click();
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });

  test('can’t save while busy', async () => {
    const runner = new TaskRunner();

    runner.busy = true;
    await render(SignInForm, { runner });

    await expect
      .element(page.getByRole('button', { name: 'Save Sign-In Settings' }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  test('edits the sign-in settings of another Git host, with its own rules only', async () => {
    configure('gitea');
    Object.assign(additionsUsers, {
      signInMethods: { gitea: true },
      signUpRules: [
        { id: 'r1', type: 'github_org', org: 'acme', role: 'editor' },
        { id: 'r2', type: 'gitea_org', org: 'forge', role: 'viewer' },
      ],
      users: [
        // Only the account on the Git host the site uses counts
        { id: 'u1', disabled: false, gitea: { login: 'a' }, sign_in_methods: ['gitea'] },
        { id: 'u2', disabled: false, github: { login: 'b' }, sign_in_methods: ['github'] },
      ],
    });

    await render(SignInForm, { runner: new TaskRunner() });

    await expect
      .element(page.getByText(/^Members of the \u2068Gitea\u2069 organization you enter/))
      .toBeVisible();
    // Only the rules of the site’s Git host are shown and saved
    expect(page.getByRole('group', { name: 'acme' }).elements()).toHaveLength(0);
    await expect
      .element(page.getByRole('group', { name: 'forge' }).getByRole('textbox'))
      .toHaveValue('forge');

    await page.getByRole('switch', { name: /^Allow signing in with .Gitea.$/ }).click();
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/One user can only sign in with \u2068Gitea\u2069/);
    await page.getByRole('button', { name: 'Add Rule' }).click();
    await page
      .getByRole('textbox', { name: /^.Gitea. organization$/ })
      .last()
      .fill('other');
    await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();

    await vi.waitFor(() =>
      expect(saveSignInSettings).toHaveBeenCalledWith({
        signInMethods: { gitea: false },
        signUpRules: [
          { id: 'r2', type: 'gitea_org', org: 'forge', role: 'viewer' },
          { type: 'gitea_org', org: 'other', role: 'viewer' },
        ],
      }),
    );
    additionsUsers.users = [];
  });

  test('calls GitLab’s organizations groups, and saves its rules as group rules', async () => {
    configure('gitlab');
    Object.assign(additionsUsers, {
      signInMethods: { gitlab: false },
      signUpRules: [{ id: 'r1', type: 'gitlab_group', org: 'acme/web', role: 'viewer' }],
    });

    await render(SignInForm, { runner: new TaskRunner() });

    await expect
      .element(page.getByText(/^Members of the \u2068GitLab\u2069 group you enter/))
      .toBeVisible();
    await expect
      .element(page.getByRole('group', { name: 'acme/web' }).getByRole('textbox'))
      .toHaveValue('acme/web');
    await page.getByRole('button', { name: 'Add Rule' }).click();
    await page
      .getByRole('textbox', { name: /^.GitLab. group$/ })
      .last()
      .fill('acme');
    await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();

    await vi.waitFor(() =>
      expect(saveSignInSettings).toHaveBeenCalledWith({
        signInMethods: { gitlab: false },
        signUpRules: [
          { id: 'r1', type: 'gitlab_group', org: 'acme/web', role: 'viewer' },
          { type: 'gitlab_group', org: 'acme', role: 'viewer' },
        ],
      }),
    );
  });

  test('warns about rules that let in only public members, or nobody', async () => {
    configure('gitea');
    Object.assign(additionsUsers, {
      signInMethods: { gitea: true },
      signUpRules: [
        { id: 'r1', type: 'gitea_org', org: 'acme', role: 'viewer' },
        { id: 'r2', type: 'gitea_org', org: 'forge', role: 'viewer' },
        { id: 'r3', type: 'gitea_org', org: 'open', role: 'viewer' },
      ],
      // Keyed by the group as saved, which may be cased differently
      limitedRuleGroups: { ACME: 'public', forge: 'none' },
    });

    await render(SignInForm, { runner: new TaskRunner() });

    await expect
      .element(page.getByRole('group', { name: 'acme' }))
      .toMatchTextContent(/Only members whose membership of this organization is public/);
    await expect
      .element(page.getByRole('group', { name: 'forge' }))
      .toMatchTextContent(/Nobody can sign up with this rule.+on \u2068Gitea\u2069/);
    await expect
      .element(page.getByRole('group', { name: 'open' }))
      .not.toMatchTextContent(/can sign up/);
    additionsUsers.limitedRuleGroups = {};
  });

  describe('signing in with a link sent by email', () => {
    test('isn’t offered by an older release of the service', async () => {
      await render(SignInForm, { runner: new TaskRunner() });

      await expect
        .element(page.getByRole('switch', { name: /^Allow signing in with .GitHub.$/ }))
        .toBeInTheDocument();
      expect(
        page.getByRole('switch', { name: 'Allow signing in with a link sent by email' }).elements(),
      ).toHaveLength(0);
    });

    test('is turned on with a sender, which a test email is then sent from', async () => {
      additionsUsers.email = { available: true, sender: null };

      await render(SignInForm, { runner: new TaskRunner() });

      const testButton = page.getByRole('button', { name: 'Send Test Email' });

      // Nothing to send from yet
      await expect.element(testButton).toHaveAttribute('aria-disabled', 'true');
      expect(page.getByRole('alert').elements()).toHaveLength(0);

      await page
        .getByRole('switch', { name: 'Allow signing in with a link sent by email' })
        .click();
      // Links don’t lead to this page until the settings are saved here
      await expect
        .element(page.getByText(/Save them here to let links lead to this page/))
        .toBeVisible();
      await page.getByRole('textbox', { name: 'Sender address' }).fill(' cms@example.com ');
      await page.getByRole('textbox', { name: 'Sender name (optional)' }).fill(' Example CMS ');
      // The sender has to be saved first
      await expect
        .element(page.getByText('Save the sign-in settings before sending a test email.'))
        .toBeVisible();
      await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();

      await vi.waitFor(() =>
        expect(saveSignInSettings).toHaveBeenCalledWith({
          signInMethods: { github: false, email: true },
          signUpRules: [{ id: 'r1', type: 'github_org', org: 'acme', role: 'editor' }],
          emailSender: { address: 'cms@example.com', name: 'Example CMS' },
          // This page, which a link sent by email may then lead to
          cmsPage: `${window.location.origin}${window.location.pathname}`,
        }),
      );
      // As saved
      await expect
        .element(page.getByRole('textbox', { name: 'Sender address' }))
        .toHaveValue('cms@example.com');
      await expect
        .element(page.getByRole('textbox', { name: 'Sender name (optional)' }))
        .toHaveValue('Example CMS');
      await expect
        .element(page.getByText('Save the sign-in settings before sending a test email.'))
        .not.toBeInTheDocument();
      await expect
        .element(page.getByText(/Save them here to let links lead to this page/))
        .not.toBeInTheDocument();

      await testButton.click();
      await expect
        .element(page.getByRole('status'))
        .toHaveTextContent('A test email has been sent to \u2068admin@example.com\u2069.');
      expect(sendTestEmail).toHaveBeenCalledOnce();

      // Edited again: not until it’s saved
      await page.getByRole('textbox', { name: 'Sender name (optional)' }).fill('CMS');
      await expect.element(testButton).toHaveAttribute('aria-disabled', 'true');
      expect(page.getByRole('status').elements()).toHaveLength(0);
    });

    test('clears the sender, and turns the link off', async () => {
      // Even once email can’t be sent any more, e.g. as the binding was removed
      Object.assign(additionsUsers, {
        signInMethods: { github: false, email: true },
        email: { available: false, sender: { address: 'cms@example.com', name: '' } },
      });

      await render(SignInForm, { runner: new TaskRunner() });

      await expect
        .element(page.getByRole('textbox', { name: 'Sender address' }))
        .toHaveValue('cms@example.com');
      await page
        .getByRole('switch', { name: 'Allow signing in with a link sent by email' })
        .click();
      await page.getByRole('textbox', { name: 'Sender address' }).fill('');
      await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();

      await vi.waitFor(() =>
        expect(saveSignInSettings).toHaveBeenCalledWith({
          signInMethods: { github: false, email: false },
          signUpRules: [{ id: 'r1', type: 'github_org', org: 'acme', role: 'editor' }],
          emailSender: null,
          cmsPage: `${window.location.origin}${window.location.pathname}`,
        }),
      );
      await expect.element(page.getByRole('textbox', { name: 'Sender address' })).toHaveValue('');
    });

    test('leaves the sender alone when it isn’t edited', async () => {
      Object.assign(additionsUsers, {
        signInMethods: { github: false, email: true },
        email: { available: true, sender: { address: 'cms@example.com', name: 'CMS' } },
      });

      await render(SignInForm, { runner: new TaskRunner() });
      await page.getByRole('button', { name: 'Save Sign-In Settings' }).click();

      await vi.waitFor(() =>
        expect(saveSignInSettings).toHaveBeenCalledWith({
          signInMethods: { github: false, email: true },
          signUpRules: [{ id: 'r1', type: 'github_org', org: 'acme', role: 'editor' }],
          cmsPage: `${window.location.origin}${window.location.pathname}`,
        }),
      );
    });

    test('doesn’t count users who can get a link as locked out', async () => {
      Object.assign(additionsUsers, {
        signInMethods: { github: true, email: true },
        email: { available: true, sender: { address: 'cms@example.com', name: '' } },
        users: [
          { id: 'u1', disabled: false, github: { login: 'a' }, sign_in_methods: ['github'] },
          {
            id: 'u2',
            disabled: false,
            email: 'b@example.com',
            github: { login: 'b' },
            sign_in_methods: ['github'],
          },
        ],
      });

      await render(SignInForm, { runner: new TaskRunner() });
      await page.getByRole('switch', { name: /^Allow signing in with .GitHub.$/ }).click();
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/One user can only sign in with/);

      // Unless no link can be sent without a sender, or the link is off too
      await page.getByRole('textbox', { name: 'Sender address' }).fill('');
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/2\u2069? users can only sign in with/);
      await page.getByRole('textbox', { name: 'Sender address' }).fill('cms@example.com');
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/One user can only sign in with/);
      await page
        .getByRole('switch', { name: 'Allow signing in with a link sent by email' })
        .click();
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/2\u2069? users can only sign in with/);
      additionsUsers.users = [];
    });

    test('says what the platform needs to send email', async () => {
      additionsUsers.email = {
        available: false,
        sender: { address: 'cms@example.com', name: '' },
      };

      await render(SignInForm, { runner: new TaskRunner() });

      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/can’t send email yet.*`send_email` binding/);
      await expect
        .element(page.getByRole('switch', { name: 'Allow signing in with a link sent by email' }))
        .toHaveAttribute('aria-disabled', 'true');
      await expect
        .element(page.getByRole('button', { name: 'Send Test Email' }))
        .toHaveAttribute('aria-disabled', 'true');
      // No point in saving first
      await page.getByRole('textbox', { name: 'Sender name (optional)' }).fill('CMS');
      expect(
        page.getByText('Save the sign-in settings before sending a test email.').elements(),
      ).toHaveLength(0);
    });
  });
});
