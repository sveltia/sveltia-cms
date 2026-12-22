<!--
  @component
  The Sveltia CMS Additions part of the sign-in page: a username and password, or the Git host, e.g.
  GitHub, or a link sent by email, if the service offers them, a new password in place of a
  temporary one, and new Git tokens for an admin while the stored ones are rejected.
-->
<script module>
  /**
   * What has been typed in the form. It’s kept here rather than in the component, which the page
   * replaces with a message while signing in, so a sign-in that fails, e.g. with a mistyped
   * password, comes back to what was typed, including what a magic link filled in.
   */
  const form = $state({
    username: '',
    password: '',
    /** Username filled in from a magic link, to say where it came from. */
    linkedUsername: '',
  });

  /** Whether a sign-in with the password is in progress, during which the form is kept. */
  let passwordSignInPending = false;
</script>

<script>
  import { _ } from '@sveltia/i18n';
  import { Button, PasswordInput, TextInput } from '@sveltia/ui';

  import ConnectionRepair from '$lib/components/additions/sign-in/connection-repair.svelte';
  import NewPasswordFields from '$lib/components/additions/users/new-password-fields.svelte';
  import {
    additionsAuth,
    cancelPasswordChange,
    getNewPasswordError,
  } from '$lib/services/additions/auth.svelte';
  import {
    EMAIL_SIGN_IN_METHOD,
    isEmailCodeComplete,
    listenForEmailLink,
    MAX_LOGIN_LENGTH,
    redeemEmailCode,
    requestEmailLink,
  } from '$lib/services/additions/email-link';
  import {
    additionsSetup,
    getSetupResultMessage,
    openSetup,
  } from '$lib/services/additions/setup.svelte';
  import { getAdditionsProvider, getAdditionsProviderLabel } from '$lib/services/app/additions';
  import {
    auth,
    logError,
    resetError,
    signInManually,
    signInWithNewPassword,
  } from '$lib/services/user/auth.svelte';

  /**
   * @typedef {object} Props
   * @property {string} backendName Name of the configured backend.
   * @property {boolean} primary Whether signing in with a password is the main option on the page,
   * which it isn’t when a local repository can be used instead.
   */

  /** @type {Props} */
  let { backendName, primary } = $props();

  let newPassword = $state('');
  let changingPassword = $state(false);
  /**
   * Fields the browser has filled in, e.g. from its password manager. Chrome doesn’t let the page
   * read their values until the user interacts with it, so they look empty until then.
   * @type {{ username: boolean, password: boolean }}
   */
  const autofilled = $state({ username: false, password: false });

  // Kept only for a sign-in with the password, which replaces the form while it’s in progress. A
  // sign-in done otherwise, e.g. with GitHub, leaves nothing for whoever signs in next
  if (!passwordSignInPending) {
    Object.assign(form, { username: '', password: '', linkedUsername: '' });
  }

  /** Git host the service can sign people in with, e.g. `github`. */
  const provider = getAdditionsProvider();
  const trimmedUsername = $derived(form.username.trim());
  const canSignIn = $derived(
    (!!trimmedUsername || autofilled.username) && (!!form.password || autofilled.password),
  );

  /**
   * Get the name of a field of the form, which only has the username and password.
   * @param {EventTarget | null} target Event target.
   * @returns {'username' | 'password'} Name.
   */
  const getFieldName = (target) =>
    /** @type {'username' | 'password'} */ (/** @type {HTMLInputElement} */ (target).name);

  /**
   * Note a field the browser has filled in, which starts an animation in the styles below.
   * @param {AnimationEvent} event `animationstart` event.
   */
  const onAnimationStart = ({ target, animationName }) => {
    if (animationName === 'cms-autofill') {
      autofilled[getFieldName(target)] = true;
    }
  };

  /**
   * Forget that a field was filled in by the browser once the user edits it, which makes its value
   * known. The browser may also fire the event when filling it in, which leaves it marked.
   * @param {Event} event `input` event.
   */
  const onInput = ({ target }) => {
    autofilled[getFieldName(target)] = /** @type {HTMLInputElement} */ (target).matches(
      ':-webkit-autofill',
    );
  };

  /**
   * Form chosen on the page: the password, or a link sent by email, or `undefined` until one has
   * been, while the page shows the one it starts with.
   * @type {'password' | 'link' | undefined}
   */
  let chosenForm = $state();
  /**
   * Whether the sign-in page only asks for the email address to send a link to, as an admin has
   * chosen for a site where everyone signs in by email. The service only says so while the link
   * works, so there’s always a way in.
   */
  const emailOnlyPage = $derived(
    additionsAuth.signInPage === 'email' &&
      additionsAuth.signInMethods.includes(EMAIL_SIGN_IN_METHOD),
  );
  /** Whether the form asks for a link sent by email, which a page for email only starts with. */
  const showLinkForm = $derived(chosenForm ? chosenForm === 'link' : emailOnlyPage);

  // Fill in the username and temporary password from a magic link emailed to the user, whenever
  // the link is read, then forget them
  $effect(() => {
    const credentials = auth.emailedSignIn;

    if (credentials) {
      Object.assign(form, { ...credentials, linkedUsername: credentials.username });
      auth.emailedSignIn = undefined;
      // On the password form, even on a page that only offers a link sent by email
      chosenForm = 'password';
    }
  });

  /** Username or email address to send a link to. */
  let login = $state('');
  /** Username or email address the last link was asked for. */
  let sentLogin = $state('');
  /**
   * States of the flows of the links asked for here, to sign in here too once one of them is opened
   * in another tab. An earlier link still works after asking again, e.g. if its email came late.
   * @type {string[]}
   */
  let sentStates = $state([]);
  let sending = $state(false);
  /** Short code from the email, typed instead of opening the link, e.g. on another device. */
  let emailCode = $state('');
  let redeeming = $state(false);
  const trimmedLogin = $derived(login.trim());
  const emailCodeReady = $derived(isEmailCodeComplete(emailCode));

  /**
   * Ask for a link sent by email.
   * @param {string} value Username or email address.
   */
  const sendEmailLink = async (value) => {
    resetError();
    sending = true;

    try {
      sentStates = [...sentStates, await requestEmailLink(value)];
      sentLogin = value;
    } catch (/** @type {any} */ ex) {
      logError(ex);
    } finally {
      sending = false;
    }
  };

  /**
   * Sign in with the short code from the email, typed here.
   */
  const signInWithEmailCode = async () => {
    resetError();
    redeeming = true;

    try {
      const refreshToken = await redeemEmailCode(sentStates, emailCode);

      await signInManually(backendName, undefined, { refreshToken });
    } catch (/** @type {any} */ ex) {
      logError(ex);
    } finally {
      redeeming = false;
    }
  };

  /**
   * Leave the link form for the password one.
   */
  const closeEmailLinkForm = () => {
    resetError();
    chosenForm = 'password';
    sentLogin = '';
    sentStates = [];
    emailCode = '';
  };

  // Sign in here too once a link is opened in another tab of this browser, which signs in there
  $effect(() => {
    const stops = sentStates.map((state) =>
      listenForEmailLink(state, (refreshToken) => {
        signInManually(backendName, undefined, { refreshToken });
      }),
    );

    return () => {
      stops.forEach((stop) => stop());
    };
  });

  const newPasswordError = $derived(getNewPasswordError(newPassword));
  const newPasswordReady = $derived(!!newPassword && !newPasswordError);
  /**
   * Sign in to Sveltia CMS Additions with the username and password. The form can’t be submitted
   * until both are filled in, as the submit button is disabled until then.
   * @param {SubmitEvent} event `submit` event.
   */
  const signInWithPassword = async (event) => {
    event.preventDefault();

    // Read the fields, as values filled in by the browser may not have reached the form state yet
    const data = new FormData(/** @type {HTMLFormElement} */ (event.currentTarget));

    form.username = /** @type {string} */ (data.get('username'));
    form.password = /** @type {string} */ (data.get('password'));

    if (!trimmedUsername || !form.password) {
      return;
    }

    passwordSignInPending = true;

    try {
      await signInManually(backendName, undefined, {
        username: trimmedUsername,
        password: form.password,
      });
    } finally {
      passwordSignInPending = false;
    }

    // Forgotten once signed in, or asked to choose a new password, so they aren’t there for
    // whoever signs in next
    if (!auth.signInError.message) {
      Object.assign(form, { username: '', password: '', linkedUsername: '' });
    }
  };

  /**
   * Replace a temporary password with the new one, then finish signing in with the new session.
   * The form can’t be submitted until the new password is valid, as the submit button is disabled
   * until then.
   * @param {SubmitEvent} event `submit` event.
   */
  const changePassword = async (event) => {
    event.preventDefault();
    changingPassword = true;

    if (await signInWithNewPassword(backendName, newPassword)) {
      newPassword = '';
    }

    changingPassword = false;
  };
