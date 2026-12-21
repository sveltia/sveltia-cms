import { moveCaretToEnd } from '../../fixtures/rich-text.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, openEntry, saveEntry } from '../../fixtures/ui.js';

const PATH = 'content/posts/hello.mdx';

const BODY = `import { Tabs, Tab } from '../components/tabs';

Hello *there*

<Tabs items={['a', 'b']}>
  <Tab {...props}>

    First **tab**

  </Tab>
</Tabs>

{/* A *note* */}

<Chart
  data={[1 * 2 * 3]}
/>`;

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        extension: 'mdx',
        format: 'frontmatter',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Body', widget: 'richtext' },
        ],
      },
    ],
  },
});

test('keeps the MDX syntax in the body of an .mdx file when the text is edited', async ({
  cms,
  page,
}) => {
  await cms.start({ [PATH]: `---\ntitle: Hello\n---\n${BODY}\n` });

  const editor = await openEntry(page, 'Hello');
  const body = editor.getByRole('textbox', { name: 'Body' });

  await expect(body.locator('.syntax-node').first()).toContainText('import { Tabs, Tab }');
  await moveCaretToEnd(body.getByText('there', { exact: true }));
  await page.keyboard.type(' {now}');
  await saveEntry(editor);

  await expectFile(
    cms,
    PATH,
    `---\ntitle: Hello\n---\n\n${BODY.replace('*there*', '_there \\{now\\}_')}\n`,
  );
});
