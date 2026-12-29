import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { allAssets } from '$lib/services/assets/state';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { initTestConfig } from '$lib/test/config';
import { createReview, setReviews } from '$lib/test/reviews';

import AssetRequestCard from './asset-request-card.svelte';

const BRANCH = 'cms/=assets/aaaa1111';

/**
 * Create a pull request.
 * @param {object} [extra] Extra properties.
 * @returns {any} Pull request.
 */
const createRequest = (extra = {}) => ({
  branch: BRANCH,
  status: 'draft',
  headSHA: 'head1',
  files: [{ path: 'static/a.png' }, { path: 'static/b.png' }],
  author: { name: 'Alice' },
  updatedDate: new Date('2026-12-20'),
  ...extra,
});

describe('AssetRequestCard', () => {
  beforeEach(async () => {
    await initTestConfig({ publish_mode: 'editorial_workflow' });
    allAssets.current = /** @type {any[]} */ ([
      { name: 'a.png', workflow: { branch: BRANCH } },
      { name: 'b.png', workflow: { branch: BRANCH } },
      { name: 'c.png', workflow: { branch: 'cms/=assets/other' } },
    ]);
  });

  afterEach(() => {
    allAssets.current = [];
  });

  test('offers to review a request with a number and a review stage', async () => {
    const onReview = vi.fn();

    await render(AssetRequestCard, { request: createRequest({ number: 7 }), onReview });
    await userEvent.click(page.getByRole('button', { name: 'Review' }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  test('offers no review without a review stage', async () => {
    await initTestConfig({ publish_mode: 'preview' });
    await render(AssetRequestCard, { request: createRequest({ number: 7 }) });

    await expect.element(page.getByText('a.png, b.png')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  test('lists the files and who uploaded them', async () => {
    await render(AssetRequestCard, { request: createRequest() });

    await expect.element(page.getByText('2 changed files')).toBeVisible();
    await expect.element(page.getByText('a.png, b.png')).toBeVisible();
  });

  test('says what is deleted and what has its metadata edited', async () => {
    await render(AssetRequestCard, {
      request: createRequest({
        files: [
          { path: 'static/a.png', deleted: true },
          { path: '.sveltia/media/static/a.png.json', deleted: true },
          { path: '.sveltia/media/static/c.png.json' },
        ],
      }),
    });

    await expect.element(page.getByText(/a\.png.*\(deleted\).*Metadata of.*c\.png/)).toBeVisible();
  });

  test('shows who uploaded them', async () => {
    await render(AssetRequestCard, { request: createRequest() });

    await expect.element(page.getByText('Alice')).toBeVisible();
  });

  test('moves, discards and, in the last stage, publishes', async () => {
    const onMove = vi.fn();
    const onDiscard = vi.fn();
    const onPublish = vi.fn();

    await render(AssetRequestCard, {
      request: createRequest(),
      onMove,
      onDiscard,
      onPublish,
    });

    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', { name: /Move to .*In Review/ }));
    await userEvent.click(page.getByRole('button', { name: 'Discard' }));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  test('offers to publish from the last stage only', async () => {
    const onPublish = vi.fn();

    await render(AssetRequestCard, {
      request: createRequest({ status: 'pending_publish' }),
      onPublish,
    });

    await expect.element(page.getByRole('button', { name: /Move to/ })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', { name: 'Publish' }));
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  test('has no actions for a user who cannot merge', async () => {
    await render(AssetRequestCard, { request: createRequest({ canMerge: false }) });

    await expect.element(page.getByRole('button', { name: 'Discard' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('listitem')).toHaveAttribute('draggable', 'false');
  });

  test('reports a drag', async () => {
    const onDragStart = vi.fn();
    const onDragEnd = vi.fn();

    await render(AssetRequestCard, { request: createRequest(), onDragStart, onDragEnd });

    const item = page.getByRole('listitem').element();
    const event = new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() });

    item.dispatchEvent(event);
    item.dispatchEvent(new DragEvent('dragend', { bubbles: true }));

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(event.dataTransfer?.getData('text/plain')).toBe(BRANCH);
  });

  test('reports a drag that carries no data', async () => {
    const onDragStart = vi.fn();

    await render(AssetRequestCard, { request: createRequest(), onDragStart });
    page.getByRole('listitem').element().dispatchEvent(new DragEvent('dragstart'));

    expect(onDragStart).toHaveBeenCalledTimes(1);
  });

  test('links to the pull request reviewed externally in place of Publish', async () => {
    await initTestConfig({
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });
    await render(AssetRequestCard, {
      request: createRequest({ status: 'pending_publish', url: 'https://example.com/pull/1' }),
    });

    await expect.element(page.getByRole('button', { name: /^Review on/ })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  test('offers the link to a user who can’t manage the pull request', async () => {
    await initTestConfig({
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });
    await render(AssetRequestCard, {
      request: createRequest({
        status: 'pending_review',
        url: 'https://example.com/pull/1',
        canMerge: false,
      }),
    });

    await expect.element(page.getByRole('button', { name: /^Review on/ })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Discard' })).not.toBeInTheDocument();
  });

  test('shows what its reviews add up to', async () => {
    setReviews(3, [createReview('Ann', 'approved')]);
    await render(AssetRequestCard, { request: createRequest({ number: 3 }) });

    await expect.element(page.getByText(/Approved/)).toBeVisible();
    resetReviews();
  });
});