</script>

{#snippet providerButton()}
  {#if additionsAuth.signInMethods.includes(provider)}
    <Button
      variant="secondary"
      label={_('sign_in_with_x', { values: { service: getAdditionsProviderLabel() } })}
      onclick={async () => {
        await signInManually(backendName, undefined, { provider });
      }}
    />
  {/if}
{/snippet}

{#if additionsAuth.passwordChange}
  <form class="additions" onsubmit={changePassword}>
    <h2>{_('additions.new_password_title')}</h2>
    <p>{_('additions.new_password_description')}</p>
    <NewPasswordFields bind:newPassword passwordError={newPasswordError} />
    <Button
      type="submit"
      variant="primary"
      label={_('additions.change_password')}
      disabled={!newPasswordReady || changingPassword}
    />
    <!-- E.g. for an account that isn’t the user’s, signed in with a link someone else got -->
    <Button
      variant="tertiary"
      label={_('cancel')}
      disabled={changingPassword}
      onclick={() => {
        newPassword = '';
        cancelPasswordChange();
      }}
    />
  </form>
{:else if additionsAuth.connectionRepair}
  <ConnectionRepair {backendName} />
{:else if showLinkForm}
  <form
    class="additions"
    onsubmit={(event) => {
      event.preventDefault();

      // The submit button is disabled until the form is complete, and while a request is on its
      // way, which keeps pressing Enter from submitting the form meanwhile too
      if (sentLogin) {
        signInWithEmailCode();
      } else {
        sendEmailLink(trimmedLogin);
      }
    }}
  >
    <!-- Only the email address on a page that offers nothing else, under the CMS name -->
    {#if !emailOnlyPage}
      <h2>{_('additions.email_link.title')}</h2>
    {/if}
    {#if sentLogin}
      <p role="status">{_('additions.email_link.sent', { values: { login: sentLogin } })}</p>
      <TextInput
        bind:value={emailCode}
        name="code"
        ariaLabel={_('additions.email_link.code')}
        showLabelAbove
        inputmode="numeric"
        autocomplete="one-time-code"
        spellcheck="false"
      />
      <Button
        type="submit"
        variant="primary"
        label={_('additions.sign_in')}
        disabled={!emailCodeReady || redeeming}
      />
      <Button
        variant="secondary"
        label={_('additions.email_link.send_again')}
        disabled={sending || redeeming}
        onclick={() => sendEmailLink(sentLogin)}
      />
    {:else}
      <p>
        {_(
          emailOnlyPage
            ? 'additions.email_link.email_description'
            : 'additions.email_link.description',
        )}
      </p>
      <!-- The service takes a username too, but a page for email only asks for the address -->
      <TextInput
        bind:value={login}
        name="login"
        ariaLabel={_(emailOnlyPage ? 'additions.email_link.email' : 'additions.email_link.login')}
        showLabelAbove
        maxlength={MAX_LOGIN_LENGTH}
        inputmode={emailOnlyPage ? 'email' : undefined}
        autocomplete={emailOnlyPage ? 'email' : 'username'}
        autocapitalize="none"
        spellcheck="false"
      />
      <Button
        type="submit"
        variant="primary"
        label={_(emailOnlyPage ? 'additions.email_link.title' : 'additions.email_link.send')}
        disabled={!trimmedLogin || sending}
      />
    {/if}
    <Button
      variant="tertiary"
      label={_(emailOnlyPage ? 'additions.email_link.use_password' : 'additions.email_link.back')}
      onclick={closeEmailLinkForm}
    />
  </form>
  {#if emailOnlyPage}
    {@render providerButton()}
  {/if}
{:else}
  <form
    class="additions"
    onsubmit={signInWithPassword}
    onanimationstart={onAnimationStart}
    oninput={onInput}
  >
    <TextInput
      bind:value={form.username}
      name="username"
      ariaLabel={_('additions.username')}
      showLabelAbove
      autocomplete="username"
      autocapitalize="none"
      spellcheck="false"
    />
    <PasswordInput
      bind:value={form.password}
      name="password"
      ariaLabel={_('additions.password')}
      showLabelAbove
      autocomplete="current-password"
    />
    <!--
      Anyone can make such a link, e.g. for an account of their own, so the user is told to check
      it’s theirs before signing in
    -->
    {#if form.linkedUsername && trimmedUsername === form.linkedUsername}
      <p role="status" class="note">
        {_('additions.filled_from_link', { values: { username: form.linkedUsername } })}
      </p>
    {/if}
    <Button
      type="submit"
      variant={primary ? 'primary' : 'secondary'}
      label={_('additions.sign_in')}
      disabled={!canSignIn}
    />
    {#if additionsSetup.result}
      <div
        role={additionsSetup.result === 'ok' ? 'status' : 'alert'}
        class={[{ error: additionsSetup.result !== 'ok' }]}
      >
        {getSetupResultMessage(additionsSetup.result)}
      </div>
    {/if}
    <Button variant="tertiary" label={_('additions.setup.use_admin_secret')} onclick={openSetup} />
  </form>
  {@render providerButton()}
  {#if additionsAuth.signInMethods.includes(EMAIL_SIGN_IN_METHOD)}
    <Button
      variant="secondary"
      label={_('additions.email_link.open')}
      onclick={() => {
        resetError();
        login = form.username.trim();
        chosenForm = 'link';
      }}
    />
  {/if}
{/if}

<style>
  .additions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    width: 320px;

    h2 {
      margin: 0;
      font-size: var(--sui-font-size-xl);
    }

    p {
      margin: 0;
      text-align: center;
    }

    & > :global(.text-input),
    & > :global(.password-input),
    & > :global(.button) {
      width: 100%;
    }

    /* Tells the page a field was filled in, as Chrome hides the value until the user interacts */
    :global(input:-webkit-autofill) {
      animation: cms-autofill 1ms;
    }

    .note {
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }
  }

  @keyframes -global-cms-autofill {
    from {
      opacity: 1;
    }
  }
</style>
