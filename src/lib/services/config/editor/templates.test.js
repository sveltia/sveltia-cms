import { describe, expect, test } from 'vitest';

import { canListTemplates, getTemplateChoices } from './templates';

/**
 * @import { EntryTemplate } from '$lib/types/private';
 */

/** @type {EntryTemplate[]} */
const TEMPLATES = [
  { id: 'interview', collectionName: 'posts', label: 'Interview', content: {} },
  { id: 'review', collectionName: 'posts', label: 'review', content: {} },
];

describe('canListTemplates', () => {
  test('lists the templates of a collection that has some', () => {
    expect(canListTemplates(TEMPLATES, undefined)).toBe(true);
    expect(canListTemplates(TEMPLATES, '')).toBe(true);
    expect(canListTemplates(TEMPLATES, 'missing')).toBe(true);
  });

  test('takes text without templates, so another ID can be entered', () => {
    expect(canListTemplates([], 'missing')).toBe(false);
    expect(canListTemplates([], undefined)).toBe(false);
    expect(canListTemplates([], '')).toBe(false);
  });

  test('leaves a value that isn’t a string to the text input', () => {
    expect(canListTemplates(TEMPLATES, 1)).toBe(false);
    expect(canListTemplates(TEMPLATES, null)).toBe(false);
  });
});

describe('getTemplateChoices', () => {
  const choices = [
    { value: 'interview', label: 'Interview (interview)' },
    { value: 'review', label: 'review' },
  ];

  test('shows the ID along with a different label', () => {
    expect(getTemplateChoices(TEMPLATES, undefined)).toEqual(choices);
    expect(getTemplateChoices(TEMPLATES, 'review')).toEqual(choices);
    expect(getTemplateChoices(TEMPLATES, '')).toEqual(choices);
  });

  test('adds an ID matching no template', () => {
    expect(getTemplateChoices(TEMPLATES, 'missing')).toEqual([
      ...choices,
      { value: 'missing', label: 'missing' },
    ]);
  });
});
