// @ts-nocheck
// @vitest-environment happy-dom
/* eslint-disable jsdoc/require-jsdoc */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries.js';

import {
  getBuiltInComponentDefs,
  getComponentDef,
  getCustomComponentName,
  getImageComponentId,
  IMAGE_COMPONENT,
  IMAGE_COMPONENT_IDS,
  LINKED_IMAGE_COMPONENT,
} from './definitions.js';

// Mock dependencies
vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

describe('definitions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    customComponentRegistry.clear();
  });

  describe('customComponentRegistry', () => {
    it('should be a Map instance', () => {
      expect(customComponentRegistry).toBeInstanceOf(Map);
    });

    it('should allow adding custom components', () => {
      const customComponent = {
        id: 'custom-test',
        label: 'Custom Test',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('custom-test', customComponent);

      expect(customComponentRegistry.has('custom-test')).toBe(true);
      expect(customComponentRegistry.get('custom-test')).toBe(customComponent);
    });

    it('should allow removing custom components', () => {
      const customComponent = {
        id: 'removable-test',
        label: 'Removable Test',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('removable-test', customComponent);
      expect(customComponentRegistry.has('removable-test')).toBe(true);

      customComponentRegistry.delete('removable-test');
      expect(customComponentRegistry.has('removable-test')).toBe(false);
    });
  });

  describe('IMAGE_COMPONENT', () => {
    it('should have correct structure', () => {
      expect(IMAGE_COMPONENT.id).toBe('image');
      expect(IMAGE_COMPONENT.label).toBe('Image');
      expect(Array.isArray(IMAGE_COMPONENT.fields)).toBe(true);
      expect(IMAGE_COMPONENT.fields).toHaveLength(4);
      expect(typeof IMAGE_COMPONENT.toBlock).toBe('function');
      expect(typeof IMAGE_COMPONENT.toPreview).toBe('function');
    });

    it('should have correct field definitions', () => {
      const [srcField, altField, titleField] = IMAGE_COMPONENT.fields;

      expect(srcField.name).toBe('src');
      expect(srcField.label).toBe('Source');
      expect(srcField.widget).toBe('image');

      expect(altField.name).toBe('alt');
      expect(altField.label).toBe('Alt Text');
      expect(altField.required).toBe(false);

      expect(titleField.name).toBe('title');
      expect(titleField.label).toBe('Title');
      expect(titleField.required).toBe(false);
    });

    describe('toBlock method', () => {
      it('should generate markdown for image with all properties', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        };

        const result = IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('![Test image](https://example.com/image.jpg "Test title")');
      });

      it('should generate markdown for image without title', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
        };

        const result = IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('![Test image](https://example.com/image.jpg)');
      });

      it('should return empty string when no src provided', () => {
        const props = {
          alt: 'Test image',
          title: 'Test title',
        };

        const result = IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('');
      });
    });

    describe('fromBlock method', () => {
      it('should unescape the title', () => {
        const match = { groups: { src: '/a.png', alt: 'A', title: 'T \\"q\\" C:\\d' } };

        expect(IMAGE_COMPONENT.fromBlock(match)).toEqual({
          src: '/a.png',
          alt: 'A',
          title: 'T "q" C:\\d',
        });
      });

      it('should read a title in parentheses', () => {
        const groups = { src: '/a.png', alt: 'A', parenthesizedTitle: 'Figure \\(1\\)' };

        expect(IMAGE_COMPONENT.fromBlock({ groups })).toEqual({
          src: '/a.png',
          alt: 'A',
          title: 'Figure (1)',
        });
      });

      it('should read a title in single quotes', () => {
        const groups = { src: '/a.png', alt: 'A [1]', singleQuotedTitle: "It\\'s" };

        expect(IMAGE_COMPONENT.fromBlock({ groups })).toEqual({
          src: '/a.png',
          alt: 'A [1]',
          title: "It's",
        });
        // It’s written back in double quotes, with the brackets in the alt text escaped
        expect(IMAGE_COMPONENT.toBlock({ src: '/a.png', alt: 'A [1]', title: "It's" })).toBe(
          '![A \\[1\\]](/a.png "It\'s")',
        );
      });

      it('should keep alt text with brackets or backslashes across a round trip', async () => {
        const { IMAGE_REGEX } = await vi.importActual(
          '$lib/services/contents/fields/rich-text/constants',
        );

        [
          ['smile :]', '![smile :\\]](/a.png)'],
          ['Figure [1', '![Figure \\[1](/a.png)'],
          ['C:\\', '![C:\\\\](/a.png)'],
          ['a\\]b', '![a\\\\\\]b](/a.png)'],
          ['C:\\Users', '![C:\\Users](/a.png)'],
          ['A [1]', '![A \\[1\\]](/a.png)'],
        ].forEach(([alt, markdown]) => {
          expect(IMAGE_COMPONENT.toBlock({ src: '/a.png', alt })).toBe(markdown);
          expect(IMAGE_COMPONENT.fromBlock(markdown.match(IMAGE_REGEX)).alt).toBe(alt);
        });
      });

      it('should handle a missing title or missing groups', () => {
        // A missing value is an empty string, as in a figure or a linked image
        expect(IMAGE_COMPONENT.fromBlock({ groups: { src: '/a.png', alt: '' } })).toEqual({
          src: '/a.png',
          alt: '',
          title: '',
        });
        expect(IMAGE_COMPONENT.fromBlock({ groups: undefined })).toEqual({
          src: '',
          alt: '',
          title: '',
        });
      });

      it('should trim the values, as in a linked image', () => {
        const groups = { src: ' /a.png ', alt: ' A ', title: ' T ' };

        expect(IMAGE_COMPONENT.fromBlock({ groups })).toEqual({
          src: '/a.png',
          alt: 'A',
          title: 'T',
        });
      });

      it('should keep a title with quotes across a round trip', () => {
        const title = 'T "q" and \\" and end\\';
        const markdown = '![A](/a.png "T \\"q\\" and \\\\\\" and end\\\\")';
        const groups = { src: '/a.png', alt: 'A', title: markdown.slice(13, -2) };

        expect(IMAGE_COMPONENT.toBlock({ src: '/a.png', alt: 'A', title })).toBe(markdown);
        expect(IMAGE_COMPONENT.fromBlock({ groups }).title).toBe(title);
      });
    });

    describe('toPreview method', () => {
      it('should generate HTML for image with all properties', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        };

        const result = IMAGE_COMPONENT.toPreview(props);

        expect(result).toBe(
          '<img src="https://example.com/image.jpg" alt="Test image" title="Test title">',
        );
      });

      it('should generate HTML for image without properties', () => {
        const props = {};
        const result = IMAGE_COMPONENT.toPreview(props);

        expect(result).toBe('<img src="" alt="" title="">');
      });
    });
  });

  describe('LINKED_IMAGE_COMPONENT', () => {
    it('should have correct structure', () => {
      expect(LINKED_IMAGE_COMPONENT.id).toBe('linked-image');
      expect(LINKED_IMAGE_COMPONENT.label).toBe('Image');
      expect(Array.isArray(LINKED_IMAGE_COMPONENT.fields)).toBe(true);
      expect(LINKED_IMAGE_COMPONENT.fields).toHaveLength(5);
      expect(typeof LINKED_IMAGE_COMPONENT.toBlock).toBe('function');
      expect(typeof LINKED_IMAGE_COMPONENT.toPreview).toBe('function');
      expect(typeof LINKED_IMAGE_COMPONENT.fromBlock).toBe('function');
    });

    it('should include link field in addition to image fields', () => {
      const linkField = LINKED_IMAGE_COMPONENT.fields.find((field) => field.name === 'link');

      expect(linkField).toBeDefined();
      expect(linkField.label).toBe('Link');
      expect(linkField.required).toBe(false);
    });

    describe('toBlock method', () => {
      it('should generate markdown for linked image', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
          link: 'https://example.com',
        };

        const result = LINKED_IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe(
          '[![Test image](https://example.com/image.jpg "Test title")](https://example.com)',
        );
      });

      it('should generate markdown for image without link', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        };

        const result = LINKED_IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('![Test image](https://example.com/image.jpg "Test title")');
      });

      it('should generate markdown for linked image without title', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          link: 'https://example.com',
        };

        const result = LINKED_IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('[![Test image](https://example.com/image.jpg)](https://example.com)');
      });

      it('should return empty string for linked image without src', () => {
        const props = {
          alt: 'Test image',
          title: 'Test title',
          link: 'https://example.com',
        };

        const result = LINKED_IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('');
      });

      it('should return empty string for image without src and without link', () => {
        const props = {
          alt: 'Test image',
          title: 'Test title',
        };

        const result = LINKED_IMAGE_COMPONENT.toBlock(props);

        expect(result).toBe('');
      });
    });

    describe('toBlock method with quotes', () => {
      it('should escape the double quotes in the title', () => {
        const props = { src: '/a.png', alt: 'A', title: 'T "q"', link: '/b' };

        expect(LINKED_IMAGE_COMPONENT.toBlock(props)).toBe('[![A](/a.png "T \\"q\\"")](/b)');
      });
    });

    describe('toPreview method', () => {
      it('should generate HTML for linked image', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
          link: 'https://example.com',
        };

        const result = LINKED_IMAGE_COMPONENT.toPreview(props);

        expect(result).toBe(
          '<a href="https://example.com"><img src="https://example.com/image.jpg" alt="Test image" title="Test title"></a>',
        );
      });

      it('should generate HTML for image without link', () => {
        const props = {
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        };

        const result = LINKED_IMAGE_COMPONENT.toPreview(props);

        expect(result).toBe(
          '<img src="https://example.com/image.jpg" alt="Test image" title="Test title">',
        );
      });
    });

    describe('fromBlock method', () => {
      it('should parse image markdown correctly', () => {
        const match = {
          groups: {
            src: 'https://example.com/image.jpg',
            alt: 'Test image',
            title: 'Test title',
            link: 'https://example.com',
          },
        };

        const result = LINKED_IMAGE_COMPONENT.fromBlock(match);

        expect(result).toEqual({
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
          link: 'https://example.com',
        });
      });

      it('should read a title in single quotes', () => {
        expect(
          LINKED_IMAGE_COMPONENT.fromBlock({ groups: { src: '/a.png', singleQuotedTitle: 'T' } })
            .title,
        ).toBe('T');
        expect(
          LINKED_IMAGE_COMPONENT.fromBlock({
            groups: { src2: '/a.png', singleQuotedTitle2: "It\\'s", link: '/b' },
          }).title,
        ).toBe("It's");
      });

      it('should read a title in parentheses', () => {
        expect(
          LINKED_IMAGE_COMPONENT.fromBlock({ groups: { src: '/a.png', parenthesizedTitle: 'T' } })
            .title,
        ).toBe('T');
        expect(
          LINKED_IMAGE_COMPONENT.fromBlock({
            groups: { src2: '/a.png', parenthesizedTitle2: 'F \\(1\\)', link: '/b' },
          }).title,
        ).toBe('F (1)');
      });

      it('should unescape the title', () => {
        const match = { groups: { src2: '/a.png', alt2: 'A', title2: 'T \\"q\\"', link: '/b' } };

        expect(LINKED_IMAGE_COMPONENT.fromBlock(match).title).toBe('T "q"');
      });

      it('should keep alt text with brackets or backslashes across a round trip', async () => {
        const { IMAGE_OR_LINKED_IMAGE_REGEX } = await vi.importActual(
          '$lib/services/contents/fields/rich-text/constants',
        );

        ['smile :]', 'Figure [1', 'C:\\', ' [a] '].forEach((alt) => {
          const markdown = LINKED_IMAGE_COMPONENT.toBlock({ src: '/a.png', alt, link: '/b' });

          const props = LINKED_IMAGE_COMPONENT.fromBlock(
            markdown.match(IMAGE_OR_LINKED_IMAGE_REGEX),
          );

          expect(props).toEqual({ src: '/a.png', alt: alt.trim(), title: '', link: '/b' });
        });
      });

      it('should handle missing groups', () => {
        const match = { groups: undefined };
        const result = LINKED_IMAGE_COMPONENT.fromBlock(match);

        expect(result).toEqual({
          src: '',
          alt: '',
          title: '',
          link: '',
        });
      });
    });
  });

  describe('HTML syntax of the image components', () => {
    /**
     * Parse HTML into an inert template and get its first element.
     * @param {string} html HTML.
     * @returns {HTMLElement} Element.
     */
    const parse = (html) => {
      const template = document.createElement('template');

      template.innerHTML = html;

      return template.content.firstElementChild;
    };

    it('should write an image as an element', () => {
      expect(
        IMAGE_COMPONENT.toBlockHTML({ src: 'a b.png', alt: 'Tom & "Jerry"', title: 'it’s' })
          .outerHTML,
      ).toBe('<img src="a b.png" alt="Tom &amp; &quot;Jerry&quot;" title="it’s">');
      // The title is left out if empty, while the alt text is always there
      expect(IMAGE_COMPONENT.toBlockHTML({ src: 'a.png' }).outerHTML).toBe(
        '<img src="a.png" alt="">',
      );
      // Nothing without a source, like the Markdown
      expect(IMAGE_COMPONENT.toBlockHTML({ alt: 'x' })).toBe('');
    });

    it('should read an image from an element, with decoded values', () => {
      expect(IMAGE_COMPONENT.htmlSelector).toBe('figure, img');
      expect(
        IMAGE_COMPONENT.fromBlockHTML(
          parse('<img alt=\'x > &amp; y\' src="/a.png" class="wide" title="T&nbsp;!">'),
        ),
      ).toEqual({ src: '/a.png', alt: 'x > & y', title: 'T\u00A0!' });
      expect(IMAGE_COMPONENT.fromBlockHTML(parse('<img src=a.png />'))).toEqual({
        src: 'a.png',
        alt: '',
        title: '',
      });
      expect(IMAGE_COMPONENT.fromBlockHTML(parse('<img alt="A">'))).toEqual({
        src: '',
        alt: 'A',
        title: '',
      });
    });

    it('should round-trip an image', () => {
      const props = { src: 'a&b.png', alt: '"A" & <B>\u00A0', title: 'it’s' };

      expect(
        IMAGE_COMPONENT.fromBlockHTML(parse(IMAGE_COMPONENT.toBlockHTML(props).outerHTML)),
      ).toEqual(props);
    });

    it('should write a linked image as an element', () => {
      expect(
        LINKED_IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', alt: 'A', link: '/?a=1&b=2' }).outerHTML,
      ).toBe('<a href="/?a=1&amp;b=2"><img src="a.png" alt="A"></a>');
      expect(LINKED_IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', link: '' }).outerHTML).toBe(
        '<img src="a.png" alt="">',
      );
      expect(LINKED_IMAGE_COMPONENT.toBlockHTML({ link: '/x' })).toBe('');
    });

    it('should read a linked image or a bare image from an element', () => {
      expect(LINKED_IMAGE_COMPONENT.htmlSelector).toBe('figure, a:has(> img:only-child), img');
      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(
          parse('<a href="/?a=1&amp;b=2" target="_blank">\n  <img src="a.png" alt="A">\n</a>'),
        ),
      ).toEqual({ src: 'a.png', alt: 'A', title: '', link: '/?a=1&b=2' });
      expect(LINKED_IMAGE_COMPONENT.fromBlockHTML(parse('<img src="b.png">'))).toEqual({
        src: 'b.png',
        alt: '',
        title: '',
        link: '',
      });
      // A link without the `href` attribute
      expect(LINKED_IMAGE_COMPONENT.fromBlockHTML(parse('<a><img src="c.png"></a>'))).toEqual({
        src: 'c.png',
        alt: '',
        title: '',
        link: '',
      });
    });

    it('should not take a link with text for a linked image', () => {
      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(parse('<a href="/x">See <img src="a.png"></a>')),
      ).toBeUndefined();
    });

    it('should round-trip a linked image', () => {
      const props = { src: 'a.png', alt: 'A', title: 'T', link: 'https://example.com/?q="x"' };

      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(
          parse(LINKED_IMAGE_COMPONENT.toBlockHTML(props).outerHTML),
        ),
      ).toEqual(props);
    });
  });

  describe('captions', () => {
    const parse = (html) => {
      const template = document.createElement('template');

      template.innerHTML = html;

      return template.content.firstElementChild;
    };

    const CAPTION = 'Photo by <a href="https://example.com/?a=1&amp;b=2">Jane</a>';

    it('should have a Caption field last', () => {
      expect(IMAGE_COMPONENT.fields.map(({ name }) => name)).toEqual([
        'src',
        'alt',
        'title',
        'caption',
      ]);
      expect(LINKED_IMAGE_COMPONENT.fields.map(({ name }) => name)).toEqual([
        'src',
        'alt',
        'title',
        'link',
        'caption',
      ]);
      getBuiltInComponentDefs()
        .filter(({ id }) => !id.startsWith('uncaptioned-'))
        .forEach(({ fields }) => {
          expect(fields.at(-1)).toEqual({
            name: 'caption',
            label: 'editor_components.caption',
            required: false,
          });
        });
    });

    it('should write an image with a caption as a figure', () => {
      expect(
        IMAGE_COMPONENT.toBlock({ src: 'a.png', alt: 'x > "y"', title: 'T', caption: CAPTION }),
      ).toBe(
        '<figure><img src="a.png" alt="x > &quot;y&quot;" title="T">' +
          `<figcaption>${CAPTION}</figcaption></figure>`,
      );
      // A line break would end the HTML block
      expect(IMAGE_COMPONENT.toBlock({ src: 'a.png', caption: 'A\n  B' })).toBe(
        '<figure><img src="a.png" alt=""><figcaption>A B</figcaption></figure>',
      );
      // Nothing without a source, and the preview shows the empty image as usual
      expect(IMAGE_COMPONENT.toBlock({ caption: 'A' })).toBe('');
      expect(IMAGE_COMPONENT.toPreview({ caption: 'A' })).toBe('<img src="" alt="" title="">');
      expect(LINKED_IMAGE_COMPONENT.toPreview({ caption: 'A' })).toBe(
        '<img src="" alt="" title="">',
      );
      expect(IMAGE_COMPONENT.toPreview({ src: 'a.png', caption: 'A' })).toBe(
        '<figure><img src="a.png" alt=""><figcaption>A</figcaption></figure>',
      );
    });

    it('should write a linked image with a caption as a figure', () => {
      expect(LINKED_IMAGE_COMPONENT.toBlock({ src: 'a.png', link: '/x?a&b', caption: 'A' })).toBe(
        '<figure><a href="/x?a&amp;b"><img src="a.png" alt=""></a><figcaption>A</figcaption></figure>',
      );
      expect(LINKED_IMAGE_COMPONENT.toBlock({ src: 'a.png', caption: 'A' })).toBe(
        '<figure><img src="a.png" alt=""><figcaption>A</figcaption></figure>',
      );
      expect(LINKED_IMAGE_COMPONENT.toBlock({ link: '/x', caption: 'A' })).toBe('');
      expect(LINKED_IMAGE_COMPONENT.toPreview({ src: 'a.png', link: '/x', caption: 'A' })).toBe(
        '<figure><a href="/x"><img src="a.png" alt=""></a><figcaption>A</figcaption></figure>',
      );
    });

    it('should round-trip a figure in Markdown', () => {
      const props = { src: 'a b.png', alt: 'x > "y" & z', title: 'T', caption: CAPTION };
      const markdown = IMAGE_COMPONENT.toBlock(props);
      const match = markdown.match(IMAGE_COMPONENT.pattern);

      expect(match[0]).toBe(markdown);
      expect(IMAGE_COMPONENT.fromBlock(match)).toEqual({ ...props, alt: 'x > "y" & z' });

      const linkedProps = { ...props, link: 'https://example.com/' };
      const linkedMarkdown = LINKED_IMAGE_COMPONENT.toBlock(linkedProps);
      const linkedMatch = linkedMarkdown.match(LINKED_IMAGE_COMPONENT.pattern);

      expect(linkedMatch[0]).toBe(linkedMarkdown);
      expect(LINKED_IMAGE_COMPONENT.fromBlock(linkedMatch)).toEqual(linkedProps);

      // A figure without a link
      expect(
        LINKED_IMAGE_COMPONENT.fromBlock(
          '<figure><img src="a.png" alt="A"><figcaption>C</figcaption></figure>'.match(
            LINKED_IMAGE_COMPONENT.pattern,
          ),
        ),
      ).toEqual({ src: 'a.png', alt: 'A', title: '', caption: 'C', link: '' });
    });

    it('should keep the caption of a figure in Markdown as written', () => {
      const markdown =
        '<figure><img src="a.png" alt=""><figcaption> Tom & Jerry &copy; <b>x</figcaption></figure>';

      const props = IMAGE_COMPONENT.fromBlock(markdown.match(IMAGE_COMPONENT.pattern));

      expect(props.caption).toBe(' Tom & Jerry &copy; <b>x');
      expect(IMAGE_COMPONENT.toBlock(props)).toBe(markdown);
    });

    it('should not take a figure the components don’t write for an image with a caption', () => {
      // A linked image is only matched by the linked image component
      expect(
        '<figure><a href="/x"><img src="a.png"></a><figcaption>C</figcaption></figure>'.match(
          IMAGE_COMPONENT.pattern,
        )?.groups.figureContent,
      ).toBeUndefined();
      // A caption can’t close the figure, which would end the caption early
      expect(
        '<figure><img src="a.png"><figcaption>a</figure>b</figcaption></figure>'.match(
          IMAGE_COMPONENT.pattern,
        ),
      ).toBeNull();
      // A figure spanning multiple lines is left as HTML
      expect(
        '<figure><img src="a.png">\n<figcaption>C</figcaption></figure>'.match(
          IMAGE_COMPONENT.pattern,
        ),
      ).toBeNull();
    });

    it('should write an image with a caption as a figure element', () => {
      expect(IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', caption: CAPTION }).outerHTML).toBe(
        `<figure><img src="a.png" alt=""><figcaption>${CAPTION}</figcaption></figure>`,
      );
      expect(
        LINKED_IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', link: '/x', caption: 'A' }).outerHTML,
      ).toBe(
        '<figure><a href="/x"><img src="a.png" alt=""></a><figcaption>A</figcaption></figure>',
      );
      expect(LINKED_IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', caption: 'A' }).outerHTML).toBe(
        '<figure><img src="a.png" alt=""><figcaption>A</figcaption></figure>',
      );
      // The caption is sanitized
      expect(
        IMAGE_COMPONENT.toBlockHTML({ src: 'a.png', caption: 'A<img src=x onerror=alert(1)>' })
          .outerHTML,
      ).toBe('<figure><img src="a.png" alt=""><figcaption>A<img src="x"></figcaption></figure>');
    });

    it('should read an image with a caption from a figure element', () => {
      expect(
        IMAGE_COMPONENT.fromBlockHTML(
          parse(
            '<figure>\n  <img src="a.png" alt="A">\n' +
              `  <figcaption> ${CAPTION} </figcaption>\n</figure>`,
          ),
        ),
      ).toEqual({ src: 'a.png', alt: 'A', title: '', caption: CAPTION });
      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(
          parse('<figure><a href="/x"><img src="a.png"></a><figcaption>C</figcaption></figure>'),
        ),
      ).toEqual({ src: 'a.png', alt: '', title: '', caption: 'C', link: '/x' });
      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(
          parse('<figure><a><img src="a.png"></a><figcaption>C</figcaption></figure>'),
        ),
      ).toEqual({ src: 'a.png', alt: '', title: '', caption: 'C', link: '' });
      expect(
        LINKED_IMAGE_COMPONENT.fromBlockHTML(
          parse('<figure><img src="a.png"><figcaption>C</figcaption></figure>'),
        ),
      ).toEqual({ src: 'a.png', alt: '', title: '', caption: 'C', link: '' });
    });

    it('should not take any other figure for an image with a caption', () => {
      [
        '<figure></figure>',
        '<figure><img src="a.png"></figure>',
        '<figure><img src="a.png"><p>C</p></figure>',
        '<figure><img src="a.png"><figcaption>C</figcaption><p>D</p></figure>',
        // Text outside the image and the caption would be lost
        '<figure>Note: <img src="a.png"><figcaption>C</figcaption></figure>',
        '<figure><pre>x</pre><figcaption>C</figcaption></figure>',
        '<figure><a href="/x">See <img src="a.png"></a><figcaption>C</figcaption></figure>',
        '<figure><a href="/x"><img src="a.png"><img src="b.png"></a><figcaption>C</figcaption></figure>',
      ].forEach((html) => {
        expect(LINKED_IMAGE_COMPONENT.fromBlockHTML(parse(html))).toBeUndefined();
      });
      // A linked image is only taken by the linked image component
      expect(
        IMAGE_COMPONENT.fromBlockHTML(
          parse('<figure><a href="/x"><img src="a.png"></a><figcaption>C</figcaption></figure>'),
        ),
      ).toBeUndefined();
    });
  });

  describe('uncaptioned images', () => {
    const getDef = (id) => getBuiltInComponentDefs().find((def) => def.id === id);
    const FIGURE = '<figure><img src="a.png" alt=""><figcaption>Caption</figcaption></figure>';

    const LINKED_FIGURE =
      '<figure><a href="b.html"><img src="a.png" alt=""></a><figcaption>Caption</figcaption>' +
      '</figure>';

    it('should get the component IDs', () => {
      expect(getImageComponentId({ linked: false, captioned: true })).toBe('image');
      expect(getImageComponentId({ linked: true, captioned: true })).toBe('linked-image');
      expect(getImageComponentId({ linked: false, captioned: false })).toBe('uncaptioned-image');
      expect(getImageComponentId({ linked: true, captioned: false })).toBe(
        'uncaptioned-linked-image',
      );
    });

    it('should have no Caption field', () => {
      expect(getDef('uncaptioned-image').fields.map(({ name }) => name)).toEqual([
        'src',
        'alt',
        'title',
      ]);
      expect(getDef('uncaptioned-linked-image').fields.map(({ name }) => name)).toEqual([
        'src',
        'alt',
        'title',
        'link',
      ]);
    });

    it('should leave a figure as it is in Markdown', () => {
      const image = getDef('uncaptioned-image');
      const linkedImage = getDef('uncaptioned-linked-image');

      expect(FIGURE.match(image.pattern)).toBeNull();
      expect(FIGURE.match(getDef('image').pattern)?.[0]).toBe(FIGURE);
      expect(LINKED_FIGURE.match(linkedImage.pattern)).toBeNull();
      expect(LINKED_FIGURE.match(getDef('linked-image').pattern)?.[0]).toBe(LINKED_FIGURE);
      // Markdown images still match
      expect('![a](b.png)'.match(image.pattern)?.[0]).toBe('![a](b.png)');
      expect('[![a](b.png)](c.html)'.match(linkedImage.pattern)?.[0]).toBe('[![a](b.png)](c.html)');
      expect(linkedImage.fromBlock('[![a](b.png)](c.html)'.match(linkedImage.pattern))).toEqual({
        src: 'b.png',
        alt: 'a',
        title: '',
        link: 'c.html',
      });
      expect(linkedImage.toBlock({ src: 'b.png', alt: 'a', link: 'c.html' })).toBe(
        '[![a](b.png)](c.html)',
      );
    });

    it('should leave a figure as it is in HTML', () => {
      expect(getDef('uncaptioned-image').htmlSelector).toBe('img');
      expect(getDef('uncaptioned-linked-image').htmlSelector).toBe('a:has(> img:only-child), img');
      expect(getDef('image').htmlSelector).toBe('figure, img');
      expect(getDef('linked-image').htmlSelector).toBe('figure, a:has(> img:only-child), img');
    });
  });

  describe('getBuiltInComponentDefs', () => {
    it('should return array of built-in component definitions', () => {
      const builtInDefs = getBuiltInComponentDefs();

      expect(Array.isArray(builtInDefs)).toBe(true);
      expect(builtInDefs.length).toBe(4);
    });

    it('should include the captioned and uncaptioned image and linked-image components', () => {
      expect(getBuiltInComponentDefs().map(({ id }) => id)).toEqual(IMAGE_COMPONENT_IDS);
      expect(IMAGE_COMPONENT_IDS).toEqual([
        'uncaptioned-image',
        'uncaptioned-linked-image',
        'image',
        'linked-image',
      ]);
    });

    it('should leave the Markdown of a new image to the editor', () => {
      // The Image button asks for the image first, and the editor exports the new node, with its
      // source, with the component’s transformer
      getBuiltInComponentDefs().forEach((def) => {
        expect(def).not.toHaveProperty('createMarkdown');
      });
    });

    it('should return components with localized labels', () => {
      const builtInDefs = getBuiltInComponentDefs();

      builtInDefs.forEach((def) => {
        expect(typeof def.label).toBe('string');
        expect(def.label.length).toBeGreaterThan(0);
      });
    });
  });

  describe('getCustomComponentName', () => {
    it('should return undefined for an empty name', () => {
      expect(getCustomComponentName(undefined)).toBeUndefined();
      expect(getCustomComponentName('')).toBeUndefined();
    });

    it('should resolve a registered name as is', () => {
      customComponentRegistry.set('youtube', { id: 'youtube', fields: [] });

      expect(getCustomComponentName('youtube')).toBe('youtube');
    });

    it('should resolve a prefixed ID to the registered name', () => {
      customComponentRegistry.set('youtube', { id: 'youtube', fields: [] });

      expect(getCustomComponentName('x-youtube')).toBe('youtube');
    });

    it('should prefer a name registered with the prefix', () => {
      customComponentRegistry.set('x-youtube', { id: 'x-youtube', fields: [] });

      expect(getCustomComponentName('x-youtube')).toBe('x-youtube');
      expect(getCustomComponentName('x-x-youtube')).toBe('x-youtube');
      expect(getCustomComponentName('youtube')).toBeUndefined();
    });

    it('should return undefined for a built-in or unknown component', () => {
      expect(getCustomComponentName('image')).toBeUndefined();
      expect(getCustomComponentName('x-image')).toBeUndefined();
      expect(getCustomComponentName('x-unknown')).toBeUndefined();
    });
  });

  describe('getComponentDef', () => {
    it('should return built-in image component by id', () => {
      const imageDef = getComponentDef('image');

      expect(imageDef).toBeDefined();
      expect(imageDef?.id).toBe('image');
      expect(imageDef?.label).toBeDefined();
      expect(Array.isArray(imageDef?.fields)).toBe(true);
      expect(typeof imageDef?.toBlock).toBe('function');
      expect(typeof imageDef?.toPreview).toBe('function');
    });

    it('should return built-in linked-image component by id', () => {
      const linkedImageDef = getComponentDef('linked-image');

      expect(linkedImageDef).toBeDefined();
      expect(linkedImageDef?.id).toBe('linked-image');
      expect(linkedImageDef?.label).toBeDefined();
      expect(Array.isArray(linkedImageDef?.fields)).toBe(true);
      expect(typeof linkedImageDef?.toBlock).toBe('function');
      expect(typeof linkedImageDef?.toPreview).toBe('function');
    });

    it('should return custom component by id', () => {
      const customComponent = {
        id: 'custom-component',
        label: 'Custom Component',
        fields: [],
        pattern: /custom/,
        toBlock: () => 'custom',
        toPreview: () => '<div>custom</div>',
      };

      customComponentRegistry.set('custom-component', customComponent);

      const result = getComponentDef('custom-component');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-custom-component');
      expect(result?.label).toBe('Custom Component');
      expect(result?.pattern).toEqual(/custom/);
      expect(result?.toBlock).toBe(customComponent.toBlock);
      expect(result?.toPreview).toBe(customComponent.toPreview);
    });

    it('should resolve a pattern-based inline component', () => {
      const onInsert = vi.fn();

      customComponentRegistry.set('wikilink', {
        id: 'wikilink',
        type: 'inline',
        pattern: /^\[\[(.+?)\]\]/,
        trigger: '[[',
        fromInline: (match) => ({ page: match[1] }),
        toInline: ({ page = '' }) => `[[${page}]]`,
        onInsert,
      });

      const result = getComponentDef('wikilink');

      expect(result?.id).toBe('x-wikilink');
      expect(result?.label).toBe('wikilink');
      expect(result?.fields).toEqual([]);
      expect(result?.pattern).toEqual(/\[\[(.+?)\]\]/);
      // The trigger text is no toolbar UI
      expect(result?.trigger).toBeUndefined();
      expect(result?.inlinePattern).toEqual({ trigger: '[[', onInsert, onEdit: undefined });
      expect(result?.fromBlock?.(/** @type {any} */ (['[[A]]', 'A']))).toEqual({ page: 'A' });
      expect(result?.toBlock({ page: 'A' })).toBe('[[A]]');
    });

    it('should fall back to the registered name for a custom component without a label', () => {
      customComponentRegistry.set('no-label', {
        id: 'no-label',
        fields: [],
        pattern: /no-label/,
        toBlock: () => 'no-label',
      });

      const result = getComponentDef('x-no-label');

      expect(result?.id).toBe('x-no-label');
      expect(result?.label).toBe('no-label');
      expect(result?.toPreview).toBeUndefined();
    });

    it('should prioritize custom components over built-in ones', () => {
      const customImageComponent = {
        id: 'image',
        label: 'Custom Image Component',
        fields: [],
        pattern: /custom-image/,
        toBlock: () => 'custom-image',
        toPreview: () => '<div>custom-image</div>',
      };

      customComponentRegistry.set('image', customImageComponent);

      const result = getComponentDef('image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-image');
      expect(result?.label).toBe('Custom Image Component');
      expect(result?.pattern).toEqual(/custom-image/);
      expect(result?.toBlock).toBe(customImageComponent.toBlock);
      expect(result?.toPreview).toBe(customImageComponent.toPreview);
    });

    it('should return custom component by prefixed id', () => {
      const customComponent = {
        id: 'youtube',
        label: 'YouTube',
        fields: [{ name: 'id', label: 'ID', required: true }],
        pattern: /youtube/,
        toBlock: () => 'youtube',
      };

      customComponentRegistry.set('youtube', customComponent);

      const result = getComponentDef('x-youtube');

      expect(result?.id).toBe('x-youtube');
      expect(result?.label).toBe('YouTube');
      expect(result?.fields).toBe(customComponent.fields);
      // Resolving the ID again gives the same definition
      expect(getComponentDef(/** @type {string} */ (result?.id))?.id).toBe('x-youtube');
    });

    it('should not strip the prefix from a built-in or unknown component', () => {
      expect(getComponentDef('x-image')).toBeUndefined();
      expect(getComponentDef('x-linked-image')).toBeUndefined();
      expect(getComponentDef('x-non-existent')).toBeUndefined();
    });

    it('should return undefined for non-existent component', () => {
      const result = getComponentDef('non-existent');

      expect(result).toBeUndefined();
    });

    it('should handle empty string id', () => {
      const result = getComponentDef('');

      expect(result).toBeUndefined();
    });

    it('should test image component functionality', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        // Test toBlock method
        const blockResult = imageDef.toBlock({
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        });

        expect(typeof blockResult).toBe('string');
        expect(blockResult).toContain('![Test image]');
        expect(blockResult).toContain('https://example.com/image.jpg');

        // Test toPreview method
        const previewResult = imageDef.toPreview({
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        });

        expect(typeof previewResult).toBe('string');
        expect(previewResult).toContain('<img');
        expect(previewResult).toContain('src=');
        expect(previewResult).toContain('alt=');
        expect(previewResult).toContain('title=');
      }
    });

    it('should handle empty props for image component', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        const blockResult = imageDef.toBlock({});

        expect(blockResult).toBe('');

        const previewResult = imageDef.toPreview({});

        expect(typeof previewResult).toBe('string');
        expect(previewResult).toContain('<img');
      }
    });

    it('should handle image component with only src', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        const props = { src: 'https://example.com/image.jpg' };
        const blockResult = imageDef.toBlock(props);

        expect(blockResult).toBe('![](https://example.com/image.jpg)');
      }
    });

    it('should verify image component fields structure', () => {
      const imageDef = getComponentDef('image');

      if (imageDef?.fields) {
        const srcField = imageDef.fields.find((field) => field.name === 'src');
        const altField = imageDef.fields.find((field) => field.name === 'alt');
        const titleField = imageDef.fields.find((field) => field.name === 'title');

        expect(srcField).toBeDefined();
        expect(srcField?.widget).toBe('image');

        expect(altField).toBeDefined();
        expect(altField?.required).toBe(false);

        expect(titleField).toBeDefined();
        expect(titleField?.required).toBe(false);
      }
    });

    it('should localize component labels using _ (line 77)', async () => {
      // This tests the localization path where _(...) is called
      const { _ } = await import('@sveltia/i18n');

      vi.clearAllMocks();

      // Mock _ to return a localized string
      vi.mocked(_).mockImplementation((key) => `localized_${key}`);

      const builtInDefs = getBuiltInComponentDefs();

      // Should have localized labels
      builtInDefs.forEach((def) => {
        expect(typeof def.label).toBe('string');
        // Labels should be present (either from mock or actual localization)
        expect(def.label.length).toBeGreaterThan(0);
      });

      // Verify that _ was called for i18n (specifically for labels)
      expect(vi.mocked(_)).toHaveBeenCalled();
    });

    it('should include localized field labels in built-in components', () => {
      // More tests for the localization paths in getBuiltInComponentDefs
      const builtInDefs = getBuiltInComponentDefs();

      builtInDefs.forEach((def) => {
        // Check that fields exist and have localized labels
        if (def.fields && Array.isArray(def.fields)) {
          def.fields.forEach((field) => {
            expect(typeof field.label).toBe('string');
            expect(field.label.length).toBeGreaterThan(0);
          });
        }
      });
    });

    it('should return components with correct field structure', () => {
      // Verify the common image props structure is used correctly
      const builtInDefs = getBuiltInComponentDefs();
      const imageDef = builtInDefs.find((def) => def.id === 'image');

      expect(imageDef).toBeDefined();
      expect(imageDef?.fields).toBeInstanceOf(Array);
      expect(imageDef?.fields.length).toBeGreaterThan(0);

      // Each field should have required structure
      imageDef?.fields.forEach((field) => {
        expect(field).toHaveProperty('name');
        expect(field).toHaveProperty('label');

        // Not all fields have the `widget` property, so just check it exists if present
        if (field.widget) {
          expect(typeof field.widget).toBe('string');
        }
      });
    });
  });

  describe('getComponentDef', () => {
    it('should return undefined for non-existent component', () => {
      const result = getComponentDef('non-existent-component');

      expect(result).toBeUndefined();
    });

    it('should return image component definition', () => {
      const result = getComponentDef('image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('image');
      // The label depends on the i18n mock behavior
      expect(typeof result?.label).toBe('string');
      expect(result?.label.length).toBeGreaterThan(0);
    });

    it('should return linked-image component definition', () => {
      const result = getComponentDef('linked-image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('linked-image');
      expect(result?.fields).toBeInstanceOf(Array);
      expect(result?.fields.length).toBeGreaterThan(3); // Has link field
    });

    it('should return custom registered component', () => {
      const customComponent = {
        id: 'custom',
        label: 'Custom',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('custom', customComponent);

      const result = getComponentDef('custom');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-custom');
      expect(result?.label).toBe('Custom');
      expect(result?.pattern).toEqual(/test/);
      expect(result?.toBlock).toBe(customComponent.toBlock);
      expect(result?.toPreview).toBe(customComponent.toPreview);

      customComponentRegistry.delete('custom');
    });
  });
});
