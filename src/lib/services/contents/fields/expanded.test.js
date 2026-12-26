import { expect, test } from 'vitest';

import { convertExpandedValues } from './expanded';

/**
 * @import { Field } from '$lib/types/public';
 */

const fields = /** @type {Field[]} */ (
  /** @type {unknown} */ ([
    {
      name: 'cover',
      widget: 'object',
      _imageFields: true,
      fields: [{ name: 'src', widget: 'image', _imageProperty: 'src' }],
    },
    {
      name: 'start',
      widget: 'object',
      _dateTimeFields: true,
      fields: [{ name: 'datetime', widget: 'datetime', _dateTimeProperty: 'datetime' }],
    },
  ])
);

test('convertExpandedValues()', () => {
  expect(convertExpandedValues({ cover: 'a.png', start: '2027-03-01T14:30' }, fields)).toEqual({
    cover: { src: 'a.png' },
    start: { datetime: '2027-03-01T14:30' },
  });

  const values = { cover: { src: 'a.png' }, start: { datetime: '2027-03-01T14:30' } };

  expect(convertExpandedValues(values, fields)).toBe(values);
});
