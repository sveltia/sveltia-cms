<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import ValidationError from '$lib/components/contents/details/editor/validation-error.svelte';
  import PanelContainer from '$lib/components/contents/details/sidebar/panels/panel-container.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getInvalidFields,
    getPathValidationMessages,
  } from '$lib/services/contents/draft/validate/messages';
  import { validateAndRevealErrors } from '$lib/services/contents/draft/validate/reveal';
  import { highlightEditorField } from '$lib/services/contents/editor/fields';
  import { showSidebarPanel } from '$lib/services/contents/editor/sidebar';
  import { getLocaleName } from '$lib/services/contents/i18n';
  import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';

  /**
   * @import { EntryDraft, EntryValidityState, InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {typeof highlightEditorField} [onSelectField] Called when an invalid field is
   * selected. Defaults to highlighting the field in the editor.
   */

  /** @type {Props} */
  let { onSelectField = highlightEditorField } = $props();

  const entryDraft = getEntryDraftContext();

  const { validationMessages, validities } = $derived(
    /** @type {EntryDraft} */ (entryDraft.current ?? {}),
  );

  const hasResults = $derived(
    Object.values(validities ?? {}).some((map) => !!Object.keys(map).length),
  );

  let validating = $state(false);

  /**
   * List the validation errors in the given locale: the slug, the folder chosen with the path
   * editor and the fields. The folder is entry-wide and chosen in the default locale’s pane, so
   * its error is only listed for the default locale, even though every locale has its validity.
   * @param {InternalLocaleCode} locale Locale code.
   * @returns {{
   * slugValidity: EntryValidityState | undefined,
   * pathMessages: string[],
   * invalidFields: ReturnType<typeof getInvalidFields>,
   * }} Invalid slug validity, if any, path error messages and invalid fields.
   */
  const listErrors = (locale) => {
    // The results are only shown while the draft is there
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const { _slug: slugValidity, _path: pathValidity } = draft.validities[locale];

    return {
      slugValidity: slugValidity?.valid === false ? slugValidity : undefined,
      pathMessages: getPathValidationMessages(
        locale === draft.defaultLocale ? pathValidity : undefined,
      ),
      invalidFields: getInvalidFields({ draft, locale }),
    };
  };

  /**
   * Validate the entry on demand, so what’s left to do can be checked without attempting a save.
   * Every rule is applied, including the required fields that an Editorial Workflow draft can be
   * saved without: the question this answers is what stands between the entry and being published,
   * not whether it can be saved as it stands.
   */
  const validate = async () => {
    const draft = entryDraft.current;

    /* v8 ignore next 3 -- the panel is only shown while the draft is there, one check at a time */
    if (!draft || validating) {
      return;
    }

    validating = true;

    // Custom field validators can be async, so this waits for any in-flight results, as a save does
    await validateAndRevealErrors({ draft, awaitFieldUpdates: false });

    validating = false;
  };
</script>

<PanelContainer title={_('entry_sidebar.validation.title')}>
  {#snippet actions()}
    <Button
      variant="tertiary"
      size="small"
      label={_('entry_sidebar.validation.validate')}
      disabled={!entryDraft.current || validating}
      onclick={() => {
        validate();
      }}
    />
  {/snippet}
  {#if hasResults}
    {#each Object.keys(validationMessages) as locale (locale)}
      {const label = $derived(locale === DEFAULT_LOCALE_KEY ? undefined : getLocaleName(locale))}
      {const { slugValidity, pathMessages, invalidFields } = $derived(listErrors(locale))}
      <section class="locale" role="group">
        {#if label}
          <h4>{label}</h4>
        {/if}
        {#if slugValidity || pathMessages.length || invalidFields.length}
          {#if slugValidity}
            <!-- The slug is edited in the Slug panel rather than in the editor -->
            <Button
              class="ref"
              variant="ghost"
              onclick={() => {
                showSidebarPanel('slug');
              }}
            >
              <span class="summary">{_('slug')}</span>
              <ValidationError live="off">
                {slugValidity.customErrorMessage}
              </ValidationError>
            </Button>
          {/if}
          {#if pathMessages.length}
            <Button
              class="ref"
              variant="ghost"
              onclick={() => {
                onSelectField({ locale, keyPath: '_path' });
              }}
            >
              <span class="summary">{_('entry_parent_folder')}</span>
              {#each pathMessages as message, index (index)}
                <ValidationError live="off">
                  {message}
                </ValidationError>
              {/each}
            </Button>
          {/if}
          {#each invalidFields as { keyPath, label: fieldLabel, messages } (keyPath)}
            <Button
              class="ref"
              variant="ghost"
              onclick={() => {
                onSelectField({ locale, keyPath });
              }}
            >
              <span class="summary">{fieldLabel}</span>
              {#each messages as message, index (index)}
                <ValidationError live="off">
                  {message}
                </ValidationError>
              {/each}
            </Button>
          {/each}
        {:else}
          <div class="empty">{_('entry_sidebar.validation.no_errors_found')}</div>
        {/if}
      </section>
    {/each}
  {:else}
    <div class="empty">{_('entry_sidebar.validation.placeholder')}</div>
  {/if}
</PanelContainer>

<style>
  .locale {
    padding: 4px;

    &:not(:first-child) {
      border-top: 2px solid var(--sui-color-background-secondary);
    }

    h4,
    .empty {
      margin: 0 !important;
      padding: 12px;
    }

    .summary {
      display: block;
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
      font-weight: var(--sui-heading-font-weight);
    }

    :global {
      .sui.button.ref {
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
      }
    }
  }
</style>
