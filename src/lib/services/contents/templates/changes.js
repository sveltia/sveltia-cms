import { entryTemplateFiles, isEntryTemplatePath } from '$lib/services/contents/templates';
import { applyTextFileChanges } from '$lib/services/utils/file-changes';

/**
 * @import { CommitResults, FileChange } from '$lib/types/private';
 */

/**
 * Update the entry template files with the given changes, which have been committed to the working
 * branch.
 * @param {FileChange[]} changes Committed changes, of which those to the entry template files are
 * applied.
 * @param {CommitResults['files']} files Committed files, with their new Git object IDs.
 */
export const applyEntryTemplateChanges = (changes, files) => {
  entryTemplateFiles.current = applyTextFileChanges({
    type: 'entryTemplate',
    items: entryTemplateFiles.current,
    isListedPath: isEntryTemplatePath,
    changes,
    files,
  });
};
