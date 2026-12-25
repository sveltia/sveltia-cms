<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Progressbar } from '@sveltia/ui';

  import ConnectionError from '$lib/components/entrance/connection-error.svelte';
  import SignIn from '$lib/components/entrance/sign-in.svelte';
  import { appLogoURL, appTitle, DEFAULT_APP_TITLE } from '$lib/services/app/branding';
  import { missingBrowserFeatures } from '$lib/services/app/browser-support';
  import { announcedPageStatus } from '$lib/services/app/navigation';
  import { switchToConfiguredBranch } from '$lib/services/backends/branch-list';
  import { isBranchOverridden } from '$lib/services/backends/branch-selection';
  import { inAuthPopup } from '$lib/services/backends/git/shared/auth';
  import {
    cmsConfig,
    cmsConfigErrors,
    cmsConfigLoaded,
    cmsConfigUnreachable,
  } from '$lib/services/config';
  import { retryCmsConfig } from '$lib/services/config/init';
  import { dataLoaded, dataLoadedProgress } from '$lib/services/contents';
  import { user } from '$lib/services/user/account.svelte';
  import { auth, resetError, signInAutomatically } from '$lib/services/user/auth.svelte';
  import { prefs, prefsError } from '$lib/services/user/prefs.svelte';
  import { sanitizeInlineMarkdown } from '$lib/services/utils/string';

  const unsupportedBrowser = $derived(!!missingBrowserFeatures.current.length);
  const dataFetchError = $derived(
    !!auth.signInError.message && auth.signInError.context === 'dataFetch',
  );

  const connectionError = $derived(
    !!auth.signInError.message && auth.signInError.context === 'connection',
  );
  const signInNeeded = $derived(
    connectionError ||
      dataFetchError ||
      (!inAuthPopup.current && (!user.account || auth.unauthenticated)),
  );
  /**
   * Whether the sign-in form is shown along with a connection error. It’s hidden at first, as the
   * user may well be signed in already, but the server may only refuse the cached session in a way
   * the browser can’t tell from a lost connection, and the local backend needs no connection.
   */
  let showSignInOptions = $state(false);

  /**
   * Sign in automatically again after a connection error.
   */
  const retrySignIn = () => {
    if (showSignInOptions) {
      signInAutomatically();
    } else {
      // Without the error, the sign-in form is mounted, which signs in automatically
      resetError();
    }
  };

  $effect(() => {
    if (cmsConfigLoaded.current) {
      announcedPageStatus.current = _('welcome_message', { values: { name: appTitle.current } });
    }
  });
</script>

{#snippet parseMarkdown(/** @type {string} */ str)}
  {@html sanitizeInlineMarkdown(str, { allowedTags: ['a', 'code'] })}
{/snippet}

<div role="none" class="container app-frame">
  <div role="none" class="inner">
    <!-- The configuration isn’t loaded in an unsupported browser, and can’t be while offline, so
    the default branding is shown then -->
    {#if cmsConfigLoaded.current || unsupportedBrowser || cmsConfigUnreachable.current}
      <img src={appLogoURL.current} alt="" class="logo" />
      <h1>{appTitle.current}</h1>
    {/if}
    {#if unsupportedBrowser}
      <div role="alert" class="message">{_('unsupported_browser_error')}</div>
    {:else if cmsConfigErrors.current.length}
      <div role="alert" class="message">
        <div role="none">
          {_('config.errors', { values: { count: cmsConfigErrors.current.length } })}
        </div>
        <ul class="error">
          {#each cmsConfigErrors.current as error (error)}
            <li>
              {@render parseMarkdown(error)}
            </li>
          {/each}
        </ul>
      </div>
    {:else if prefsError.current}
      <div role="alert" class="message">
        {_(`prefs.error.${prefsError.current.type}`)}
      </div>
    {:else if cmsConfigUnreachable.current}
      <ConnectionError message={_('connection_error.offline')} onRetry={retryCmsConfig} />
    {:else if !cmsConfig.current || !Object.keys(prefs).length}
      <div role="alert" class="message">{_('loading_cms_config')}</div>
    {:else if signInNeeded}
      <!--
        One branch for all the cases, including the errors above the form, so that the sign-in form
        isn’t mounted again — which would start an automatic sign-in — when a manual sign-in clears
        the error
      -->
      {#if connectionError}
        <!-- Someone signing in another way mustn’t be signed in with the cached account -->
        <ConnectionError
          message={auth.signInError.message}
          autoRetry={!showSignInOptions}
          onRetry={retrySignIn}
        >
          {#if !showSignInOptions}
            <Button
              variant="secondary"
              label={_('other_sign_in_options')}
              onclick={() => {
                showSignInOptions = true;
              }}
            />
          {/if}
        </ConnectionError>
      {:else if dataFetchError}
        <div role="alert">
          <div role="none" class="message">{_('loading_site_data_error')}</div>
          <div role="none" class="error">
            {@render parseMarkdown(auth.signInError.message)}
          </div>
        </div>
        {#if isBranchOverridden()}
          <!-- The branch from the URL may not exist, and there is no toolbar to leave it with -->
          <Button
            variant="secondary"
            label={_('back_to_default_branch')}
            onclick={switchToConfiguredBranch}
          />
        {/if}
      {/if}
      {#if !connectionError || showSignInOptions}
        <SignIn />
      {/if}
    {:else if inAuthPopup.current}
      <div role="alert" class="message">{_('authorizing')}</div>
    {:else if !dataLoaded.current}
      <div role="alert" class="message">{_('loading_site_data')}</div>
      {#if dataLoadedProgress.current !== undefined}
        <Progressbar now={dataLoadedProgress.current} />
      {/if}
    {/if}
  </div>
</div>

{#if cmsConfigLoaded.current && appTitle.current !== DEFAULT_APP_TITLE}
  <div role="none" class="powered-by app-frame">
    {_('powered_by', { values: { name: DEFAULT_APP_TITLE } })}
  </div>
{/if}

<style>
  .container {
    position: absolute;
    inset: 0;
    z-index: 101;
    flex: auto;
    display: flex;
    gap: 16px;
    padding: 32px;
    overflow-y: auto;

    .inner {
      /* Centered with margins rather than `align-items`, so a tall form, e.g. the setup wizard,
         scrolls from its top instead of overflowing above the window */
      margin: auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 32px;
      min-width: 240px;
      max-width: 800px;
      min-height: 240px;
    }

    .logo {
      width: auto;
      /* Keep a wide logo within the padding of the container, without distorting it */
      max-width: 100%;
      height: 160px;
      object-fit: contain;

      @media (width < 768px) {
        height: 120px;
      }
    }

    h1 {
      font-size: 48px;
    }

    .logo ~ h1 {
      font-size: var(--sui-font-size-3xl);
    }

    .error {
      border-radius: var(--sui-control-md-border-radius);
      padding: 12px;
      background-color: var(--sui-color-background-tertiary);
      font-size: var(--sui-font-size-md);
      text-align: center;
      -webkit-user-select: text;
      user-select: text;
      cursor: text;
    }

    :global {
      /* `<SignIn>` also has `.message` */
      .message {
        margin: 0 0 16px;
        font-size: var(--sui-font-size-lg);
        font-weight: var(--sui-font-weight-normal);
        text-align: center;

        ul {
          margin: 12px 0 0;
          padding: 0;
          max-height: 160px;
          overflow-y: auto;
          list-style: none;
        }

        li {
          margin: 12px;
          padding: 0;
        }
      }
    }
  }

  .powered-by {
    position: absolute;
    inset: auto 24px 24px;
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
    text-align: center;
  }
</style>
