import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import ZonedDateTimePreview from './zoned-date-time-preview.svelte';

/**
 * Render the preview.
 * @param {Record<string, any>} values Flattened values.
 * @param {any[]} [fields] `fields` option.
 * @returns {Promise<void>} Promise.
 */
const renderPreview = async (values, fields = ['datetime', 'timezone']) => {
  const fieldConfig = expandDateTimeField({ name: 'start', widget: 'datetime', fields });
  const draft = createMockDraft({ fields: [fieldConfig], values: { _default: values } });

  await renderWithDraft(ZonedDateTimePreview, {
    draft,
    props: { locale: '_default', keyPath: 'start', typedKeyPath: 'start', fieldConfig },
  });
};

describe('ZonedDateTimePreview', () => {
  test('shows the date in its zone', async () => {
    await renderPreview({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.timezone': 'Asia/Tokyo',
    });

    await expect.element(page.getByRole('paragraph')).toMatchTextContent(/2:30.PM/);
    await expect.element(page.getByRole('paragraph')).toMatchTextContent('(+09:00) Tokyo');
  });

  test('shows a date without a zone as a plain DateTime field does', async () => {
    await renderPreview({ 'start.datetime': '2027-03-01' }, ['datetime']);

    await expect.element(page.getByRole('paragraph')).toMatchTextContent('2027');
  });

  test('shows nothing without a date', async () => {
    await renderPreview({ start: null });

    await expect.element(page.getByRole('paragraph')).not.toBeInTheDocument();
  });
});
