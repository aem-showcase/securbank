const { test, expect } = require('@playwright/test');
const { readFile } = require('fs/promises');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const origin = 'https://securbank.test';
const adapter = '/blocks/form/integrations/brand-concierge-adapter.js';

function definition(id = 'application') {
  return {
    id,
    adaptiveform: '0.10.0',
    title: 'Bank application',
    action: '/native-submit',
    properties: { theme: 'securbank' },
    items: [
      {
        id: `${id}-name`,
        name: 'name',
        fieldType: 'text-input',
        label: { value: 'Name' },
        required: true,
      },
      {
        id: `${id}-submit`,
        fieldType: 'button',
        label: { value: 'Apply' },
        events: { click: 'submitForm()' },
      },
    ],
  };
}

async function mountProvider(page, input = definition(), assetOrigin = origin) {
  await page.evaluate(async ({ moduleUrl, formDefinition }) => {
    const { createAdaptiveFormProvider } = await import(moduleUrl);
    window.events = [];
    window.input = formDefinition;
    window.instance = createAdaptiveFormProvider().render(document.querySelector('#mount'), {
      input: formDefinition,
      locale: 'en-GB',
    });
    window.instance.onEvent((event) => window.events.push(event));
  }, { moduleUrl: `${assetOrigin}${adapter}`, formDefinition: input });
  await expect.poll(() => page.evaluate(() => window.events.at(-1)?.type)).toBe('activated');
}

test.beforeEach(async ({ context, page }) => {
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (!['securbank.test', 'assets.test'].includes(url.hostname)) {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (url.pathname === '/') {
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head></head><body><main><aside id="mount"></aside></main></body></html>',
      });
      return;
    }
    try {
      const file = path.resolve(root, `.${url.pathname}`);
      if (!file.startsWith(`${root}${path.sep}`)) throw new Error('Invalid fixture path');
      const body = await readFile(file);
      const contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
      await route.fulfill({ body, contentType, headers });
    } catch {
      await route.fulfill({ status: 404, headers });
    }
  });
  await page.goto(origin);
});

test('registers the opt-in provider after the Web Client is ready', async ({ page }) => {
  await page.evaluate(async (moduleUrl) => {
    window.adobe = {
      concierge: { registerFormProvider: (provider) => { window.provider = provider; } },
    };
    await import(moduleUrl);
  }, '/blocks/form/integrations/brand-concierge.js');
  await expect.poll(() => page.evaluate(() => window.provider?.id)).toBe('adaptive-form');
});

test('reports an incompatible Web Client rather than claiming provider registration succeeded', async ({ page }) => {
  const error = await page.evaluate(async (moduleUrl) => {
    const { installAdaptiveFormProvider } = await import(moduleUrl);
    try {
      installAdaptiveFormProvider();
      return null;
    } catch (failure) {
      return failure.message;
    }
  }, adapter);
  expect(error).toContain('registerFormProvider is unavailable');
});

test('renders the banking theme inside main without creating a worker or mutating input', async ({ page }) => {
  await page.evaluate(() => {
    window.Worker = class {
      constructor() { throw new Error('Embedded forms must not create workers'); }
    };
  });
  const input = definition();
  await mountProvider(page, input);
  const form = page.locator('#mount .form.securbank form');
  await expect(form).toHaveAttribute('lang', 'en-GB');
  await expect(form).toHaveAttribute('aria-label', 'Bank application');
  await expect(form).toHaveCSS('display', 'grid');
  await expect(form).toHaveCSS('border-radius', '16px');
  await expect(page.locator('#mount')).toContainText('Cancel');
  expect(await page.evaluate(() => window.input)).toEqual(input);
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.myForm.getElement('application-name').required)).toBe(true);
});

[
  { theme: undefined, rootFontSize: '16px', scenario: 'without a theme' },
  { theme: 'securbank', rootFontSize: '24px', scenario: 'with the SecurBank theme and enlarged text' },
].forEach(({ theme, rootFontSize, scenario }) => {
  test(`keeps selected dropdown text visible ${scenario}`, async ({ page }) => {
    const input = definition();
    input.properties = theme ? { theme } : {};
    input.items.splice(1, 0, {
      id: 'investment',
      name: 'investment',
      fieldType: 'drop-down',
      type: 'string',
      enum: ['10000', '50000'],
      enumNames: ['$ 10,000 - $ 50,000', '$ 50,000 - $ 100,000'],
    });
    await mountProvider(page, input);
    await page.addStyleTag({
      content: `:root {
        font-size: ${rootFontSize};
        --form-input-padding: 1rem;
        --form-input-font-size: 14px;
      }`,
    });
    const select = page.locator('#investment');
    await select.selectOption('50000');
    const { contentHeight, textHeight } = await select.evaluate((element) => {
      const style = getComputedStyle(element);
      const canvas = document.createElement('canvas').getContext('2d');
      canvas.font = style.font;
      const metrics = canvas.measureText(element.selectedOptions[0].text);
      return {
        contentHeight: element.clientHeight
          - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        textHeight: metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent,
      };
    });
    expect(contentHeight).toBeGreaterThanOrEqual(textHeight);
  });
});

