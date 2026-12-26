<!--
  @component
  The step of the setup wizard that connects Sveltia CMS Additions to Gitea or Forgejo, with two
  bot accounts, or to GitLab, with two tokens. Once connected, it says what it’s connected to.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import ConnectionFields from '$lib/components/additions/admin/connection-fields.svelte';
  import { ConnectionFormState } from '$lib/services/additions/connection-form-state.svelte';
  import { connectGitHost, getConfiguredInstanceURL } from '$lib/services/additions/setup.svelte';
  import { getAdditionsProvider, getAdditionsProviderLabel } from '$lib/services/app/additions';
  import { cmsConfig } from '$lib/services/config';

  /**
   * @import { GiteaSetupStatus, GitLabSetupStatus } from '$lib/services/additions/setup.svelte';
   * @import { TaskRunner } from '$lib/services/additions/task.svelte';
   * @import { CmsConfig, GiteaBackend } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {TaskRunner} runner Runner of the wizard’s requests, which shows the error they end
   * with.
   * @property {GiteaSetupStatus | GitLabSetupStatus | null | undefined} connection What the service
   * is connected to, if anything.
   */

  /** @type {Props} */
  let { runner, connection } = $props();

  const isGitLab = getAdditionsProvider() === 'gitlab';
  const service = getAdditionsProviderLabel();
  // Every backend the step is shown for has a repository
  const { repo } = /** @type {GiteaBackend & { repo: string }} */ (
    /** @type {CmsConfig} */ (cmsConfig.current).backend
  );
  const url = getConfiguredInstanceURL();

  /** The Git host’s connection form, filled in from the configuration. */
  const form = new ConnectionFormState({ url, repository: repo });

  /**
   * Connect the service to the Git host, then forget the passwords, tokens and secret. The form
   * can’t be submitted until it’s filled in, as the submit button is disabled until then.
   * @param {SubmitEvent} event `submit` event.
   */
  const submit = async (event) => {
    event.preventDefault();
    await runner.run(async () => {
      await connectGitHost(form.toRequest());
      form.clearSecrets();
    });
  };
</script>

{#if connection}
  <div role="group" aria-labelledby="additions-setup-git-host">
    <h3 id="additions-setup-git-host">{service}</h3>
    <p>
      {#if 'tokens' in connection}
        {_('additions.setup.gitlab_connected', {
          values: { repo: connection.repository, url: connection.url },
        })}
      {:else}
        {_('additions.setup.gitea_connected', {
          values: {
            repo: connection.repository,
            url: connection.url,
            editor: connection.bots.editor,
            viewer: connection.bots.viewer,
          },
        })}
      {/if}
    </p>
  </div>
{:else}
  <form onsubmit={submit} aria-labelledby="additions-setup-git-host">
    <h3 id="additions-setup-git-host">{service}</h3>
    <p>
      {isGitLab
        ? _('additions.setup.gitlab_description', { values: { repo } })
        : _('additions.setup.gitea_description', { values: { repo, service } })}
    </p>
    <ConnectionFields bind:values={form.values} disabled={runner.busy} />
    <Button
      type="submit"
      variant="primary"
      label={_('additions.setup.connect_service', { values: { service } })}
      disabled={!form.ready || runner.busy}
    />
  </form>
{/if}
