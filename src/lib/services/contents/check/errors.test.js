import { describe, expect, test } from 'vitest';

import { createErrorCollector } from './errors';

/** @type {any[]} */
const fields = [{ name: 'title' }, { name: 'author' }];

describe('createErrorCollector()', () => {
  test('keeps the first error of each key path and type', () => {
    const { add, getErrors } = createErrorCollector();

    add('title', 'tooLong', 'first');
    add('title', 'tooLong', 'second');
    add('title', 'tooShort', 'third');

    expect(getErrors(fields)).toEqual([
      { keyPath: 'title', type: 'tooLong', message: 'first' },
      { keyPath: 'title', type: 'tooShort', message: 'third' },
    ]);
  });

  test('sorts by top-level field, with the rest last', () => {
    const { add, getErrors } = createErrorCollector();

    add('', 'customError', 'entry');
    add('author.name', 'valueMissing', 'name');
    add('title', 'valueMissing', 'title');

    expect(getErrors(fields).map(({ keyPath }) => keyPath)).toEqual(['title', 'author.name', '']);
  });

  test('leaves out the errors below a missing or mismatched value', () => {
    const { add, addMissing, addMismatch, getErrors } = createErrorCollector();

    add('author.name', 'valueMissing', 'name');
    add('authorship', 'valueMissing', 'other');
    add('title.a', 'valueMissing', 'below');
    addMissing('author', fields[1]);
    addMismatch('title');
    addMismatch('date', 'Bad date');

    expect(getErrors(fields)).toEqual([
      {
        keyPath: 'title',
        type: 'typeMismatch',
        message: 'The value has the wrong type for this field.',
      },
      { keyPath: 'author', type: 'valueMissing', message: expect.any(String) },
      { keyPath: 'authorship', type: 'valueMissing', message: 'other' },
      { keyPath: 'date', type: 'typeMismatch', message: 'Bad date' },
    ]);
  });
});
