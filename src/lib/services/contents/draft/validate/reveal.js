import { getFilesToValidate } from '$lib/services/contents/draft/entry-modified';
import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
import { validateEntry } from '$lib/services/contents/draft/validate';
import { awaitCustomFieldValidations } from '$lib/services/contents/draft/validate/custom-fields';
import { ENTRY_KEY } from '$lib/services/contents/draft/validate/validity';
import { revealInvalidFieldGroup } from '$lib/services/contents/editor/field-groups.svelte';
import { expandInvalidFields } from '$lib/services/contents/editor/fields';
import { revealInvalidNestedFieldGroups } from '$lib/services/contents/editor/nested-field-groups';
import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryValidityStateMap,
 * LocaleValidityMap,
 * } from '$lib/types/private';
 */

/**
 * Validate the given draft, update the validity for all the fields in it, and expand the invalid
 * fields so the errors are visible. If the fields are grouped, and the selected group has no error,
 * the first group with one is selected, in the entry and in every object, list item and component.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to validate.
 * @param {boolean} [args.enforceRequired] Whether an empty required field makes the entry invalid.
 * See {@link validateEntry}.
 * @returns {Promise<boolean>} Whether the entry draft is valid.
 */
export const revealInvalidFields = async ({ draft, enforceRequired = true }) => {
  /** @type {{ name: string, draft: EntryDraft }[]} */
  const invalidFiles = [];

  const savingDrafts = new Map(
    getFilesToValidate(draft).map(({ name, draft: fileDraft }) => [name, fileDraft]),
  );

  // eslint-disable-next-line no-restricted-syntax
  for (const file of getFileDrafts(draft)) {
    const { name, draft: fileDraft } = file;
    const savingDraft = savingDrafts.get(name);

    // A file that doesn’t exist yet and hasn’t been edited isn’t going to be created, so it’s left
    // alone until the user edits it
    if (!savingDraft) {
      fileDraft.validities = Object.fromEntries(
        Object.keys(fileDraft.validities).map((locale) => [locale, {}]),
      );
      fileDraft.validationMessages = Object.fromEntries(
        Object.keys(fileDraft.validationMessages).map((locale) => [locale, {}]),
      );
    } else {
      // eslint-disable-next-line no-await-in-loop
      const valid = await validateEntry({ draft: savingDraft, enforceRequired });

      // The errors are shown in the draft open in the editor
      if (savingDraft !== fileDraft) {
        fileDraft.validities = savingDraft.validities;
        fileDraft.validationMessages = savingDraft.validationMessages;
      }

      if (!valid) {
        invalidFiles.push(file);
      }
    }
  }

  if (!invalidFiles.length) {
    return true;
  }

  invalidFiles.forEach(({ draft: fileDraft }) => {
    expandInvalidFields({ draft: fileDraft });
    revealInvalidFieldGroup(fileDraft);
    revealInvalidNestedFieldGroups(fileDraft);
  });

  // Show a file with an error, unless the one shown has one already
  if (draft.companionFiles && !invalidFiles.some(({ name }) => name === draft.activeFile)) {
    draft.activeFile = invalidFiles[0].name;
  }

  return false;
};

/**
 * Wait for the field values and the custom field validations to settle, then validate the given
 * draft and expand the invalid fields, as a save does.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to validate.
 * @param {boolean} [args.enforceRequired] Whether an empty required field makes the entry invalid.
 * See {@link validateEntry}.
 * @param {boolean} [args.awaitFieldUpdates] Whether to wait for the field editors to write what was
 * just typed to the draft. A rich text editor does so with a short delay, so validating right after
 * typing would otherwise check the field’s previous value.
 * @returns {Promise<boolean>} Whether the entry draft is valid.
 */
export const validateAndRevealErrors = async ({
  draft,
  enforceRequired = true,
  awaitFieldUpdates = true,
}) => {
  if (awaitFieldUpdates) {
    await awaitPendingFieldUpdates();
  }

  // Custom field validators can be async, so wait for any in-flight results before validating.
  // Otherwise a field made invalid moments ago would be validated against a stale verdict.
  await awaitCustomFieldValidations();

  return revealInvalidFields({ draft, enforceRequired });
};

/**
 * Check whether any of the fields in the given validity map of a locale is invalid.
 * @param {FlattenedEntryValidityStateMap | undefined} validityMap Validity of each field, keyed by
 * key path.
 * @returns {boolean} Result.
 */
export const hasInvalidFields = (validityMap) =>
  Object.values(validityMap ?? {}).some(({ valid }) => !valid);

/**
 * Get the messages of the errors about the whole entry, reported by validators registered with
 * `CMS.registerValidator()`. They belong to no field, so they have to be shown on their own.
 * @param {LocaleValidityMap | undefined} validities Validity of each field, keyed by locale and key
 * path.
 * @returns {string[]} Messages. One reported for multiple locales is only listed once.
 */
export const getEntryErrorMessages = (validities) => [
  ...new Set(
    Object.values(validities ?? {}).flatMap(
      ({ [ENTRY_KEY]: validity }) => validity?.validatorMessages ?? [],
    ),
  ),
];

/**
 * Count the invalid fields across all the locales in the given validity map, leaving out the errors
 * about the whole entry. See {@link getEntryErrorMessages}.
 * @param {LocaleValidityMap} validities Validity of each field, keyed by locale and key path.
 * @returns {number} Number of invalid fields.
 */
export const countInvalidFields = (validities) =>
  Object.values(validities).flatMap((validityMap) =>
    Object.entries(validityMap).filter(([keyPath, { valid }]) => !valid && keyPath !== ENTRY_KEY),
  ).length;

/**
 * Count the invalid fields of every file of an entry.
 * @param {EntryDraft} draft Main draft.
 * @returns {number} Number of invalid fields.
 */
export const countEntryInvalidFields = (draft) =>
  getFileDrafts(draft).reduce(
    (total, { draft: fileDraft }) => total + countInvalidFields(fileDraft.validities),
    0,
  );
