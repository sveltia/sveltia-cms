/**
 * @import { CollectionCommitMessages } from '$lib/types/public';
 */

/**
 * Types of the commits that change entries. Their messages can have field tags, and a collection
 * can override their templates with its own `commit_messages` option.
 * @type {(keyof CollectionCommitMessages)[]}
 */
export const ENTRY_COMMIT_TYPES = ['create', 'update', 'delete'];
