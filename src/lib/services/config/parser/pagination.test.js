import { describe, expect, test, vi } from 'vitest';

import { parsePagination } from '$lib/services/config/parser/pagination';
import { addMessage } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };
/** @type {any} */
const context = { cmsConfig: {} };

describe('parsePagination()', () => {
  test.each([
    undefined,
    true,
    false,
    {},
    { per_page: 1 },
    { per_page: 50 },
    // Reported against the JSON schema
    { per_page: '50' },
  ])('accepts %o', (value) => {
    parsePagination({ value: /** @type {any} */ (value), context, collectors });
    expect(addMessage).not.toHaveBeenCalled();
  });

  test.each([0, -5, 2.5, NaN])('reports a `per_page` of %s', (perPage) => {
    parsePagination({ value: { per_page: perPage }, context, collectors });
    expect(addMessage).toHaveBeenCalledExactlyOnceWith({
      strKey: 'invalid_pagination_per_page',
      context,
      collectors,
    });
  });
});
