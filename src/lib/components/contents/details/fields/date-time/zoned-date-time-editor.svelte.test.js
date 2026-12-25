import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { validateEntry } from '$lib/services/contents/draft/validate';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

const NY = 'America/New_York';
const TOKYO = 'Asia/Tokyo';

/**
 * Render the field.
 * @param {object} [args] Arguments.
 * @param {Record<string, any>} [args.options] Field options.
 * @param {Record<string, any>} [args.values] Flattened values.
 * @param {any} [args.timeZone] Time zone subfield options.
 * @returns {Promise<{ draft: any, values: any, container: HTMLElement }>} Draft, values and
 * container.
 */
const renderField = async ({ options = {}, values = { start: null }, timeZone = {} } = {}) => {
  const rawField = {
    name: 'start',
    label: 'Start',
    widget: 'datetime',
    input_timezone: NY,
    fields: ['datetime', { name: 'tz', property: 'timezone', label: 'Time Zone', ...timeZone }],
    ...options,
  };

  await initTestConfig({
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        fields: [/** @type {any} */ (structuredClone(rawField))],
      },
    ],
  });

  const fieldConfig = expandDateTimeField(rawField);
  const draft = createMockDraft({ fields: [fieldConfig], values: { _default: values } });

  const { container } = await renderWithDraft(FieldEditor, {
    draft,
    props: { locale: '_default', keyPath: 'start', typedKeyPath: 'start', fieldConfig },
  });

  return { draft, values: draft.currentValues._default, container };
};

/**
 * Get the date input.
 * @param {HTMLElement} container Container.
 * @returns {HTMLInputElement} Input.
 */
const getInput = (container) =>
  /** @type {HTMLInputElement} */ (container.querySelector('input[type="datetime-local"]'));

/**
 * Type a date into the input.
 * @param {HTMLElement} container Container.
 * @param {string} value Value.
 */
