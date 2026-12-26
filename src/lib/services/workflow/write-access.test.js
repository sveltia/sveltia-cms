import { afterEach, describe, expect, test } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { isContributorRestricted } from '$lib/services/workflow/write-access';

describe('isContributorRestricted()', () => {
  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
  });

  test('doesn’t hold a maintainer back', () => {
    expect(isContributorRestricted()).toBe(false);
  });

  test('holds a contributor back outside a change set only', () => {
    forkedRepository.current = { owner: 'contributor', repo: 'site' };
    expect(isContributorRestricted()).toBe(true);

    changeSet.current = { id: 'a', branch: 'cms/contributor/site/=changes/a' };
    expect(isContributorRestricted()).toBe(false);
  });
});
