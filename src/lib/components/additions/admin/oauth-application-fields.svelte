<!--
  @component
  The fields of the optional OAuth application people sign in with on the Git host, which the forms
  connecting Sveltia CMS Additions to Gitea, Forgejo or GitLab share. Replacing a connection also
  offers to remove the current application.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Checkbox, PasswordInput, TextInput } from '@sveltia/ui';

  /**
   * @import { OAuthFormValues } from '$lib/services/additions/oauth-form';
   */

  /**
   * @typedef {object} Props
   * @property {OAuthFormValues & Record<string, any>} values Values of the whole form, of which
   * these fields change the OAuth application.
   * @property {string} description What the application needs, including its redirect URI.
   * @property {boolean} [replacing] Whether an existing connection is being replaced, which offers
   * to remove its OAuth application.
   * @property {boolean} [disabled] Whether the fields are disabled, e.g. while a request is in
   * progress.
   */

  /** @type {Props} */
  let { values = $bindable(), description, replacing = false, disabled = false } = $props();

  const id = $props.id();

  /**
   * Update a field. The values are replaced rather than changed in place, so the parent that binds
   * them gets the new ones, and the state the parent owns isn’t changed from here.
   * @param {keyof OAuthFormValues} key Field.
   * @param {string | boolean} value Value.
   */
  const update = (key, value) => {
    values = { ...values, [key]: value };
  };
</script>

<div role="group" class="group" aria-labelledby="{id}-oauth" aria-describedby="{id}-oauth-desc">
  <h4 id="{id}-oauth">{_('additions.setup.oauth_title')}</h4>
  <p id="{id}-oauth-desc">{description}</p>
  <TextInput
    bind:value={() => values.clientId, (value) => update('clientId', value)}
    ariaLabel={_('additions.setup.oauth_client_id')}
    showLabelAbove
    autocomplete="off"
    autocapitalize="none"
    spellcheck="false"
    disabled={disabled || values.removeOAuth}
  />
  <PasswordInput
    bind:value={() => values.clientSecret, (value) => update('clientSecret', value)}
    ariaLabel={_('additions.setup.oauth_client_secret')}
    showLabelAbove
    autocomplete="off"
    disabled={disabled || values.removeOAuth}
  />
  {#if replacing}
    <Checkbox
      bind:checked={() => values.removeOAuth, (value) => update('removeOAuth', value)}
      label={_('additions.users.connection.remove_oauth')}
      {disabled}
    />
  {/if}
</div>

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

  h4,
  p {
    margin: 0;
  }

  h4 {
    font-size: var(--sui-font-size-default);
  }

  p {
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
    overflow-wrap: anywhere;
  }
</style>
