import { describe, expect, test, vi } from 'vitest';

import {
  getSingleTagName,
  isTemplateKey,
  METADATA_TEMPLATE_TAGS,
  normalizeViewKey,
} from './template-keys';

vi.mock('$lib/services/contents/entry/fields', () => ({
  /**
   * Get a field, if it’s one of those defined here.
   * @param {{ keyPath: string }} args Arguments.
   * @returns {object | undefined} Field.
   */
  getField: ({ keyPath }) => {
    if (keyPath === 'event.start') {
      return {
        _dateTimeFields: ['datetime', 'timezone'],
        fields: [
          { name: 'zone', _dateTimeProperty: 'timezone' },
          { name: 'at', _dateTimeProperty: 'datetime' },
        ],
      };
    }

    return ['date', 'slug', 'dirname', 'author.name', 'author'].includes(keyPath) ? {} : undefined;
  },
}));

test('METADATA_TEMPLATE_TAGS', () => {
  expect(METADATA_TEMPLATE_TAGS).toEqual(['dirname', 'filename', 'extension', 'locales']);
});

describe('Test isTemplateKey()', () => {
  test('tells a template from a field name or a special key', () => {
    expect(isTemplateKey('{{locales}}')).toBe(true);
    expect(isTemplateKey('Path: {{dirname}}/{{filename}}')).toBe(true);
    expect(isTemplateKey('title')).toBe(false);
    expect(isTemplateKey('commit_date')).toBe(false);
    expect(isTemplateKey('{{}}')).toBe(false);
  });
});

describe('Test getSingleTagName()', () => {
  test('names the only tag of a template', () => {
    expect(getSingleTagName('{{locales}}')).toBe('locales');
    expect(getSingleTagName('{{ fields.author.name }}')).toBe('author.name');
    expect(getSingleTagName('{{date | date("YYYY")}}')).toBeUndefined();
    expect(getSingleTagName('{{dirname}}/{{filename}}')).toBeUndefined();
  });
});

describe('Test normalizeViewKey()', () => {
  test.each([
    ['date', 'date'],
    ['{{date}}', 'date'],
    ['{{ fields.date }}', 'date'],
    ['{{author.name}}', 'author.name'],
    // A DateTime field with the `fields` option stands for its date
    ['{{event.start}}', 'event.start.at'],
    ['{{fields.event.start}}', 'event.start.at'],
    ['{{slug}}', 'slug'],
    ['{{commit_date}}', 'commit_date'],
    ['{{commit_author}}', 'commit_author'],
    ['{{fields.dirname}}', 'dirname'],
    // These stay templates
    ['{{fields.slug}}', '{{fields.slug}}'],
    ['{{dirname}}', '{{dirname}}'],
    ['{{filename}}', '{{filename}}'],
    ['{{extension}}', '{{extension}}'],
    ['{{locales}}', '{{locales}}'],
    ['{{title}}', '{{title}}'],
    ['{{author.@name}}', '{{author.@name}}'],
    ["{{date | date('YYYY')}}", "{{date | date('YYYY')}}"],
    ['{{date}}-{{date}}', '{{date}}-{{date}}'],
  ])('%s → %s', (key, expected) => {
    expect(normalizeViewKey('posts', key)).toBe(expected);
  });
});