test('loads cross-origin assets and SecurBank components from the provider origin', async ({ page }) => {
  const input = definition();
  input.items.splice(1, 0, {
    id: 'products',
    name: 'product',
    fieldType: 'radio-group',
    ':type': 'card-choice',
    type: 'object',
    enum: [{ title: 'Gold', desc: 'Travel benefits', features: ['Lounge access'] }],
  });
  await mountProvider(page, input, 'https://assets.test');
  await expect(page.locator('.card-choice-desc')).toHaveText('Travel benefits');
  await expect(page.locator('.card .radio-wrapper')).toHaveCSS('flex-direction', 'column');
  await page.locator('.card input').click();
  await expect(page.locator('.card input')).toBeChecked();
  await expect.poll(() => page.evaluate(() => window.myForm.getElement('products').value?.title)).toBe('Gold');
  expect(await page.evaluate(() => window.hlx.codeBasePath)).toBe('https://assets.test');
  await expect(page.locator('link[href="https://assets.test/blocks/form/themes/securbank/securbank.css"]')).toHaveCount(1);
  await page.evaluate(() => {
    window.myForm.getElement('products').enum = [
      { title: 'Platinum', desc: 'Updated benefits', features: ['Concierge'] },
    ];
  });
  await expect(page.locator('.card-choice-desc')).toHaveText('Updated benefits');
});

[
  { phase: 'after rendering', responseDelay: 200, componentDelay: 0 },
  { phase: 'during rendering', responseDelay: 0, componentDelay: 200 },
].forEach(({ phase, responseDelay, componentDelay }) => {
  test(`applies asynchronous initialization options ${phase}`, async ({ page }) => {
    let catalogueRequests = 0;
    await page.route('https://catalogue.test/cards', async (route) => {
      catalogueRequests += 1;
      await new Promise((resolve) => { setTimeout(resolve, responseDelay); });
      await route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { data: [{ title: 'Gold', desc: 'Loaded from API', features: ['Travel'] }] },
      });
    });
    if (componentDelay) {
      await page.route('**/components/card-choice/card-choice.js', async (route) => {
        await new Promise((resolve) => { setTimeout(resolve, componentDelay); });
        await route.fallback();
      });
    }
    const input = definition();
    input.items.splice(1, 0, {
      id: 'products',
      name: 'product',
      fieldType: 'radio-group',
      ':type': 'card-choice',
      type: 'object',
      enum: ['0', '1'],
      enumNames: ['Item 1', 'Item 2'],
      events: {
        initialize: ["request('https://catalogue.test/cards', 'GET', {}, {}, 'custom:catalogue', 'custom:catalogueError')"],
        'custom:catalogue': ['{enum: toObject($event.payload.body).data}'],
      },
    });
    await mountProvider(page, input);
    await expect(page.locator('.card-choice-desc')).toHaveText('Loaded from API');
    await page.locator('.card input').click();
    await expect(page.locator('.card input')).toBeChecked();
    expect(await page.evaluate(() => window.myForm.getElement('products').value.title)).toBe('Gold');
    expect(catalogueRequests).toBe(1);
  });
});

test('validates, submits once, and reports the native success in the transcript', async ({ page }) => {
  let submissions = 0;
  await page.route('**/native-submit', async (route) => {
    submissions += 1;
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { thankYouMessage: 'Application received' },
    });
  });
  await mountProvider(page);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('[data-id="application-name"]')).toHaveClass(/field-invalid/);
  expect(submissions).toBe(0);
  await page.locator('#application-name').fill('Ada');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('status')).toHaveText('Application received');
  expect(submissions).toBe(1);
  expect(await page.evaluate(() => window.events.at(-1))).toEqual({
    type: 'completed', transcript: 'Application received',
  });
});

test('renders an authored HTML thank-you and reports it as plain text', async ({ page }) => {
  await page.route('**/native-submit', async (route) => {
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: {
        thankYouMessage: '<h4 class="p1">Thank you for your interest!</h4>\n'
          + '<p class="p1">Open a&nbsp;<a href="/accounts/signup">new account</a> to get started.</p>',
      },
    });
  });
  await mountProvider(page);
  await page.locator('#application-name').fill('Ada');
  await page.getByRole('button', { name: 'Apply' }).click();

  const status = page.getByRole('status');
  await expect(status.getByRole('heading', { level: 4 })).toHaveText('Thank you for your interest!');
  await expect(status.getByRole('link', { name: 'new account' })).toBeVisible();
  expect(await page.evaluate(() => window.events.at(-1))).toEqual({
    type: 'completed',
    transcript: 'Thank you for your interest! Open a new account to get started.',
  });
});

test('keeps failures retryable and completes after a successful retry', async ({ page }) => {
  let submissions = 0;
  await page.route('**/native-submit', async (route) => {
    submissions += 1;
    await route.fulfill({
      status: submissions === 1 ? 500 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: submissions === 1 ? {} : { thankYouMessage: 'Retried successfully' },
    });
  });
  await mountProvider(page);
  await page.locator('#application-name').fill('Ada');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => page.evaluate(() => window.events.at(-1)?.phase)).toBe('submission-failed');
  await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('status')).toHaveText('Retried successfully');
  expect(submissions).toBe(2);
});

