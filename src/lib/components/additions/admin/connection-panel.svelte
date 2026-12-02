<!--
  @component
  The Administration section for the connection of Sveltia CMS Additions to a Gitea or Forgejo
  instance, or to a GitLab project: whether it works, the instance, the repository and the bot
  accounts or tokens it uses, and a form to replace it, e.g. after a bot account’s password was
  changed.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import GiteaConnectionFields from '$lib/components/additions/admin/gitea-connection-fields.svelte';
  import GitLabConnectionFields from '$lib/components/additions/admin/gitlab-connection-fields.svelte';
  import ErrorMessage from '$lib/components/additions/common/error-message.svelte';
  import MainArea from '$lib/components/admin/main-area.svelte';
  import { getErrorMessage } from '$lib/services/additions/api';
  import { getConnectionForm } from '$lib/services/additions/connection-form';
  import { formatTokenExpiry } from '$lib/services/additions/gitlab-connection-form';
  import { getConfiguredInstanceURL } from '$lib/services/additions/setup.svelte';
  import { loadConnectionStatus, replaceConnection } from '$lib/services/additions/site-settings';
  import { TaskRunner } from '$lib/services/additions/task.svelte';
  import { additionsUsers } from '$lib/services/additions/users.svelte';
  import { getAdditionsProvider, getAdditionsProviderLabel } from '$lib/services/app/additions';

  /**
   * @import { AdditionsConnectionStatus } from '$lib/services/additions/users.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();

  const runner = new TaskRunner();

  /** Message key of what replacing the connection did, shown next to the form. */
  const CONNECTION_REPLACED = 'additions.users.connection.replaced';

  /** Whether the service is connected to GitLab with tokens, rather than with bot accounts. */
  const isGitLab = getAdditionsProvider() === 'gitlab';
  /** The Git host’s connection form. */
  const form = getConnectionForm(getAdditionsProvider());

  /**
   * Values of the Replace Connection form, filled in once the status has loaded. They’re those of
   * the Git host’s form, whose functions check them, so they aren’t typed here.
   */
  /** @type {any} */
  let values = $state(form.create());

  const connection = $derived(additionsUsers.connection);
  const service = getAdditionsProviderLabel();
  const ready = $derived(form.isReady(values));
  /* v8 ignore start -- only read once the status has loaded */
  /**
   * Message key of the connection state. GitLab has tokens rather than bot accounts, which the
   * states about them say instead.
   */
  const statusKey = $derived(
    isGitLab &&
      (connection?.status === 'credentials_missing' ||
        connection?.status === 'credentials_rejected')
      ? `additions.users.connection.token_statuses.${connection.status}`
      : `additions.users.connection.statuses.${connection?.status}`,
  );
  /* v8 ignore stop */

  /**
   * Fill in the Replace Connection form with what the service is connected with, or with the
   * configuration when it isn’t connected yet. The passwords are never filled in, as the service
   * doesn’t give them back.
   * @param {AdditionsConnectionStatus} status Connection status.
   */
  const fillForm = ({ url = getConfiguredInstanceURL(), repository = '', bots }) => {
    values = form.create({ url, repository, bots });
  };

  /**
   * Replace the connection with the values of the form, then forget the passwords. The form can’t
   * be submitted until it’s filled in, as the submit button is disabled until then.
   * @param {SubmitEvent} event `submit` event.
   */
  const submit = async (event) => {
    event.preventDefault();
    await runner.run(
      async () => {
        await replaceConnection(form.toRequest(values));
        fillForm(/** @type {AdditionsConnectionStatus} */ (additionsUsers.connection));
      },
      { doneMessageKey: CONNECTION_REPLACED },
    );
  };

  onMount(() => {
    // The form is only filled in here and once replaced, so checking again doesn’t discard what has
    // been typed
    runner.run(async () => {
      await loadConnectionStatus();
      fillForm(/** @type {AdditionsConnectionStatus} */ (additionsUsers.connection));
    });
  });
</script>

<!-- A token on GitLab: whose it is, and when it expires -->
{#snippet tokenRow(
  /** @type {string} */ labelKey,
  /** @type {{ username: string, expires_at: string | null }} */ { username, expires_at: expiry },
)}
  <dt>{_(labelKey)}</dt>
  <dd>
    {expiry
      ? _('additions.users.connection.token_expires', {
          values: { username, date: formatTokenExpiry(expiry, appLocale.current) },
        })
      : _('additions.users.connection.token_no_expiry', { values: { username } })}
  </dd>
{/snippet}

