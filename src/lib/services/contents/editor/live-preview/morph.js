/**
 * Get what tells an element apart from its siblings, to match it between two renders.
 * @param {Node} node Node.
 * @returns {string | undefined} Key, or `undefined` if the node has none.
 */
const getKey = (node) => {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return undefined;
  }

  const element = /** @type {Element} */ (node);
  const { nodeName } = element;

  // A style sheet keeps being used rather than loaded again
  if (nodeName === 'LINK') {
    return `LINK ${element.getAttribute('rel')} ${element.getAttribute('href')}`;
  }

  if (element.id) {
    return `${nodeName}#${element.id}`;
  }

  const keyPath = element.getAttribute('data-key-path');

  return keyPath === null ? undefined : `${nodeName}[${keyPath}]`;
};

/**
 * Make the attributes of an element match another’s. Whether a `<details>` element is open is left
 * to the user.
 * @param {Element} target Element being shown.
 * @param {Element} source Element rendered.
 */
export const syncAttributes = (target, source) => {
  const keepOpen = target.nodeName === 'DETAILS';

  [...target.attributes].forEach(({ name, namespaceURI, localName }) => {
    if (!(keepOpen && name === 'open') && !source.hasAttributeNS(namespaceURI, localName)) {
      target.removeAttributeNS(namespaceURI, localName);
    }
  });

  [...source.attributes].forEach((attribute) => {
    const { name, namespaceURI, localName, value } = attribute;

    if (
      !(keepOpen && name === 'open') &&
      target.getAttributeNS(namespaceURI, localName) !== value
    ) {
      // Copied as a node, as setting by name throws for some attributes the HTML parser accepts,
      // like `x-bind:class` or `:class`
      target.setAttributeNodeNS(/** @type {Attr} */ (attribute.cloneNode()));
    }
  });
};

/**
 * Make the children of an element match another’s, keeping the nodes that stay, so the scroll
 * position, focus and loaded files stay too.
 * @param {Node} target Node being shown.
 * @param {Node} source Node rendered.
 */
export const morphChildren = (target, source) => {
  const doc = /** @type {Document} */ (target.ownerDocument);
  /** @type {Map<string, ChildNode[]>} */
  const keyed = new Map();

  target.childNodes.forEach((node) => {
    const key = getKey(node);

    if (key !== undefined) {
      keyed.set(key, [...(keyed.get(key) ?? []), node]);
    }
  });

  const sourceKeys = new Set([...source.childNodes].map(getKey));
  /** @type {ChildNode | null} */
  let cursor = target.firstChild;

  /**
   * Check whether a node has a key that nothing rendered has.
   * @param {Node} node Node.
   * @returns {boolean} Result.
   */
  const isGone = (node) => {
    const key = getKey(node);

    return key !== undefined && !sourceKeys.has(key);
  };

  source.childNodes.forEach((sourceNode) => {
    // A keyed node that has gone, e.g. a heading whose ID follows its text, is removed once it’s
    // reached, or none of the nodes after it would be matched, and all of them would be replaced
    while (cursor && isGone(cursor)) {
      const next = cursor.nextSibling;

      cursor.remove();
      cursor = next;
    }

    const key = getKey(sourceNode);
    /** @type {ChildNode | undefined} */
    let match;

    if (key !== undefined) {
      match = keyed.get(key)?.shift();
    } else if (
      cursor &&
      getKey(cursor) === undefined &&
      cursor.nodeName === sourceNode.nodeName &&
      cursor.nodeType === sourceNode.nodeType
    ) {
      match = cursor;
    }

    if (!match) {
      target.insertBefore(doc.importNode(sourceNode, true), cursor);

      return;
    }

    if (match === cursor) {
      cursor = cursor.nextSibling;
    } else {
      target.insertBefore(match, cursor);
    }

    if (match.nodeType === Node.ELEMENT_NODE) {
      syncAttributes(/** @type {Element} */ (match), /** @type {Element} */ (sourceNode));
      morphChildren(match, sourceNode);
    } else if (match.nodeValue !== sourceNode.nodeValue) {
      match.nodeValue = sourceNode.nodeValue;
    }
  });

  while (cursor) {
    const next = cursor.nextSibling;

    cursor.remove();
    cursor = next;
  }
};

/**
 * Update a document being shown with a newly rendered one, without loading it again.
 * @param {Document} target Document being shown.
 * @param {Document} source Rendered document.
 */
export const morphDocument = (target, source) => {
  const root = /** @type {HTMLElement} */ (target.documentElement);
  // Set by the preview viewport, to hide the scrollbars of a narrow frame
  const { scrollbarWidth } = root.style;

  syncAttributes(root, source.documentElement);
  morphChildren(root, source.documentElement);

  if (scrollbarWidth) {
    root.style.scrollbarWidth = scrollbarWidth;
  }
};

/**
 * How long to wait for new style sheets before giving up on the scroll position, in milliseconds.
 */
const STYLE_SHEET_TIMEOUT = 5000;

/**
 * Update the document in a frame, keeping the reader where they are. A style sheet `<link>` that is
 * new, or has moved, e.g. from `<body>` to `<head>`, isn’t applied at once. WebKit, which lays the
 * page out as it renders, moves to the top meanwhile, unless the layout is done before that. An
 * unstyled page can also be too short for the position, which is then taken back once the style
 * sheets are in, unless the reader has scrolled since. Otherwise the browser is left to anchor the
 * scroll position, and containers scrolled within the page aren’t touched.
 * @param {Window} win Window of the frame.
 * @param {Document} source Rendered document.
 * @returns {() => void} Function to stop waiting, to be called before the next update.
 */
export const morphKeepingScroll = (win, source) => {
  const target = win.document;
  const { scrollX, scrollY } = win;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  morphDocument(target, source);

  /**
   * Check whether a style sheet is still on its way.
   * @returns {boolean} Result.
   */
  const isLoading = () =>
    [...target.querySelectorAll('link[rel~="stylesheet" i]')].some(
      (link) => !(/** @type {HTMLLinkElement} */ (link).sheet),
    );

  if (!isLoading()) {
    return () => {};
  }

  // Reading these lays the page out now
  const { scrollHeight, clientHeight } = /** @type {Element} */ (target.scrollingElement);
  const top = win.scrollY;
  // Only a position the page is too short for is given back, not one the browser has anchored
  const clamped = top < scrollY && top >= scrollHeight - clientHeight - 1;
  const deadline = Date.now() + STYLE_SHEET_TIMEOUT;

  /**
   * Wait for the style sheets, which fire no events in a frame without scripts in WebKit.
   */
  const wait = () => {
    if (isLoading() && Date.now() < deadline) {
      timer = setTimeout(wait, 50);
    } else if (win.scrollY === top) {
      win.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    }
  };

  if (clamped) {
    wait();
  }

  return () => clearTimeout(timer);
};
