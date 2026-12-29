/**
 * Create a record of the tabs that have been selected. The panel of a tab is rendered once the tab
 * is selected, then only hidden while another one is. A field editor can hold more than the draft
 * does: the undo history of a rich text editor, or the `isValid()` method of a custom field,
 * without which an invalid value would be saved. The record is not a state, as it only changes
 * along with the selected tab.
 * @returns {(name: string, scope?: string) => ReadonlySet<string>} Function to add the selected tab
 * and get the names of every tab selected so far. The record starts over when the scope changes,
 * e.g. when another draft is opened.
 */
export const createVisitedTabs = () => {
  /** @type {Set<string>} */
  const names = new Set();
  /** @type {string | undefined} */
  let currentScope;

  return (name, scope) => {
    if (currentScope !== scope) {
      currentScope = scope;
      names.clear();
    }

    names.add(name);

    return names;
  };
};
