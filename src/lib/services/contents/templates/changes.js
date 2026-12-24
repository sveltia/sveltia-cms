import { entryTemplateFiles, isEntryTemplatePath } from '$lib/services/contents/templates';
import { getBaseName } from '$lib/services/utils/file';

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
  const templateChanges = changes.filter(
    ({ path, previousPath }) =>
      isEntryTemplatePath(path) || (!!previousPath && isEntryTemplatePath(previousPath)),
  );

  if (!templateChanges.length) {
    return;
  }

  const fileMap = new Map(entryTemplateFiles.current.map((file) => [file.path, file]));

  templateChanges.forEach(({ action, path, previousPath, data }) => {
    if (previousPath) {
      fileMap.delete(previousPath);
    }

    if (action === 'delete') {
      fileMap.delete(path);
    } else if (typeof data === 'string' && isEntryTemplatePath(path)) {
      fileMap.set(path, {
        path,
        name: getBaseName(path),
        sha: files[path]?.sha ?? '',
        size: new Blob([data]).size,
        text: data,
        type: 'entryTemplate',
      });
    }
  });

  entryTemplateFiles.current = [...fileMap.values()];
};
