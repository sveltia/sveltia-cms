// @ts-nocheck
// @vitest-environment happy-dom
/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, it, vi } from 'vitest';

import { getEditorComponentNames } from '$lib/services/contents/fields/rich-text/options';
import { countMatches, expectLinearTime } from '$lib/test/complexity';

import { getComponentDef } from './definitions';
import {
  getCustomImageComponentId,
  getImageComponentDefs,
  getImageComponentId,
  IMAGE_COMPONENT,
  IMAGE_COMPONENT_IDS,
  isImageComponentId,
  LINKED_IMAGE_COMPONENT,
} from './image';

// Mock dependencies
vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

describe('image', () => {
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
      getImageComponentDefs()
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

    it('should leave a figure alone if one of its attributes would be lost', () => {
      const caption = '<figcaption>C</figcaption>';

      [
        `<figure><img src="a.png" alt="A" class="big">${caption}</figure>`,
        `<figure><a href="/x"><img src="a.png" loading="lazy"></a>${caption}</figure>`,
        `<figure><a href="/x" target="_blank"><img src="a.png"></a>${caption}</figure>`,
      ].forEach((html) => {
        expect(() =>
          LINKED_IMAGE_COMPONENT.fromBlock(html.match(LINKED_IMAGE_COMPONENT.pattern)),
        ).toThrow('The image has an unsupported attribute');
      });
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
      // The figure would be lost without a caption
      expect(
        '<figure><img src="a.png"><figcaption></figcaption></figure>'.match(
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
    const getDef = (id) => getImageComponentDefs().find((def) => def.id === id);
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

  describe('getImageComponentDefs', () => {
    it('should return array of built-in component definitions', () => {
      const builtInDefs = getImageComponentDefs();

      expect(Array.isArray(builtInDefs)).toBe(true);
      expect(builtInDefs.length).toBe(4);
    });

    it('should include the captioned and uncaptioned image and linked-image components', () => {
      expect(getImageComponentDefs().map(({ id }) => id)).toEqual(IMAGE_COMPONENT_IDS);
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
      getImageComponentDefs().forEach((def) => {
        expect(def).not.toHaveProperty('createMarkdown');
      });
    });

    it('should return components with localized labels', () => {
      const builtInDefs = getImageComponentDefs();

      builtInDefs.forEach((def) => {
        expect(typeof def.label).toBe('string');
        expect(def.label.length).toBeGreaterThan(0);
      });
    });
  });
});

const ALL = [
  'src',
  'alt',
  'title',
  'caption',
  'link',
  'class',
  'width',
  'height',
  'focus',
  'credit',
  'description',
  'created_date',
  'latitude',
  'longitude',
];

/**
 * Get the image component for the given `image_fields` option.
 * @param {any[]} items Option value.
 * @returns {any} Definition.
 */
const getDef = (items) => getComponentDef(getCustomImageComponentId(items));

/**
 * Read the Markdown of an image and write it back.
 * @param {any} def Definition.
 * @param {string} markdown Markdown.
 * @returns {string | undefined} Markdown, or `undefined` if the component doesn’t match all of it,
 * so the editor keeps it as it is.
 */
const roundTrip = (def, markdown) => {
  const match = markdown.match(def.pattern);

  return match?.[0] === markdown ? def.toBlock(def.fromBlock(match)) : undefined;
};

describe('image component with the `image_fields` option', () => {
  it('has an ID for each option value', () => {
    const id = getCustomImageComponentId(['src', 'alt']);

    expect(getCustomImageComponentId(['src', 'alt'])).toBe(id);
    expect(getCustomImageComponentId(['src'])).not.toBe(id);
    expect(
      new Set(
        [/a/, /b/].map((regex) =>
          getCustomImageComponentId([{ name: 'src' }, { name: 'alt', pattern: [regex, 'Error'] }]),
        ),
      ).size,
    ).toBe(2);
    expect(isImageComponentId(id)).toBe(true);
    expect(isImageComponentId('linked-image')).toBe(true);
    expect(isImageComponentId('x-custom-image-1')).toBe(false);
    expect(
      getEditorComponentNames({
        name: 'body',
        widget: 'markdown',
        editor_components: ['image', 'table'],
        linked_images: false,
        image_fields: ['src', 'alt'],
      }),
    ).toEqual([id, 'table']);
  });

  it('has a field for each property, and a hidden one for other text', () => {
    const { fields } = getDef([
      'alt',
      'alt',
      'unknown',
      { name: 'url', property: 'src', label: 'File' },
      { name: 'align', property: 'class', options: ['a', 'b'] },
    ]);

    expect(
      fields.map((/** @type {any} */ { name, widget, required }) => [name, widget, required]),
    ).toEqual([
      ['src', 'image', true],
      ['alt', 'string', false],
      ['class', 'select', false],
      ['title', 'hidden', false],
      ['caption', 'hidden', false],
      ['description', 'hidden', false],
      ['credit', 'hidden', false],
      ['link', 'hidden', false],
      ['html', 'hidden', false],
    ]);
    expect(fields[0].label).toBe('File');
  });

  it.each([
    '![A](/a.png)',
    '![A \\[1\\]](/a.png "T")',
    '[![A](/a.png)](/link)',
    '<img src="/a.png" alt="" width="40" height="20" />',
    '<img src="/a.png" alt="A &amp; B" title="T" class="x y" width="40" height="20" style="object-position: 10.5% 100%" data-credit="<a href=&quot;/&quot;>Jane</a>" data-description="D" data-created-date="2026-01-02" />',
    '<img src="/a.png" alt="" data-latitude="45.5017123" data-longitude="-73.6" />',
    '<img src="/a.png" alt="" data-latitude="0" data-longitude="0.0000001" />',
    '<img src="/a.png" alt="" data-latitude="-90" data-longitude="180" />',
    '<img src="/a.png" alt="" data-latitude="89.9" data-longitude="-179.9" />',
    '<a href="/link"><img src="/a.png" alt="" width="40" /></a>',
    '<figure><img src="/a.png" alt="" width="40" /><figcaption>A & <b>B</b></figcaption></figure>',
    '<figure><a href="/link"><img src="/a.png" alt="" /></a><figcaption>C</figcaption></figure>',
    '<img src="/a.png" alt="" title="T">',
    '<img src="/a.png" alt=""/>',
    '<img src="/a.png" alt="1 < 2 > 0" />',
    '<img src="/a.png" alt="a &amp;lt; b" />',
    '<a href="/x?a=1&amp;amp=2"><img src="/a.png" alt=""></a>',
    '<figure><img src="/a.png" alt=""><figcaption>C</figcaption></figure>',
    // The center can override the position in a style sheet
    '<img src="/a.png" alt="" style="object-position: 50% 50%">',
    '<img src="/a.png" alt="></a>" >',
  ])('keeps %s as it is', (markdown) => {
    expect(roundTrip(getDef(ALL), markdown)).toBe(markdown);
  });

  it('keeps the text of a property that isn’t listed', () => {
    const def = getDef(['src', 'width']);

    expect(roundTrip(def, '[![A](/a.png "T")](/link)')).toBe('[![A](/a.png "T")](/link)');
    expect(roundTrip(def, '<img src="/a.png" alt="" class="x" />')).toBe(
      '<img src="/a.png" alt="" class="x" />',
    );
  });

  it.each([
    '<img src="/a.png" alt="" loading="lazy" />',
    '<img src="/a.png" alt="" height="20" />',
    '<img src="/a.png" alt="" width="50%" />',
    '<img src="/a.png" alt="" style="float: left" />',
    '<img src="/a.png" alt="" data-latitude="45.5" />',
    '<img alt="" width="40" />',
    '<img src="/a.png" alt="" src="/b.png" />',
    "<img src='/a.png' alt='' />",
    '<a href="/link" target="_blank"><img src="/a.png" alt="" /></a>',
    '<figure><a href="/" rel="x"><img src="/a.png" alt="" /></a><figcaption>C</figcaption></figure>',
    // The link or the figure would be lost
    '<a href=""><img src="/a.png" alt="" /></a>',
    '<figure><a href=""><img src="/a.png" alt="" /></a><figcaption>C</figcaption></figure>',
    '<figure><img src="/a.png" alt="" /><figcaption></figcaption></figure>',
  ])('leaves %s to the editor', (markdown) => {
    expect(roundTrip(getDef(['src', 'alt', 'width', 'focus']), markdown)).toBeUndefined();
  });

  it.each([
    'data-latitude="90.1"',
    'data-latitude="-200"',
    'data-latitude="45,5"',
    'data-longitude="180.1"',
    'data-longitude="190"',
  ])('leaves an image with the invalid %s to the editor', (attribute) => {
    // It would otherwise be an error the user may not be able to correct
    expect(roundTrip(getDef(ALL), `<img src="/a.png" alt="" ${attribute} />`)).toBeUndefined();
  });

  it('throws on an element it can’t write back, so it’s left as text', () => {
    const def = getDef(['src', 'alt', 'focus']);
    const match = '<img src="/a.png" alt="" />'.match(def.pattern);

    match[0] = '<img src="/a.png" alt="" id="x" />';
    expect(() => def.fromBlock(match)).toThrow('unsupported attribute');
  });

  it('writes the HTML only when it’s needed', () => {
    const def = getDef(ALL);

    expect(def.toBlock({ src: '/a.png', alt: 'A', width: null, focus: null })).toBe('![A](/a.png)');
    expect(def.toBlock({ src: '/a.png', credit: 'A\n B' })).toBe(
      '<img src="/a.png" alt="" data-credit="A B" />',
    );
    expect(def.toBlock({ src: '/a.png', latitude: null, longitude: null })).toBe('![](/a.png)');
    expect(def.toBlock({ src: '/a.png', latitude: 0, longitude: -73.6 })).toBe(
      '<img src="/a.png" alt="" data-latitude="0" data-longitude="-73.6" />',
    );
    // Kept as typed until it’s corrected
    expect(def.toBlock({ src: '/a.png', latitude: '45,5' })).toBe(
      '<img src="/a.png" alt="" data-latitude="45,5" />',
    );
    expect(def.toBlock({ src: '' })).toBe('');
    expect(def.toPreview({ src: '/a.png', link: '/x' })).toBe(
      '<a href="/x"><img src="/a.png" alt="" /></a>',
    );
  });

  it('reads and writes elements', () => {
    const def = getDef(ALL);

    /**
     * Read an element and write it back.
     * @param {string} html HTML.
     * @returns {string | undefined} HTML, or `undefined` if it isn’t an image.
     */
    const convert = (html) => {
      const { body } = new DOMParser().parseFromString(html, 'text/html');
      const props = def.fromBlockHTML(body.firstElementChild);

      return props && def.toBlockHTML(props).outerHTML;
    };

    expect(convert('<a href="/x"><img src="/a.png" alt="" width="40"></a>')).toBe(
      '<a href="/x"><img src="/a.png" alt="" width="40"></a>',
    );
    expect(convert('<figure><img src="/a.png" alt=""><figcaption>C</figcaption></figure>')).toBe(
      '<figure><img src="/a.png" alt=""><figcaption>C</figcaption></figure>',
    );
    // As any other attribute in HTML
    expect(convert('<img src="/a.png" alt="" loading="lazy">')).toBe('<img src="/a.png" alt="">');
    expect(convert('<img src="/a.png" alt="" width="50%" style="float: left">')).toBe(
      '<img src="/a.png" alt="">',
    );
    expect(convert('<img src="/a.png" alt="" data-latitude="45°N" data-longitude="-1.5">')).toBe(
      '<img src="/a.png" alt="" data-longitude="-1.5">',
    );
    expect(convert('<a href="/x">Text <img src="/a.png" alt=""></a>')).toBeUndefined();
    expect(convert('<figure><img src="/a.png" alt=""></figure>')).toBeUndefined();
    expect(def.toBlockHTML({ src: '' })).toBe('');

    // The link stays around both the text and the image
    const { body } = new DOMParser().parseFromString(
      '<a href="/x">Text <img src="/a.png" alt=""></a>',
      'text/html',
    );

    expect(def.fromBlockHTML(body.querySelector('img'))).toMatchObject({ src: '/a.png', link: '' });
  });

  it.each([
    ['unclosed tags', '<img src="a" '],
    ['unclosed tags without a source', '<img alt="a" '],
    ['unclosed values', '<img src="a'],
    ['tags without attributes', '<img '],
    ['whitespace', ' ', '<img src="a"'],
    ['attributes', ' alt="a"', '<img'],
    ['unclosed links', '<a href="a"><img src="a">'],
    ['unclosed figures', '<figure><img src="a"><figcaption>'],
  ])('matches %s in linear time', (_label, text, prefix = '') => {
    const { pattern } = getDef(ALL);

    expectLinearTime(
      (size) => prefix + text.repeat(size),
      (input) => countMatches(input, new RegExp(pattern, 'g')),
      500,
    );
  });
});
