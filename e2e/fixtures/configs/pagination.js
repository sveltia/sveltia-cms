/**
 * A site with a paginated collection and one that isn’t: twelve posts in two categories, and twelve
 * memos.
 */
export const PAGINATION_CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  collections: [
    {
      name: 'posts',
      pagination: { per_page: 5 },
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      create: true,
      sortable_fields: {
        fields: ['title'],
        default: { field: 'title', direction: 'ascending' },
      },
      view_groups: [{ label: 'Category', field: 'category' }],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'category', label: 'Category' },
      ],
    },
    {
      name: 'memos',
      label: 'Memos',
      label_singular: 'Memo',
      folder: 'content/memos',
      create: true,
      fields: [{ name: 'title', label: 'Title' }],
    },
  ],
};

/**
 * Two-digit numbers from 1 to 12.
 */
const NUMBERS = Array.from({ length: 12 }, (_value, index) => String(index + 1).padStart(2, '0'));

/**
 * The posts, the first seven of which are in the Alpha category, and the memos.
 */
export const PAGINATION_FILES = Object.fromEntries(
  NUMBERS.flatMap((number) => [
    [
      `content/posts/post-${number}.md`,
      `---\ntitle: Post ${number}\ncategory: ${Number(number) <= 7 ? 'Alpha' : 'Beta'}\n---\n`,
    ],
    [`content/memos/memo-${number}.md`, `---\ntitle: Memo ${number}\n---\n`],
  ]),
);