test('cancels once and ignores subsequent model outcomes', async ({ page }) => {
  await mountProvider(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.evaluate(() => {
    window.myForm.dispatch({ type: 'submitSuccess', payload: { body: {} } });
  });
  await expect(page.getByRole('status')).toContainText('Form closed');
  expect(await page.evaluate(() => window.events.filter((event) => event.type === 'cancelled').length)).toBe(1);
  expect(await page.evaluate(() => window.events.some((event) => event.type === 'completed'))).toBe(false);
});

test('ignores a native success after destruction without throwing or remounting', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  await page.route('**/native-submit', async (route) => {
    await pending;
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { thankYouMessage: 'Late success' },
    });
  });
  await mountProvider(page);
  await page.locator('#application-name').fill('Ada');
  const request = page.waitForRequest('**/native-submit');
  await page.getByRole('button', { name: 'Apply' }).click();
  await request;
  await page.evaluate(() => {
    window.successes = 0;
    window.myForm.subscribe(() => { window.successes += 1; }, 'submitSuccess');
    window.instance.destroy();
  });
  finish();
  await expect.poll(() => page.evaluate(() => window.successes)).toBe(1);
  await expect(page.locator('#mount')).toBeEmpty();
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.events.some((event) => event.type === 'completed'))).toBe(false);
});

test('does not mount an instance destroyed while its assets are loading', async ({ page }) => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  await page.route('**/blocks/form/form.css', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'text/css', body: '' });
  });
  await page.evaluate(async ({ moduleUrl, input }) => {
    const { createAdaptiveFormProvider } = await import(moduleUrl);
    window.events = [];
    const instance = createAdaptiveFormProvider().render(document.querySelector('#mount'), { input });
    instance.onEvent((event) => window.events.push(event));
    instance.destroy();
  }, { moduleUrl: adapter, input: definition() });
  finish();
  await page.waitForTimeout(100);
  await expect(page.locator('#mount')).toBeEmpty();
  expect(await page.evaluate(() => window.events.map((event) => event.type))).toEqual(['in-progress']);
});

test('keeps the installed model stable and resets only the triggering same-action form', async ({ page }) => {
  await page.evaluate(async ({ first, second, moduleUrl }) => {
    const { renderForm } = await import(moduleUrl);
    const mount = document.querySelector('#mount');
    window.first = await renderForm(first, mount, { useWorker: false });
    window.second = await renderForm(second, mount, { useWorker: false });
  }, {
    first: definition('first'), second: definition('second'), moduleUrl: '/blocks/form/form.js',
  });
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.myForm === window.second.afbForm)).toBe(true);
  await page.evaluate(() => window.second.form.reset());
  await expect.poll(() => page.evaluate(() => !window.second.form.isConnected)).toBe(true);
  expect(await page.evaluate(() => window.first.form.isConnected)).toBe(true);
  await expect(page.locator('#mount form')).toHaveCount(2);
  await page.waitForTimeout(50);
  await page.locator('#second-name').fill('Grace');
  await page.locator('#second-name').blur();
  expect(await page.evaluate(() => window.myForm.getElement('second-name').value)).toBe('Grace');
});

test('retains worker initialization, validation, submission retry and redirect for normal page forms', async ({ page }) => {
  let submissions = 0;
  await page.route('**/native-submit', async (route) => {
    submissions += 1;
    await route.fulfill({
      status: submissions === 1 ? 500 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: {},
    });
  });
  await page.route(`${origin}/thankyou?card=test`, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body><h1>Application received</h1></body></html>',
  }));
  const input = definition();
  input.items[0].default = 'Ada';
  input.redirectUrl = '/thankyou?card=test';
  await page.evaluate(async ({ formDefinition, moduleUrl }) => {
    window.workerCount = 0;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.workerCount += 1;
      }
    };
    window.hlx = { codeBasePath: '' };
    const { default: decorate } = await import(moduleUrl);
    const block = document.createElement('div');
    block.className = 'form';
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = JSON.stringify(formDefinition);
    pre.append(code);
    block.append(pre);
    document.querySelector('main').append(block);
    await decorate(block);
  }, { formDefinition: input, moduleUrl: '/blocks/form/form.js' });
  await expect(page.locator('main input')).toHaveValue('Ada');
  await expect(page.locator('main form')).not.toHaveClass(/loading/);
  expect(await page.evaluate(() => window.workerCount)).toBe(1);
  await page.locator('main input').fill('');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('[data-id="application-name"]')).toHaveClass(/field-invalid/);
  expect(submissions).toBe(0);
  await page.locator('main input').fill('Grace');
  await page.locator('main input').blur();
  await expect.poll(() => page.evaluate(() => window.myForm.getElement('application-name').value)).toBe('Grace');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.error-message')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled();
  expect(submissions).toBe(1);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(`${origin}/thankyou?card=test`);
  await expect(page.getByRole('heading', { name: 'Application received' })).toBeVisible();
  expect(submissions).toBe(2);
});
