import { describe, expect, test } from 'vitest';

import {
  canShowChoice,
  canShowScalar,
  canShowValues,
  CHOICE_LIST_VALUE,
  CHOICE_NUMBER_VALUE,
  CHOICE_OBJECT_VALUE,
  CHOICE_PAIR_VALUE,
  CHOICE_TEXT_VALUE,
  fromChoiceValue,
  fromLinesValue,
  fromSelectValue,
  getSelectValues,
  isNumberPair,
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

describe('numbers and pairs', () => {
  test('isNumberPair() accepts two finite numbers only', () => {
    expect(isNumberPair([0, -1.5])).toBe(true);
    expect(isNumberPair([1])).toBe(false);
    expect(isNumberPair([1, 2, 3])).toBe(false);
    expect(isNumberPair([1, null])).toBe(false);
    expect(isNumberPair([1, '2'])).toBe(false);
    expect(isNumberPair([1, Infinity])).toBe(false);
    expect(isNumberPair('1,2')).toBe(false);
  });

  test('toChoiceValue() tells a number and a pair', () => {
    expect(toChoiceValue(5, { values: ['any'], number: true })).toBe(CHOICE_NUMBER_VALUE);
    expect(toChoiceValue('any', { values: ['any'], number: true })).toBe('any');
    expect(toChoiceValue([1, 2], { values: ['false'], pair: true })).toBe(CHOICE_PAIR_VALUE);
    expect(toChoiceValue(false, { values: ['false'], pair: true })).toBe('false');
  });

  test('toChoiceValue() treats the strings true and false as text', () => {
    expect(toChoiceValue('true', { values: ['true', 'false'], text: true })).toBe(
      CHOICE_TEXT_VALUE,
    );
    expect(toChoiceValue('false', { values: ['true', 'false'], text: true })).toBe(
      CHOICE_TEXT_VALUE,
    );
    expect(toChoiceValue(true, { values: ['true', 'false'], text: true })).toBe('true');
    // A list of strings only offers them as they are
    expect(toChoiceValue('true', { values: ['true'], text: true, strings: true })).toBe('true');
  });

  test('canShowChoice() tells whether a value can be shown unchanged', () => {
    const collapsed = { values: ['true', 'false', 'auto'] };

    [undefined, null, '', true, false, 'auto'].forEach((value) => {
      expect(canShowChoice(value, collapsed)).toBe(true);
    });
    ['true', 'other', 1, ['a'], { a: 1 }].forEach((value) => {
      expect(canShowChoice(value, collapsed)).toBe(false);
    });

    expect(canShowChoice({ a: 1 }, { definition: 'Options' })).toBe(true);
    expect(canShowChoice('YYYY', { values: ['true'], text: true })).toBe(true);
    expect(canShowChoice(['a'], { list: true })).toBe(true);
    expect(canShowChoice(1, { values: ['any'], number: true })).toBe(true);
    // A string spelled like what the list shows for another kind of value
    expect(canShowChoice('#', { values: ['any'], number: true })).toBe(false);
    expect(canShowChoice('[#,#]', { values: ['false'], pair: true })).toBe(false);
    expect(canShowChoice('#', { values: ['true'], text: true })).toBe(true);
    expect(canShowChoice(NaN, { values: ['any'], number: true })).toBe(false);
    expect(canShowChoice([1, 2], { pair: true })).toBe(true);
    expect(canShowChoice([1], { pair: true })).toBe(false);
    expect(canShowChoice(true, { values: ['false'], pair: true })).toBe(false);
    expect(canShowChoice(5, {})).toBe(false);
  });
});

describe('typed values', () => {
  test('canShowScalar() tells a value an input keeps the type of', () => {
    ['2024', 'true', '#', ' a ', 2024, -1.5, 0, true, false].forEach((value) => {
      expect(canShowScalar(value)).toBe(true);
    });
    ['', 'a\nb', NaN, Infinity, null, undefined, [], {}].forEach((value) => {
      expect(canShowScalar(value)).toBe(false);
    });
  });

  test('canShowValues() takes a list of values, or a single one if allowed', () => {
    expect(canShowValues(undefined)).toBe(true);
    expect(canShowValues(['', '2024', 2024, true])).toBe(true);
    expect(canShowValues(['a', null])).toBe(false);
    expect(canShowValues([['a']])).toBe(false);
    expect(canShowValues('a')).toBe(false);
    expect(canShowValues('a', true)).toBe(true);
    expect(canShowValues(null, true)).toBe(false);
  });

  test('toChoiceValue() keeps a blank string as text in a list', () => {
    expect(toChoiceValue('', { text: true })).toBe('');
    expect(toChoiceValue('', { text: true, keepBlank: true })).toBe(CHOICE_TEXT_VALUE);
  });
});
