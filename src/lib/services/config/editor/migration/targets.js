/**
 * Find the content files the changes to the fields apply to. A file can belong to more than one
 * collection or collection file, each with fields of its own.
 */

import { getChildNodes, getFieldNodes, getShape } from '$lib/services/config/editor/migration/tree';
import { getFieldHolder } from '$lib/services/contents/collection/entries/field-holder';
import {
  getIndexFile,
  isCollectionIndexFile,
} from '$lib/services/contents/collection/entries/index-file';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getResaveTargets } from '$lib/services/contents/resave';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { ResaveTarget } from '$lib/services/contents/resave';
 * @import {
 * ContentFieldChange,
 * InternalCollection,
 * InternalCollectionFile,
 * } from '$lib/types/private';
 */

/**
 * Files of an entry to be updated together, or a file storing all the entries of a collection.
 * @typedef {object} FileGroup
 * @property {ResaveTarget[]} targets Entries in the files. An entry claimed by several collections
 * or collection files is listed for each, the more specific first.
 * @property {Set<ContentFieldChange>} changes Changes to their fields.
 * @property {InternalCollection} collection Collection the files are counted in, which is the first
 * one with changes.
 * @property {Map<object, ContentFieldChange[]>} holders Changes keyed by the object holding the
 * fields, for each collection or collection file claiming the files, read-only ones included.
 */

/**
 * Get the changes to the fields of a file.
 * @param {ContentFieldChange[]} changes All the changes.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file.
 * @param {boolean} [args.isIndexFile] Whether the file is the index file.
 * @returns {ContentFieldChange[]} Changes.
 */
export const getHolderChanges = (changes, { collection, collectionFile, isIndexFile = false }) => {
  // An index file without fields of its own uses those of the collection
  const hasOwnFields = isIndexFile && !!getIndexFile(collection)?.fields;

  return changes.filter(
    (change) =>
      change.collectionName === collection.name &&
      change.fileName === collectionFile?.name &&
      (hasOwnFields ? !!change.isIndexFile : isIndexFile || !change.isIndexFile),
  );
};

/**
 * Check whether a collection or collection file has the field or variable type a change is about.
 * @param {object} holder Object holding the fields in the running configuration, which has the
 * fieldsets included.
 * @param {ContentFieldChange} change Change to the fields of another holder.
 * @returns {boolean} Result.
 */
const hasChangedField = (holder, { type, path, key, typeName }) => {
  const nodes = path.reduce(
    (list, step) =>
      list
        .filter(({ name }) => name === step.key)
        .flatMap((node) => (getShape(node) === 'list:field' ? getChildNodes({}, node) : [node]))
        .flatMap((node) => getChildNodes({}, node))
        .flatMap((node) => {
          if (step.typeName === undefined) {
            return [node];
          }

          return node.name === step.typeName ? getChildNodes({}, node) : [];
        }),
    getFieldNodes({}, holder),
  );

  return nodes.some(({ name }) => name === (type === 'rename_type' ? typeName : key));
};

/**
 * Check whether changing the files would take a value away from another collection or collection
 * file sharing them, which still has the field under the old name.
 * @param {FileGroup} group Files.
 * @returns {boolean} Result.
 */
export const isUsedElsewhere = ({ holders }) => {
  /**
   * Get a key telling whether two changes do the same.
   * @param {ContentFieldChange} change Change.
   * @returns {string} Key.
   */
  const getKey = ({ type, path, key, newKey }) => JSON.stringify([type, path, key, newKey]);

  return [...holders].some(([holder, ownChanges]) => {
    const ownKeys = new Set(ownChanges.map(getKey));

    return [...holders]
      .filter(([otherHolder]) => otherHolder !== holder)
      .flatMap(([, otherChanges]) => otherChanges)
      .some(
        (change) =>
          change.type !== 'fill' && !ownKeys.has(getKey(change)) && hasChangedField(holder, change),
      );
  });
};

/**
 * Check whether an entry is the index file of its collection.
 * @param {ResaveTarget} target Target.
 * @returns {boolean} Result.
 */
export const isIndexTarget = ({ collection, entry }) =>
  collection._type === 'entry' && isCollectionIndexFile(collection, entry);

/**
 * Group the entries the changes apply to by the files they are stored in.
 * @param {ContentFieldChange[]} changes Changes.
 * @returns {{ groups: FileGroup[], readonlyPaths: string[] }} Groups, and the files of the entries
 * left out for being read-only.
 */
export const groupTargets = (changes) => {
  /** @type {ResaveTarget[]} */
  const readonlyTargets = [];

  const targets = getResaveTargets({
    shared: true,
    /**
     * Remember an entry that can’t be changed.
     * @param {ResaveTarget} target Target.
     */
    onReadonly: (target) => {
      readonlyTargets.push(target);
    },
  });

  /** @type {string[]} */
  const readonlyPaths = [];
  /** @type {Map<any, Omit<FileGroup, 'collection'> & { collection?: InternalCollection }>} */
  const groups = new Map();

  /**
   * Get what the fields of an entry are and how they change.
   * @param {ResaveTarget} target Target.
   * @returns {{ key: any, holder: object, targetChanges: ContentFieldChange[] }} Key of the group
   * the entry belongs to, object holding the fields, and changes. The entries in a file storing all
   * of them share it, and an entry can be claimed by more than one collection or collection file,
   * each with fields of its own.
   */
  const getInfo = ({ collection, collectionFile, entry }) => {
    const isIndexFile = isIndexTarget({ collection, entry });
    const args = { collection, collectionFile, isIndexFile };

    return {
      key: !collectionFile && isArrayFileCollection(collection) ? getEntryPaths(entry)[0] : entry,
      holder: getFieldHolder(args),
      targetChanges: getHolderChanges(changes, args),
    };
  };

  targets.forEach((target) => {
    const { collection } = target;
    const { key, holder, targetChanges } = getInfo(target);

    const group = getOrCreate(groups, key, () => ({
      targets: [],
      changes: new Set(),
      holders: new Map(),
    }));

    group.targets.push(target);
    group.holders.set(holder, targetChanges);

    if (targetChanges.length) {
      group.collection ??= collection;
      targetChanges.forEach((change) => group.changes.add(change));
    }
  });

  readonlyTargets.forEach((target) => {
    const { key, holder, targetChanges } = getInfo(target);

    groups.get(key)?.holders.set(holder, targetChanges);

    if (targetChanges.length) {
      readonlyPaths.push(...getEntryPaths(target.entry));
    }
  });

  return {
    groups: /** @type {FileGroup[]} */ (
      [...groups.values()].filter(({ collection }) => !!collection)
    ),
    readonlyPaths,
  };
};
