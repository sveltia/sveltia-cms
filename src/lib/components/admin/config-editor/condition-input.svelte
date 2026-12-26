<!--
  @component
  The input of the `condition` option of a field, which shows it only when other fields have certain
  values: a list of rules, each with the field to check, an operator and a value. A condition that
  can’t be shown this way is left as it is, unless the user deletes it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Option, Select } from '@sveltia/ui';
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';
  import ConditionValueInput from '$lib/components/admin/config-editor/condition-value-input.svelte';
  import OptionRow from '$lib/components/admin/config-editor/option-row.svelte';
  import {
    getConditionTargets,
    getTargetField,
  } from '$lib/services/config/editor/condition-targets';
  import {
    addRule,
    deleteRule,
    getOperatorOptions,
    getRuleOperator,
    parseCondition,
    setCombinator,
    setRuleOperator,
    setRuleValue,
  } from '$lib/services/config/editor/conditions';

  /**
   * @import { RuleDraft } from '$lib/services/config/editor/conditions';
   */

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {Record<string, any>} holder Collection, file, singleton or fieldset holding the
   * field.
   * @property {Record<string, any>} field Field, a deep state.
   */

  /** @type {Props} */
  let { config, holder, field } = $props();

  const formId = $props.id();
  const labelId = `${formId}-label`;
  const parsed = $derived(parseCondition(field.condition));
  const names = $derived(getConditionTargets(config, holder, field));

  /**
   * What’s remembered about each rule, which follows the rule when another one is deleted.
   * @type {SvelteMap<Record<string, any>, RuleDraft>}
   */
  const drafts = new SvelteMap();

  /** @type {HTMLElement | undefined} */
  let element = $state();

  /**
   * Set the value of a rule, unless it’s what the input already shows, as some inputs report their
   * value on their own.
   * @param {Record<string, any>} rule Rule.
   * @param {string} operator Operator.
   * @param {unknown} value New value, or `undefined` to remove it.
   * @param {boolean} [text] Whether it’s typed in a text input.
   */
  const setValue = (rule, operator, value, text = false) => {
    if (value !== rule[operator]) {
      const draft = setRuleValue(rule, operator, value, drafts.get(rule));

      drafts.set(rule, { ...draft, text });
    }
  };

  /**
   * Move the focus after a button has been removed: to the delete button of the rule taking the
   * place of a deleted one, or the one before, or the button adding a rule.
   * @param {number} index Index of the deleted rule.
   */
  const restoreFocus = async (index) => {
    await tick();

    /* v8 ignore next -- the element is there as long as the component is */
    const buttons = element?.querySelectorAll('button.delete-rule') ?? [];
    const button = buttons[Math.min(index, buttons.length - 1)];

    /** @type {HTMLElement | null | undefined} */ (
      button ?? element?.querySelector('button.add-rule')
    )?.focus();
  };
</script>

<OptionRow name="condition" {labelId}>
  <div role="group" class="rules" aria-labelledby={labelId} bind:this={element}>
    {#if parsed}
      {const { rules, combinator } = $derived(parsed)}
      {#if rules.length > 1}
        <Select
          aria-label={_('config_editor.condition_combinator')}
          value={combinator}
          onChange={(event) => {
            setCombinator(field, event.detail.value);
          }}
        >
          {#each ['all', 'any'] as value (value)}
            <Option {value} label={value} selected={combinator === value} />
          {/each}
        </Select>
      {/if}
      {#each rules as rule, index (rule)}
        {const id = $derived(`${formId}-${index}`)}
        {const ruleLabelId = $derived(`${id}-rule`)}
        {const fieldLabelId = $derived(`${id}-field`)}
        {const operatorLabelId = $derived(`${id}-operator`)}
        {const operator = $derived(getRuleOperator(rule, drafts.get(rule)))}
        <div role="group" class="rule" aria-labelledby={ruleLabelId}>
          <div role="none" class="heading">
            <span role="none" id={ruleLabelId}>
              {_('config_editor.condition_rule', { values: { number: index + 1 } })}
            </span>
            <Button
              class="delete-rule"
              variant="ghost"
              iconic
              aria-label={_('config_editor.delete_rule')}
              tooltip={_('config_editor.delete_rule')}
              onclick={() => {
                drafts.delete(rule);
                deleteRule(field, index);
                restoreFocus(index);
              }}
            >
              {#snippet startIcon()}
                <Icon name="delete" />
              {/snippet}
            </Button>
          </div>
          <div role="none" class="part field">
            <span role="none" id={fieldLabelId}>{_('config_editor.condition_field')}</span>
            <ChoiceInput
              labelId={fieldLabelId}
              value={rule.field}
              values={[...names.keys()]}
              strings
              text
              emptyLabel={_('config_editor.choose_field')}
              onChange={(value) => {
                const name = String(value ?? '');

                if (name !== rule.field) {
                  rule.field = name;
                  drafts.set(rule, { ...drafts.get(rule), text: false });
                }
              }}
            />
          </div>
          <div role="none" class="part">
            <span role="none" id={operatorLabelId}>{_('config_editor.condition_operator')}</span>
            <Select
              aria-labelledby={operatorLabelId}
              value={operator}
              onChange={(event) => {
                drafts.set(rule, setRuleOperator(rule, event.detail.value, drafts.get(rule)));
              }}
            >
              {#each getOperatorOptions(operator) as key (key)}
                <Option value={key} label={key} selected={operator === key} />
              {/each}
            </Select>
          </div>
          {#if operator}
            {const valueLabelId = $derived(`${id}-value`)}
            <div role="none" class="part">
              <span role="none" id={valueLabelId}>{_('config_editor.condition_value')}</span>
              <!-- The inputs start over for another field or operator -->
              {#key `${rule.field}\n${operator}`}
                <ConditionValueInput
                  {rule}
                  {operator}
                  target={getTargetField(names, rule.field)}
                  draft={drafts.get(rule)}
                  labelId={valueLabelId}
                  onChange={(value, text) => {
                    setValue(rule, operator, value, text);
                  }}
                />
              {/key}
            </div>
          {/if}
        </div>
      {/each}
      <Button
        class="add-rule"
        variant="secondary"
        label={_('config_editor.add_rule')}
        onclick={() => {
          addRule(field);
        }}
      >
        {#snippet startIcon()}
          <Icon name="add" />
        {/snippet}
      </Button>
    {:else}
      <p>{_('config_editor.condition_unsupported')}</p>
      <Button
        variant="secondary"
        label={_('config_editor.delete_condition')}
        onclick={() => {
          delete field.condition;
          restoreFocus(0);
        }}
      />
    {/if}
  </div>
</OptionRow>

<style>
  .rules {
    display: flex;
    flex: auto;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;

    p {
      margin: 0;
    }
  }

  .rule {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    align-self: stretch;
    gap: 8px;
    border-block-end: 1px solid var(--sui-color-border-secondary);
    padding-block-end: 8px;
  }

  .heading {
    display: flex;
    flex: 1 1 100%;
    align-items: center;
    justify-content: space-between;
  }

  .part {
    --sui-combobox-min-width: 8em;
    display: flex;
    flex: 1 1 120px;
    flex-direction: column;
    gap: 4px;
    min-width: 0;

    &.field {
      flex-basis: 100%;
    }
  }
</style>
