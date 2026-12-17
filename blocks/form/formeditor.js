/*
 * Form editing support for DA's Layout view (the page loaded with `?quick-edit`). form.js only
 * renders; this module listens for its `form:rendered` event and:
 * - tags each rendered item with its stable id (`data-item-id`: the item's `id`, else `name`,
 *   else JSON pointer, as formItemIds below and in the Form Editor tool assign them), and its
 *   editable parts with the property they show (`data-item-prop`);
 * - syncs the selected item with the block operators' outline and Block Inspector: highlights
 *   it, and publishes clicks on items.
 * scripts/scripts.js loads it only in Layout, so Preview and the published page never run it.
 */
import { loadCSS, toClassName } from '../../scripts/aem.js';

// Selection sync with the Form Editor sidebar. The message protocol must match
// tools/form-editor/block-operator-sync.js; blocks can't import from tools/, so it is kept here.
const SELECT_MESSAGE = 'block-operator-select';
const GET_SELECTION_MESSAGE = 'block-operator-get-selection';
const CHANNEL_NAME = 'block-operators';
const MAX_MESSAGES_PER_SECOND = 30;
const DEV_HOST = /^(?:localhost|127\.0\.0\.1)$/;
const SITE_HOST = /^[a-z0-9-]+--([a-z0-9-]+)--([a-z0-9-]+)\.(?:preview\.da\.live|aem\.page|aem\.live)$/;
const DA_HOST = /^(?:da\.live|[a-z0-9-]+--da-live--[a-z0-9-]+\.aem\.(?:page|live))$/;

function toUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const lower = (value) => String(value ?? '').toLowerCase();
const normalizeBlock = (name) => lower(name).replace(/[\s_-]+/g, ' ').trim();
const sameSite = (a, b) => lower(a?.org) === lower(b?.org) && lower(a?.site) === lower(b?.site);

/** `{ org, site }` of a site origin (`https://{ref}--{site}--{org}.preview.da.live`, aem.page, aem.live). */
function siteOf(origin) {
  const url = toUrl(origin);
  const match = url?.protocol === 'https:' && url.hostname.match(SITE_HOST);
  return match ? { org: match[2], site: match[1] } : null;
}

/** Whether `origin` is DA: da.live, a da-live branch, or a local dev server. */
function isDaOrigin(origin) {
  const url = toUrl(origin);
  if (!url) return false;
  if (DEV_HOST.test(url.hostname)) return true;
  return url.protocol === 'https:' && DA_HOST.test(url.hostname);
}

/** A select message for `scope` (`{ org, site }`; unknown on a local server: accept any). */
function isSelectMessage(data, scope) {
  if (data?.type !== SELECT_MESSAGE || typeof data.block !== 'string') return false;
  if (data.itemId != null && typeof data.itemId !== 'string') return false;
  if (!Number.isInteger(data.blockIndex)) return false;
  return !scope?.org || !scope?.site || sameSite(data, scope);
}

/** Whether two select messages select the same item (the source doesn't matter). */
function sameSelection(a, b) {
  return !!a && !!b && normalizeBlock(a.block) === normalizeBlock(b.block)
    && a.blockIndex === b.blockIndex && (a.itemId ?? null) === (b.itemId ?? null)
    && sameSite(a, b);
}

// A runaway exchange (e.g. two senders echoing each other) is cut off past the limit per second.
function rateLimiter(limit = MAX_MESSAGES_PER_SECOND) {
  let start = 0;
  let count = 0;
  let warned = false;
  return () => {
    const t = Date.now();
    if (t - start >= 1000) {
      start = t;
      count = 0;
    }
    count += 1;
    if (count <= limit) return true;
    if (!warned) {
      warned = true;
      // eslint-disable-next-line no-console
      console.warn('[block-operators] too many selection messages; dropping some');
    }
    return false;
  };
}

/**
 * Stable ids for the items of a form model: the item's `id`, else its `name`, else its JSON
 * pointer (`/items/17/items/0`). An id already taken falls back to the pointer.
 */
