<!--
  @component
  A form editing the options of an object in the configuration whose value is a single string,
  number or boolean, a list of them, or a pair of numbers, built from the JSON schema bundled
  with the app. An option holding an object of its own, like `i18n`, gets a nested form, and one
  listing the properties of an image, a page or a date gets a list of them, as does one listing
  objects, like the preview sizes, or a list that can be wrapped in an object, like view filters.
  Every other option is left as it is.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Disclosure, NumberInput, Option, Select, TextInput } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';
  import ItemsInput from '$lib/components/admin/config-editor/items-input.svelte';
  import LinesInput from '$lib/components/admin/config-editor/lines-input.svelte';
  import OptionRow from '$lib/components/admin/config-editor/option-row.svelte';
  import PairInput from '$lib/components/admin/config-editor/pair-input.svelte';
  import PropertiesInput from '$lib/components/admin/config-editor/properties-input.svelte';
  // The component renders itself for the options holding an object
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import TemplateInput from '$lib/components/admin/config-editor/template-input.svelte';
  import ValuesInput from '$lib/components/admin/config-editor/values-input.svelte';
  import WrappedListInput from '$lib/components/admin/config-editor/wrapped-list-input.svelte';
  import { getSchemaFormOptions } from '$lib/services/config/editor/form-options';
  import {
    getNestedObject,
    setNestedOptionValue,
  } from '$lib/services/config/editor/nested-options';
  import {
    fromSelectValue,
    getSelectValues,
    toSelectValue,
  } from '$lib/services/config/editor/option-values';
  import { canNestForm, canShowOption } from '$lib/services/config/editor/option-visibility';
  import { getUnusedOptions } from '$lib/services/config/editor/properties';
  import { getRawConfigSchema } from '$lib/services/config/schema/loader';

  /**
   * @typedef {object} Props
   * @property {string} definitionName Name of the definition in the JSON schema describing the
   * object, e.g. `CmsConfig`.
   * @property {Record<string, any>} target Object to edit, a deep state.
   * @property {string[]} [exclude] Options to leave out.
   * @property {string[]} [include] Options to show. Default: all of them.
   * @property {string[]} [path] Option names leading from the target to the object the form edits,
   * for a nested form. The object is created once one of its options is set, and removed once it
   * has none.
   * @property {number} [keepDepth] How many of the objects on the path are kept even when left
   * empty, for an object chosen in a list, whose emptiness means something, e.g. `i18n: {}`.
   * @property {string[]} [ancestors] Names of the definitions of the forms this one is in, which
   * don’t get a form again inside it. It’s not the path, as the outermost form can edit an object
   * deep in the target.
   */

  /** @type {Props} */
  let {
    definitionName,
    target,
    exclude = [],
    include = undefined,
    path = [],
    keepDepth = 0,
    ancestors = [],
  } = $props();

  /** Definitions of this form and those it’s in. */
  const chain = $derived([...ancestors, definitionName]);

  /** @type {Record<string, any>} */
  const values = $derived(getNestedObject(target, path) ?? {});

  // Found once for each definition, as the schema doesn’t change; only the filtering below depends
  // on the values
  const allOptions = $derived(getSchemaFormOptions(definitionName, { exclude, include }));

  const options = $derived(
    allOptions.filter((option) => canShowOption(option, { definitionName, values, chain })),
  );

  /**
   * Groups the configuration already sets, which start open so their values can be seen. It’s read
   * once, so a group doesn’t close as its last value is cleared.
   */
  const initiallyOpen = untrack(
    () => new Set(Object.keys(values).filter((key) => isObject(values[key]))),
  );

  /**
   * Groups opened since. Their forms are only rendered from then on, so a form with many nested
   * groups doesn’t slow down selecting a field.
   * @type {SvelteSet<string>}
   */
  const opened = new SvelteSet();

  /**
   * Set an option of the object the form edits.
   * @param {string} key Option name.
   * @param {string | number | boolean | any[] | Record<string, any> | undefined} value Value.
   */
  const setValue = (key, value) => {
    setNestedOptionValue(target, path, key, value, keepDepth);
  };

  /**
   * Get the function an input calls with the new value of its option.
   * @param {string} key Option name.
   * @returns {(value: Parameters<typeof setValue>[1]) => void} Function.
   */
  const getChangeHandler = (key) => (value) => {
    setValue(key, value);
  };

  const formId = $props.id();
</script>

