<!--
  @component
  Edit Metadata dialog of a repository asset: the credit, the alternative text and description in
  each locale, the license, the custom properties and the tags. The values are kept in an
  `AssetMetadataForm` and handed to `onSave` when the dialog is saved, which commits them from the
  Asset Library, or keeps them in the entry draft in the Content Editor.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Button,
    Dialog,
    Option,
    Select,
    SelectTags,
    Switch,
    TextArea,
    TextInput,
  } from '@sveltia/ui';

  import FocalPointPicker from '$lib/components/assets/shared/focal-point-picker.svelte';
  import GenerateButton from '$lib/components/assets/shared/generate-button.svelte';
  import { getSelectOptions } from '$lib/services/assets/metadata-fields';
  import { getAssetTagChoices, getAssetTagSelectorOptions } from '$lib/services/assets/tags';
  import { getLocaleLabel as getLanguageName } from '$lib/services/contents/i18n';
  import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
  import { analyzeImage } from '$lib/services/integrations/ai/image-analysis';

  /**
   * @import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
   * @import { EditableAssetMetadata } from '$lib/types/private';
   * @import { SingleImageAnalysisRequest } from '$lib/services/integrations/ai/image-analysis';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {AssetMetadataForm} form Values being edited.
   * @property {string} [okLabel] Label of the button saving the values. Default: Save.
   * @property {(values: EditableAssetMetadata) => Promise<boolean> | boolean} onSave Function
   * saving the values, which tells whether they have been saved. Otherwise the dialog opens again
   * with the edited values, so the user can retry without losing them.
   */

  /** @type {Props} */
  let { open = $bindable(false), form, okLabel = undefined, onSave } = $props();

  const id = $props.id();

  const { fields, locales } = $derived(form);
  const monolingual = $derived(locales.length === 1 && locales[0] === DEFAULT_LOCALE_KEY);

  /** Tags to choose from, only read while the dialog is open. */
  const tagChoices = $derived(open ? getAssetTagChoices() : { options: [], restricted: true });
  const tagOptions = $derived(getAssetTagSelectorOptions(tagChoices.options, form.tags));

  /**
   * Request for tags. There’s nothing to suggest if the collection the tags come from is empty.
   * @type {SingleImageAnalysisRequest | undefined}
   */
  const tagRequest = $derived(
    tagChoices.restricted && !tagChoices.options.length
      ? undefined
      : {
          property: 'tags',
          choices: tagChoices.options.map(({ label, value }) => ({ label, value })),
          restricted: tagChoices.restricted,
        },
  );

  const missingRequests = $derived(form.getMissingRequests(tagRequest));

  /**
   * Save the edited values, opening the dialog again if they couldn’t be saved.
   */
  const save = async () => {
    if (!(await onSave(form.getValues()))) {
      open = true;
    }
  };

  /**
   * Get the label of a text box for the given locale.
   * @param {string} label Label of the property.
   * @param {string} key Message key of the label with the locale, e.g.
   * `asset_metadata.alt_in_locale`.
   * @param {string} locale Locale code, shown as the language name, e.g. English, which a user may
   * not know the code of.
   * @returns {string} Label.
   */
  const getLocaleLabel = (label, key, locale) =>
    monolingual ? label : _(key, { values: { label, locale: getLanguageName(locale) ?? locale } });
</script>

