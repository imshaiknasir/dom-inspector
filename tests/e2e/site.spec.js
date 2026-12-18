'use strict';
const {test, expect} = require('@playwright/test');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

test('marketing page has semantic metadata, real example targets and responsive navigation', async ({page}) => {
  const network = [];
  await page.route(/^https?:/, route => { network.push(route.request().url()); return route.abort(); });
  await page.goto(pathToFileURL(path.resolve(__dirname, '../../site/index.html')).href);
  const app = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  expect(app).toMatchObject({name:'DOM Inspector', offers:{price:'0'}});
  for (const width of [320, 400, 768, 1440]) {
    await page.setViewportSize({width, height:840});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  for (const anchor of await page.locator('a[href^="#"]').all()) {
    await expect(page.locator(await anchor.getAttribute('href'))).toHaveCount(1);
  }
  for (const button of await page.locator('.demo-controls button').all()) {
    await button.click();
    const example = await page.locator('#demo-code').textContent();
    const match = example.match(/^page\.getByRole\('([a-z]+)', \{ name: '([^']+)' \}\)$/);
    expect(match).toBeTruthy();
    const selected = page.getByRole(match[1],{name:match[2]});
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute('aria-pressed','true');
  }
  expect(network).toEqual([]);
});
