import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { getLibraryOptions } from '$lib/services/integrations/media-libraries/cloud/cloudinary';
import { widgetFrame } from '$lib/services/integrations/media-libraries/cloud/imagekit';

import MediaLibraryWidgetsLoader from './media-library-widgets-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });
vi.mock('$lib/services/integrations/media-libraries/cloud/cloudinary', { spy: true });

describe('MediaLibraryWidgetsLoader', () => {
  beforeEach(() => {
    assetsChunk.reset();
    widgetFrame.current = undefined;
    vi.mocked(getLibraryOptions).mockReturnValue(undefined);
    vi.mocked(loadChunk).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('loads nothing for a site without Cloudinary or ImageKit', async () => {
    await render(MediaLibraryWidgetsLoader, {});

    expect(loadChunk).not.toHaveBeenCalled();
  });

  test('loads nothing while Cloudinary is missing the API key', async () => {
    vi.mocked(getLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { cloud_name: 'demo' } }),
    );
    await render(MediaLibraryWidgetsLoader, {});

    expect(loadChunk).not.toHaveBeenCalled();
  });

  test('loads the chunk at startup if Cloudinary is configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(getLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { cloud_name: 'demo', api_key: '123' } }),
    );
    // A failure is left to whatever needs the chunk later
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to fetch'));
    await render(MediaLibraryWidgetsLoader, {});

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets'));
  });

  test('renders the widgets from the chunk once it’s loaded', async () => {
    vi.mocked(getLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { cloud_name: 'demo', api_key: '123' } }),
    );
    vi.mocked(loadChunk).mockResolvedValueOnce({
      CloudinaryIframe: NotFoundPage,
      ImagekitIframe: NotFoundPage,
    });
    await render(MediaLibraryWidgetsLoader, {});

    const widgets = page.getByText('Page not found.');

    await expect.poll(() => widgets.elements()).toHaveLength(1);

    // ImageKit’s is only needed once its widget has been opened
    widgetFrame.current = /** @type {any} */ ({ url: 'about:blank', settings: {}, json: '' });
    await expect.poll(() => widgets.elements()).toHaveLength(2);
  });
});
