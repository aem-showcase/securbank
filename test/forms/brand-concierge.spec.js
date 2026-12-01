const { test, expect } = require('@playwright/test');
const { readFile } = require('fs/promises');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const sdk = `window.adobe = { concierge: {
  registerFormProvider: (provider) => { window.registeredProvider = provider.id; },
  clearHistory: () => {
    window.clearCount = (window.clearCount || 0) + 1;
    document.querySelector('.chat-history')?.replaceChildren();
    const input = document.querySelector('#brand-concierge-mount textarea');
    if (input) input.value = '';
  },
  bootstrap: async (options) => {
    if (!window.registeredProvider) throw new Error('Provider must register before bootstrap');
    window.bootstrapCount = (window.bootstrapCount || 0) + 1;
    if (window.failBootstrap) {
      window.failBootstrap = false;
      throw new Error('Temporary initialization failure');
    }
    window.bootstrapOptions = options;
    const mount = document.querySelector(options.selector);
    window.initialMessage = mount.getAttribute('data-initial-message');
    const style = document.createElement('style');
    style.textContent = '#brand-concierge-mount { margin: 0; padding: 0; width: 100%; }';
    document.head.append(style);
    mount.classList.add('initialized');
    mount.innerHTML = '<div class="brand-concierge-flex-wrapper"><div class="brand-concierge-container"><div class="chat-interface"><div class="chat-history"><p>Welcome to SecurBank</p><div class="form"><input aria-label="Form draft"></div></div><div class="input-section"><textarea aria-label="Message input"></textarea><button type="button">Send message</button></div></div></div></div>';
  }
} };`;

test.beforeEach(async ({ page }) => {
  await page.route('https://securbank.test/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' || url.pathname === '/credit-cards') {
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head><style>body{margin:0}main{min-height:3000px;transform:translateZ(0)}</style></head><body><main><p>Bank homepage</p></main><footer></footer></body></html>',
      });
      return;
    }
    await route.fulfill({
      contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: await readFile(path.join(root, url.pathname)),
    });
  });
  await page.route('https://cdn1.adoberesources.net/**', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.commands = []; window.alloy = async (...args) => { window.commands.push(args); };',
  }));
  await page.route('https://experience-stage.adobe.net/**', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: sdk,
  }));
});

async function load(page, pathname = '/') {
  await page.goto(`https://securbank.test${pathname}`);
  await page.evaluate(async (moduleUrl) => {
    const { default: initialize } = await import(moduleUrl);
    await initialize();
    await initialize();
  }, '/scripts/brand-concierge.js');
}

test('highlights the rounded launcher instead of outlining its input for mouse and keyboard focus', async ({ page }) => {
  await load(page);
  await page.locator('main').evaluate((element) => { element.style.transform = 'none'; });
  const launcher = page.locator('.bc-launcher');
  const input = page.getByRole('textbox', { name: 'Ask SecurBank' });
  const initialShadow = await launcher.evaluate((element) => getComputedStyle(element).boxShadow);
  const bounds = await launcher.boundingBox();
  await input.click();
  await expect(input).toHaveCSS('outline-style', 'none');
  const focusShadow = await launcher.evaluate((element) => getComputedStyle(element).boxShadow);
  expect(focusShadow).not.toBe(initialShadow);
  expect(await launcher.boundingBox()).toEqual(bounds);
  await page.getByText('Bank homepage', { exact: true }).click();
  await expect(launcher).toHaveCSS('box-shadow', initialShadow);
  const open = page.getByRole('button', { name: 'Open SecurBank assistant' });
  await open.focus();
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS('outline-style', 'none');
  await expect(launcher).toHaveCSS('box-shadow', focusShadow);
  await page.keyboard.press('Shift+Tab');
  await expect(open).toBeFocused();
  await expect(open).toHaveCSS('outline-style', 'solid');
});

