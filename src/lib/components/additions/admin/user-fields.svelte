<!--
  @component
  The fields of the Add User and Edit User dialogs, in the order of the Users table’s columns. The
  username can’t be changed once the user has been created, so it’s read-only when editing.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Checkbox, Option, Select, TextInput } from '@sveltia/ui';

  import { ROLES } from '$lib/services/additions/user-form';
  import { getAdditionsProviderLabel } from '$lib/services/app/additions';

  /**
   * @typedef {object} Props
   * @property {string} username Username, bound to its field.
   * @property {string} name Name, bound to its field.
   * @property {string} email Email, bound to its field.
   * @property {string} role Role, bound to its field.
   * @property {string} account Username on the Git host, e.g. GitHub, bound to its field.
   * @property {boolean} [emailOnly] Whether a new user signs in with a link sent by email instead
   * of a temporary password, bound to its checkbox.
   * @property {boolean} [editing] Whether an existing user is being edited.
   * @property {boolean} [showAccount] Whether to show the field of the username on the Git host.
   * @property {boolean} [showEmailOnly] Whether to offer signing a new user in with a link sent by
   * email, which needs that to be on.
   * @property {string} [accountLockedNote] Note explaining why the username on the Git host can’t
   * be removed, shown while it’s empty.
   */

  /** @type {Props} */
  let {
    username = $bindable(),
    name = $bindable(),
    email = $bindable(),
    role = $bindable(),
    account = $bindable(),
    emailOnly = $bindable(false),
    editing = false,
    showAccount = false,
    showEmailOnly = false,
    accountLockedNote = undefined,
  } = $props();

  const id = $props.id();
  /** Name of the Git host, e.g. `GitHub`. */
  const service = getAdditionsProviderLabel();
  /** Whether the username on the Git host has been emptied although it can’t be removed. */
  const accountMissing = $derived(!!accountLockedNote && !account.trim());
</script>

<TextInput
  bind:value={username}
  ariaLabel={_('additions.username')}
  showLabelAbove
  readonly={editing}
  autocapitalize="none"
  spellcheck="false"
  aria-describedby={editing ? `${id}-username` : undefined}
/>
{#if editing}
  <p id="{id}-username" class="note">{_('additions.users.username_description')}</p>
{/if}
<TextInput bind:value={name} ariaLabel={_('additions.users.name')} showLabelAbove />
<TextInput
  bind:value={email}
  ariaLabel={_('additions.users.email_optional')}
  showLabelAbove
  inputmode="email"
  aria-describedby="{id}-email"
/>
<p id="{id}-email" class="note">
  {_('additions.users.commit_email_description', { values: { service } })}
</p>
{#if showEmailOnly && !editing}
  <Checkbox
    bind:checked={emailOnly}
    label={_('additions.users.email_only')}
    aria-describedby="{id}-email-only"
  />
  <p id="{id}-email-only" class="note">{_('additions.users.email_only_description')}</p>
{/if}
<Select
  ariaLabel={_('additions.users.role')}
  showLabelAbove
  value={role}
  onChange={(event) => {
    role = event.detail.value;
  }}
>
  {#each ROLES as option (option)}
    <Option
      value={option}
      label={_(`additions.users.roles.${option}`)}
      selected={option === role}
    />
  {/each}
</Select>
{#if showAccount}
  <TextInput
    bind:value={account}
    ariaLabel={_('additions.users.account_username_optional', { values: { service } })}
    showLabelAbove
    autocapitalize="none"
    spellcheck="false"
    invalid={accountMissing}
    aria-describedby="{id}-account"
  />
  <p id="{id}-account" class="note">
    {accountMissing
      ? accountLockedNote
      : _('additions.users.account_username_description', { values: { service } })}
  </p>
{/if}

<style>
  /* Close to the field it explains, rather than a full gap away, and lined up with its edge */
  .note {
    margin: -8px var(--sui-focus-ring-width) 0;
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
  }
</style>
