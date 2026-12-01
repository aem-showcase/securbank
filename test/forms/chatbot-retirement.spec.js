const { test, expect } = require('@playwright/test');
const { readFile } = require('fs/promises');
const path = require('path');

const root = path.resolve(__dirname, '../..');

test('removes retired chatbot blocks from pages and embedded fragments without affecting forms or BC', async ({ page }) => {
  const retiredRequests = [];
  page.on('request', (request) => {
    if (/\/blocks\/form-chatbot\/|localhost:8080|formfillling-service/.test(request.url())) {
      retiredRequests.push(request.url());
    }
  });
  await page.route('http://localhost:3000/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') {
      await route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><script type="module" src="/scripts/scripts.js"></script></head><body>
          <header></header><main>
            <div><form><input aria-label="Page applicant"></form><div class="form-chatbot"><div><div>Old chatbot</div></div></div></div>
            <div><div class="embed-adaptive-form"><div><div><a href="/forms/card">Application form</a></div></div></div></div>
            <div id="retired-chat-section"><div class="form-chatbot"><div><div>Old chatbot</div></div></div></div>
          </main><footer></footer></body></html>`,
      });
    } else if (url.pathname === '/forms/card.plain.html') {
      await route.fulfill({
        contentType: 'text/html',
        body: '<div><form><input aria-label="Fragment applicant"></form><div class="form-chatbot"><div><div>Old chatbot</div></div></div></div>',
      });
    } else if (['/blocks/header/header.js', '/blocks/footer/footer.js'].includes(url.pathname)) {
      await route.fulfill({ contentType: 'text/javascript', body: 'export default function () {}' });
    } else if (url.pathname === '/styles/fonts.css') {
      await route.fulfill({ contentType: 'text/css', body: '' });
    } else {
      await route.fulfill({
        contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
        body: await readFile(path.join(root, url.pathname)),
      });
    }
  });
  await page.goto('http://localhost:3000/');
  await expect(page.getByRole('textbox', { name: 'Page applicant' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Fragment applicant' })).toBeVisible();
  await expect(page.locator('#securbank-concierge')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('.form-chatbot')).toHaveCount(0);
  await expect(page.locator('#retired-chat-section')).toHaveCount(0);
  expect(retiredRequests).toEqual([]);
});