function formItemIds(model) {
  const idOf = new Map();
  const pointerOf = new Map();
  const walk = (items, base) => (Array.isArray(items) ? items : []).forEach((item, index) => {
    const pointer = `${base}/items/${index}`;
    let id = [item?.id, item?.name].find((value) => typeof value === 'string' && value) ?? pointer;
    if (pointerOf.has(id)) id = pointer;
    idOf.set(pointer, id);
    pointerOf.set(id, pointer);
    walk(item?.items, pointer);
  });
  walk(model?.items, '');
  return { idOf, pointerOf };
}

/** The da.live origin this iframe is embedded in, or null. */
function parentOrigin() {
  if (window.parent === window) return null;
  const candidates = [
    window.location.ancestorOrigins?.[0],
    document.referrer && toUrl(document.referrer)?.origin,
  ];
  return candidates.find((origin) => origin && isDaOrigin(origin)) ?? null;
}

/**
 * Join the sync from this iframe. `onSelect(message)` gets select messages for `scope` from the
 * parent (DA) or the channel. Returns `{ publish(message), requestSelection() }`.
 */
function connectFrame({ scope, onSelect }) {
  const parent = parentOrigin();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null;
  const allow = rateLimiter();
  let last = null;
  // The same selection arrives twice (channel and relay): apply it once.
  const accept = (data) => {
    if (!isSelectMessage(data, scope()) || sameSelection(data, last) || !allow()) return;
    last = data;
    onSelect(data);
  };
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || !isDaOrigin(event.origin)) return;
    accept(event.data);
  });
  channel?.addEventListener('message', (event) => accept(event.data));
  return {
    publish(message) {
      const full = { type: SELECT_MESSAGE, ...scope(), ...message };
      if (sameSelection(full, last) || !allow()) return;
      last = full;
      channel?.postMessage(full);
      if (parent) window.parent.postMessage(full, parent);
    },
    requestSelection() {
      if (parent) window.parent.postMessage({ type: GET_SELECTION_MESSAGE }, parent);
    },
  };
}

const SELECTED_CLASS = 'block-operator-selected';
const ITEM = '.field-wrapper[data-id]';
const PARTS = [
  [':scope > .field-label', 'label.value'],
  [':scope > .field-description', 'description'],
];
const TYPE_PARTS = {
  image: [':scope > picture', 'value'],
  'plain-text': [':scope > p', 'value'],
};

// The rendered items whose nearest enclosing item is `scope` (the form, or a panel instance).
function childItems(scope) {
  return [...scope.querySelectorAll(ITEM)]
    .filter((el) => el.parentElement.closest(`${ITEM}, form`) === scope);
}

// Rendered elements of an authored item among its siblings: by name (repeatable panels render
// one element per instance), else by authored id, else by position.
function findRendered(candidates, item, index) {
  const cls = item?.name ? `field-${toClassName(item.name)}` : null;
  const byName = cls ? candidates.filter((el) => el.classList.contains(cls)) : [];
  if (byName.length) return byName;
  const byId = item?.id ? candidates.filter((el) => el.dataset.id === item.id) : [];
  if (byId.length) return byId;
  return candidates[index] ? [candidates[index]] : [];
}

function tagElement(element, itemId, item) {
  element.dataset.itemId = itemId;
  [...PARTS, ...(TYPE_PARTS[item?.fieldType] ? [TYPE_PARTS[item.fieldType]] : [])]
    .forEach(([selector, prop]) => {
      element.querySelector(selector)?.setAttribute('data-item-prop', prop);
    });
}

