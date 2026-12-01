const { test, expect } = require('@playwright/test');
const { readFile } = require('fs/promises');
const path = require('path');

const root = path.resolve(__dirname, '../..');

[false, true].forEach((hasOffers) => {
  test(`loads the chatbot once ${hasOffers ? 'above homepage offers' : 'before the footer without offers'}`, async ({ page }) => {
    await page.route('https://securbank.test/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') {
        await route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><html><head></head><body><main><p>Bank homepage</p>${hasOffers ? '<h3 id="popular-offers-and-services-for-your-business">Popular offers and services for your business</h3>' : ''}</main><footer></footer></body></html>`,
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
      body: `window.adobe = { concierge: {
    registerFormProvider: (provider) => { window.registeredProvider = provider.id; },
    bootstrap: async (options) => {
      if (!window.registeredProvider) throw new Error('Provider must register before bootstrap');
      const style = document.createElement('style');
      style.textContent = '#brand-concierge-mount { margin: 0; padding: 0; width: 100%; }';
      document.head.append(style);
      window.bootstrapOptions = options;
      window.bootstrapCount = (window.bootstrapCount || 0) + 1;
      document.querySelector(options.selector).textContent = 'Securbank chatbot';
    } } };`,
    }));
    await page.goto('https://securbank.test/');
    await page.evaluate(async (moduleUrl) => {
      const { default: load } = await import(moduleUrl);
      await load();
      await load();
    }, '/scripts/brand-concierge.js');
    await expect(page.locator('main p')).toHaveText('Bank homepage');
    await expect(page.locator('#brand-concierge-mount')).toHaveText('Securbank chatbot');
    const state = await page.evaluate(() => ({
      commands: window.commands,
      options: window.bootstrapOptions,
      count: window.bootstrapCount,
      provider: window.registeredProvider,
      beforeFooter: document.querySelector('footer').previousElementSibling.id,
      beforeOffers: document.getElementById('popular-offers-and-services-for-your-business')
        ?.previousElementSibling.id,
    }));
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
    expect(state.count).toBe(1);
    expect(state.provider).toBe('adaptive-form');
    if (hasOffers) expect(state.beforeOffers).toBe('brand-concierge-mount');
    else expect(state.beforeFooter).toBe('brand-concierge-mount');
    await expect.poll(() => page.evaluate(() => [...document.styleSheets]
      .some((sheet) => sheet.href?.endsWith('/styles/brand-concierge.css')))).toBe(true);
    // eslint-disable-next-line no-restricted-syntax
    for (const width of [1440, 1024, 768, 390, 320]) {
      // eslint-disable-next-line no-await-in-loop
      await page.setViewportSize({ width, height: 900 });
      // eslint-disable-next-line no-await-in-loop
      const layout = await page.locator('#brand-concierge-mount').evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          centerOffset: Math.abs(bounds.left + bounds.width / 2 - window.innerWidth / 2),
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      expect(layout.centerOffset, `centered at ${width}px`).toBeLessThan(1);
      expect(layout.overflow, `no overflow at ${width}px`).toBe(false);
    }
  });
});
