<!--
  @component
  The fields connecting Sveltia CMS Additions to a GitLab project: the instance, the project, the
  editor and viewer tokens and an optional OAuth application. Shown in the setup wizard and, to
  replace the connection, in the Administration section.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { PasswordInput } from '@sveltia/ui';

  import InstanceFields from '$lib/components/additions/admin/instance-fields.svelte';
  import OAuthApplicationFields from '$lib/components/additions/admin/oauth-application-fields.svelte';
  import { getOAuthRedirectURL } from '$lib/services/additions/setup.svelte';

  /**
   * @import { GitLabFormValues } from '$lib/services/additions/gitlab-connection-form';
   */

  /**
   * @typedef {object} Props
   * @property {GitLabFormValues} values Values of the fields, from `createGitLabFormValues()`.
   * @property {boolean} [replacing] Whether an existing connection is being replaced, which offers
   * to remove its OAuth application.
   * @property {boolean} [disabled] Whether the fields are disabled, e.g. while a request is in
   * progress.
   */

  /** @type {Props} */
  let { values = $bindable(), replacing = false, disabled = false } = $props();

  /**
   * Update a field. The values are replaced rather than changed in place, so the parent that binds
   * them gets the new ones, and the state the parent owns isn’t changed from here.
   * @param {keyof GitLabFormValues} key Field.
   * @param {string} value Value.
   */
  const update = (key, value) => {
    values = { ...values, [key]: value };
  };
</script>

<InstanceFields
  bind:url={() => values.url, (value) => update('url', value)}
  bind:path={() => values.project, (value) => update('project', value)}
  pathLabel={_('additions.setup.project')}
  {disabled}
/>
<!-- The tokens aren’t the admin’s password, so the browser shouldn’t fill in or save it there -->
<PasswordInput
  bind:value={() => values.editorToken, (value) => update('editorToken', value)}
  ariaLabel={_('additions.setup.editor_token')}
  showLabelAbove
  autocomplete="off"
  {disabled}
/>
<PasswordInput
  bind:value={() => values.viewerToken, (value) => update('viewerToken', value)}
  ariaLabel={_('additions.setup.viewer_token')}
  showLabelAbove
  autocomplete="off"
  {disabled}
/>
<OAuthApplicationFields
  bind:values
  description={_('additions.setup.gitlab_oauth_description', {
    values: { url: getOAuthRedirectURL() },
  })}
  {replacing}
  {disabled}
/>
