const { test, expect } = require('@playwright/test');
const { readFile } = require('fs/promises');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const origin = 'https://main--securbank--formstrial.aem.page';
const definition = {
  id: 'application',
  adaptiveform: '0.10.0',
  action: '/submit',
  items: [{
    id: 'applicant',
    name: 'applicant',
    fieldType: 'panel',
    label: { value: 'Applicant' },
    items: [{
      id: 'name',
      name: 'name',
      fieldType: 'text-input',
      label: { value: 'Name' },
      description: 'Your full name',
    }],
  }],
};

async function openForm(page, query = '?quick-edit', input = definition) {
  const requests = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.addInitScript(() => {
    window.Worker = undefined;
    window.originalDispatchEvent = EventTarget.prototype.dispatchEvent;
    window.rendered = [];
    document.addEventListener('form:rendered', (event) => {
      window.rendered.push({
        definition: structuredClone(event.detail.definition),
        connected: event.detail.form.isConnected,
      });
    });
    window.selectionMessages = [];
    window.selectionChannel = new BroadcastChannel('block-operators');
    window.selectionChannel.onmessage = (event) => window.selectionMessages.push(event.data);
  });
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      await route.fulfill({ status: 204 });
    } else if (url.pathname === '/') {
      const json = JSON.stringify(input).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      await route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><script type="module" src="/scripts/scripts.js"></script></head>
          <body><header></header><main><div><div class="form"><div><div>
          <pre><code>${json}</code></pre></div></div></div></div></main><footer></footer></body></html>`,
      });
    } else if (['/blocks/header/header.js', '/blocks/footer/footer.js', '/scripts/delayed.js'].includes(url.pathname)) {
      await route.fulfill({ contentType: 'text/javascript', body: 'export default function () {}' });
    } else if (url.pathname === '/styles/fonts.css') {
      await route.fulfill({ contentType: 'text/css', body: '' });
    } else {
      const file = path.resolve(root, `.${url.pathname}`);
      if (!file.startsWith(`${root}${path.sep}`)) throw new Error('Invalid fixture path');
      await route.fulfill({
        contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
        body: await readFile(file),
      });
    }
  });
  await page.goto(`${origin}/${query}`);
  await expect(page.locator('input#name')).toBeVisible();
  return requests;
}

test('loads the adapter before Layout rendering and preserves the authored definition', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const requests = await openForm(page);
  await expect(page.locator('[data-item-id="applicant"]')).toHaveCount(1);
  await expect(page.locator('[data-item-id="name"] > .field-label')).toHaveAttribute('data-item-prop', 'label.value');
  await expect(page.locator('[data-item-id="name"] > .field-description')).toHaveAttribute('data-item-prop', 'description');
  expect(await page.evaluate(() => window.rendered)).toEqual([{ definition, connected: true }]);
  expect(await page.evaluate(
    () => EventTarget.prototype.dispatchEvent === window.originalDispatchEvent,
  )).toBe(false);
  expect(await page.evaluate(() => window.myForm)).toBeUndefined();
  expect(requests).toContain('/blocks/form/formeditor.js');
  expect(requests).toContain('/blocks/form/formeditor.css');
  expect(requests.some((url) => url.startsWith('/tools/'))).toBe(false);
  expect(errors).toEqual([]);
});

test('publishes clicks without preventing focus and accepts only same-site selections', async ({ page }) => {
  await openForm(page);
  await page.locator('input#name').click();
  await expect(page.locator('input#name')).toBeFocused();
  await expect(page.locator('[data-item-id="name"]')).toHaveClass(/block-operator-selected/);
  await expect.poll(() => page.evaluate(() => window.selectionMessages.at(-1))).toEqual({
    type: 'block-operator-select',
    org: 'formstrial',
    site: 'securbank',
    path: '/',
    blockIndex: 0,
    block: 'form',
    itemId: 'name',
    source: 'preview',
  });
  await page.evaluate(() => {
    window.selectionChannel.postMessage({
      type: 'block-operator-select',
      org: 'other',
      site: 'securbank',
      blockIndex: 0,
      block: 'form',
      itemId: 'applicant',
    });
    window.selectionChannel.postMessage({
      type: 'block-operator-select',
      org: 'formstrial',
      site: 'securbank',
      blockIndex: 0,
      block: 'form',
      itemId: 'applicant',
    });
  });
  await expect(page.locator('[data-item-id="applicant"]')).toHaveClass(/block-operator-selected/);
  await expect(page.locator('[data-item-id="name"]')).not.toHaveClass(/block-operator-selected/);
  await page.evaluate(() => window.selectionChannel.postMessage({
    type: 'block-operator-select',
    org: 'other',
    site: 'securbank',
    blockIndex: 0,
    block: 'form',
    itemId: 'name',
  }));
  // Wait for channel delivery before checking the rejected message.
  await page.waitForTimeout(50);
  await expect(page.locator('[data-item-id="applicant"]')).toHaveClass(/block-operator-selected/);
});

test('tags detached re-renders and fields inserted after rendering', async ({ page }) => {
  await openForm(page);
  await page.evaluate(async ({ input, moduleUrl }) => {
    const { default: decorate } = await import(moduleUrl);
    const block = document.createElement('div');
    block.className = 'form block';
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = JSON.stringify(input);
    pre.append(code);
    block.append(pre);
    await decorate(block);
    window.detachedItemId = block.querySelector('.field-name').dataset.itemId;
    document.querySelector('main .form.block').replaceWith(block);
    const field = block.querySelector('.field-name');
    const replacement = field.cloneNode(true);
    replacement.removeAttribute('data-item-id');
    replacement.querySelector('.field-label').removeAttribute('data-item-prop');
    field.replaceWith(replacement);
  }, { input: definition, moduleUrl: `${origin}/blocks/form/form.js` });
  expect(await page.evaluate(() => window.detachedItemId)).toBe('name');
  await expect(page.locator('[data-item-id="name"] > .field-label')).toHaveAttribute('data-item-prop', 'label.value');
});

test('preserves ordered AEM map rendering without rewriting the authored model', async ({ page }) => {
  const input = structuredClone(definition);
  const panel = input.items[0];
  panel[':items'] = { name: panel.items[0] };
  panel[':itemsOrder'] = ['name'];
  delete panel.items;
  input[':items'] = { applicant: panel };
  input[':itemsOrder'] = ['applicant'];
  delete input.items;
  await openForm(page, '?quick-edit', input);
  expect(await page.evaluate(() => window.rendered[0].definition)).toEqual(input);
  await expect(page.locator('[data-item-id]')).toHaveCount(0);
});

['', '?mode=quick-edit'].forEach((query) => {
  test(`keeps normal runtime active and editor assets absent for ${query || 'Preview'}`, async ({ page }) => {
    const requests = await openForm(page, query);
    await expect.poll(() => page.evaluate(() => window.myForm?.getElement('name')?.id)).toBe('name');
    expect(await page.evaluate(
      () => EventTarget.prototype.dispatchEvent === window.originalDispatchEvent,
    )).toBe(true);
    await expect(page.locator('[data-item-id]')).toHaveCount(0);
    expect(requests).not.toContain('/blocks/form/formeditor.js');
    expect(requests).not.toContain('/blocks/form/formeditor.css');
  });
});
