<!--
  @component
  A form editing the options of an object in the configuration whose value is a single string,
  number or boolean, or a list of strings, built from the JSON schema bundled with the app. An
  option holding an object of its own, like `i18n`, gets a nested form, and one listing the
  properties of an image or a page gets a list of them. Every other option is left as it is.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Disclosure, NumberInput, Option, Select, TextInput } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';
  import { untrack } from 'svelte';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';
  import LinesInput from '$lib/components/admin/config-editor/lines-input.svelte';
  import PropertiesInput from '$lib/components/admin/config-editor/properties-input.svelte';
  // The component renders itself for the options holding an object
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import RequiredMark from '$lib/components/common/required-mark.svelte';
  import {
    getNestedObject,
    setNestedOptionValue,
  } from '$lib/services/config/editor/nested-options';
  import {
    fromSelectValue,
    getSelectValues,
    toLinesValue,
    toSelectValue,
  } from '$lib/services/config/editor/option-values';
  import { getUnusedOptions, isPropertyList } from '$lib/services/config/editor/properties';
  import {
    getSchemaFormOptions,
    hasSchemaFormOptions,
  } from '$lib/services/config/editor/schema-input';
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
   * @property {number} [depth] How many forms this one is nested in. It’s not the length of the
   * path, as the outermost form can edit an object deep in the target.
   */

  /** @type {Props} */
  let {
    definitionName,
    target,
    exclude = [],
    include = undefined,
    path = [],
    keepDepth = 0,
    depth = 0,
  } = $props();

  /**
   * How deep forms can be nested, which stops a definition that refers to itself.
   */
  const MAX_NESTING = 2;

  /**
   * Check if an object can get a form of its own here: within the nesting limit, and with something
   * to show.
   * @param {string} definition Name of the definition describing the object in the JSON schema.
   * @returns {boolean} Result.
   */
  const canNest = (definition) =>
    depth < MAX_NESTING && hasSchemaFormOptions(definition, MAX_NESTING - depth - 1);

  /** @type {Record<string, any>} */
  const values = $derived(getNestedObject(target, path) ?? {});

  // Found once for each definition, as the schema doesn’t change; only the filtering below depends
  // on the values
  const allOptions = $derived(getSchemaFormOptions(definitionName, { exclude, include }));

  const options = $derived(
    allOptions.filter(({ key, kind, definition }) => {
      // A list the input can’t show, e.g. of objects, is left out
      if (kind === 'strings') {
        return toLinesValue(values[key]) !== undefined;
      }

      if (kind === 'properties') {
        return isPropertyList(values[key]);
      }

      // So is an object that isn’t one, e.g. `true` for options that also take a boolean, or whose
      // form would have nothing to show within the nesting limit
      if (kind === 'object') {
        return (
          (values[key] === undefined || isObject(values[key])) &&
          canNest(/** @type {string} */ (definition))
        );
      }

      // A list that also offers an object can only show one within the nesting limit
      if (kind === 'choice') {
        return !isObject(values[key]) || canNest(/** @type {string} */ (definition));
      }

      return true;
    }),
  );

  /**
   * Groups the configuration already sets, which start open so their values can be seen. It’s read
   * once, so a group doesn’t close as its last value is cleared.
   */
  const initiallyOpen = untrack(
    () => new Set(Object.keys(values).filter((key) => isObject(values[key]))),
  );

  /**
   * Set an option of the object the form edits.
   * @param {string} key Option name.
   * @param {string | number | boolean | any[] | Record<string, any> | undefined} value Value.
   */
  const setValue = (key, value) => {
    setNestedOptionValue(target, path, key, value, keepDepth);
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
      } = $derived(option)}
      {const labelId = $derived(`${formId}-${key}-label`)}
      {#if kind === 'object' && definition}
        <div role="none" class="group">
          <Disclosure label={key} expanded={initiallyOpen.has(key)}>
            <SchemaForm
              definitionName={definition}
              {target}
              path={[...path, key]}
              {keepDepth}
              depth={depth + 1}
            />
          </Disclosure>
        </div>
      {:else}
        <div role="none" class="option">
          <div role="none" class="label">
            <code id={labelId}>{key}</code>
            {#if required}
              <RequiredMark />
            {/if}
          </div>
          <div role="none" class="input">
            {#if kind === 'properties' && definition}
              <PropertiesInput
                label={key}
                value={values[key]}
                properties={choices}
                onChange={(value) => {
                  setValue(key, value);
                }}
              >
                {#snippet options(item)}
                  <SchemaForm
                    definitionName={definition}
                    target={item}
                    exclude={getUnusedOptions(item, /** @type {string[]} */ (choices))}
                    depth={depth + 1}
                  />
                {/snippet}
              </PropertiesInput>
            {:else if kind === 'choice'}
              <ChoiceInput
                {labelId}
                value={values[key]}
                values={choices}
                {text}
                {list}
                custom={!!definition && canNest(definition)}
                onChange={(value) => {
                  setValue(key, value);
                }}
              />
            {:else if kind === 'boolean' || kind === 'select'}
              {const selectedValue = $derived(toSelectValue(values[key]))}
              <Select
                aria-labelledby={labelId}
                {required}
                value={selectedValue}
                onChange={(event) => {
                  setValue(key, fromSelectValue(kind, event.detail.value));
                }}
              >
                <Option
                  value=""
                  label={_('config_editor.default')}
                  selected={selectedValue === ''}
                />
                {#each getSelectValues({ kind, values: choices }) as value (value)}
                  <Option {value} label={value} selected={selectedValue === value} />
                {/each}
              </Select>
            {:else if kind === 'strings'}
              <LinesInput
                {labelId}
                value={values[key]}
                onChange={(value) => {
                  setValue(key, value);
                }}
              />
            {:else if kind === 'number'}
              <NumberInput
                aria-labelledby={labelId}
                {required}
                fractional={!integer}
                bind:value={
                  () => (typeof values[key] === 'number' ? values[key] : undefined),
                  (value) => {
                    setValue(key, value);
                  }
                }
              />
            {:else}
              <TextInput
                flex
                aria-labelledby={labelId}
                {required}
                spellcheck="false"
                bind:value={
                  () => (typeof values[key] === 'string' ? values[key] : ''),
                  (value) => {
                    setValue(key, value);
                  }
                }
              />
            {/if}
          </div>
        </div>
        {#if kind === 'choice' && definition && isObject(values[key])}
          <!-- The object stays, even when emptied, until another value is chosen -->
          <div role="group" aria-labelledby={labelId}>
            <SchemaForm
              definitionName={definition}
              {target}
              path={[...path, key]}
              keepDepth={path.length + 1}
              depth={depth + 1}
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

  .option {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px 16px;
  }

  .label {
    flex: 1 1 320px;
    min-width: 0;
  }

  .input {
    display: flex;
    flex: 1 1 320px;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
</style>
