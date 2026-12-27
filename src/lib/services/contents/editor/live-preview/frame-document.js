/**
 * Get the URL a document’s relative URLs are resolved against: the page’s, or the one in its own
 * `<base>` element, which is relative to the page’s.
 * @param {Document} doc Document.
 * @param {string} pageURL Page URL.
 * @returns {string} Base URL.
 */
const getBaseURL = (doc, pageURL) => {
  const href = doc.querySelector('base[href]')?.getAttribute('href');

  try {
    return new URL(href ?? '', pageURL).href;
  } catch {
    return pageURL;
  }
};

/**
 * `http-equiv` values of the `<meta>` elements left out of a preview: a refresh would take the
 * frame elsewhere, and the site’s Content Security Policy would block the blob URLs of the images,
 * among other things, as the frame has the CMS’s origin.
 */
const REMOVED_HTTP_EQUIV_VALUES = ['refresh', 'content-security-policy'];
/**
 * Elements that can be read as a property of the document, by their name or, for some, ID.
 */
const DOCUMENT_PROPERTY_ELEMENTS = ['embed', 'form', 'iframe', 'img', 'object'];

/**
 * Properties used while a page is merged, which a control in a form would replace on the form.
 */
const ELEMENT_PROPERTIES = [
  'attributes',
  'childNodes',
  'cloneNode',
  'closest',
  'firstChild',
  'getAttribute',
  'getAttributeNS',
  'hasAttributeNS',
  'insertBefore',
  'localName',
  'matches',
  'namespaceURI',
  'nextSibling',
  'nodeName',
  'nodeType',
  'nodeValue',
  'ownerDocument',
  'remove',
  'removeAttributeNS',
  'setAttributeNodeNS',
  'textContent',
];

/**
 * Take the names and IDs out of a tree that would replace a built-in property of the document or a
 * form, such as `createElement` of `<img name="createElement">`, and break what reads it.
 * @param {Element[]} elements Elements with a name or ID.
 */
const removeShadowingNames = (elements) => {
  elements.forEach((element) => {
    const isDocumentProperty = DOCUMENT_PROPERTY_ELEMENTS.includes(element.localName);

    ['name', 'id'].forEach((attribute) => {
      const value = Element.prototype.getAttribute.call(element, attribute);

      if (
        value !== null &&
        ((isDocumentProperty && value in Document.prototype) || ELEMENT_PROPERTIES.includes(value))
      ) {
        Element.prototype.removeAttribute.call(element, attribute);
      }
    });
  });
};

/**
 * Policy added to a preview. Scripts can’t run in the frame as it’s sandboxed, so this only backs
 * that up.
 */
const CONTENT_SECURITY_POLICY = "script-src 'none'; form-action 'none'";

/**
 * Take out of a tree, templates included, what could run or take the frame elsewhere. A closed
 * declarative shadow root is opened, as the links in it couldn’t be told apart otherwise.
 * @param {Document | DocumentFragment} root Tree.
 */
const sanitize = (root) => {
  root.querySelectorAll('script, base, meta[http-equiv]').forEach((element) => {
    const httpEquiv = element.getAttribute('http-equiv')?.trim().toLowerCase() ?? '';

    if (element.nodeName !== 'META' || REMOVED_HTTP_EQUIV_VALUES.includes(httpEquiv)) {
      element.remove();
    }
  });

  root.querySelectorAll('template').forEach((template) => {
    if (template.hasAttribute('shadowrootmode')) {
      template.setAttribute('shadowrootmode', 'open');
    }

    // An SVG or MathML element of the same name has no content of its own
    if (template.content) {
      removeShadowingNames([...template.content.querySelectorAll('[name], [id]')]);
      sanitize(template.content);
    }
  });
};

/**
 * Parse a rendered page to be shown in the preview frame. Scripts don’t run in the frame, so they
 * are left out, along with some `<meta>` elements, see {@link REMOVED_HTTP_EQUIV_VALUES}.
 * @param {string} html Complete HTML document.
 * @param {string} pageURL URL of the page, which its relative URLs are resolved against.
 * @returns {Document} Document.
 */
export const parsePreviewDocument = (html, pageURL) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // First of all, and with the built-in method, as the document’s own can have been replaced
  removeShadowingNames([...Document.prototype.querySelectorAll.call(doc, '[name], [id]')]);

  const baseURL = getBaseURL(doc, pageURL);

  sanitize(doc);

  const base = doc.createElement('base');

  base.setAttribute('href', baseURL);

  const policy = doc.createElement('meta');

  policy.setAttribute('http-equiv', 'Content-Security-Policy');
  policy.setAttribute('content', CONTENT_SECURITY_POLICY);
  doc.head.prepend(policy, base);

  return doc;
};

/**
 * Get the text of a parsed document to be loaded into a frame.
 * @param {Document} doc Document.
 * @returns {string} HTML.
 */
export const serializeDocument = (doc) => `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
