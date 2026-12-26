import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { refreshFocusedAssets } from '$lib/services/assets/data';
import { mergeLockedBranch } from '$lib/services/backends/branch-access';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { discardAssetRequest, publishAssetRequest } from '$lib/services/workflow/operations';
import { initTestConfig } from '$lib/test/config';
import { waitForToastsToHide } from '$lib/test/toast';

import ReviewSection from './review-section.svelte';

vi.mock('$lib/services/assets/data', async (importOriginal) => ({
  ...(await importOriginal()),
  refreshFocusedAssets: vi.fn(),
}));
vi.mock('$lib/services/workflow/operations', () => ({
  publishAssetRequest: vi.fn(),
  discardAssetRequest: vi.fn(),
}));

const BRANCH = 'cms/=assets/aaaa1111';
const asset = /** @type {any} */ ({ path: 'static/a.png', workflow: { branch: BRANCH } });

/**
 * Open the pull request of the asset.
 * @param {object} [extra] Extra properties.
 */
const openRequest = (extra = {}) => {
  assetRequests.current = /** @type {any} */ ([
    { branch: BRANCH, status: 'pending_publish', headSHA: 'head1', files: [], ...extra },
  ]);
};

describe('ReviewSection', () => {
  beforeEach(async () => {
    await initTestConfig({ publish_mode: 'editorial_workflow' });
    openRequest();
  });

  afterEach(() => {
    assetRequests.current = [];
  });

  test('renders nothing for an asset whose pull request is not known', async () => {
    assetRequests.current = [];

    const { container } = await render(ReviewSection, { asset });

    expect(container.querySelector('section')).toBeNull();
  });

  test('shows the status and explains that the file is not published', async () => {
    const { container } = await render(ReviewSection, { asset });

    await expect.element(page.getByRole('heading', { name: 'Awaiting Review' })).toBeVisible();
    expect(container.querySelector('.status-badge')).toHaveTextContent('Ready');
    await expect.element(page.getByText(/isn’t on your site until it’s published/)).toBeVisible();
  });

  test.each([
    [
      'delete',
      { path: 'static/b.png', deleted: true },
      /deletion is saved for review/,
      /b\.png.*deleted/,
    ],
    [
      'metadata',
      { path: '.sveltia/media/static/b.png.json' },
      /metadata are saved for review/,
      /Metadata of.*static\/b\.png/,
    ],
  ])('explains a pending %s', async (_kind, file, note, listed) => {
    openRequest({ files: [file] });
    await render(ReviewSection, { asset: /** @type {any} */ ({ path: 'static/b.png' }) });

    await expect.element(page.getByText(note)).toBeVisible();
    await expect.element(page.getByRole('listitem')).toMatchTextContent(listed);
  });

  test('shows the metadata the pull request writes, or says it is not available', async () => {
    openRequest({
      files: [
        { path: '.sveltia/media/static/b.png.json', text: '{"credit":"Alice"}' },
        { path: '.sveltia/media/static/c.png.json' },
      ],
    });
    await render(ReviewSection, { asset: /** @type {any} */ ({ path: 'static/b.png' }) });

    await expect.element(page.getByText('{"credit":"Alice"}')).toBeInTheDocument();
    await expect.element(page.getByText(/contents aren’t available/)).toBeInTheDocument();
  });

  test('publishes the pull request', async () => {
    await render(ReviewSection, { asset });
    await userEvent.click(page.getByRole('button', { name: 'Publish' }));
    // Asks first
    expect(publishAssetRequest).not.toHaveBeenCalled();
    await expect.element(page.getByRole('alertdialog')).toBeVisible();
    await userEvent.click(page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }));

    await vi.waitFor(() => expect(publishAssetRequest).toHaveBeenCalled());
    expect(publishAssetRequest).toHaveBeenCalledWith(assetRequests.current[0]);
    // The asset is found again by its path
    expect(refreshFocusedAssets).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
    expect(vi.mocked(refreshFocusedAssets).mock.calls[0][0](asset)).toBe('static/a.png');
  });

  test('discards the pull request', async () => {
    await render(ReviewSection, { asset });
    await userEvent.click(page.getByRole('button', { name: 'Discard' }));
    // Asks first
    expect(discardAssetRequest).not.toHaveBeenCalled();
    await expect.element(page.getByRole('alertdialog')).toBeVisible();
    await userEvent.click(page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }));

    await vi.waitFor(() => expect(discardAssetRequest).toHaveBeenCalled());
    expect(discardAssetRequest).toHaveBeenCalledWith(assetRequests.current[0]);
  });

  test('cannot publish before the last stage, and says where to move it', async () => {
    openRequest({ status: 'draft' });
    await render(ReviewSection, { asset });

    await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await expect.element(page.getByText(/Move it to .*In Review/)).toBeVisible();
  });

  test.each([
    ['a user who cannot merge the pull request', { canMerge: false }],
    ['a pull request opened from a fork', { fork: { owner: 'o', repo: 'r' } }],
  ])('offers no buttons for %s', async (_name, extra) => {
    openRequest(extra);
    await render(ReviewSection, { asset });

    await expect.element(page.getByRole('heading', { name: 'Awaiting Review' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Discard' })).not.toBeInTheDocument();
  });

  test('offers no buttons while merging into the branch is locked', async () => {
    mergeLockedBranch.current = 'main';
    await render(ReviewSection, { asset });
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    mergeLockedBranch.current = undefined;
  });

  test.each([
    ['entry_changed', 'The files have been changed since you opened them.'],
    ['other_changes', 'These files can’t be published here'],
  ])('explains a refused publish (%s)', async (reason, text) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(publishAssetRequest).mockRejectedValueOnce(
      new Error('publish_refused', { cause: { reason, paths: [] } }),
    );
    await render(ReviewSection, { asset });
    await userEvent.click(page.getByRole('button', { name: 'Publish' }));
    await userEvent.click(page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }));

    await expect.element(page.getByRole('alert')).toMatchTextContent(text);
    await waitForToastsToHide();
    error.mockRestore();
  });

  test('reports a failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(publishAssetRequest).mockRejectedValueOnce(new Error('Nope'));
    await render(ReviewSection, { asset });
    await userEvent.click(page.getByRole('button', { name: 'Publish' }));
    await userEvent.click(page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }));

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Couldn’t publish the file. Please try again.');
    expect(error).toHaveBeenCalled();
    await waitForToastsToHide();
    error.mockRestore();
  });

  test.each([
    ['pending_review', true],
    ['draft', false],
  ])('leaves publishing to the Git service when reviewed externally (%s)', async (status, link) => {
    await initTestConfig({
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });
    openRequest({ status, url: 'https://example.com/pull/1' });
    await render(ReviewSection, { asset });

    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(page.getByRole('button', { name: /^Review on/ }).query() !== null).toBe(link);
    expect(page.getByText(/on the Editorial Workflow page before/).query() !== null).toBe(!link);
  });

  test('offers the link to a user who can’t manage the pull request', async () => {
    await initTestConfig({
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });
    openRequest({ url: 'https://example.com/pull/1', canMerge: false });
    await render(ReviewSection, { asset });

    await expect.element(page.getByRole('button', { name: /^Review on/ })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Discard' })).not.toBeInTheDocument();
  });
});
