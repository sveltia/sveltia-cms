import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { additionsAuth, cancelPasswordChange } from '$lib/services/additions/auth.svelte';
import {
  listenForEmailLink,
  redeemEmailCode,
  requestEmailLink,
} from '$lib/services/additions/email-link';
import { additionsSetup } from '$lib/services/additions/setup.svelte';
import { cmsConfig } from '$lib/services/config';
import { auth, signInManually, signInWithNewPassword } from '$lib/services/user/auth.svelte';

import SignInForm from './sign-in-form.svelte';

vi.mock('$lib/services/additions/auth.svelte', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  cancelPasswordChange: vi.fn(),
}));
vi.mock('$lib/services/additions/connection-repair', () => ({
  loadRepairConnection: vi.fn(async () => ({})),
  repairConnection: vi.fn(),
}));
vi.mock('$lib/services/additions/email-link', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  requestEmailLink: vi.fn(async () => 'state-1'),
  listenForEmailLink: vi.fn(() => vi.fn()),
  redeemEmailCode: vi.fn(async () => 'session-2'),
}));
// Signing in talks to the backend; only the calls matter here
vi.mock('$lib/services/user/auth.svelte', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  signInManually: vi.fn(),
  signInWithNewPassword: vi.fn(),
}));

/**
 * Configure the site for a backend that works with Sveltia CMS Additions.
 * @param {string} name Backend name.
 */
const configure = (name) => {
  cmsConfig.current = /** @type {any} */ ({
    backend: { name, repo: 'acme/site', auth_type: 'additions' },
  });
};

/**
 * Render the form, as the main option on the sign-in page.
 * @param {{ primary?: boolean }} [props] Props to override.
 * @returns {Promise<any>} Rendered component.
 */
const renderForm = (props = {}) =>
  render(SignInForm, { backendName: 'github', primary: true, ...props });

const PASSWORD_CHANGE = {
  username: 'editor',
  siteId: 'site',
  sessionToken: 'session',
  currentPrehash: 'prehash',
};

