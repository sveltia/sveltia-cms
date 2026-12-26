<!--
  @component
  Sign-in settings of Sveltia CMS Additions: signing in with the Git host, e.g. GitHub, signing in
  with a link sent by email and its sender, and the sign-up rules that let members of an
  organization there in without an account.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Option, PasswordInput, Select, Switch, TextInput } from '@sveltia/ui';

  import DoneStatus from '$lib/components/additions/admin/done-status.svelte';
  import {
    countLockedOutUsers,
    getEmailProviderLabel,
    getEmailSettingsState,
    getSignInSettingsChanges,
    isSenderChanged,
  } from '$lib/services/additions/email-form';
  import { EMAIL_SIGN_IN_METHOD } from '$lib/services/additions/email-link';
  import {
    saveSignInSettings,
    saveSignUpPaused,
    sendTestEmail,
  } from '$lib/services/additions/site-settings';
  import { SIGN_UP_ROLES } from '$lib/services/additions/user-form';
  import { additionsUsers } from '$lib/services/additions/users.svelte';
  import {
    getAdditionsProvider,
    getAdditionsProviderLabel,
    getAdditionsRuleType,
    getCmsPageURL,
  } from '$lib/services/app/additions';

  /**
   * @import { TaskRunner } from '$lib/services/additions/task.svelte';
   * @import { SignUpRule } from '$lib/services/additions/users.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {TaskRunner} runner Runner of the section’s requests, which shows the error they end
   * with.
   */

  /** @type {Props} */
  let { runner } = $props();

  /** Git host people can sign in with, e.g. `github`, and its name. */
  const provider = getAdditionsProvider();
  const service = getAdditionsProviderLabel();
  /** Type of the sign-up rules for the Git host; the service ignores those of another one. */
  const ruleType = getAdditionsRuleType();
  /** Whether the Git host calls its organizations groups, as GitLab does. */
  const isGroup = ruleType.endsWith('_group');

  /**
   * Get a copy of the sign-up rules for the Git host to edit. The service only takes those, and
   * leaves out any others.
   * @returns {SignUpRule[]} Rules.
   */
  const getRules = () =>
    structuredClone($state.snapshot(additionsUsers.signUpRules)).filter(
      ({ type }) => type === ruleType,
    );

  // Edited here, then saved together
  let enabled = $state(!!additionsUsers.signInMethods[provider]);
  let rules = $state(getRules());
  let signUpsAllowed = $state(!additionsUsers.signUpPaused);
  let emailEnabled = $state(!!additionsUsers.signInMethods[EMAIL_SIGN_IN_METHOD]);
  let senderAddress = $state(additionsUsers.email?.sender?.address ?? '');
  let senderName = $state(additionsUsers.email?.sender?.name ?? '');
  /** Whether the sign-in page only asks for the email address to send a link to. */
  let emailOnlyPage = $state(additionsUsers.signInPage === 'email');
  /** What sends email: `platform`, or an email provider, e.g. `resend`. */
  let emailProvider = $state(additionsUsers.email?.provider ?? 'platform');
  /** New API key of the email provider, which is never given back once saved. */
  let emailApiKey = $state('');
  /** Address the last test email was sent to. */
  let testEmailSentTo = $state('');

  /** What can send email, or `undefined` for an older release of the service, which can’t tell. */
  const emailProviders = $derived(additionsUsers.email?.providers);
  const emailState = $derived(
    getEmailSettingsState({
      status: additionsUsers.email,
      provider: emailProvider,
      apiKey: emailApiKey,
    }),
  );

  /**
   * Whether the sender, or what sends email, has been edited since it was saved, which a test email
   * would leave out until it is.
   */
  const emailSettingsChanged = $derived(
    isSenderChanged({ senderAddress, senderName }, additionsUsers.email) ||
      emailState.providerChanged ||
      !!emailApiKey.trim(),
  );
  /** Number of active users who could no longer sign in once a sign-in method is turned off. */
  const lockedOutCounts = $derived(
    countLockedOutUsers({ enabled, emailEnabled, senderAddress }, additionsUsers, {
      provider,
      sendable: emailState.sendable,
    }),
  );
  const orgLabel = $derived(
    _(isGroup ? 'additions.users.sign_in.provider_group' : 'additions.users.sign_in.provider_org', {
      values: { service },
    }),
  );
  /**
   * Groups of the saved sign-up rules whose members the service can see only some of, or none of,
   * keyed by the lowercased group, as the Git hosts don’t tell names apart by case.
   */
  const limitedGroups = $derived(
    new Map(
      Object.entries(additionsUsers.limitedRuleGroups).map(([group, seen]) => [
        group.toLowerCase(),
        seen,
      ]),
    ),
  );
  // A rule needs an organization, or the service refuses the rules
  const hasEmptyRule = $derived(rules.some(({ org }) => !org.trim()));
