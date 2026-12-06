<!--
  @component
  The fields connecting Sveltia CMS Additions to the site’s Git host: GitLab’s, with two tokens, or
  Gitea’s and Forgejo’s, with two bot accounts. Shown in the setup wizard and, to replace the
  connection, in the Administration section.
-->
<script>
  import GiteaConnectionFields from '$lib/components/additions/admin/gitea-connection-fields.svelte';
  import GitLabConnectionFields from '$lib/components/additions/admin/gitlab-connection-fields.svelte';
  import { getAdditionsProvider } from '$lib/services/app/additions';

  /**
   * @typedef {object} Props
   * @property {any} values Values of the fields, from the Git host’s connection form. They’re those
   * of its form, whose functions check them, so they aren’t typed here.
   * @property {boolean} [replacing] Whether an existing connection is being replaced, which offers
   * to remove its OAuth application.
   * @property {boolean} [disabled] Whether the fields are disabled, e.g. while a request is in
   * progress.
   */

  /** @type {Props} */
  let { values = $bindable(), replacing = false, disabled = false } = $props();
</script>

{#if getAdditionsProvider() === 'gitlab'}
  <GitLabConnectionFields bind:values {replacing} {disabled} />
{:else}
  <GiteaConnectionFields bind:values {replacing} {disabled} />
{/if}