describe('SignInForm', () => {
  beforeEach(() => {
    configure('github');
    additionsAuth.passwordChange = undefined;
    additionsAuth.connectionRepair = undefined;
    additionsAuth.signInMethods = [];
    additionsAuth.signInPage = 'default';
    additionsSetup.open = false;
    additionsSetup.result = '';
  });

  test('asks an admin for new tokens while the stored ones are rejected', async () => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'gitlab',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example',
      },
    });
    additionsAuth.connectionRepair = { sessionToken: 'session-1' };
    await renderForm({});

    await expect
      .element(page.getByRole('heading', { name: 'New GitLab Tokens Needed' }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('textbox', { name: 'Username' })).not.toBeInTheDocument();
  });

  test('signs in with a username and password', async () => {
    await renderForm();

    const signInButton = page.getByRole('button', { name: 'Sign In', exact: true });

    await expect.element(signInButton).toHaveAttribute('aria-disabled', 'true');
    await expect.element(signInButton).toHaveClass('primary');

    await page.getByRole('textbox', { name: 'Username' }).fill(' editor ');
    await page.getByLabelText('Password').fill('correct horse battery staple');
    await expect.element(signInButton).not.toHaveAttribute('aria-disabled', 'true');
    await signInButton.click();

    await vi.waitFor(() =>
      expect(signInManually).toHaveBeenCalledWith('github', undefined, {
        username: 'editor',
        password: 'correct horse battery staple',
      }),
    );
    // The password isn’t kept around
    await expect.element(page.getByLabelText('Password')).toHaveValue('');
  });

  test('comes back to what was typed when signing in fails, but not after another sign-in', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(signInManually).mockImplementationOnce(async () => {
      auth.signInError = { message: 'Wrong password', context: 'authentication' };
      await promise;
    });

    // The page shows a message in place of the form while signing in, then the form again
    const { unmount } = await renderForm();

    await page.getByRole('textbox', { name: 'Username' }).fill('editor');
    await page.getByLabelText('Password').fill('mistyped');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await vi.waitFor(() => expect(signInManually).toHaveBeenCalled());
    unmount();

    const { unmount: unmountAgain } = await renderForm();

    resolve(undefined);
    await expect.element(page.getByRole('textbox', { name: 'Username' })).toHaveValue('editor');
    await expect.element(page.getByLabelText('Password')).toHaveValue('mistyped');
    auth.signInError = { message: '', context: 'authentication' };

    // Signed in with GitHub instead: nothing is left for whoever signs in next
    unmountAgain();
    await renderForm();
    await expect.element(page.getByRole('textbox', { name: 'Username' })).toHaveValue('');
    await expect.element(page.getByLabelText('Password')).toHaveValue('');
  });

  test('makes signing in a secondary option when the local repository is offered first', async () => {
    await renderForm({ primary: false });

    await expect
      .element(page.getByRole('button', { name: 'Sign In', exact: true }))
      .toHaveClass('secondary');
  });

  test('offers to sign in with GitHub when the service allows it', async () => {
    await renderForm();

    expect(page.getByRole('button', { name: /^Sign In with .GitHub/ }).elements()).toHaveLength(0);

    additionsAuth.signInMethods = ['github'];
    await page.getByRole('button', { name: /^Sign In with .GitHub/ }).click();

    await vi.waitFor(() =>
      expect(signInManually).toHaveBeenCalledWith('github', undefined, { provider: 'github' }),
    );
  });

  test('offers to sign in with the Git host the site uses', async () => {
    configure('forgejo');
    // The service also offers GitHub, which this site doesn’t use
    additionsAuth.signInMethods = ['github'];
    await render(SignInForm, { backendName: 'forgejo', primary: true });

    expect(page.getByRole('button', { name: /^Sign In with/ }).elements()).toHaveLength(0);

    additionsAuth.signInMethods = ['forgejo'];
    await page.getByRole('button', { name: /^Sign In with .Forgejo/ }).click();

    await vi.waitFor(() =>
      expect(signInManually).toHaveBeenCalledWith('forgejo', undefined, { provider: 'forgejo' }),
    );
  });

  test('does nothing when the form is submitted incomplete', async () => {
    await renderForm();

    await page.getByRole('textbox', { name: 'Username' }).fill('editor');
    await userEvent.keyboard('{Enter}');

    expect(signInManually).not.toHaveBeenCalled();
  });

  test('signs in with a username and password filled in by the browser', async () => {
    await renderForm();

    const signInButton = page.getByRole('button', { name: 'Sign In', exact: true });

    const usernameInput = /** @type {HTMLInputElement} */ (
      page.getByRole('textbox', { name: 'Username' }).element()
    );

    const passwordInput = /** @type {HTMLInputElement} */ (
      page.getByLabelText('Password').element()
    );

    /**
     * Fill in a field as Chrome does, which the page can’t read until the user interacts with it:
     * the `:-webkit-autofill` animation starts, but the value isn’t announced.
     * @param {HTMLInputElement} input Field.
     * @param {string} value Value.
     * @param {string} [animationName] Animation the browser starts.
     */
    const autofill = (input, value, animationName = 'cms-autofill') => {
      input.value = value;
      input.dispatchEvent(new AnimationEvent('animationstart', { animationName, bubbles: true }));
    };

    autofill(passwordInput, 'secret');
    await expect.element(signInButton).toHaveAttribute('aria-disabled', 'true');
    // Other animations are ignored
    autofill(usernameInput, 'editor', 'fade');
    await expect.element(signInButton).toHaveAttribute('aria-disabled', 'true');
    autofill(usernameInput, 'editor');
    await expect.element(signInButton).not.toHaveAttribute('aria-disabled', 'true');
    // Edited by the user, which makes the value known
    await page.getByLabelText('Password').fill('');
    await expect.element(signInButton).toHaveAttribute('aria-disabled', 'true');
    autofill(passwordInput, 'secret');
    await signInButton.click();

    await vi.waitFor(() =>
      expect(signInManually).toHaveBeenCalledWith('github', undefined, {
        username: 'editor',
        password: 'secret',
      }),
    );
  });

  test('does nothing when the fields filled in by the browser turn out empty', async () => {
    await renderForm();

    [page.getByRole('textbox', { name: 'Username' }), page.getByLabelText('Password')].forEach(
      (locator) => {
        locator
          .element()
          .dispatchEvent(
            new AnimationEvent('animationstart', { animationName: 'cms-autofill', bubbles: true }),
          );
      },
    );

    await page.getByRole('button', { name: 'Sign In', exact: true }).click();

    expect(signInManually).not.toHaveBeenCalled();
  });

  test('asks for a new password after signing in with a temporary one', async () => {
    vi.mocked(signInWithNewPassword).mockResolvedValue(true);
    additionsAuth.passwordChange = PASSWORD_CHANGE;

    await renderForm();

    const changeButton = page.getByRole('button', { name: 'Change Password' });

    await expect
      .element(page.getByRole('heading', { name: 'Choose a New Password' }))
      .toBeVisible();
    expect(page.getByRole('textbox', { name: 'Username' }).elements()).toHaveLength(0);
    await page.getByLabelText('New password', { exact: true }).fill('short');
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The password is too short. Use at least 12 characters.');

    await expect.element(changeButton).toHaveAttribute('aria-disabled', 'true');

    // Submitting with Enter is ignored while the password is too short
    await userEvent.keyboard('{Enter}');
    expect(signInWithNewPassword).not.toHaveBeenCalled();

    await page.getByLabelText('New password', { exact: true }).fill('a much longer password');
    await changeButton.click();

    await vi.waitFor(() =>
      expect(signInWithNewPassword).toHaveBeenCalledWith('github', 'a much longer password'),
    );
    // The new password isn’t kept around
    await expect.element(page.getByLabelText('New password', { exact: true })).toHaveValue('');
  });

  test('goes back to the sign-in form when choosing a new password is cancelled', async () => {
    additionsAuth.passwordChange = PASSWORD_CHANGE;
    vi.mocked(cancelPasswordChange).mockImplementationOnce(async () => {
      additionsAuth.passwordChange = undefined;
    });

    await renderForm();
    await page.getByRole('button', { name: 'Cancel' }).click();

    expect(cancelPasswordChange).toHaveBeenCalledOnce();
    await expect.element(page.getByRole('textbox', { name: 'Username' })).toBeVisible();
  });

  test('keeps the new password when the change fails, so it can be retried', async () => {
    vi.mocked(signInWithNewPassword).mockResolvedValue(false);
    additionsAuth.passwordChange = PASSWORD_CHANGE;

    await renderForm();
    await page.getByLabelText('New password', { exact: true }).fill('a much longer password');
    await page.getByRole('button', { name: 'Change Password' }).click();

    await vi.waitFor(() => expect(signInWithNewPassword).toHaveBeenCalledOnce());
    await expect
      .element(page.getByLabelText('New password', { exact: true }))
      .toHaveValue('a much longer password');
    await expect
      .element(page.getByRole('button', { name: 'Change Password' }))
      .not.toHaveAttribute('aria-disabled', 'true');
  });

  test('opens the setup wizard with the admin secret', async () => {
    additionsSetup.result = 'ok';

    await renderForm();
    await page.getByRole('button', { name: 'Use Admin Secret' }).click();

    expect(additionsSetup.open).toBe(true);
    // The outcome of the last connection is forgotten
    await expect.poll(() => additionsSetup.result).toBe('');
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });

  test('tells how connecting to GitHub went', async () => {
    additionsSetup.result = 'ok';

    await renderForm();

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('GitHub is connected. You can now sign in.');
    expect(page.getByRole('alert').elements()).toHaveLength(0);
  });

  test('reports a failed connection to GitHub', async () => {
    additionsSetup.result = 'github_wrong_account';

    await renderForm();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/installed on an account that doesn’t own the repository/);
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });

  test('fills in the username and password from an emailed magic link', async () => {
    auth.emailedSignIn = { username: 'viewer', password: 'kq7m-x2pd-9vbt-h4wn' };

    await renderForm();

    await expect.element(page.getByRole('textbox', { name: 'Username' })).toHaveValue('viewer');
    await expect
      .element(page.getByLabelText('Password', { exact: true }))
      .toHaveValue('kq7m-x2pd-9vbt-h4wn');
    // Used once, and the user still signs in themselves
    expect(auth.emailedSignIn).toBeUndefined();
    expect(signInManually).not.toHaveBeenCalled();
    // Anyone can make such a link, so the user is told to check the username is theirs
    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/filled in from a link.*“\u2068viewer\u2069” is your username/);
    // Until they change it
    await page.getByRole('textbox', { name: 'Username' }).fill('someone');
    await expect.element(page.getByRole('status')).not.toBeInTheDocument();
  });

  test('fills in the form from a magic link read after it has appeared', async () => {
    await renderForm();
    auth.emailedSignIn = { username: 'viewer', password: 'kq7m-x2pd-9vbt-h4wn' };

    await expect.element(page.getByRole('textbox', { name: 'Username' })).toHaveValue('viewer');
    await expect.poll(() => auth.emailedSignIn).toBeUndefined();
  });

  describe('a link sent by email', () => {
    beforeEach(() => {
      additionsAuth.signInMethods = ['email'];
      auth.signInError = { message: '', context: 'authentication' };
    });

    test('isn’t offered unless the service offers it', async () => {
      additionsAuth.signInMethods = ['github'];

      await renderForm();

      await expect
        .element(page.getByRole('button', { name: /^Sign In with .GitHub/ }))
        .toBeInTheDocument();
      expect(page.getByRole('button', { name: 'Email Me a Sign-In Link' }).elements()).toHaveLength(
        0,
      );
    });

    test('is asked for with the username typed already, and sent again', async () => {
      await renderForm();
      await page.getByRole('textbox', { name: 'Username' }).fill(' editor ');
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();

      await expect
        .element(page.getByRole('heading', { name: 'Sign In with a Link' }))
        .toBeInTheDocument();

      const login = page.getByRole('textbox', { name: 'Username or email' });

      await expect.element(login).toHaveValue('editor');
      // The service’s limit
      await expect.element(login).toHaveAttribute('maxlength', '254');
      await login.fill(' ada@example.com ');
      await page.getByRole('button', { name: 'Send Link' }).click();

      await vi.waitFor(() => expect(requestEmailLink).toHaveBeenCalledWith('ada@example.com'));
      await expect
        .element(page.getByRole('status'))
        .toMatchTextContent(/If “\u2068ada@example\.com\u2069” has an account/);
      expect(listenForEmailLink).toHaveBeenCalledWith('state-1', expect.any(Function));

      vi.mocked(requestEmailLink).mockResolvedValueOnce('state-2');
      await page.getByRole('button', { name: 'Send Again' }).click();
      await vi.waitFor(() => expect(requestEmailLink).toHaveBeenCalledTimes(2));
      expect(requestEmailLink).toHaveBeenLastCalledWith('ada@example.com');
      // The first link still works, e.g. if its email came late
      await vi.waitFor(() =>
        expect(listenForEmailLink).toHaveBeenLastCalledWith('state-2', expect.any(Function)),
      );
      expect(vi.mocked(listenForEmailLink).mock.calls.map(([state]) => state)).toContain('state-1');
      expect(
        vi.mocked(listenForEmailLink).mock.calls.filter(([state]) => state === 'state-1').length,
      ).toBe(2);
    });

    test('signs in here too once the link is opened in another tab', async () => {
      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await userEvent.keyboard('{Enter}');

      await vi.waitFor(() => expect(listenForEmailLink).toHaveBeenCalled());

      const [[, onSignIn]] = vi.mocked(listenForEmailLink).mock.calls;

      onSignIn('session-1');
      expect(signInManually).toHaveBeenCalledWith('github', undefined, {
        refreshToken: 'session-1',
      });
    });

    test('isn’t asked for without a username or email', async () => {
      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();

      const send = page.getByRole('button', { name: 'Send Link' });

      await expect.element(send).toHaveAttribute('aria-disabled', 'true');
      await page.getByRole('textbox', { name: 'Username or email' }).fill('  ');
      await userEvent.keyboard('{Enter}');
      expect(requestEmailLink).not.toHaveBeenCalled();
    });

    test('shows why the link couldn’t be asked for', async () => {
      vi.mocked(requestEmailLink).mockRejectedValueOnce(
        new Error('Too many attempts', { cause: { message: 'Too many attempts.' } }),
      );

      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await page.getByRole('button', { name: 'Send Link' }).click();

      await expect.poll(() => auth.signInError.message).toBe('Too many attempts.');
      // Still the form, to try again
      await expect
        .element(page.getByRole('button', { name: 'Send Link' }))
        .not.toHaveAttribute('aria-disabled', 'true');
      expect(listenForEmailLink).not.toHaveBeenCalled();
    });

    /**
     * Ask for a link for Ada, which leaves the form waiting for it, with the code field.
     * @returns {Promise<any>} Code field.
     */
    const askForLink = async () => {
      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await page.getByRole('button', { name: 'Send Link' }).click();

      const field = page.getByRole('textbox', { name: 'Code from the email' });

      await expect.element(field).toBeInTheDocument();

      return field;
    };

    test('signs in with the code from the email, typed instead of opening the link', async () => {
      const field = await askForLink();
      const signIn = page.getByRole('button', { name: 'Sign In', exact: true });

      await expect.element(field).toHaveAttribute('inputmode', 'numeric');
      await expect.element(field).toHaveAttribute('autocomplete', 'one-time-code');
      await expect.element(signIn).toHaveAttribute('aria-disabled', 'true');

      // Not until the code is complete
      await field.fill('1234-567');
      await userEvent.keyboard('{Enter}');
      expect(redeemEmailCode).not.toHaveBeenCalled();

      await field.fill('1234-5678');
      await signIn.click();

      await vi.waitFor(() =>
        expect(signInManually).toHaveBeenCalledWith('github', undefined, {
          refreshToken: 'session-2',
        }),
      );
      expect(redeemEmailCode).toHaveBeenCalledWith(['state-1'], '1234-5678');
    });

    test('doesn’t send the link or the code again while it’s on its way', async () => {
      /**
       * Finish asking for the link.
       * @type {(value: string) => void}
       */
      let finishRequest = () => {};
      /**
       * Finish checking the code.
       * @type {(value: string) => void}
       */
      let finishRedeem = () => {};

      vi.mocked(requestEmailLink).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRequest = resolve;
          }),
      );
      vi.mocked(redeemEmailCode).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRedeem = resolve;
          }),
      );

      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => expect(requestEmailLink).toHaveBeenCalledTimes(1));
      await userEvent.keyboard('{Enter}');
      expect(requestEmailLink).toHaveBeenCalledTimes(1);
      finishRequest('state-1');

      const field = page.getByRole('textbox', { name: 'Code from the email' });

      await field.fill('12345678');
      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => expect(redeemEmailCode).toHaveBeenCalledTimes(1));
      await userEvent.keyboard('{Enter}');
      expect(redeemEmailCode).toHaveBeenCalledTimes(1);
      finishRedeem('session-2');

      await vi.waitFor(() => expect(signInManually).toHaveBeenCalledTimes(1));
    });

    test('shows why the code didn’t work, to try again', async () => {
      vi.mocked(redeemEmailCode).mockRejectedValueOnce(
        new Error('Wrong', { cause: { message: 'The code is wrong.' } }),
      );

      const field = await askForLink();

      await field.fill('12345678');
      await userEvent.keyboard('{Enter}');

      await expect.poll(() => auth.signInError.message).toBe('The code is wrong.');
      expect(signInManually).not.toHaveBeenCalled();
      await expect
        .element(page.getByRole('button', { name: 'Sign In', exact: true }))
        .not.toHaveAttribute('aria-disabled', 'true');
    });

    test('forgets the code when going back to the password', async () => {
      const field = await askForLink();

      await field.fill('1234');
      await page.getByRole('button', { name: 'Back to Sign In' }).click();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await page.getByRole('button', { name: 'Send Link' }).click();

      await expect
        .element(page.getByRole('textbox', { name: 'Code from the email' }))
        .toHaveValue('');
    });

    test('goes back to the password, and stops waiting for the link', async () => {
      const stop = vi.fn();

      vi.mocked(listenForEmailLink).mockReturnValueOnce(stop);

      await renderForm();
      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await page.getByRole('textbox', { name: 'Username or email' }).fill('ada');
      await page.getByRole('button', { name: 'Send Link' }).click();
      await expect.element(page.getByRole('status')).toBeInTheDocument();

      await page.getByRole('button', { name: 'Back to Sign In' }).click();

      await expect.element(page.getByRole('textbox', { name: 'Username' })).toBeInTheDocument();
      expect(stop).toHaveBeenCalled();
    });
  });

  describe('a page that only offers a link sent by email', () => {
    beforeEach(() => {
      additionsAuth.signInMethods = ['email'];
      additionsAuth.signInPage = 'email';
      auth.signInError = { message: '', context: 'authentication' };
    });

    test('only asks for the email address', async () => {
      await renderForm();

      const field = page.getByRole('textbox', { name: 'Email' });

      await expect.element(field).toHaveAttribute('inputmode', 'email');
      await expect.element(field).toHaveAttribute('autocomplete', 'email');
      expect(page.getByRole('heading').elements()).toHaveLength(0);
      expect(page.getByRole('textbox', { name: 'Username' }).elements()).toHaveLength(0);
      expect(page.getByRole('button', { name: 'Use Admin Secret' }).elements()).toHaveLength(0);

      await field.fill('ada@example.com');
      await page.getByRole('button', { name: 'Sign In with a Link' }).click();
      await vi.waitFor(() => expect(requestEmailLink).toHaveBeenCalledWith('ada@example.com'));
    });

    test('offers the password form, and the link again from there', async () => {
      await renderForm();
      await page.getByRole('button', { name: 'Sign In with a Password' }).click();

      await expect.element(page.getByRole('textbox', { name: 'Username' })).toBeInTheDocument();
      await expect
        .element(page.getByRole('button', { name: 'Use Admin Secret' }))
        .toBeInTheDocument();

      await page.getByRole('button', { name: 'Email Me a Sign-In Link' }).click();
      await expect.element(page.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
    });

    test('offers the Git host too, if it’s on', async () => {
      additionsAuth.signInMethods = ['email', 'github'];

      await renderForm();
      await page.getByRole('button', { name: /^Sign In with .GitHub/ }).click();
      expect(signInManually).toHaveBeenCalledWith('github', undefined, { provider: 'github' });
    });

    test('shows the password form filled in from an emailed magic link', async () => {
      auth.emailedSignIn = { username: 'editor', password: 'kq7m-x2pd-9vbt-h4wn' };

      await renderForm();
      await expect.element(page.getByRole('textbox', { name: 'Username' })).toHaveValue('editor');
    });

    test('shows the usual page while the link doesn’t work', async () => {
      additionsAuth.signInMethods = [];

      await renderForm();
      await expect.element(page.getByRole('textbox', { name: 'Username' })).toBeInTheDocument();
    });
  });
});
