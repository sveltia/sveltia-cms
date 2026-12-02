<!--
  @component
  Sign-in settings of Sveltia CMS Additions: signing in with the Git host, e.g. GitHub, and the
  sign-up rules that let members of an organization there in without an account.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Option, Select, Switch, TextInput } from '@sveltia/ui';

  import { saveSignInSettings } from '$lib/services/additions/site-settings';
  import { isProviderOnly, SIGN_UP_ROLES } from '$lib/services/additions/user-form';
  import { additionsUsers } from '$lib/services/additions/users.svelte';
  import {
    getAdditionsProvider,
    getAdditionsProviderLabel,
    getAdditionsRuleType,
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

  /**
   * Number of active users who could no longer sign in once signing in with the Git host is turned
   * off, as they have no password.
   */
  const lockedOutCount = $derived(
    !enabled && additionsUsers.signInMethods[provider]
      ? additionsUsers.users.filter((target) => !target.disabled && isProviderOnly(target)).length
      : 0,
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
  {#if lockedOutCount}
    <p role="alert" class="warning">
      {_('additions.users.sign_in.provider_only_warning', {
        values: { count: lockedOutCount, service },
      })}
    </p>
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
  {#each rules as rule, index (index)}
    {@const org = rule.org.trim()}
    {@const limit = limitedGroups.get(org.toLowerCase())}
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
  {#if runner.doneMessageKey}
    <div role="status">{_(runner.doneMessageKey)}</div>
  {/if}
  <Button
    variant="secondary"
    label={_('additions.users.sign_in.save')}
    disabled={runner.busy || hasEmptyRule}
    onclick={() =>
      runner.run(
        async () => {
          await saveSignInSettings({
            signInMethods: { [provider]: enabled },
            signUpRules: rules.map(({ org, ...rest }) => ({ ...rest, org: org.trim() })),
          });
          rules = getRules();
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
    color: var(--sui-warning-foreground-color);
  }

  h3 {
    margin-top: 12px;
    font-size: var(--sui-font-size-large);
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
</style>
