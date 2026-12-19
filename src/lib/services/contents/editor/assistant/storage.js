/**
 * Storage of the AI Assistant chats, one for each entry, in the IndexedDB database of the
 * repository, next to the draft backups. They stay in the browser, like the API keys.
 */

import { IndexedDB } from '@sveltia/utils/storage';

import { backend } from '$lib/services/backends';
import { getBackupDatabaseName } from '$lib/services/backends/fs/test-constants';
import { getBackupSlug } from '$lib/services/contents/draft/backup/keys';

/**
 * @import { Attachment } from '$lib/services/contents/editor/assistant/attachments';
 * @import { AssistantEdit } from '$lib/services/contents/editor/assistant/edits';
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Message of an AI Assistant chat.
 * @typedef {object} AssistantMessage
 * @property {string} id Unique ID.
 * @property {'user' | 'assistant' | 'error'} role Who wrote it: the user, the model, or the CMS
 * when the request failed. An error is never sent to the model.
 * @property {string} text Text: Markdown written by the model, or the error message.
 * @property {Attachment[]} [attachments] Files the user has attached to it.
 * @property {number} createdAt Time it was written.
 * @property {string} [modelName] Name of the model that wrote it, e.g. `Claude Haiku 5.5`.
 * @property {AssistantEdit[]} [edits] Changes to the entry the model has proposed in it.
 */

/**
 * Key an entry’s chat is stored under: the collection name and the key of the entry’s draft backup,
 * which tells entries apart, including new ones. See {@link getBackupSlug}.
 * @typedef {[collectionName: string, slug: string]} AssistantChatKey
 */

/**
 * Stored chat.
 * @typedef {object} StoredAssistantChat
 * @property {string} collectionName Collection name.
 * @property {string} slug Slug part of the key.
 * @property {AssistantMessage[]} messages Messages, from the oldest to the newest.
 * @property {number} updatedAt Time of the last change.
 */

/**
 * Store name.
 */
const STORE_NAME = 'assistant-chats';
/**
 * Text that comes before the creation time of the draft in the key of a chat that isn’t stored.
 */
const TEMPORARY_KEY_PREFIX = '?_item=';
/**
 * Database handles, keyed by database name.
 * @type {Map<string, IndexedDB>}
 */
const databases = new Map();

/**
 * Get the name of the database the chats of the current repository are stored in.
 * @returns {string | undefined} Name, or `undefined` if the backend has no database.
 */
export const getChatDatabaseName = () => getBackupDatabaseName(backend.current);

/**
 * Get the store of the chats in a database.
 * @param {string | undefined} databaseName Database name. See {@link getChatDatabaseName}.
 * @returns {IndexedDB | undefined} Store, or `undefined` if there’s no database.
 */
const getStore = (databaseName) => {
  if (!databaseName) {
    return undefined;
  }

  let db = databases.get(databaseName);

  if (!db) {
    db = new IndexedDB(databaseName, STORE_NAME, { keyPath: ['collectionName', 'slug'] });
    databases.set(databaseName, db);
  }

  return db;
};

/**
 * Get the key an entry’s chat is stored under. An entry kept in a file with the other entries of
 * the collection is only told by its position, which another entry can take, so its chat isn’t
 * stored: it lasts as long as the draft, whose creation time makes the key.
 * @param {Pick<EntryDraft, 'id' | 'createdAt' | 'collectionName' | 'collection' | 'fileName' |
 * 'isIndexFile' | 'originalEntry'>} draft Entry draft, or the parts of it the key is made of.
 * @returns {AssistantChatKey} Key.
 */
export const getChatKey = (draft) => [
  draft.collectionName,
  draft.originalEntry?.arrayIndex === undefined
    ? getBackupSlug(draft)
    : `${TEMPORARY_KEY_PREFIX}${draft.createdAt}`,
];

/**
 * Check whether the chat with the given key is stored. See {@link getChatKey}.
 * @param {AssistantChatKey} key Key.
 * @returns {boolean} Result.
 */
const isStored = ([, slug]) => !slug.startsWith(TEMPORARY_KEY_PREFIX);

/**
 * Chats that have been opened, keyed by the ID from {@link getOpenChatId}. They’re kept here, in
 * the main bundle, so a chat can be given the new key of an entry that has been saved under another
 * path.
 * @type {Map<string, { key: AssistantChatKey }>}
 */
export const openChats = new Map();

/**
 * Get the ID an open chat is kept under. It includes the repository, as the user can sign in to
 * another one without reloading the page, where the same key belongs to another entry.
 * @param {AssistantChatKey} key Storage key.
 * @returns {string} ID.
 */
export const getOpenChatId = (key) => JSON.stringify([getChatDatabaseName() ?? '', ...key]);

/**
 * Read the messages of an entry’s chat.
 * @param {AssistantChatKey} key Key.
 * @returns {Promise<AssistantMessage[]>} Messages. Empty if there’s none, or the store can’t be
 * read, e.g. in a private window.
 */
export const readChat = async (key) => {
  if (!isStored(key)) {
    return [];
  }

  try {
    /** @type {StoredAssistantChat | undefined} */
    const chat = await getStore(getChatDatabaseName())?.get(key);

    return Array.isArray(chat?.messages) ? chat.messages : [];
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return [];
  }
};

/**
 * Save the messages of an entry’s chat. A failure is only logged: the chat goes on in memory.
 * @param {AssistantChatKey} key Key.
 * @param {AssistantMessage[]} messages Messages, which mustn’t be proxied.
 * @param {string | undefined} databaseName Name of the database the chat was read from. The user
 * may have signed in to another repository while waiting for an answer.
 */
export const writeChat = async (key, messages, databaseName) => {
  if (!isStored(key)) {
    return;
  }

  try {
    const [collectionName, slug] = key;
    /** @type {StoredAssistantChat} */
    const chat = { collectionName, slug, messages, updatedAt: Date.now() };

    await getStore(databaseName)?.put(chat);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }
};

/**
 * Move an entry’s chat to another key: from the draft of a new entry to the entry once it’s saved,
 * or from the old path of an entry to the new one. An open chat is saved under the new key from
 * then on, including an answer it’s still waiting for. Any other chat stored under the new key is
 * about a deleted entry that had the same path, so it’s removed. A failure is only logged: the
 * stored messages are left where they were.
 * @param {AssistantChatKey} from Current key.
 * @param {AssistantChatKey} to New key.
 */
export const moveChat = async (from, to) => {
  const fromId = getOpenChatId(from);
  const toId = getOpenChatId(to);

  if (fromId === toId) {
    return;
  }

  const openChat = openChats.get(fromId);

  // An open chat about a deleted entry that had the same path gives way
  openChats.delete(fromId);
  openChats.delete(toId);

  if (openChat) {
    openChat.key = to;
    openChats.set(toId, openChat);
  }

  const store = getStore(getChatDatabaseName());

  if (!store) {
    return;
  }

  try {
    /** @type {StoredAssistantChat | undefined} */
    const chat = await store.get(from);

    if (!chat) {
      await store.delete(to);

      return;
    }

    /** @type {StoredAssistantChat | undefined} */
    const existingChat = await store.get(to);

    // An answer that has come in meanwhile has already saved the whole chat under the new key
    if (isStored(to) && (!existingChat || existingChat.updatedAt < chat.updatedAt)) {
      await store.put({ ...chat, collectionName: to[0], slug: to[1] });
    }

    await store.delete(from);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }
};
