import { getIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getShownFields } from '$lib/services/contents/fields/field-groups';

/**
 * @import {
 * EntryDraft,
 * FieldGroupInfo,
 * FieldGroupMemberProps,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Part of an entry draft the field groups depend on. The functions taking one also take
 * `undefined`, as a draft without groups, since a component can ask for the groups while its draft
 * is being closed.
 * @typedef {Pick<EntryDraft, 'collection' | 'collectionFile' | 'collectionName' | 'fileName' |
 * 'isIndexFile' | 'fields'>} FieldGroupDraft
 */

/**
 * Name of the field group selected in the editor, keyed by the collection, collection file or index
 * file the groups belong to, see {@link getHolderKey}. It’s shared by the panes of the editor, and
 * kept for the session, so the next entry of the collection opens with the same group.
 * @type {Record<string, string>}
 */
const selectedGroupNames = $state({});

/**
 * Get the key of the collection, collection file or index file a draft’s fields belong to.
 * @param {FieldGroupDraft} draft Entry draft.
 * @returns {string} Key.
 */
const getHolderKey = ({ collectionName, fileName, isIndexFile }) =>
  JSON.stringify([collectionName, fileName ?? null, isIndexFile]);

/**
 * Get the field groups of a draft that are shown in the editor: those that aren’t hidden and have
 * a field. The groups are kept on the collection file, the index file with fields of its own, or
 * the collection, whose fields an index file without them uses.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @returns {FieldGroupInfo[]} Groups, or an empty list if the fields aren’t grouped.
 */
export const getFieldGroups = (draft) => {
  if (!draft) {
    return [];
  }

  const { collection, collectionFile, isIndexFile, fields } = draft;
  const indexFile = isIndexFile ? getIndexFile(collection) : undefined;
  const holder = indexFile?.fields ? indexFile : (collectionFile ?? collection);
  const { _fieldGroups: groups = [] } = /** @type {{ _fieldGroups?: FieldGroupInfo[] }} */ (holder);

  const groupNames = getShownFields(fields).map(
    (field) => /** @type {FieldGroupMemberProps} */ (field)._fieldGroup,
  );

  return groups.filter(({ hidden, name }) => !hidden && groupNames.includes(name));
};

/**
 * Get the field group selected in the editor for a draft: the one the user last selected for the
 * collection, collection file or index file during the session, or the first one.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @returns {FieldGroupInfo | undefined} Group, or `undefined` if the fields aren’t grouped.
 */
export const getSelectedFieldGroup = (draft) => {
  const groups = getFieldGroups(draft);
  const name = draft ? selectedGroupNames[getHolderKey(draft)] : undefined;

  return groups.find((group) => group.name === name) ?? groups[0];
};

/**
 * Select a field group in the editor for a draft, and for the next drafts of the same collection,
 * collection file or index file during the session.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @param {string} name Group name.
 */
export const selectFieldGroup = (draft, name) => {
  if (draft) {
    selectedGroupNames[getHolderKey(draft)] = name;
  }
};

/**
 * Get the fields of a field group.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @param {string} name Group name.
 * @returns {Field[]} Fields. Empty for a hidden group, whose fields are never shown.
 */
export const getGroupFields = (draft, name) =>
  getShownFields(draft?.fields ?? []).filter(
    (field) => /** @type {FieldGroupMemberProps} */ (field)._fieldGroup === name,
  );

/**
 * Get the fields shown for a draft: those of the selected field group, or all of them if the fields
 * aren’t grouped. The fields of a hidden group are never shown.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @returns {Field[]} Fields.
 */
export const getSelectedGroupFields = (draft) => {
  const group = getSelectedFieldGroup(draft);

  return group ? getGroupFields(draft, group.name) : getShownFields(draft?.fields ?? []);
};

/**
 * Get the field group a field or other editor item belongs to. The path editor is shown in the
 * first group, so its validation key `_path` belongs there.
 * @param {FieldGroupDraft | undefined} draft Entry draft.
 * @param {FieldKeyPath} keyPath Key path of a field at any depth, or a validation key like
 * `_path`.
 * @returns {FieldGroupInfo | undefined} Group, or `undefined` if the fields aren’t grouped or the
 * item isn’t shown in a group, e.g. the slug, which is edited in the sidebar.
 */
export const getFieldGroupOf = (draft, keyPath) => {
  const groups = getFieldGroups(draft);

  if (keyPath === '_path') {
    return groups[0];
  }

  const [name] = keyPath.split('.');

  const field = /** @type {(Field & FieldGroupMemberProps) | undefined} */ (
    draft?.fields.find((item) => item.name === name)
  );

  return groups.find((group) => group.name === field?._fieldGroup);
};

/**
 * Select the field group a field belongs to, so the field can be shown in the editor.
 * @param {FieldGroupDraft} draft Entry draft.
 * @param {FieldKeyPath} keyPath Key path of a field at any depth, or a validation key like
 * `_path`. See {@link getFieldGroupOf}.
 */
export const revealFieldGroup = (draft, keyPath) => {
  const group = getFieldGroupOf(draft, keyPath);

  if (group && group.name !== getSelectedFieldGroup(draft)?.name) {
    selectFieldGroup(draft, group.name);
  }
};

/**
 * Get the key paths of the invalid fields of a draft, in one locale or all of them.
 * @param {Pick<EntryDraft, 'validities'> | undefined} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale. All of them if omitted.
 * @returns {FieldKeyPath[]} Key paths.
 */
const getInvalidKeyPaths = (draft, locale) => {
  const validities = draft?.validities ?? {};

  return (locale ? [validities[locale] ?? {}] : Object.values(validities)).flatMap((validityMap) =>
    Object.entries(validityMap)
      .filter(([, { valid }]) => !valid)
      .map(([keyPath]) => keyPath),
  );
};

/**
 * Get the names of the field groups of a draft that have an invalid field, in the given locale.
 * @param {(FieldGroupDraft & Pick<EntryDraft, 'validities'>) | undefined} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale. All of them if omitted.
 * @returns {string[]} Group names, each listed once.
 */
export const getInvalidFieldGroupNames = (draft, locale) =>
  getInvalidKeyPaths(draft, locale)
    .map((keyPath) => getFieldGroupOf(draft, keyPath)?.name)
    .filter((name, index, names) => name !== undefined && names.indexOf(name) === index);

/**
 * Select the first field group with an invalid field, in any locale, unless the selected group has
 * one, so the errors of a failed save are shown.
 * @param {FieldGroupDraft & Pick<EntryDraft, 'validities'>} draft Entry draft, just validated.
 */
export const revealInvalidFieldGroup = (draft) => {
  const invalidNames = getInvalidFieldGroupNames(draft);
  const selected = getSelectedFieldGroup(draft);

  if (!selected || invalidNames.includes(selected.name)) {
    return;
  }

  const group = getFieldGroups(draft).find(({ name }) => invalidNames.includes(name));

  if (group) {
    selectFieldGroup(draft, group.name);
  }
};
