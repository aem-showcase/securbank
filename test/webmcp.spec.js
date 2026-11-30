const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const root = path.resolve(__dirname, '..');
const origin = 'http://localhost:3000';
const formDefinition = {
  id: 'webmcp-submit',
  action: '/webmcp-submit',
  properties: { theme: 'securbank' },
  items: [
    {
      id: 'steps',
      name: 'steps',
      fieldType: 'panel',
      ':type': 'wizard',
      items: [
        {
          id: 'destination-step',
          name: 'destinationStep',
          fieldType: 'panel',
          label: { value: 'Destination' },
          items: [
            {
              id: 'city', name: 'city', fieldType: 'text-input', type: 'string', required: true,
            },
            {
              id: 'summary',
              name: 'summary',
              fieldType: 'text-input',
              type: 'string',
              readOnly: true,
              rules: { value: "city & '!'" },
            },
          ],
        },
        {
          id: 'details-step',
          name: 'detailsStep',
          fieldType: 'panel',
          label: { value: 'Details' },
          items: [{
            id: 'notes', name: 'notes', fieldType: 'text-input', type: 'string',
          }],
        },
      ],
    },
    {
      id: 'passengers',
      name: 'passengers',
      fieldType: 'panel',
      type: 'object',
      repeatable: true,
      minOccur: 1,
      maxOccur: 3,
      items: [{ name: 'passengerName', fieldType: 'text-input', type: 'string' }],
    },
    {
      id: 'add-passenger',
      name: 'addPassenger',
      fieldType: 'button',
      label: { value: 'Add passenger' },
      events: { click: 'addInstance(passengers)' },
    },
    {
      id: 'remove-passenger',
      name: 'removePassenger',
      fieldType: 'button',
      label: { value: 'Remove passenger' },
      events: { click: 'removeInstance(passengers)' },
    },
    {
      id: 'submit', name: 'submit', fieldType: 'button', buttonType: 'submit',
    },
  ],
};

test.beforeEach(async ({ context, page }) => {
  await context.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><main></main></body>' });
    } else if (pathname === '/webmcp-submit') {
      await route.fulfill({ json: { thankYouMessage: 'WebMCP submission received' } });
    } else {
      const contentType = pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
      try {
        await route.fulfill({ contentType, body: await fs.readFile(path.join(root, pathname)) });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await route.fulfill({ status: 404, body: 'Not found' });
      }
    }
  });
  await page.goto(origin);
  await page.evaluate(() => {
    window.hlx = { codeBasePath: '' };
    window.webMcpTools = new Map();
    navigator.modelContext = {
      registerTool(tool) {
        window.webMcpTools.set(tool.name, tool);
        return { unregister: () => window.webMcpTools.delete(tool.name) };
      },
    };
  });
});

async function render(page, useWorker, properties = formDefinition.properties) {
  await page.evaluate(async ({ definition, worker }) => {
    if (!worker) window.Worker = undefined;
    // eslint-disable-next-line import/no-unresolved, import/no-absolute-path
    const { setSubmitBaseUrl } = await import('/blocks/form/constant.js');
    setSubmitBaseUrl('');
    // eslint-disable-next-line import/no-unresolved, import/no-absolute-path
    const { default: decorate } = await import('/blocks/form/form.js');
    const block = document.createElement('div');
    block.className = 'form block';
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = JSON.stringify(definition);
    pre.append(code);
    block.append(pre);
    document.querySelector('main').append(block);
    await decorate(block);
  }, { definition: { ...formDefinition, properties }, worker: useWorker });
}

[true, false].forEach((useWorker) => {
  test(`default-on tools work ${useWorker ? 'with' : 'without'} a worker`, async ({ page }) => {
    await render(page, useWorker);
    await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(13);
    expect(await page.evaluate(() => window.myForm.properties.theme)).toBe('securbank');
    const execute = (name, args = {}) => page.evaluate(
      ({ tool, input }) => window.webMcpTools.get(tool).execute(input),
      { tool: name, input: args },
    );

    expect((await execute('list_forms')).forms).toHaveLength(1);
    expect((await execute('get_form_summary')).success).toBe(true);
    expect((await execute('explain_field', { field: 'city' })).success).toBe(true);
    const before = await page.evaluate(() => window.myForm.getState(true));
    expect((await execute('validate_form_completeness')).complete).toBe(false);
    expect(await page.evaluate(() => window.myForm.getState(true))).toEqual(before);
    expect((await execute('submit_form')).success).toBe(false);

    expect((await execute('set_field_value', { field: 'city', value: 'Paris' })).success).toBe(true);
    await expect(page.locator('#city')).toHaveValue('Paris');
    await expect(page.locator('#summary')).toHaveValue('Paris!');
    expect((await execute('get_field_value', { field: 'city' })).value).toBe('Paris');
    expect((await execute('focus_field', { field: 'city' })).success).toBe(true);
    await expect(page.locator('#city')).toBeFocused();
    expect((await execute('navigate_to_panel', { panel: 'detailsStep' })).success).toBe(true);
    await expect(page.locator('#details-step')).toHaveClass(/current-wizard-step/);
    expect((await execute('apply_prefill', { values: [{ field: 'notes', value: 'Window seat' }] })).success).toBe(true);
    await expect(page.locator('#notes')).toHaveValue('Window seat');

    const panel = '$form.passengers';
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(1);
    await page.locator('#add-passenger').click();
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(2);
    await page.locator('#remove-passenger').click();
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(1);
    await page.locator('.repeat-wrapper .item-add').click();
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(2);
    await page.locator('.repeat-wrapper .item-remove').last().click();
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(1);
    expect((await execute('list_repeatable_instances', { panel })).instanceCount).toBe(1);
    expect((await execute('add_repeatable_instance', { panel })).instanceCount).toBe(2);
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(2);
    expect((await execute('remove_repeatable_instance', { panel, index: 1 })).instanceCount).toBe(1);
    await expect(page.locator('.repeat-wrapper > fieldset')).toHaveCount(1);
    expect((await execute('validate_form_completeness')).complete).toBe(true);
    const request = page.waitForRequest((req) => req.url() === `${origin}/webmcp-submit`);
    const submission = await execute('submit_form');
    expect(submission.success).toBe(true);
    expect(submission.submitted).toBe(true);
    expect((await request).postData()).toContain('Paris');
    await expect(page.locator('.success-message')).toHaveText('WebMCP submission received');
    await expect(page.locator('#city')).toHaveValue('');
    await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(13);
    expect((await execute('set_field_value', { field: 'city', value: 'Rome' })).success).toBe(true);
    await expect(page.locator('#city')).toHaveValue('Rome');
    await expect(page.locator('#summary')).toHaveValue('Rome!');
  });

  test(`explicit opt-out is preserved ${useWorker ? 'with' : 'without'} a worker`, async ({ page }) => {
    await render(page, useWorker, { 'fd:webMcpEnabled': false });
    await expect.poll(() => page.evaluate(() => Boolean(window.myForm))).toBe(true);
    expect(await page.evaluate(() => window.myForm.webMcpEnabled)).toBe(false);
    expect(await page.evaluate(() => window.webMcpTools.size)).toBe(0);
    await page.locator('#city').fill('London');
    await page.locator('#city').dispatchEvent('change');
    await expect(page.locator('#summary')).toHaveValue('London!');
  });
});