{#if options.length}
  <div role="none" class={['form', { nested: path.length > 0 }]}>
    {#each options as option (option.key)}
      {const {
        key,
        required,
        kind,
        values: choices,
        integer,
        definition,
        text,
        list,
        number,
        pair,
        nameKey,
        stringKeys,
        single,
        listKey,
        item: itemInput,
        stringList,
      } = $derived(option)}
      {const labelId = $derived(`${formId}-${key}-label`)}
      {const onChange = $derived(getChangeHandler(key))}
      {#if kind === 'object' && definition}
        <div role="none" class="group">
          <Disclosure
            label={key}
            expanded={initiallyOpen.has(key)}
            onChange={(event) => {
              if (event.detail.expanded) {
                opened.add(key);
              }
            }}
          >
            {#if initiallyOpen.has(key) || opened.has(key)}
              <SchemaForm
                definitionName={definition}
                {target}
                path={[...path, key]}
                {keepDepth}
                ancestors={chain}
              />
            {/if}
          </Disclosure>
        </div>
      {:else}
        <OptionRow name={key} {labelId} {required}>
          {#if kind === 'properties' && definition}
            <PropertiesInput
              label={key}
              value={values[key] ?? undefined}
              properties={choices}
              {onChange}
            >
              {#snippet options(item)}
                <SchemaForm
                  definitionName={definition}
                  target={item}
                  exclude={getUnusedOptions(item, /** @type {string[]} */ (choices))}
                  ancestors={chain}
                />
              {/snippet}
            </PropertiesInput>
          {:else if kind === 'items' && definition}
            <ItemsInput
              label={key}
              value={values[key] ?? undefined}
              {definition}
              {nameKey}
              {text}
              {stringKeys}
              onChange={(value) => {
                // An object has to have a list it requires, even an empty one
                setValue(key, value ?? (required ? [] : undefined));
              }}
            >
              {#snippet options(item)}
                <SchemaForm definitionName={definition} target={item} ancestors={chain} />
              {/snippet}
            </ItemsInput>
          {:else if kind === 'wrapped' && definition && itemInput && listKey}
            {const itemDefinition = $derived(/** @type {string} */ (itemInput.definition))}
            <WrappedListInput
              {labelId}
              label={key}
              value={values[key] ?? undefined}
              {listKey}
              stringList={!!stringList}
              item={itemInput}
              {onChange}
            >
              {#snippet options(entry)}
                <SchemaForm definitionName={itemDefinition} target={entry} ancestors={chain} />
              {/snippet}
            </WrappedListInput>
          {:else if kind === 'value'}
            <ChoiceInput
              {labelId}
              value={values[key]}
              values={['true', 'false']}
              text
              number
              numberLabel={_('config_editor.number')}
              {onChange}
            />
          {:else if kind === 'values'}
            <ValuesInput {labelId} value={values[key]} {single} {onChange} />
          {:else if kind === 'choice'}
            <ChoiceInput
              {labelId}
              value={values[key]}
              values={choices}
              {text}
              {list}
              {number}
              {integer}
              {pair}
              custom={canNestForm(definition, chain)}
              name={key}
              {onChange}
            />
          {:else if kind === 'boolean' || kind === 'select'}
            {const selectedValue = $derived(toSelectValue(values[key]))}
            <Select
              aria-labelledby={labelId}
              {required}
              value={selectedValue}
              onChange={(event) => {
                // The list reports its value as it’s shown, which mustn’t change anything, e.g.
                // remove a blank value in the file
                if (event.detail.value !== selectedValue) {
                  setValue(key, fromSelectValue(kind, event.detail.value));
                }
              }}
            >
              <Option value="" label={_('config_editor.default')} selected={selectedValue === ''} />
              {#each getSelectValues({ kind, values: choices }) as value (value)}
                <Option {value} label={value} selected={selectedValue === value} />
              {/each}
            </Select>
          {:else if kind === 'strings'}
            <LinesInput {labelId} value={values[key] ?? undefined} {onChange} />
          {:else if kind === 'pair'}
            <PairInput {labelId} value={values[key]} {onChange} />
          {:else if kind === 'number'}
            <NumberInput
              aria-labelledby={labelId}
              {required}
              fractional={!integer}
              bind:value={
                () => (typeof values[key] === 'number' ? values[key] : undefined),
                (value) => {
                  // The input reports being empty as it’s shown, which would remove a blank value
                  if (value !== undefined || typeof values[key] === 'number') {
                    setValue(key, value);
                  }
                }
              }
            />
          {:else if definitionName === 'EntryCollection' && key === 'default_template'}
            <TemplateInput {labelId} value={values[key]} collectionName={values.name} {onChange} />
          {:else}
            <TextInput
              flex
              aria-labelledby={labelId}
              {required}
              spellcheck="false"
              bind:value={() => (typeof values[key] === 'string' ? values[key] : ''), onChange}
            />
          {/if}
        </OptionRow>
        {#if (kind === 'choice' || kind === 'wrapped') && definition && isObject(values[key])}
          <!-- The object stays, even when emptied, until another value is chosen -->
          <div role="group" aria-labelledby={labelId}>
            <SchemaForm
              definitionName={definition}
              {target}
              path={[...path, key]}
              keepDepth={path.length + 1}
              ancestors={chain}
            />
          </div>
        {/if}
      {/if}
    {/each}
  </div>
{:else if !getRawConfigSchema()}
  <p>{_('config_editor.no_schema')}</p>
{:else}
  <p>{_('config_editor.no_options')}</p>
{/if}

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    max-width: 960px;
  }

  .form.nested {
    margin-block-start: 8px;
    border-inline-start: 1px solid var(--sui-color-border-secondary);
    padding-inline-start: 16px;
  }

  .group {
    padding-block: 4px;
  }
</style>
