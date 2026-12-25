import { describe, expect, test, vi } from 'vitest';

import { validateEntry } from '$lib/services/contents/draft/validate';
import { awaitCustomFieldValidations } from '$lib/services/contents/draft/validate/custom-fields';
import {
  countInvalidFields,
  getEntryErrorMessages,
  hasInvalidFields,
  revealInvalidFields,
  validateAndRevealErrors,
} from '$lib/services/contents/draft/validate/reveal';
import { revealInvalidFieldGroup } from '$lib/services/contents/editor/field-groups.svelte';
import { expandInvalidFields } from '$lib/services/contents/editor/fields';
import { revealInvalidNestedFieldGroups } from '$lib/services/contents/editor/nested-field-groups';
import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';

vi.mock('$lib/services/contents/draft/validate');
vi.mock('$lib/services/contents/draft/validate/custom-fields');
vi.mock('$lib/services/contents/editor/fields');
vi.mock('$lib/services/contents/editor/field-groups.svelte');
vi.mock('$lib/services/contents/editor/pending');
vi.mock('$lib/services/contents/editor/nested-field-groups');

const draft = /** @type {any} */ ({ collectionName: 'posts' });

describe('contents/draft/validate/reveal', () => {
  describe('revealInvalidFields()', () => {
    test('leaves the fields alone when the draft is valid', async () => {
      vi.mocked(validateEntry).mockResolvedValue(true);

      expect(await revealInvalidFields({ draft })).toBe(true);
      expect(validateEntry).toHaveBeenCalledWith({ draft, enforceRequired: true });
      expect(expandInvalidFields).not.toHaveBeenCalled();
      expect(revealInvalidFieldGroup).not.toHaveBeenCalled();
    });

    test('expands the invalid fields when the draft is invalid', async () => {
      vi.mocked(validateEntry).mockResolvedValue(false);

      expect(await revealInvalidFields({ draft, enforceRequired: false })).toBe(false);
      expect(validateEntry).toHaveBeenCalledWith({ draft, enforceRequired: false });
      expect(expandInvalidFields).toHaveBeenCalledWith({ draft });
      expect(revealInvalidNestedFieldGroups).toHaveBeenCalledWith(draft);
      // A field group with an error is selected, so the error is shown
      expect(revealInvalidFieldGroup).toHaveBeenCalledWith(draft);
    });
  });

  describe('validateAndRevealErrors()', () => {
    test('waits for the field updates and the custom validations before validating', async () => {
      /** @type {string[]} */
      const calls = [];

      vi.mocked(awaitPendingFieldUpdates).mockImplementation(async () => {
        calls.push('fields');
      });
      vi.mocked(awaitCustomFieldValidations).mockImplementation(async () => {
        calls.push('custom');
      });
      vi.mocked(validateEntry).mockImplementation(async () => {
        calls.push('validate');

        return false;
      });

      expect(await validateAndRevealErrors({ draft })).toBe(false);
      expect(calls).toEqual(['fields', 'custom', 'validate']);
      expect(validateEntry).toHaveBeenCalledWith({ draft, enforceRequired: true });
      expect(expandInvalidFields).toHaveBeenCalledWith({ draft });
    });

    test('can skip waiting for the field updates', async () => {
      vi.mocked(validateEntry).mockResolvedValue(true);

      expect(
        await validateAndRevealErrors({ draft, enforceRequired: false, awaitFieldUpdates: false }),
      ).toBe(true);
      expect(awaitPendingFieldUpdates).not.toHaveBeenCalled();
      expect(awaitCustomFieldValidations).toHaveBeenCalled();
      expect(validateEntry).toHaveBeenCalledWith({ draft, enforceRequired: false });
      expect(expandInvalidFields).not.toHaveBeenCalled();
    });
  });

  describe('hasInvalidFields()', () => {
    test('checks whether any field of a locale is invalid', () => {
      expect(hasInvalidFields(undefined)).toBe(false);
      expect(hasInvalidFields({})).toBe(false);
      expect(hasInvalidFields(/** @type {any} */ ({ title: { valid: true } }))).toBe(false);
      expect(
        hasInvalidFields(/** @type {any} */ ({ title: { valid: true }, body: { valid: false } })),
      ).toBe(true);
    });
  });

  describe('countInvalidFields()', () => {
    test('counts the invalid fields across the locales', () => {
      expect(countInvalidFields({})).toBe(0);
      expect(
        countInvalidFields(
          /** @type {any} */ ({
            en: { title: { valid: false }, body: { valid: true } },
            ja: { title: { valid: false }, body: { valid: false } },
            fr: {},
          }),
        ),
      ).toBe(3);
    });

    test('leaves out the errors about the whole entry', () => {
      expect(
        countInvalidFields(
          /** @type {any} */ ({ en: { title: { valid: false }, _entry: { valid: false } } }),
        ),
      ).toBe(1);
    });
  });

  describe('getEntryErrorMessages()', () => {
    test('lists each message once', () => {
      expect(getEntryErrorMessages(undefined)).toEqual([]);
      expect(
        getEntryErrorMessages(
          /** @type {any} */ ({
            en: { _entry: { validatorMessages: ['A', 'B'] }, title: { validatorMessages: ['C'] } },
            fr: { _entry: { validatorMessages: ['A'] } },
            de: {},
          }),
        ),
      ).toEqual(['A', 'B']);
    });
  });
});
