<!--
  @component
  The fields connecting Sveltia CMS Additions to a Gitea or Forgejo instance: the instance, the
  repository, the two bot accounts and an optional OAuth application. Shown in the setup wizard and,
  to replace the connection, in the Administration section.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { PasswordInput, TextInput } from '@sveltia/ui';

  import InstanceFields from '$lib/components/additions/admin/instance-fields.svelte';
  import OAuthApplicationFields from '$lib/components/additions/admin/oauth-application-fields.svelte';
  import { getOAuthRedirectURL } from '$lib/services/additions/setup.svelte';
  import { getAdditionsProviderLabel } from '$lib/services/app/additions';

  /**
   * @import { GiteaFormValues } from '$lib/services/additions/gitea-connection-form';
   */

  /**
   * @typedef {object} Props
   * @property {GiteaFormValues} values Values of the fields, from
   * `createGiteaFormValues()`.
   * @property {boolean} [replacing] Whether an existing connection is being replaced, which offers
   * to remove its OAuth application.
   * @property {boolean} [disabled] Whether the fields are disabled, e.g. while a request is in
   * progress.
   */

  /** @type {Props} */
  let { values = $bindable(), replacing = false, disabled = false } = $props();

  const id = $props.id();
  const service = getAdditionsProviderLabel();

  /**
   * Update a field. The values are replaced rather than changed in place, so the parent that binds
   * them gets the new ones, and the state the parent owns isn’t changed from here.
   * @param {keyof GiteaFormValues} key Field.
   * @param {string | boolean} value Value.
   */
  const update = (key, value) => {
    values = { ...values, [key]: value };
  };
</script>

<!-- The bot accounts aren’t the admin’s, so the browser shouldn’t fill in or save the admin’s own
credentials there -->
{#snippet botFields(/** @type {'editor' | 'viewer'} */ role)}
  <div role="group" class="group" aria-labelledby="{id}-{role}">
    <h4 id="{id}-{role}">{_(`additions.setup.${role}_bot`)}</h4>
    <TextInput
      bind:value={() => values[`${role}Login`], (value) => update(`${role}Login`, value)}
      ariaLabel={_('additions.setup.bot_username')}
      showLabelAbove
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      {disabled}
    />
    <PasswordInput
      bind:value={() => values[`${role}Password`], (value) => update(`${role}Password`, value)}
      ariaLabel={_('additions.setup.bot_password')}
      showLabelAbove
      autocomplete="off"
      {disabled}
    />
  </div>
{/snippet}

<InstanceFields
  bind:url={() => values.url, (value) => update('url', value)}
  bind:path={() => values.repo, (value) => update('repo', value)}
  pathLabel={_('additions.setup.repository')}
  {disabled}
/>
{@render botFields('editor')}
{@render botFields('viewer')}
<OAuthApplicationFields
  bind:values
  description={_('additions.setup.oauth_description', {
    values: { service, url: getOAuthRedirectURL() },
  })}
  {replacing}
  {disabled}
/>

<style>
  .group {
    display: flex;
    flex-direction: column;
    gap: 12px;

    & > :global(.text-input),
    & > :global(.password-input) {
      width: 100%;
    }
  }

  h4 {
    margin: 0;
    font-size: var(--sui-font-size-default);
  }
</style>