/** Tag the rendered items of `form` (a <form>) from the authored `definition`. */
function tagItems(form, definition) {
  const { idOf } = formItemIds(definition);
  const walk = (items, scopes, base) => (Array.isArray(items) ? items : []).forEach((item, i) => {
    const pointer = `${base}/items/${i}`;
    const found = scopes.flatMap((scope) => findRendered(childItems(scope), item, i));
    // A repeatable panel renders a container whose items are its instances (same name).
    const elements = found.flatMap((el) => {
      const instances = childItems(el).filter((child) => child.dataset.repeatable === 'true'
        && child.className.split(' ').some((c) => c.startsWith('field-') && el.classList.contains(c)));
      return instances.length ? [el, ...instances] : [el];
    });
    elements.forEach((el) => tagElement(el, idOf.get(pointer), item));
    const scopesOfItems = elements.filter((el) => !elements.some((other) => other !== el
      && el.contains(other)));
    if (Array.isArray(item?.items)) walk(item.items, scopesOfItems, pointer);
  });
  walk(definition?.items, [form], '');
}

// Index of a block among the page's top-level blocks (DA counts the document's blocks the same
// way, except for auto-blocks; receivers also match by item id).
function blockOrdinal(block) {
  return [...document.querySelectorAll('main .block')]
    .filter((el) => !el.parentElement.closest('.block'))
    .indexOf(block);
}

function highlightItem(message, { scroll = true } = {}) {
  document.querySelectorAll(`main .form .${SELECTED_CLASS}`)
    .forEach((el) => el.classList.remove(SELECTED_CLASS));
  if (message?.itemId == null) return;
  const selector = `[data-item-id="${CSS.escape(message.itemId)}"]`;
  const blocks = [...document.querySelectorAll('main .form.block')]
    .filter((block) => block.querySelector(selector));
  const block = blocks.find((el) => blockOrdinal(el) === message.blockIndex) ?? blocks[0];
  const item = block?.querySelector(selector);
  if (!item) return;
  item.classList.add(SELECTED_CLASS);
  if (scroll) item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// On a local dev server the hostname doesn't name the site; take it from DA's messages.
const state = { current: null, site: siteOf(window.location.origin) };

const connection = connectFrame({
  scope: () => state.site,
  onSelect: (message) => {
    if (normalizeBlock(message.block) !== 'form') return;
    state.site ??= message.org && message.site ? { org: message.org, site: message.site } : null;
    state.current = message;
    highlightItem(message);
  },
});

// Capture, and no preventDefault: quick-edit keeps handling the same click.
document.addEventListener('click', (event) => {
  const item = event.target.closest?.('.form.block [data-item-id]');
  if (!item) return;
  const message = {
    path: window.location.pathname,
    blockIndex: blockOrdinal(item.closest('.form.block')),
    block: 'form',
    itemId: item.dataset.itemId,
    source: 'preview',
  };
  state.current = message;
  highlightItem(message);
  connection.publish(message);
}, true);

const observed = new WeakSet();

function attach(form, definition) {
  tagItems(form, definition);
  highlightItem(state.current);
  if (observed.has(form)) return;
  observed.add(form);
  // Rules add and remove items (repeatable instances, fragments): tag what they render.
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      tagItems(form, definition);
      highlightItem(state.current, { scroll: false });
    });
  }).observe(form, { childList: true, subtree: true });
}

// form.js fires `form:rendered` on its block, but a re-rendered block can be built off-page, and
// then the event never reaches the document. So catch it where it's dispatched.
const { dispatchEvent } = EventTarget.prototype;
EventTarget.prototype.dispatchEvent = function dispatchFormEvent(event) {
  const result = dispatchEvent.call(this, event);
  if (event?.type === 'form:rendered') {
    const { form, definition } = event.detail ?? {};
    if (form && definition) attach(form, definition);
  }
  return result;
};

// An off-page block is swapped in later: highlight the selection once it's in the page.
let swapPending = false;
new MutationObserver(() => {
  if (swapPending) return;
  swapPending = true;
  requestAnimationFrame(() => {
    swapPending = false;
    highlightItem(state.current, { scroll: false });
  });
}).observe(document.body, { childList: true, subtree: true });

loadCSS(`${window.hlx?.codeBasePath ?? ''}/blocks/form/formeditor.css`);
connection.requestSelection();
