<!--
  @component
  The fields locating the site’s repository on a Git host Sveltia CMS Additions connects to with
  credentials an admin enters, i.e. GitLab, Gitea or Forgejo: the instance URL, and the repository
  or project.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { TextInput } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {string} url URL of the instance.
   * @property {string} path Repository or project path, e.g. `owner/name`.
   * @property {string} pathLabel Label of the path, e.g. “Project” on GitLab.
   * @property {boolean} [disabled] Whether the fields are disabled, e.g. while a request is in
   * progress.
   */

  /** @type {Props} */
  let { url = $bindable(), path = $bindable(), pathLabel, disabled = false } = $props();
</script>

<TextInput
  bind:value={url}
  ariaLabel={_('additions.setup.instance_url')}
  showLabelAbove
  inputmode="url"
  autocomplete="off"
  autocapitalize="none"
  spellcheck="false"
  {disabled}
/>
<TextInput
  bind:value={path}
  ariaLabel={pathLabel}
  showLabelAbove
  autocomplete="off"
  autocapitalize="none"
  spellcheck="false"
  {disabled}
/>