const enterDate = (container, value) => {
  const input = getInput(container);

  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

/**
 * Get the time zone dropdown.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const dropdown = () => page.getByRole('combobox', { name: 'Time Zone' });

/**
 * Pick a time zone in the dropdown.
 * @param {RegExp} name Option label.
 */
const pick = async (name) => {
  await userEvent.click(dropdown());
  await userEvent.click(page.getByRole('option', { name }));
};

const filled = { 'start.datetime': '2027-03-01T14:30:00-05:00', 'start.tz': NY };

describe('ZonedDateTimeEditor', () => {
  test('keeps the wall-clock time when another zone is picked', async () => {
    const { values, container } = await renderField({ values: { ...filled } });

    await expect.element(dropdown()).toMatchTextContent('(-05:00) America/New York');
    expect(getInput(container).value).toBe('2027-03-01T14:30');

    await pick(/Asia\/Tokyo/);

    await expect.poll(() => values['start.datetime']).toBe('2027-03-01T14:30:00+09:00');
    expect(values['start.tz']).toBe(TOKYO);
    expect(getInput(container).value).toBe('2027-03-01T14:30');
    await expect.element(dropdown()).toMatchTextContent('(+09:00) Asia/Tokyo');
  });

  test('fills in the initial zone with the first date', async () => {
    const { values, container } = await renderField({ options: { required: false } });

    await expect.element(dropdown()).not.toMatchTextContent('New York');
    enterDate(container, '2027-03-01T14:30');

    await expect.poll(() => values['start.tz']).toBe(NY);
    expect(values['start.datetime']).toBe('2027-03-01T14:30:00-05:00');
    expect(values).not.toHaveProperty('start');
  });

  test('keeps the zone picked before there is a date out of the draft', async () => {
    const { values, container } = await renderField({ options: { required: false } });

    await pick(/Asia\/Tokyo/);
    await expect.element(dropdown()).toMatchTextContent('Asia/Tokyo');
    expect({ ...values }).toEqual({ start: null });

    // Leaving the date input doesn’t lose the pick
    getInput(container).focus();
    getInput(container).blur();
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
    await expect.element(dropdown()).toMatchTextContent('Asia/Tokyo');

    enterDate(container, '2027-03-01T14:30');
    await expect.poll(() => values['start.datetime']).toBe('2027-03-01T14:30:00+09:00');
    expect(values['start.tz']).toBe(TOKYO);
  });

  test('forgets the picked zone once it has gone with a date', async () => {
    const { values, container } = await renderField({ options: { required: false } });

    await pick(/Asia\/Tokyo/);
    enterDate(container, '2027-03-01T14:30');
    await expect.poll(() => values['start.tz']).toBe(TOKYO);

    await userEvent.click(page.getByRole('button', { name: 'Clear' }));
    await expect.poll(() => ({ ...values })).toEqual({ start: null });
    await expect.element(dropdown()).not.toMatchTextContent('Tokyo');

    enterDate(container, '2027-03-02T14:30');
    await expect.poll(() => values['start.tz']).toBe(NY);
  });

  test('replaces a zone the file stored without a date', async () => {
    const { values } = await renderField({
      options: { required: false },
      values: { 'start.datetime': '', 'start.tz': NY },
    });

    await pick(/Asia\/Tokyo/);

    await expect.poll(() => values['start.tz']).toBe(TOKYO);
    expect(values['start.datetime']).toBe('');
  });

  test('clears the zone along with the date', async () => {
    const { values } = await renderField({
      options: { required: false },
      values: { ...filled },
    });

    await userEvent.click(page.getByRole('button', { name: 'Clear' }));

    await expect.poll(() => ({ ...values })).toEqual({ start: null });
    await expect.element(dropdown()).not.toMatchTextContent('New York');
  });

  test('keeps the zone while the date is retyped', async () => {
    const { values, container } = await renderField({
      options: { required: false },
      values: { 'start.datetime': '2027-03-01T14:30:00+09:00', 'start.tz': TOKYO },
    });

    getInput(container).focus();
    enterDate(container, '');
    await expect.poll(() => ({ ...values })).toEqual({ start: null });

    enterDate(container, '2027-03-02T14:30');
    await expect.poll(() => values['start.tz']).toBe(TOKYO);
    expect(values['start.datetime']).toBe('2027-03-02T14:30:00+09:00');
  });

  test('forgets the zone of a cleared date once the input is left', async () => {
    const { values, container } = await renderField({
      options: { required: false },
      values: { 'start.datetime': '2027-03-01T14:30:00+09:00', 'start.tz': TOKYO },
    });

    getInput(container).focus();
    enterDate(container, '');
    await expect.poll(() => ({ ...values })).toEqual({ start: null });
    getInput(container).blur();
    // The input is synced with the value once it has lost focus
    await new Promise((resolve) => {
      setTimeout(resolve);
    });

    enterDate(container, '2027-03-02T14:30');
    await expect.poll(() => values['start.tz']).toBe(NY);
  });

  test('keeps the zone empty while a date without one is retyped', async () => {
    const { values, container } = await renderField({
      options: { required: false },
      values: { 'start.datetime': '2027-03-01T14:30:00', 'start.tz': '' },
    });

    getInput(container).focus();
    enterDate(container, '');
    await expect.poll(() => ({ ...values })).toEqual({ start: null });
  });

  test('keeps the zone while the focus moves to the Now button', async () => {
    const { values, container } = await renderField({
      options: { required: false },
      values: { 'start.datetime': '2027-03-01T14:30:00+09:00', 'start.tz': TOKYO },
    });

    getInput(container).focus();
    enterDate(container, '');
    await expect.poll(() => ({ ...values })).toEqual({ start: null });
    /** @type {HTMLButtonElement} */ (page.getByRole('button', { name: 'Now' }).element()).focus();

    enterDate(container, '2027-03-02T14:30');
    await expect.poll(() => values['start.tz']).toBe(TOKYO);
  });

  test('writes nothing on opening, even for a legacy zone name', async () => {
    const values = { 'start.datetime': '2027-03-01T14:30:00+05:30', 'start.tz': 'Asia/Calcutta' };
    const result = await renderField({ values: { ...values } });

    await expect.element(dropdown()).toMatchTextContent('Asia/Kolkata');
    await userEvent.click(dropdown());
    await expect.element(page.getByRole('option', { name: /Kolkata/ })).toBeVisible();
    expect({ ...result.values }).toEqual(values);
  });

  test('leaves a date without a zone alone, showing an empty dropdown', async () => {
    const values = { 'start.datetime': '2027-03-01T14:30:00', 'start.tz': '' };
    const result = await renderField({ values: { ...values } });

    await expect.element(dropdown()).not.toMatchTextContent('New York');
    expect({ ...result.values }).toEqual(values);
  });

  test('offers only the configured zones, and a stored one that isn’t listed', async () => {
    await renderField({
      timeZone: { options: [NY, TOKYO], hint: 'Where it is' },
      values: { 'start.datetime': '2027-03-01T14:30:00+01:00', 'start.tz': 'Europe/Paris' },
    });

    await expect.element(page.getByText('Where it is')).toBeVisible();
    await userEvent.click(dropdown());
    await expect.element(page.getByRole('option')).toHaveLength(3);
  });

  test('filters the zones by city', async () => {
    await renderField({ values: { ...filled } });

    await userEvent.click(dropdown());
    await userEvent.fill(page.getByRole('searchbox'), 'tokyo');

    await expect.element(page.getByRole('option')).toHaveLength(1);
    await expect.element(page.getByRole('option', { name: /Tokyo/ })).toBeVisible();
  });

  test('can’t be changed when the field is read-only', async () => {
    const { container } = await renderField({
      options: { readonly: true },
      values: { ...filled },
    });

    await expect.element(dropdown()).toHaveAttribute('aria-readonly', 'true');
    expect(getInput(container).readOnly).toBe(true);
  });

  test('keeps the zone read-only when only the zone is', async () => {
    const { container } = await renderField({
      timeZone: { readonly: true },
      values: { ...filled },
    });

    await expect.element(dropdown()).toHaveAttribute('aria-readonly', 'true');
    expect(getInput(container).readOnly).toBe(false);
  });

  test('has only the date input without a time zone', async () => {
    const { values, container } = await renderField({
      options: { fields: ['datetime'], required: false },
    });

    await expect.element(page.getByRole('combobox')).not.toBeInTheDocument();
    enterDate(container, '2027-03-01T14:30');
    await expect.poll(() => values['start.datetime']).toBe('2027-03-01T14:30:00-05:00');
  });

  test('reports a missing date on the date', async () => {
    const { draft, container } = await renderField({
      values: { 'start.datetime': '', 'start.tz': '' },
    });

    await expect(validateEntry({ draft })).resolves.toBe(false);

    await expect.element(page.getByRole('alert')).toBeVisible();
    expect(container.querySelector('[data-key-path="start.datetime"] [role="alert"]')).toBeTruthy();
  });

  test('compares the date with `min` in the picked zone', async () => {
    const { draft } = await renderField({
      options: { min: '2027-03-01T12:00' },
      values: { 'start.datetime': '2027-03-01T11:00:00+09:00', 'start.tz': TOKYO },
    });

    await expect(validateEntry({ draft })).resolves.toBe(false);

    expect(draft.validities._default['start.datetime']?.rangeUnderflow).toBe(true);
  });
});
