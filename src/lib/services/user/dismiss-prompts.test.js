import { describe, expect, it, vi } from 'vitest';

import { showMobileSignInDialog } from '$lib/services/app/onboarding';
import {
  assetMoveRequest,
  editingAsset,
  renamingAsset,
  uploadingAssets,
} from '$lib/services/assets/state';
import { showAssetOverlay, showUploadAssetsDialog } from '$lib/services/assets/view';
import { commitMessageRequest } from '$lib/services/backends/commit-prompt';
import { cancelRestoreCheck, flushBackup } from '$lib/services/contents/draft/backup';
import { showContentOverlay, translatorApiKeyDialogState } from '$lib/services/contents/editor';
import { duplicatesRequest } from '$lib/services/contents/fields/file/duplicates.svelte';
import { seoModelPreference } from '$lib/services/integrations/ai/seo-model';
import { visionModelPreference } from '$lib/services/integrations/ai/vision';

import { dismissPendingPrompts } from './dismiss-prompts';

vi.mock('$lib/services/app/onboarding', () => ({ showMobileSignInDialog: { current: true } }));
vi.mock('$lib/services/assets/state', () => ({
  assetMoveRequest: { current: { assets: [] } },
  editingAsset: { current: {} },
  renamingAsset: { current: {} },
  uploadingAssets: { current: undefined },
}));
vi.mock('$lib/services/assets/view', () => ({
  showAssetOverlay: { current: true },
  showCreateImageDialog: { current: true },
  showNewSubfolderDialog: { current: true },
  showUploadAssetsDialog: { current: true },
}));
vi.mock('$lib/services/backends/commit-prompt', () => ({
  commitMessageRequest: { current: undefined },
}));
vi.mock('$lib/services/contents/draft/backup', () => ({
  cancelRestoreCheck: vi.fn(),
  flushBackup: vi.fn(),
}));
vi.mock('$lib/services/contents/editor', () => ({
  showContentOverlay: { current: true },
  translatorApiKeyDialogState: { current: { show: false, multiple: false } },
}));
vi.mock('$lib/services/contents/fields/file/duplicates.svelte', () => ({
  duplicatesRequest: { current: undefined },
}));
vi.mock('$lib/services/integrations/ai/seo-model', () => ({
  seoModelPreference: { apiKeyRequest: { current: undefined } },
}));
vi.mock('$lib/services/integrations/ai/vision', () => ({
  visionModelPreference: { apiKeyRequest: { current: undefined } },
}));

describe('dismissPendingPrompts', () => {
  it('should close the overlays and dialogs', () => {
    dismissPendingPrompts();

    expect(showContentOverlay.current).toBe(false);
    expect(showAssetOverlay.current).toBe(false);
    expect(showUploadAssetsDialog.current).toBe(false);
    expect(showMobileSignInDialog.current).toBe(false);
    expect(editingAsset.current).toBeUndefined();
    expect(renamingAsset.current).toBeUndefined();
    expect(assetMoveRequest.current).toBeUndefined();
    expect(uploadingAssets.current).toEqual({ folder: undefined, files: [] });
    expect(cancelRestoreCheck).toHaveBeenCalled();
    expect(flushBackup).toHaveBeenCalled();
  });

  it('should cancel what is waiting for an answer', () => {
    const respond = { commit: vi.fn(), files: vi.fn(), vision: vi.fn(), seo: vi.fn() };
    const resolve = vi.fn();

    Object.assign(commitMessageRequest, { current: { respond: respond.commit } });
    Object.assign(duplicatesRequest, { current: { respond: respond.files } });
    Object.assign(visionModelPreference.apiKeyRequest, { current: { respond: respond.vision } });
    Object.assign(seoModelPreference.apiKeyRequest, { current: { respond: respond.seo } });
    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    dismissPendingPrompts();

    expect(respond.commit).toHaveBeenCalledWith(null);
    expect(respond.files).toHaveBeenCalledWith(undefined);
    expect(respond.vision).toHaveBeenCalledWith(undefined);
    expect(respond.seo).toHaveBeenCalledWith(undefined);
    expect(resolve).toHaveBeenCalledWith();
    expect(translatorApiKeyDialogState.current.show).toBe(false);
  });
});
