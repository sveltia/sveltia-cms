import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { deployments, deployPollTimedOut, productionSHA } from '$lib/services/deployments';
import {
  getBranchPreviewControl,
  getPreviewLinkControl,
  resolveEntryPreviewLink,
} from '$lib/services/deployments/control';
import { getEntryPreviewLink } from '$lib/services/deployments/link';
import { canResolveDeployments } from '$lib/services/deployments/resolve';

vi.mock('$lib/services/deployments/link', async (importOriginal) => {
  /** @type {typeof import('$lib/services/deployments/link')} */
  const actual = await importOriginal();

  return { ...actual, getEntryPreviewLink: vi.fn() };
});

vi.mock('$lib/services/deployments/resolve', () => ({
  canResolveDeployments: vi.fn(() => true),
}));

/**
 * @import { EntryPreviewLink } from '$lib/types/private';
 */

const entry = /** @type {any} */ ({ slug: 'hello' });
const collection = /** @type {any} */ ({ name: 'posts' });
const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'abc' });
const deployMap = { def: { state: /** @type {const} */ ('pending'), checkedTime: 0 } };

/**
 * Build a resolved link.
 * @param {Partial<EntryPreviewLink>} [overrides] Properties to override.
 * @returns {EntryPreviewLink} Link.
 */
const createLink = (overrides = {}) => ({
  url: 'https://example.com/posts/hello',
  state: 'unknown',
  isDeployPreview: false,
  awaitingPreview: false,
  pingable: true,
  ...overrides,
});

describe('resolveEntryPreviewLink()', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ _baseURL: 'https://example.com' });
    deployments.current = deployMap;
    productionSHA.current = 'def';
    deployPollTimedOut.current = true;
  });

  test('follows the deploy state by default', () => {
    resolveEntryPreviewLink({ entry, locale: 'en', collection });

    expect(getEntryPreviewLink).toHaveBeenCalledWith({
      entry,
      locale: 'en',
      collection,
      deployments: deployMap,
      productionSHA: 'def',
      pollTimedOut: true,
    });
  });

  test('leaves the deploy state out for a published entry on the configured site', () => {
    resolveEntryPreviewLink({ entry, locale: 'en', collection, trackDeployState: false });

    expect(getEntryPreviewLink).toHaveBeenCalledWith({
      entry,
      locale: 'en',
      collection,
      deployments: {},
      productionSHA: '',
      pollTimedOut: false,
    });
  });

  test('always follows the deploy state of an unpublished entry', () => {
    resolveEntryPreviewLink({
      entry,
      locale: 'en',
      collection,
      pullRequest,
      trackDeployState: false,
    });

    expect(getEntryPreviewLink).toHaveBeenCalledWith(
      expect.objectContaining({ pullRequest, deployments: deployMap, productionSHA: 'def' }),
    );
  });

  test('follows the deploy state without `site_url`, as the deployment’s URL stands in', () => {
    cmsConfig.current = /** @type {any} */ ({ _baseURL: '' });
    resolveEntryPreviewLink({ entry, locale: 'en', collection, trackDeployState: false });
    expect(getEntryPreviewLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ deployments: deployMap, productionSHA: 'def' }),
    );

    cmsConfig.current = undefined;
    resolveEntryPreviewLink({ entry, locale: 'en', collection, trackDeployState: false });
    expect(getEntryPreviewLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ deployments: deployMap, productionSHA: 'def' }),
    );
  });
});

describe('getPreviewLinkControl()', () => {
  test('links to the live site', () => {
    expect(getPreviewLinkControl(createLink())).toEqual({
      disabled: false,
      labelKey: 'view_on_live_site',
      descriptionKey: undefined,
    });
  });

  test('links to a deploy preview, describing a build that isn’t finished', () => {
    expect(getPreviewLinkControl(createLink({ isDeployPreview: true, state: 'ready' }))).toEqual({
      disabled: false,
      labelKey: 'deploy_preview.view',
      descriptionKey: undefined,
    });

    // A page that doesn’t answer yet is still being propagated
    expect(
      getPreviewLinkControl(createLink({ isDeployPreview: true, state: 'ready' }), 'pending'),
    ).toEqual({
      disabled: false,
      labelKey: 'deploy_preview.view',
      descriptionKey: 'deploy_preview.building',
    });
  });

  test('waits for a deploy preview that’s on its way', () => {
    expect(getPreviewLinkControl(createLink({ awaitingPreview: true, state: 'pending' }))).toEqual({
      disabled: true,
      labelKey: 'deploy_preview.awaiting',
      descriptionKey: 'deploy_preview.building',
    });
  });

  test('offers nothing to open without a URL, or for a failed deploy preview', () => {
    expect(getPreviewLinkControl(createLink({ url: undefined })).disabled).toBe(true);
    expect(
      getPreviewLinkControl(createLink({ isDeployPreview: true, state: 'error' })).disabled,
    ).toBe(true);
    // The live site is worth opening whatever the build did
    expect(getPreviewLinkControl(createLink({ state: 'error' })).disabled).toBe(false);
  });
});

