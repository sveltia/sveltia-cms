import { beforeEach, describe, expect, test, vi } from 'vitest';

import { checkLocaleTag, checkUnsupportedTags } from './template-tags';
import { addMessage } from './validator';

vi.mock('./validator');

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };

/** @type {any} */
const context = {
  cmsConfig: {},
  collection: { name: 'posts', folder: 'content/posts', fields: [] },
};

describe('checkLocaleTag()', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  test('should report the locale tag without i18n', () => {
    checkLocaleTag({ template: '{{locale}}', strKey: 'key', context, collectors });
    expect(addMessage).toHaveBeenCalledExactlyOnceWith({ strKey: 'key', context, collectors });
  });

  test('should ignore other templates and contexts', () => {
    checkLocaleTag({ template: 42, strKey: 'key', context, collectors });
    checkLocaleTag({ template: '{{uuid}}', strKey: 'key', context, collectors });
    checkLocaleTag({ template: '{{locale}}', strKey: 'key', context: {}, collectors });
    expect(addMessage).not.toHaveBeenCalled();
  });
});

describe('checkUnsupportedTags()', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  test.each([
    ['year', 'YYYY'],
    ['month', 'MM'],
    ['day', 'DD'],
    ['hour', 'HH'],
    ['minute', 'mm'],
    ['second', 'ss'],
  ])('should suggest the date transformation for %s', (name, format) => {
    checkUnsupportedTags({
      widget: 'Hidden',
      templates: [['default', `{{${name}}}`]],
      context,
      collectors,
    });
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({ suggestion: `{{datetime | date('${format}')}}` }),
      }),
    );
  });
});