{#snippet labelRow(
  /** @type {string} */ label,
  /**
   * @type {{
   * id?: string,
   * name?: string,
   * request?: SingleImageAnalysisRequest,
   * context?: unknown,
   * onGenerate?: (result: any) => void,
   * }} */ { id: labelId, name = label, request, context, onGenerate } = {},
)}
  <div role="none" class="label">
    <span id={labelId}>{label}</span>
    <!-- Only an image can be described -->
    {#if request && onGenerate && form.imageSrc}
      <GenerateButton
        label={name}
        generate={() => analyzeImage(form.getImage, request)}
        {context}
        {onGenerate}
      />
    {/if}
  </div>
{/snippet}

{#snippet localizedInputs(
  /** @type {string} */ label,
  /** @type {string} */ key,
  /** @type {Record<string, string>} */ values,
  /** @type {boolean} */ multiline = false,
  /** @type {'alt' | 'description' | undefined} */ property = undefined,
)}
  {#each locales as locale, index (locale)}
    {const localeLabel = $derived(getLocaleLabel(label, key, locale))}
    <section class="field">
      <!-- The text is written in every language at once -->
      {@render labelRow(localeLabel, {
        name: label,
        request: property && !index ? { property, locales } : undefined,
        context: values,
        // eslint-disable-next-line jsdoc/require-jsdoc
        onGenerate: (result) => {
          Object.assign(values, result);
        },
      })}
      {#if multiline}
        <TextArea
          dir="auto"
          flex
          lang={monolingual ? undefined : locale}
          aria-label={localeLabel}
          bind:value={values[locale]}
        />
      {:else}
        <TextInput
          flex
          dir="auto"
          lang={monolingual ? undefined : locale}
          ariaLabel={localeLabel}
          bind:value={values[locale]}
        />
      {/if}
    </section>
  {/each}
{/snippet}

<Dialog
  bind:open
  title={_('asset_metadata.edit')}
  okLabel={okLabel ?? _('save')}
  okDisabled={!form.canSave}
  onOk={() => {
    save();
  }}
>
  {#snippet footerExtra()}
    {#if form.imageSrc}
      <!-- The image is sent once for everything, rather than for each item -->
      <GenerateButton
        disabled={!missingRequests.length}
        generate={() => analyzeImage(form.getImage, { property: 'all', requests: missingRequests })}
        onGenerate={form.fillMissing}
      />
    {/if}
  {/snippet}
  {@render localizedInputs(
    _('asset_metadata.alt'),
    'asset_metadata.alt_in_locale',
    form.alt,
    false,
    'alt',
  )}
  {@render localizedInputs(
    _('asset_metadata.description'),
    'asset_metadata.description_in_locale',
    form.description,
    true,
    'description',
  )}
  <section class="field">
    {@render labelRow(_('asset_metadata.tags'), {
      id: `${id}-tags-label`,
      request: tagRequest,
      onGenerate: form.addTags,
    })}
    <SelectTags options={tagOptions} bind:values={form.tags} aria-labelledby="{id}-tags-label" />
    {#if !tagChoices.restricted}
      <div role="none" class="new-tag">
        <TextInput
          flex
          ariaLabel={_('asset_metadata.new_tag')}
          bind:value={form.newTag}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault();
              form.addNewTag();
            }
          }}
        />
        <Button
          variant="secondary"
          label={_('asset_metadata.add_tag')}
          disabled={!form.newTag.trim()}
          onclick={form.addNewTag}
        />
      </div>
    {/if}
  </section>
  {#if form.imageSrc}
    <section class="field">
      {@render labelRow(_('asset_metadata.focal_point'), {
        id: `${id}-focus-label`,
        request: { property: 'focus' },
        context: form.focus,
        // eslint-disable-next-line jsdoc/require-jsdoc
        onGenerate: (focus) => {
          form.focus = focus;
        },
      })}
      <FocalPointPicker
        src={form.imageSrc}
        bind:focus={form.focus}
        labelId="{id}-focus-label"
        onError={() => {
          // An image the browser can’t show, so the point can’t be set on it
          form.imageSrc = undefined;
        }}
      />
    </section>
  {/if}
  <section class="field">
    {@render labelRow(_('asset_metadata.credit'))}
    <TextArea dir="auto" flex aria-label={_('asset_metadata.credit')} bind:value={form.credit} />
    <p class="hint">{_('asset_metadata.credit_hint')}</p>
  </section>
  <section class="field">
    {@render labelRow(_('asset_metadata.license'))}
    <div role="none" class="license">
      <TextInput
        flex
        ariaLabel={_('asset_metadata.license_name')}
        placeholder={_('asset_metadata.license_name')}
        bind:value={form.licenseName}
      />
      <TextInput
        flex
        dir="ltr"
        type="url"
        ariaLabel={_('asset_metadata.license_url')}
        placeholder={_('asset_metadata.license_url')}
        invalid={form.licenseURLInvalid}
        bind:value={form.licenseURL}
      />
    </div>
  </section>
  {#each fields as field, index (field.name)}
    {const { name, label, widget, i18n } = $derived(field)}
    {#if i18n}
      {@render localizedInputs(
        label,
        'asset_metadata.field_in_locale',
        form.customFields[name],
        widget === 'text',
      )}
    {:else}
      <section class="field">
        {@render labelRow(label, { id: `${id}-field-${index}-label` })}
        {#if widget === 'text'}
          <TextArea dir="auto" flex aria-label={label} bind:value={form.customFields[name]} />
        {:else if widget === 'boolean'}
          <Switch
            aria-labelledby="{id}-field-{index}-label"
            bind:checked={
              () => form.customFields[name] ?? false,
              (checked) => {
                form.customFields[name] = checked;
              }
            }
          />
        {:else if widget === 'select'}
          <Select aria-labelledby="{id}-field-{index}-label" bind:value={form.customFields[name]}>
            {#each [{ label: _('unselected_option'), value: '' }, ...getSelectOptions(field, form.initialValues.customFields[name])] as option (option.value)}
              <Option
                label={option.label}
                value={option.value}
                selected={option.value === form.customFields[name]}
              />
            {/each}
          </Select>
        {:else}
          <TextInput
            flex
            dir={widget === 'number' ? 'ltr' : 'auto'}
            invalid={form.invalidNumberFields.includes(name)}
            ariaLabel={label}
            bind:value={form.customFields[name]}
          />
        {/if}
      </section>
    {/if}
  {/each}
</Dialog>

<style>
  .field {
    margin-block-end: 16px;

    .label {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: var(--sui-button-sm-height);
      margin-block-end: 4px;
      font-weight: var(--sui-font-weight-bold);
    }
  }

  .license {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .new-tag {
    display: flex;
    gap: 8px;
    margin-block-start: 8px;
  }

  .hint {
    margin-block-start: 4px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