</script>

<div role="none" class="sign-in">
  <Switch
    bind:checked={enabled}
    label={_('additions.users.sign_in.provider', { values: { service } })}
    onChange={runner.clearDone}
  />
  <p>{_('additions.users.sign_in.provider_description', { values: { service } })}</p>
  {#if lockedOutCounts.provider}
    <p role="alert" class="warning">
      {_('additions.users.sign_in.provider_only_warning', {
        values: { count: lockedOutCounts.provider, service },
      })}
    </p>
  {/if}
  <!-- An older release of the service can’t send email -->
  {#if additionsUsers.email}
    <!-- Can only be turned on once email can be sent, but can always be turned off -->
    <Switch
      bind:checked={emailEnabled}
      label={_('additions.users.sign_in.email')}
      disabled={!emailState.sendable && !emailEnabled}
      onChange={runner.clearDone}
    />
    <p>{_('additions.users.sign_in.email_description')}</p>
    {#if emailState.unavailableKey}
      <p role="alert" class="warning">{_(emailState.unavailableKey)}</p>
    {:else if emailEnabled && !additionsUsers.cmsPages.includes(getCmsPageURL())}
      <!-- E.g. turned on from another domain, such as the production site -->
      <p class="note">{_('additions.users.sign_in.email_page_unsaved')}</p>
    {/if}
    {#if lockedOutCounts.email}
      <p role="alert" class="warning">
        {_('additions.users.sign_in.email_only_warning', {
          values: { count: lockedOutCounts.email },
        })}
      </p>
    {/if}
    <!-- An older release of the service has no such setting -->
    {#if additionsUsers.signInPage}
      <Switch
        bind:checked={emailOnlyPage}
        label={_('additions.users.sign_in.email_only_page')}
        disabled={!emailEnabled}
        onChange={runner.clearDone}
      />
      <p>{_('additions.users.sign_in.email_only_page_description')}</p>
    {/if}
    <!-- An older release of the service only sends through the platform -->
    {#if emailProviders}
      <Select
        ariaLabel={_('additions.users.sign_in.email_provider')}
        showLabelAbove
        value={emailProvider}
        onChange={(event) => {
          emailProvider = event.detail.value;
          emailApiKey = '';
          runner.clearDone();
        }}
      >
        {#each emailProviders as id (id)}
          <Option value={id} label={getEmailProviderLabel(id)} selected={id === emailProvider} />
        {/each}
      </Select>
      {#if emailProvider !== 'platform'}
        <PasswordInput
          bind:value={emailApiKey}
          ariaLabel={_('additions.users.sign_in.email_api_key')}
          showLabelAbove
          autocomplete="off"
          invalid={emailState.apiKeyMissing}
          oninput={runner.clearDone}
        />
        <p>
          {_(
            additionsUsers.email.api_key_set && !emailState.providerChanged
              ? 'additions.users.sign_in.email_api_key_saved'
              : 'additions.users.sign_in.email_api_key_description',
          )}
        </p>
      {/if}
    {/if}
    <div role="none" class="sender">
      <TextInput
        bind:value={senderAddress}
        ariaLabel={_('additions.users.sign_in.email_sender')}
        showLabelAbove
        autocapitalize="none"
        spellcheck="false"
        oninput={runner.clearDone}
      />
      <TextInput
        bind:value={senderName}
        ariaLabel={_('additions.users.sign_in.email_sender_name')}
        showLabelAbove
        oninput={runner.clearDone}
      />
    </div>
    <p>{_('additions.users.sign_in.email_sender_description')}</p>
    {#if additionsUsers.email.available && emailSettingsChanged}
      <p class="note">{_('additions.users.sign_in.test_email_unsaved')}</p>
    {/if}
    <Button
      variant="tertiary"
      label={_('additions.users.sign_in.send_test_email')}
      disabled={runner.busy ||
        !additionsUsers.email.available ||
        !additionsUsers.email.sender ||
        emailSettingsChanged}
      onclick={() =>
        runner.run(
          async () => {
            testEmailSentTo = await sendTestEmail();
          },
          { doneMessageKey: 'additions.users.sign_in.test_email_sent' },
        )}
    />
  {/if}
  <h3>{_('additions.users.sign_in.rules')}</h3>
  <p>
    {_(
      isGroup
        ? 'additions.users.sign_in.provider_group_rules_description'
        : 'additions.users.sign_in.provider_rules_description',
      { values: { service } },
    )}
  </p>
  <!-- An older release of the service can’t pause sign-ups -->
  {#if additionsUsers.signUpPaused !== undefined}
    {#if additionsUsers.signUpPaused}
      <Alert status="warning">
        {_('additions.users.sign_in.rules_paused_notice', { values: { service } })}
      </Alert>
      <Button
        variant="secondary"
        label={_('additions.users.sign_in.resume_rules')}
        disabled={runner.busy}
        onclick={() =>
          runner.run(
            async () => {
              await saveSignUpPaused(false);
              signUpsAllowed = true;
            },
            { doneMessageKey: 'additions.users.sign_in.rules_resumed' },
          )}
      />
    {/if}
    <Switch
      bind:checked={signUpsAllowed}
      label={_('additions.users.sign_in.rules_enabled')}
      onChange={runner.clearDone}
    />
  {/if}
  {#each rules as rule, index (index)}
    {const org = $derived(rule.org.trim())}
    {const limit = $derived(limitedGroups.get(org.toLowerCase()))}
    <div role="group" class="rule" aria-label={org || orgLabel}>
      <TextInput
        bind:value={rule.org}
        ariaLabel={orgLabel}
        showLabelAbove
        autocapitalize="none"
        spellcheck="false"
        oninput={runner.clearDone}
      />
      <Select
        ariaLabel={_('additions.users.role')}
        showLabelAbove
        value={rule.role}
        onChange={(event) => {
          rule.role = event.detail.value;
          runner.clearDone();
        }}
      >
        {#each SIGN_UP_ROLES as role (role)}
          <Option
            value={role}
            label={_(`additions.users.roles.${role}`)}
            selected={role === rule.role}
          />
        {/each}
      </Select>
      <Button
        variant="tertiary"
        label={org
          ? _('additions.users.sign_in.remove_rule', { values: { org } })
          : _('additions.users.sign_in.remove_empty_rule')}
        onclick={() => {
          rules.splice(index, 1);
          runner.clearDone();
        }}
      />
      {#if limit}
        <p class="warning limit">
          {limit === 'public'
            ? _('additions.users.sign_in.rule_public_members_only')
            : _('additions.users.sign_in.rule_members_hidden', { values: { service } })}
        </p>
      {/if}
    </div>
  {/each}
  <Button
    variant="tertiary"
    label={_('additions.users.sign_in.add_rule')}
    onclick={() => {
      rules.push({ type: ruleType, org: '', role: 'viewer' });
      runner.clearDone();
    }}
  />
  <DoneStatus {runner} values={{ email: testEmailSentTo }} />
  <Button
    variant="secondary"
    label={_('additions.users.sign_in.save')}
    disabled={runner.busy || hasEmptyRule || (!!additionsUsers.email && emailState.apiKeyMissing)}
    onclick={() =>
      runner.run(
        async () => {
          await saveSignInSettings(
            getSignInSettingsChanges(
              {
                enabled,
                rules,
                emailEnabled,
                senderAddress,
                senderName,
                emailOnlyPage,
                emailProvider,
                emailApiKey,
                signUpsAllowed,
              },
              additionsUsers,
              { provider, cmsPage: getCmsPageURL() },
            ),
          );
          emailApiKey = '';
          emailProvider = additionsUsers.email?.provider ?? 'platform';
          rules = getRules();
          signUpsAllowed = !additionsUsers.signUpPaused;
          // As the service saved them, e.g. without the spaces around the name
          senderAddress = additionsUsers.email?.sender?.address ?? '';
          senderName = additionsUsers.email?.sender?.name ?? '';
        },
        { doneMessageKey: 'additions.users.sign_in.saved' },
      )}
  />
</div>

<style>
  .sign-in {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 960px;

    & > :global(.button) {
      align-self: flex-start;
    }
  }

  h3,
  p {
    margin: 0;
  }

  .warning {
    color: var(--sui-color-warning-text);
  }

  h3 {
    margin-top: 12px;
    font-size: var(--sui-font-size-lg);
  }

  .rule {
    display: flex;
    flex-wrap: wrap;
    /* The Remove button lines up with the fields, below their labels */
    align-items: end;
    gap: 8px;
  }

  .limit {
    flex-basis: 100%;
  }

  .sender {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .note {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
