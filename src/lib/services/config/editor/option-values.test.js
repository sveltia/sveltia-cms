import { describe, expect, test } from 'vitest';

import {
  CHOICE_LIST_VALUE,
  CHOICE_OBJECT_VALUE,
  CHOICE_TEXT_VALUE,
  fromChoiceValue,
  fromLinesValue,
  fromSelectValue,
  getSelectValues,
  isSupersededOption,
  toChoiceValue,
  toLinesValue,
  toSelectValue,
} from './option-values';

describe('select values', () => {
  test('getSelectValues() offers true and false for a boolean', () => {
    expect(getSelectValues({ kind: 'boolean' })).toEqual(['true', 'false']);
    expect(getSelectValues({ kind: 'select', values: ['a'] })).toEqual(['a']);
    expect(getSelectValues({ kind: 'select' })).toEqual([]);
  });

  test('toSelectValue() shows a value in the list', () => {
    expect(toSelectValue('a')).toBe('a');
    expect(toSelectValue(true)).toBe('true');
    expect(toSelectValue(false)).toBe('false');
    expect(toSelectValue(undefined)).toBe('');
    expect(toSelectValue({ name: 'x' })).toBe('');
  });

  test('fromSelectValue() reads the chosen value', () => {
    expect(fromSelectValue('select', 'a')).toBe('a');
    expect(fromSelectValue('boolean', 'true')).toBe(true);
    expect(fromSelectValue('boolean', 'false')).toBe(false);
    expect(fromSelectValue('boolean', '')).toBeUndefined();
  });
});

describe('choice values', () => {
  test('toChoiceValue() shows an object, a boolean or a string', () => {
    const input = { values: ['simple', 'true', 'false'] };

    expect(toChoiceValue({ locales: ['en'] }, input)).toBe(CHOICE_OBJECT_VALUE);
    expect(toChoiceValue(true, input)).toBe('true');
    expect(toChoiceValue('simple', input)).toBe('simple');
    expect(toChoiceValue(undefined, input)).toBe('');
    expect(toChoiceValue('{{slug}}', {})).toBe('{{slug}}');
  });

  test('toChoiceValue() shows a list of strings as a list when one can be entered', () => {
    expect(toChoiceValue(['title', 'image'], { list: true })).toBe(CHOICE_LIST_VALUE);
    expect(toChoiceValue([], { list: true })).toBe(CHOICE_LIST_VALUE);
    expect(toChoiceValue([1], { list: true })).toBe('');
    expect(toChoiceValue(['title'], {})).toBe('');
  });

  test('toChoiceValue() shows any text the list doesn’t offer as text', () => {
    const input = { values: ['simple'], text: true };

    expect(toChoiceValue('{{slug}}', input)).toBe(CHOICE_TEXT_VALUE);
    expect(toChoiceValue('simple', input)).toBe('simple');
    expect(toChoiceValue('', input)).toBe('');
  });

  test('fromChoiceValue() reads an object, a boolean or a string', () => {
    expect(fromChoiceValue(CHOICE_OBJECT_VALUE)).toEqual({});
    expect(fromChoiceValue('true')).toBe(true);
    expect(fromChoiceValue('false')).toBe(false);
    expect(fromChoiceValue('simple')).toBe('simple');
    expect(fromChoiceValue('')).toBeUndefined();
  });
});

describe('lines values', () => {
  test('toLinesValue() shows a list of strings, one per line', () => {
    expect(toLinesValue(undefined)).toBe('');
    expect(toLinesValue(['a', 'b'])).toBe('a\nb');
    expect(toLinesValue([])).toBe('');
    expect(toLinesValue([{ label: 'A', value: 'a' }])).toBeUndefined();
    expect(toLinesValue('a')).toBeUndefined();
    // Editing these would lose or change them
    expect(toLinesValue(['', 'a'])).toBeUndefined();
    expect(toLinesValue([' a'])).toBeUndefined();
    expect(toLinesValue(['a\nb'])).toBeUndefined();
  });

  test('fromLinesValue() reads the lines, skipping blank ones', () => {
    expect(fromLinesValue(' a \r\n\nb\n')).toEqual(['a', 'b']);
    expect(fromLinesValue(' \n')).toBeUndefined();
    expect(fromLinesValue('')).toBeUndefined();
  });
});

describe('isSupersededOption()', () => {
  test('leaves out the single-collection options of a field with `collections`', () => {
    const values = { collections: ['posts'] };

    expect(isSupersededOption('RelationField', 'collection', values)).toBe(true);
    expect(isSupersededOption('RelationField', 'file', values)).toBe(true);
    expect(isSupersededOption('RelationField', 'value_field', values)).toBe(false);
    expect(isSupersededOption('StringField', 'collection', values)).toBe(false);
  });

  test('keeps them without `collections`, or once they are set', () => {
    expect(isSupersededOption('RelationField', 'collection', {})).toBe(false);
    expect(
      isSupersededOption('RelationField', 'collection', {
        collections: ['posts'],
        collection: 'pages',
      }),
    ).toBe(false);
  });
});