test('keeps the launcher fixed and the modal centered inside main on every page and viewport', async ({ page }) => {
  // eslint-disable-next-line no-restricted-syntax
  for (const pathname of ['/', '/credit-cards']) {
    // eslint-disable-next-line no-await-in-loop
    await load(page, pathname);
    // A transformed page ancestor must not shift the native top-layer dialog.
    // eslint-disable-next-line no-await-in-loop
    await page.locator('main').evaluate((element) => { element.style.transform = 'none'; });
    const launcher = page.locator('.bc-launcher');
    // eslint-disable-next-line no-await-in-loop
    const before = await launcher.boundingBox();
    // eslint-disable-next-line no-await-in-loop
    await page.evaluate(() => window.scrollTo(0, 1000));
    // eslint-disable-next-line no-await-in-loop
    expect(await launcher.boundingBox()).toEqual(before);
    // eslint-disable-next-line no-await-in-loop
    expect(await page.evaluate(() => window.bootstrapCount || 0)).toBe(0);
    // eslint-disable-next-line no-await-in-loop
    await page.locator('main').evaluate((element) => { element.style.transform = 'translateZ(0)'; });
    // eslint-disable-next-line no-await-in-loop
    await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
    // eslint-disable-next-line no-await-in-loop
    await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
    // eslint-disable-next-line no-await-in-loop, no-restricted-syntax
    for (const width of [1920, 1440, 1024, 768, 390, 320]) {
      // eslint-disable-next-line no-await-in-loop
      await page.setViewportSize({ width, height: 900 });
      // eslint-disable-next-line no-await-in-loop
      const bounds = await page.locator('.bc-chat-dialog').boundingBox();
      expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThan(1);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(901);
      if (width <= 768) {
        expect(bounds).toMatchObject({
          x: 0, y: 0, width, height: 900,
        });
      }
      // eslint-disable-next-line no-await-in-loop
      expect(await page.evaluate(() => document.documentElement.scrollWidth
        <= window.innerWidth)).toBe(true);
    }
    // eslint-disable-next-line no-await-in-loop
    expect(await page.locator('#brand-concierge-mount').evaluate((element) => !!element.closest('main'))).toBe(true);
    // eslint-disable-next-line no-await-in-loop
    await page.getByRole('button', { name: 'Minimize chat' }).click();
    // eslint-disable-next-line no-await-in-loop
    await expect(page.getByRole('button', { name: 'Open SecurBank assistant' })).toBeVisible();
    // eslint-disable-next-line no-await-in-loop
    await page.setViewportSize({ width: 1440, height: 900 });
  }
});

test('registers the provider before lazy bootstrap, sends the first question, and preserves drafts on minimize', async ({ page }) => {
  await load(page);
  await page.getByRole('textbox', { name: 'Ask SecurBank' }).fill('Help me apply for a card');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  const state = await page.evaluate(() => ({
    commands: window.commands,
    provider: window.registeredProvider,
    options: window.bootstrapOptions,
    initialMessage: window.initialMessage,
  }));
  expect(state.provider).toBe('adaptive-form');
  expect(state.initialMessage).toBe('Help me apply for a card');
  expect(state.commands.map(([command]) => command)).toEqual(['configure', 'sendEvent']);
  expect(state.commands[0][1]).toMatchObject({
    datastreamId: 'eb784865-6e69-4a9c-8c5a-ff41aba4da77',
    conversation: { region: 'va7' },
  });
  expect(state.options).toMatchObject({
    instanceName: 'alloy',
    stickySession: false,
    stylingConfigurations: { metadata: { brandName: 'Securbank' } },
  });
  await page.getByRole('textbox', { name: 'Form draft' }).fill('Saved form value');
  await page.getByRole('textbox', { name: 'Message input' }).fill('Unsent question');
  await page.getByRole('button', { name: 'Minimize chat' }).click();
  await expect(page.locator('html')).not.toHaveClass(/securbank-chat-open/);
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await expect(page.getByRole('textbox', { name: 'Form draft' })).toHaveValue('Saved form value');
  await expect(page.getByRole('textbox', { name: 'Message input' })).toHaveValue('Unsent question');
  expect(await page.evaluate(() => window.bootstrapCount)).toBe(1);
  await page.mouse.click(10, 10);
  await expect(page.locator('.bc-chat-dialog')).not.toBeVisible();
});

