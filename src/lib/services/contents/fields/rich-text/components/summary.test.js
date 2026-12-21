import { describe, expect, test, vi } from 'vitest';

import {
  formatComponentSummary,
  getComponentDisplayValues,
  getComponentSummary,
} from '$lib/services/contents/fields/rich-text/components/summary';

vi.mock('$lib/services/config');

/** @type {import('$lib/types/public').Field[]} */
const fields = [
  { name: 'title', widget: 'string' },
  { name: 'date', widget: 'datetime' },
  { name: 'link', widget: 'object', fields: [{ name: 'url', widget: 'string' }] },
];

describe('formatComponentSummary()', () => {
  test('returns null without a template or values', () => {
    expect(formatComponentSummary({ values: { title: 'Hi' }, fields })).toBeNull();
    expect(formatComponentSummary({ template: '', values: { title: 'Hi' }, fields })).toBeNull();
    expect(formatComponentSummary({ template: '{{title}}', fields })).toBeNull();
  });

  test('returns a template without placeholders as is unless it’s blank', () => {
    expect(formatComponentSummary({ template: ' Icon ', fields })).toBe('Icon');
    expect(formatComponentSummary({ template: ' ', values: { title: 'Hi' }, fields })).toBeNull();
  });

  test('replaces placeholders with the values', () => {
    expect(
      formatComponentSummary({
        template: '{{title}} ({{link.url}})',
        values: { title: 'Hi', link: { url: 'https://x.y' } },
        fields,
      }),
    ).toBe('Hi (https://x.y)');
  });

  test('accepts the `fields.` prefix', () => {
    expect(
      formatComponentSummary({ template: '{{fields.title}}', values: { title: 'Hi' }, fields }),
    ).toBe('Hi');
  });

  test('applies transformations', () => {
    expect(
      formatComponentSummary({ template: '{{title | upper}}', values: { title: 'hi' }, fields }),
    ).toBe('HI');
    expect(
      formatComponentSummary({
        template: "{{date | date('YYYY', 'utc')}}",
        values: { date: '2026-09-12T00:00:00Z' },
        fields,
      }),
    ).toBe('2026');
  });

  test('resolves the placeholders in transformation arguments', () => {
    const template = "{{title | ternary('{{link.url | upper}}', 'none')}}";

    expect(
      formatComponentSummary({
        template,
        values: { title: 'Hi', link: { url: 'https://x.y' } },
        fields,
      }),
    ).toBe('HTTPS://X.Y');
    expect(
      formatComponentSummary({
        template: "{{title | ternary('{{link.url}}', 'none')}}",
        values: { title: 'Hi' },
        fields,
      }),
    ).toBeNull();
  });

  test('treats missing values as empty', () => {
    expect(
      formatComponentSummary({
        template: '{{title}}!{{link.url}}',
        values: { title: 'Hi' },
        fields,
      }),
    ).toBe('Hi!');
  });

  test('returns null when every placeholder is empty and only literal text remains', () => {
    expect(
      formatComponentSummary({ template: '{{title}} — {{link.url}}', values: {}, fields }),
    ).toBeNull();
  });

  test('trims the result', () => {
    expect(
      formatComponentSummary({ template: '  {{title}}  ', values: { title: 'Hi' }, fields }),
    ).toBe('Hi');
  });

  test('returns null when the result is blank', () => {
    expect(
      formatComponentSummary({ template: '{{title}}', values: { title: '   ' }, fields }),
    ).toBeNull();
  });
});

describe('getComponentSummary()', () => {
  test('prefers the formatted summary template', () => {
    expect(
      getComponentSummary({ fields, template: '{{title}}!', currentValues: { title: 'Hi' } }),
    ).toBe('Hi!');
  });

  test('falls back to the first string field, never to a label', () => {
    expect(getComponentSummary({ fields, currentValues: { title: ' Hi ' } })).toBe('Hi');
    expect(getComponentSummary({ fields, template: '{{url}}', values: { title: 'Doc' } })).toBe(
      'Doc',
    );
    expect(getComponentSummary({ fields, currentValues: { title: ' ' } })).toBe('');
    expect(getComponentSummary({ fields })).toBe('');
    expect(
      getComponentSummary({ fields: [{ name: 'date', widget: 'datetime' }], values: {} }),
    ).toBe('');
  });

  test('uses a text field or a field without a widget', () => {
    expect(
      getComponentSummary({ fields: [{ name: 'body', widget: 'text' }], values: { body: 'Text' } }),
    ).toBe('Text');
    expect(getComponentSummary({ fields: [{ name: 'body' }], values: { body: 'Text' } })).toBe(
      'Text',
    );
  });

  test('uses the values from the document until the draft has some', () => {
    expect(getComponentSummary({ fields, currentValues: {}, values: { title: 'Doc' } })).toBe(
      'Doc',
    );
    expect(
      getComponentSummary({ fields, currentValues: { title: 'Draft' }, values: { title: 'Doc' } }),
    ).toBe('Draft');
  });
});

describe('getComponentDisplayValues()', () => {
  test('prefers the values in the draft once it has some', () => {
    const values = { title: 'From Document' };

    expect(getComponentDisplayValues({ fields, values })).toBe(values);
    expect(getComponentDisplayValues({ fields, currentValues: {}, values })).toBe(values);

    const currentValues = { title: 'From Draft' };

    expect(getComponentDisplayValues({ fields, currentValues, values })).toBe(currentValues);
  });
});