describe('getBranchPreviewControl()', () => {
  const url = 'https://preview.example.com';

  /**
   * Record a deployment of the head commit, and resolve the control.
   * @param {Record<string, any>} [status] Deployment. None is recorded without it.
   * @returns {ReturnType<typeof getBranchPreviewControl>} Control.
   */
  const resolve = (status) => {
    deployments.current = status ? /** @type {any} */ ({ abc: status }) : {};

    return getBranchPreviewControl({ hasChanges: true });
  };

  const recheck = {
    action: 'recheck',
    disabled: false,
    busy: false,
    labelKey: 'deploy_preview.check_again',
  };

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
    productionSHA.current = 'abc';
    deployPollTimedOut.current = false;
  });

  test('is hidden when there’s nothing to preview or look up', () => {
    deployments.current = /** @type {any} */ ({ abc: { state: 'ready', url } });

    expect(getBranchPreviewControl({ hasChanges: false })).toBeUndefined();

    productionSHA.current = '';
    expect(getBranchPreviewControl({ hasChanges: true })).toBeUndefined();

    productionSHA.current = 'abc';
    // Deployments are still looked up with `skip_ci`, but no link is to be shown
    cmsConfig.current = /** @type {any} */ ({ show_preview_links: false });
    expect(getBranchPreviewControl({ hasChanges: true })).toBeUndefined();

    // A collection turning links on again doesn’t concern the whole branch
    cmsConfig.current = /** @type {any} */ ({
      show_preview_links: false,
      collections: [{ name: 'posts', show_preview_links: true }],
    });
    expect(getBranchPreviewControl({ hasChanges: true })).toBeUndefined();

    // The backend can’t report deployments
    cmsConfig.current = undefined;
    vi.mocked(canResolveDeployments).mockReturnValueOnce(false);
    expect(getBranchPreviewControl({ hasChanges: true })).toBeUndefined();
  });

  test('opens the preview once there’s a URL', () => {
    const open = {
      url,
      action: 'open',
      disabled: false,
      busy: false,
      labelKey: 'change_set.preview',
    };

    expect(resolve({ state: 'ready', url })).toEqual(open);

    deployPollTimedOut.current = true;
    expect(resolve({ state: 'ready', url })).toEqual(open);
  });

  test('waits while the preview is looked for or built', () => {
    const waiting = { disabled: true, busy: true };

    expect(resolve()).toEqual({ ...waiting, labelKey: 'deploy_preview.awaiting' });
    expect(resolve({ state: 'checking' })).toEqual({
      ...waiting,
      labelKey: 'deploy_preview.awaiting',
    });
    expect(resolve({ state: 'pending' })).toEqual({
      ...waiting,
      labelKey: 'deploy_preview.building_label',
    });
  });

  test('offers a re-check once the automatic ones gave up', () => {
    deployPollTimedOut.current = true;

    expect(resolve({ state: 'pending' })).toEqual({
      ...recheck,
      messageKey: 'deploy_preview.building',
    });
    expect(resolve({ state: 'checking' })).toEqual({
      ...recheck,
      messageKey: 'deploy_preview.not_found',
    });
    expect(resolve()).toEqual({ ...recheck, messageKey: 'deploy_preview.not_found' });
  });

  test('offers a re-check of a failed or missing preview', () => {
    // The URL of a failed build is never opened
    expect(resolve({ state: 'error', url })).toEqual({
      ...recheck,
      messageKey: 'deploy_preview.build_failed',
    });
    expect(resolve({ state: 'unknown' })).toEqual({
      ...recheck,
      messageKey: 'deploy_preview.not_found',
    });
    expect(resolve({ state: 'ready' })).toEqual({
      ...recheck,
      messageKey: 'deploy_preview.not_found',
    });
  });
});
