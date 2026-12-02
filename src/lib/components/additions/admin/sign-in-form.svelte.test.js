import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { saveSignInSettings } from '$lib/services/additions/site-settings';
import { TaskRunner } from '$lib/services/additions/task.svelte';
import { additionsUsers } from '$lib/services/additions/users.svelte';
import { cmsConfig } from '$lib/services/config';

import SignInForm from './sign-in-form.svelte';

// The settings are saved to Sveltia CMS Additions; the state is real, the request isn’t
vi.mock('$lib/services/additions/site-settings', async (importOriginal) => ({
  ...(await importOriginal()),
  saveSignInSettings: vi.fn(),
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
    });
    vi.mocked(saveSignInSettings).mockImplementation(async ({ signInMethods, signUpRules }) => {
      Object.assign(additionsUsers, {
        signInMethods,
        signUpRules: signUpRules.map((rule, index) => ({ id: `r${index + 1}`, ...rule })),
      });
    });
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
});
