import { showMobileSignInDialog } from '$lib/services/app/onboarding';
import {
  assetMoveRequest,
  editingAsset,
  renamingAsset,
  uploadingAssets,
} from '$lib/services/assets/state';
import {
  showAssetOverlay,
  showCreateImageDialog,
  showNewSubfolderDialog,
  showUploadAssetsDialog,
} from '$lib/services/assets/view';
import { commitMessageRequest } from '$lib/services/backends/commit-prompt';
import { cancelRestoreCheck, flushBackup } from '$lib/services/contents/draft/backup';
import { showContentOverlay, translatorApiKeyDialogState } from '$lib/services/contents/editor';
import { duplicatesRequest } from '$lib/services/contents/fields/file/duplicates.svelte';
import { seoModelPreference } from '$lib/services/integrations/ai/seo-model';
import { visionModelPreference } from '$lib/services/integrations/ai/vision';

/**
 * Close the editor, overlays and dialogs that may be open when the session ends from another tab,
 * so whoever signs in next doesn’t find them, or anything the previous user was doing in them. The
 * draft backups are kept, so unsaved changes can be recovered.
 */
export const dismissPendingPrompts = () => {
  flushBackup();
  showContentOverlay.current = false;
  showAssetOverlay.current = false;
  showUploadAssetsDialog.current = false;
  showNewSubfolderDialog.current = false;
  showCreateImageDialog.current = false;
  showMobileSignInDialog.current = false;
  editingAsset.current = undefined;
  renamingAsset.current = undefined;
  assetMoveRequest.current = undefined;
  uploadingAssets.current = { folder: undefined, files: [] };
  // Closing the dialogs without an answer cancels what is waiting for them
  cancelRestoreCheck();
  commitMessageRequest.current?.respond(null);
  duplicatesRequest.current?.respond(undefined);
  visionModelPreference.apiKeyRequest.current?.respond(undefined);
  seoModelPreference.apiKeyRequest.current?.respond(undefined);

  const { resolve } = translatorApiKeyDialogState.current;

  translatorApiKeyDialogState.current.show = false;
  translatorApiKeyDialogState.current.resolve = undefined;
  resolve?.();
};
