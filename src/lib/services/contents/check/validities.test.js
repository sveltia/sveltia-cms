// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';

import { validatorRegistry } from '$lib/services/api/registries';
import { allEntries } from '$lib/services/contents';
import {
  registerCustomFieldInstance,
  resetCustomFieldValidation,
  triggerCustomFieldValidation,
} from '$lib/services/contents/draft/validate/custom-fields';
import { setUpCheck } from '$lib/test/content-check';

import { reportValidities } from './validities';

// The modules custom field validation loads aren’t the subject here
vi.mock('$lib/services/api/immutable', () => ({ loadImmutable: vi.fn() }));
vi.mock('$lib/services/contents/fields/custom/field-config', () => ({
  getFieldConfigMap: vi.fn(),
}));

/** @type {any[]} */
const fields = [
  { name: 'title', unique: true },
  { name: 'code', minlength: 3, pattern: ['^\\d+$', 'Digits only'] },
  { name: 'email', type: 'email' },
  { name: 'note' },
];

/**
 * Report two messages on a field.
 * @returns {Record<string, string[]>} Messages.
 */
const reportCode = () => ({ code: ['One.', 'Two.'] });
/**
 * Report a message about the whole entry.
 * @returns {string} Message.
 */
const reportEntry = () => 'Whole entry.';
/**
 * Reject any value, like a custom field’s `isValid()`.
 * @returns {boolean} Result.
 */
const reject = () => false;

describe('reportValidities()', () => {
  afterEach(() => {
    validatorRegistry.clear();
    resetCustomFieldValidation();
    allEntries.current = [];
  });

  test('reports each flag and validator message', async () => {
    validatorRegistry.add({ validate: reportCode });
    validatorRegistry.add({ validate: reportEntry });

    const data = { title: 'a', code: 'x', email: 'nope', note: '' };
    const { context, collector } = await setUpCheck(fields, data);

    await reportValidities({ context, replaced: new Set(['note']), collector });

    expect(collector.getErrors(context.draft.fields)).toEqual([
      { keyPath: 'code', type: 'tooShort', message: expect.stringContaining('at least') },
      { keyPath: 'code', type: 'patternMismatch', message: 'Digits only' },
      { keyPath: 'code', type: 'customError', message: 'One. Two.' },
      { keyPath: 'email', type: 'typeMismatch', message: 'Please enter a valid email.' },
      { keyPath: '', type: 'customError', message: 'Whole entry.' },
    ]);
  });

  test('leaves out duplicates and the results of an open editor', async () => {
    const data = { title: 'a', code: '123', email: 'a@example.com', note: 'x' };
    const { context, collector } = await setUpCheck(fields, data);

    allEntries.current = [
      // @ts-ignore
      {
        id: 'other',
        slug: 'other',
        subPath: 'other',
        locales: { _default: { slug: 'other', path: 'posts/other.md', content: { title: 'a' } } },
      },
    ];
    registerCustomFieldInstance({
      locale: '_default',
      keyPath: 'note',
      instance: { isValid: reject },
    });
    await triggerCustomFieldValidation({
      locale: '_default',
      keyPath: 'note',
      value: 'x',
      fieldConfig: /** @type {any} */ (fields[3]),
    });
    await reportValidities({ context, replaced: new Set(), collector });

    expect(collector.getErrors(context.draft.fields)).toEqual([]);
  });
});