test('form still works without a WebMCP host', async ({ page }) => {
  await page.evaluate(() => { delete navigator.modelContext; });
  await render(page, false);
  await expect.poll(() => page.evaluate(() => Boolean(window.myForm))).toBe(true);
  await page.locator('#city').fill('London');
  await page.locator('#city').dispatchEvent('change');
  await expect(page.locator('#summary')).toHaveValue('London!');
  expect(await page.evaluate(() => window.webMcpTools.size)).toBe(0);
});

test('navigation and removal revoke tools and persisted navigation restores them', async ({ page }) => {
  await render(page, false);
  await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(13);
  await page.evaluate(() => {
    window.oldSummaryTool = window.webMcpTools.get('get_form_summary');
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  });
  expect(await page.evaluate(() => window.webMcpTools.size)).toBe(0);
  expect((await page.evaluate(() => window.oldSummaryTool.execute({}))).success).toBe(false);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(13);
  await page.evaluate(() => document.querySelector('form').remove());
  await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(0);
});

async function restoreDuringTransition(page, transition) {
  return page.evaluate(async (action) => {
    // eslint-disable-next-line import/no-unresolved, import/no-absolute-path
    const { loadRuleEngine } = await import('/blocks/form/rules/index.js');
    const form = document.createElement('form');
    form.dataset.id = 'pending-restoration';
    const definition = { id: 'pending-restoration', items: [] };
    if (action !== 'detached') document.querySelector('main').append(form);
    const loading = loadRuleEngine(definition, form, null, () => {}, null);
    if (action === 'remove') form.remove();
    if (action === 'navigate') {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    }
    if (action.startsWith('persisted')) {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      if (action === 'persisted-early-return') {
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      }
    }
    let latest;
    if (action === 'replace') {
      latest = loadRuleEngine({ ...definition, title: 'Latest form' }, form, null, () => {}, null);
    }
    await loading;
    if (latest) await latest;
    if (action === 'detached') document.querySelector('main').append(form);
    const beforeShow = window.webMcpTools.size;
    if (action === 'persisted-return') {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    }
    return beforeShow;
  }, transition);
}

['remove', 'navigate'].forEach((transition) => {
  test(`cancels pending restoration on ${transition}`, async ({ page }) => {
    await restoreDuringTransition(page, transition);
    expect(await page.evaluate(() => window.webMcpTools.size)).toBe(0);
  });
});

['detached', 'persisted-return', 'persisted-early-return', 'replace'].forEach((transition) => {
  test(`preserves pending restoration for ${transition}`, async ({ page }) => {
    const beforeShow = await restoreDuringTransition(page, transition);
    if (transition === 'persisted-return') expect(beforeShow).toBe(0);
    await expect.poll(() => page.evaluate(() => window.webMcpTools.size)).toBe(13);
    const summary = await page.evaluate(() => window.webMcpTools.get('get_form_summary').execute({}));
    expect(summary.success).toBe(true);
    if (transition === 'replace') expect(summary.title).toBe('Latest form');
  });
});

test('authoring default is enabled in source and generated models', async () => {
  const source = JSON.parse(await fs.readFile(path.join(root, 'blocks/form/_form.json'), 'utf8'));
  const generated = JSON.parse(await fs.readFile(path.join(root, 'component-models.json'), 'utf8'));
  const sourceField = source.models.find((model) => model.id === 'form')
    .fields[0].fields.find((field) => field.name === 'fd:webMcpEnabled');
  const generatedField = generated.find((model) => model.id === 'form')
    .fields[0].fields.find((field) => field.name === 'fd:webMcpEnabled');
  expect(sourceField).toMatchObject({ component: 'boolean', value: true, valueType: 'boolean' });
  expect(generatedField).toEqual(sourceField);
  expect(sourceField.condition).toBeUndefined();
});
