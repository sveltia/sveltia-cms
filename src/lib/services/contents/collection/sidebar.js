import { _ } from '@sveltia/i18n';

/**
 * @import { CollectionGroupMemberProps, InternalCmsConfig } from '$lib/types/private';
 * @import { Collection, CollectionDivider, CollectionFile } from '$lib/types/public';
 */

/**
 * Item of a collection list section. `id` is unique within the section.
 * @typedef {{ id: string, type: 'collection', collection: Collection }
 * | { id: string, type: 'file', file: CollectionFile }
 * | { id: string, type: 'divider', divider: boolean }
 * | { id: string, type: 'singleton-list', count: number }} SidebarItem
 */

/**
 * @typedef {object} SidebarSection
 * @property {string} id Unique identifier.
 * @property {string} label Heading.
 * @property {SidebarItem[]} items Items. At least one of them isn’t a divider.
 */

/**
 * Turn a collection, a collection file or a divider into a section item.
 * @param {Collection | CollectionFile | CollectionDivider} item Item.
 * @param {'collection' | 'file'} type What the item is, unless it’s a divider.
 * @param {number} index Position in the list, which tells the dividers apart.
 * @returns {SidebarItem} Section item.
 */
const toSidebarItem = (item, type, index) => {
  if ('divider' in item) {
    return { id: `divider:${type}:${index}`, type: 'divider', divider: !!item.divider };
  }

  return /** @type {SidebarItem} */ ({
    id: `${type}:${item.name ?? index}`,
    type,
    [type]: item,
  });
};

/**
 * Create a section, unless there is nothing but dividers to show in it.
 * @param {string} id Identifier.
 * @param {string} label Heading.
 * @param {SidebarItem[]} items Items.
 * @returns {SidebarSection[]} The section, or nothing.
 */
const createSection = (id, label, items) =>
  items.some(({ type }) => type !== 'divider') ? [{ id, label, items }] : [];

/**
 * Get the sections of the collection list: the ungrouped collections, the collection groups, then
 * the ungrouped singletons. A section with nothing to show is left out.
 * @param {object} args Arguments.
 * @param {InternalCmsConfig | undefined} args.config CMS configuration.
 * @param {boolean} args.singletonListShown Whether the singletons have an entry list of their own,
 * because there is no visible collection to show instead. They’re then listed as one item leading
 * to that list, unless a collection group holds one, in which case the groups are shown as usual.
 * @param {(file: CollectionFile) => boolean} [args.isSingletonListed] Whether a singleton is listed
 * here at all.
 * @returns {SidebarSection[]} Sections.
 */
export const getSidebarSections = ({
  config,
  singletonListShown,
  isSingletonListed = () => true,
}) => {
  const groups = config?._collectionGroups ?? [];
  const groupNames = new Set(groups.map(({ name }) => name));

  /**
   * Get the name of the collection group of an item.
   * @param {any} item Item.
   * @returns {string | undefined} Group name, or `undefined` if the item isn’t in a group.
   */
  const getGroupName = (item) => {
    const { _group: name } = /** @type {CollectionGroupMemberProps} */ (item);

    return name !== undefined && groupNames.has(name) ? name : undefined;
  };

  const collections = (config?.collections ?? [])
    .map((item, index) => ({ item, entry: toSidebarItem(item, 'collection', index) }))
    .filter(({ item }) => !(/** @type {Collection} */ (item).hide));

  const singletons = (config?.singletons ?? [])
    .map((item, index) => ({ item, entry: toSidebarItem(item, 'file', index) }))
    .filter(
      ({ item }) => 'divider' in item || isSingletonListed(/** @type {CollectionFile} */ (item)),
    );

  /**
   * Get the items of a list that are in a group, or in none.
   * @param {{ item: any, entry: SidebarItem }[]} list List.
   * @param {string} [name] Group name.
   * @returns {SidebarItem[]} Items.
   */
  const pick = (list, name) =>
    list.filter(({ item }) => getGroupName(item) === name).map(({ entry }) => entry);

  const hasGroupedSingleton = singletons.some(
    ({ item }) => !('divider' in item) && getGroupName(item) !== undefined,
  );

  // Without a group to keep apart, show the singletons just like a file collection
  if (singletonListShown && !hasGroupedSingleton) {
    const count = singletons.filter(({ item }) => !('divider' in item)).length;

    return count
      ? [
          {
            id: 'collections',
            label: _('collections'),
            items: [{ id: 'singleton-list', type: 'singleton-list', count }],
          },
        ]
      : [];
  }

  return [
    ...createSection('collections', _('collections'), pick(collections)),
    ...groups.flatMap(({ name, label }) =>
      createSection(`group:${name}`, label, [
        ...pick(collections, name),
        ...pick(singletons, name),
      ]),
    ),
    // Use the user-friendly “Files” label instead of “Singletons”
    ...createSection('files', _('files'), pick(singletons)),
  ];
};
