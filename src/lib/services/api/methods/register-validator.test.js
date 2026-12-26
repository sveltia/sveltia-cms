import { afterEach, describe, expect, test } from 'vitest';

import { validatorRegistry } from '$lib/services/api/registries';

import { registerValidator } from './register-validator';

/**
 * A validator that reports nothing.
 * @returns {undefined} Nothing.
 */
const validate = () => undefined;

describe('registerValidator()', () => {
  afterEach(() => {
    validatorRegistry.clear();
  });

  test('registers a validator for all collections', () => {
    registerValidator({ validate });

    expect([...validatorRegistry]).toEqual([{ collection: undefined, file: undefined, validate }]);
  });

  test('registers several validators for a collection and a file', () => {
    registerValidator({ collection: 'events', validate });
    registerValidator({ collection: '_singletons', file: 'about', validate });

    expect([...validatorRegistry]).toEqual([
      { collection: 'events', file: undefined, validate },
      { collection: '_singletons', file: 'about', validate },
    ]);
  });

  test('rejects anything but an object', () => {
    [undefined, null, 'x', validate, []].forEach((arg) => {
      expect(() => registerValidator(/** @type {any} */ (arg))).toThrow(TypeError);
    });

    expect(validatorRegistry.size).toBe(0);
  });

  test('rejects invalid options', () => {
    expect(() => registerValidator(/** @type {any} */ ({}))).toThrow('`validate`');
    expect(() => registerValidator({ collection: '', validate })).toThrow('`collection`');
    expect(() => registerValidator(/** @type {any} */ ({ collection: 1, validate }))).toThrow(
      '`collection`',
    );
    expect(() => registerValidator({ collection: 'a', file: '', validate })).toThrow('`file`');
    expect(() => registerValidator({ file: 'about', validate })).toThrow(
      'requires the `collection` option',
    );
    expect(validatorRegistry.size).toBe(0);
  });
});
