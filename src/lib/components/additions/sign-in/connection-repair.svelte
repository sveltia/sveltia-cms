<!--
  @component
  Shown on the sign-in page to an admin of Sveltia CMS Additions while GitLab rejects the stored
  token, so the CMS can’t be used: a form to enter new tokens, after which the sign-in goes on.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import ConnectionFields from '$lib/components/additions/admin/connection-fields.svelte';
  import ErrorMessage from '$lib/components/additions/common/error-message.svelte';
  import { additionsAuth } from '$lib/services/additions/auth.svelte';
  import { ConnectionFormState } from '$lib/services/additions/connection-form-state.svelte';
  import {
    loadRepairConnection,
    repairConnection,
  } from '$lib/services/additions/connection-repair';
  import { getConfiguredInstanceURL } from '$lib/services/additions/setup.svelte';
  import { TaskRunner } from '$lib/services/additions/task.svelte';
  import { cmsConfig } from '$lib/services/config';
  import { logError, signInManually, signOut } from '$lib/services/user/auth.svelte';

  /**
   * @import { CmsConfig, GitLabBackend } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {string} backendName Name of the configured backend.
   */

  /** @type {Props} */
  let { backendName } = $props();

  const runner = new TaskRunner();
  const { repo } = /** @type {GitLabBackend & { repo: string }} */ (
    /** @type {CmsConfig} */ (cmsConfig.current).backend
  );

  /** The Git host’s connection form, filled in from the configuration until the service answers. */
  const form = new ConnectionFormState({ url: getConfiguredInstanceURL(), repository: repo });

  /**
   * Run a request. If it ends the repair, e.g. as the session has expired, the reason is shown on
   * the sign-in page, which takes this component’s place.
   * @param {() => Promise<void>} task Request.
   * @returns {Promise<void>}
   */
  const run = (task) =>
    runner.run(async () => {
      try {
        await task();
      } catch (/** @type {any} */ ex) {
        if (!additionsAuth.connectionRepair) {
          logError(ex);
        }

        throw ex;
      }
    });

  /**
   * Try signing in with the session again, which works once GitLab accepts the stored token.
   * @returns {Promise<void>}
   */
  const signInAgain = async () => {
    // The button is only there while the repair is pending
    const { sessionToken } = /** @type {{ sessionToken: string }} */ (
      additionsAuth.connectionRepair
    );

    await signInManually(backendName, undefined, { refreshToken: sessionToken });
  };

  /**
   * Save the new tokens, then sign in. The form can’t be submitted until it’s filled in, as the
   * submit button is disabled until then.
   * @param {SubmitEvent} event `submit` event.
   */
  const submit = async (event) => {
    event.preventDefault();
    await run(async () => {
      await repairConnection(form.toRequest());
      form.clearSecrets();
      await signInAgain();
    });
  };

  onMount(() => {
    run(async () => {
      const { url = getConfiguredInstanceURL(), repository = repo } = await loadRepairConnection();

      form.fill({ url, repository });
    });
  });
</script>

<form onsubmit={submit} aria-labelledby="additions-connection-repair">
  <h2 id="additions-connection-repair">{_('additions.repair.title')}</h2>
  <p>{_('additions.repair.description')}</p>
  <ErrorMessage message={runner.error} />
  <ConnectionFields bind:values={form.values} replacing disabled={runner.busy} />
  <Button
    type="submit"
    variant="primary"
    label={_('additions.users.connection.replace')}
    disabled={!form.ready || runner.busy}
  />
  <Button
    variant="secondary"
    label={_('additions.repair.try_again')}
    disabled={runner.busy}
    onclick={signInAgain}
  />
  <Button variant="tertiary" label={_('sign_out')} disabled={runner.busy} onclick={signOut} />
</form>

<style>
  form {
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
  }
</style>