<MainArea {title}>
  <div role="none" class="connection">
    <ErrorMessage message={runner.error} />
    {#if connection}
      <p class:warning={connection.status !== 'ok'}>{_(statusKey)}</p>
      <!-- Which bot account the instance doesn’t accept, and why -->
      {#if connection.status === 'credentials_rejected' && connection.reason}
        <p class="warning">{getErrorMessage(connection.reason)}</p>
      {/if}
      {#if connection.url}
        <dl>
          <dt>{_('additions.users.connection.instance')}</dt>
          <dd>{connection.url}</dd>
          {#if connection.repository}
            <dt>
              {_(`additions.users.connection.${isGitLab ? 'project' : 'repository'}`)}
            </dt>
            <dd>{connection.repository}</dd>
          {/if}
          {#if connection.bots}
            <dt>{_('additions.users.connection.bots')}</dt>
            <dd>
              {_('additions.users.connection.bots_value', {
                values: { editor: connection.bots.editor, viewer: connection.bots.viewer },
              })}
            </dd>
          {/if}
          {#if connection.tokens}
            {@render tokenRow('additions.setup.editor_token', connection.tokens.editor)}
            {@render tokenRow('additions.setup.viewer_token', connection.tokens.viewer)}
          {/if}
          <dt>{_('additions.users.connection.oauth')}</dt>
          <dd>
            {_(`additions.users.connection.oauth_${connection.oauth ? 'on' : 'off'}`)}
          </dd>
        </dl>
      {/if}
      <!-- GitLab only lets Maintainers push to the default branch, unless it’s allowed -->
      {#if connection.default_branch_writable === false}
        <p class="warning">
          {_('additions.users.connection.branch_not_writable', {
            values: { branch: connection.default_branch },
          })}
        </p>
      {/if}
      {#if connection.repository_tokens !== undefined}
        <p>
          {connection.repository_tokens
            ? _('additions.users.connection.repository_tokens')
            : _('additions.users.connection.all_repositories', { values: { service } })}
        </p>
      {/if}
      <Button
        variant="tertiary"
        label={_('additions.users.connection.check_again')}
        disabled={runner.busy}
        onclick={() => runner.run(loadConnectionStatus)}
      />
      <!-- A service that isn’t connected yet is set up from the sign-in page with the admin
      secret -->
      {#if connection.status !== 'not_connected'}
        <form
          onsubmit={submit}
          oninput={runner.clearDone}
          aria-labelledby="connection-replace-heading"
        >
          <h3 id="connection-replace-heading">{_('additions.users.connection.replace_title')}</h3>
          {#if isGitLab}
            <p>{_('additions.users.connection.replace_tokens_description')}</p>
            <GitLabConnectionFields bind:values replacing disabled={runner.busy} />
          {:else}
            <p>{_('additions.users.connection.replace_description')}</p>
            <GiteaConnectionFields bind:values replacing disabled={runner.busy} />
          {/if}
          <Button
            type="submit"
            variant="primary"
            label={_('additions.users.connection.replace')}
            disabled={!ready || runner.busy}
          />
          {#if runner.doneMessageKey === CONNECTION_REPLACED}
            <div role="status">{_(runner.doneMessageKey)}</div>
          {/if}
        </form>
      {/if}
    {:else if runner.busy}
      <!-- The service signs in to the instance with the bot accounts, which takes a few seconds -->
      <p role="status" class="loading">{_('loading')}</p>
    {/if}
  </div>
</MainArea>

<style>
  .connection,
  form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 960px;
  }

  .connection > :global(.button) {
    align-self: flex-start;
  }

  form {
    max-width: 480px;

    & > :global(.button) {
      align-self: flex-start;
    }

    & > :global(.text-input),
    & > :global(.password-input) {
      width: 100%;
    }
  }

  h3,
  p,
  dl {
    margin: 0;
  }

  .loading {
    color: var(--sui-secondary-foreground-color);
  }

  h3 {
    margin-top: 12px;
    font-size: var(--sui-font-size-large);
  }

  dl {
    display: grid;
    grid-template-columns: max-content auto;
    gap: 8px 16px;
  }

  dt {
    color: var(--sui-secondary-foreground-color);
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .warning {
    color: var(--sui-warning-foreground-color);
  }
</style>