test('confirms closing, clears unfinished forms, and opens a fresh chat without reconfiguring Alloy', async ({ page }) => {
  await load(page);
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  await page.getByRole('textbox', { name: 'Message input' }).fill('Draft');
  await page.getByRole('button', { name: 'Close chat' }).click();
  await expect(page.getByRole('button', { name: 'Keep chatting' })).toBeFocused();
  await page.getByRole('button', { name: 'Keep chatting' }).click();
  await expect(page.getByRole('textbox', { name: 'Message input' })).toHaveValue('Draft');
  await page.keyboard.press('Escape');
  await expect(page.locator('.bc-end-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'End chat', exact: true }).click();
  await expect(page.locator('.bc-chat-dialog')).not.toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/securbank-chat-open/);
  await expect(page.getByRole('button', { name: 'Open SecurBank assistant' })).toBeFocused();
  await expect(page.locator('.chat-history')).toBeEmpty();
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await expect(page.getByRole('textbox', { name: 'Message input' })).toHaveValue('');
  await expect(page.locator('.chat-history')).toHaveText('Welcome to SecurBank');
  expect(await page.evaluate(() => ({ clears: window.clearCount, boots: window.bootstrapCount })))
    .toEqual({ clears: 1, boots: 2 });
  expect(await page.evaluate(() => window.commands.filter(([command]) => command === 'configure').length)).toBe(1);
});

test('scrolls the native SDK container without moving the composer or the page', async ({ page }) => {
  await load(page);
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  await page.locator('.chat-history').evaluate((element) => {
    const message = document.createElement('p');
    message.style.height = '2000px';
    message.textContent = 'Long response and embedded form';
    element.append(message);
  });
  const composer = page.locator('.input-section');
  const before = await composer.boundingBox();
  const pagePosition = await page.evaluate(() => window.scrollY);
  await page.locator('.brand-concierge-container').evaluate((element) => {
    element.scrollTo({ top: element.scrollHeight });
  });
  await expect.poll(() => page.locator('.brand-concierge-container')
    .evaluate((element) => element.scrollTop)).toBeGreaterThan(1000);
  expect(await composer.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(pagePosition);
});

test('wraps long form wizard labels within a narrow mobile overlay', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await load(page);
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  await page.evaluate(async (moduleUrl) => {
    const { loadCSS } = await import(moduleUrl);
    await Promise.all([
      loadCSS('/blocks/form/form.css'),
      loadCSS('/blocks/form/themes/securbank/securbank.css'),
    ]);
    const form = document.querySelector('#brand-concierge-mount .form');
    form.classList.add('securbank');
    form.innerHTML = '<form><fieldset class="wizard"><ol class="wizard-menu-items"><li class="wizard-menu-item">Financial &amp; Employment Details</li></ol></fieldset></form>';
  }, '/scripts/aem.js');
  const menu = await page.locator('.wizard-menu-item').boundingBox();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(320);
  expect(await page.locator('.brand-concierge-container')
    .evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
});

test('retries a failed bootstrap without reconfiguring Alloy', async ({ page }) => {
  await load(page);
  await page.evaluate(() => { window.failBootstrap = true; });
  await page.getByRole('textbox', { name: 'Ask SecurBank' }).fill('Help me find an account');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.getByRole('alert')).toContainText('could not load');
  await page.getByRole('button', { name: 'Retry loading chat' }).click();
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  expect(await page.evaluate(() => window.bootstrapCount)).toBe(2);
  expect(await page.evaluate(() => window.initialMessage)).toBe('Help me find an account');
  expect(await page.evaluate(() => window.commands.filter(([command]) => command === 'configure').length)).toBe(1);
});

test('ending during SDK loading prevents the abandoned question from being sent later', async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('https://experience-stage.adobe.net/**', async (route) => {
    await gate;
    await route.fulfill({ contentType: 'text/javascript', body: sdk });
  });
  await load(page);
  await page.getByRole('textbox', { name: 'Ask SecurBank' }).fill('Abandoned question');
  await page.getByRole('textbox', { name: 'Ask SecurBank' }).press('Enter');
  await expect(page.getByRole('status')).toContainText('Loading');
  await page.getByRole('button', { name: 'Close chat' }).click();
  await page.getByRole('button', { name: 'End chat', exact: true }).click();
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  await page.getByRole('button', { name: 'Minimize chat' }).click();
  await page.getByRole('button', { name: 'Open SecurBank assistant' }).click();
  release();
  await expect.poll(() => page.evaluate(() => window.registeredProvider)).toBe('adaptive-form');
  await expect(page.locator('#brand-concierge-mount')).toHaveClass(/initialized/);
  expect(await page.evaluate(() => window.initialMessage)).toBeNull();
  expect(await page.evaluate(() => window.bootstrapCount)).toBe(1);
});
