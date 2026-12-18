'use strict';

// Developer utility only. Chrome reads the checked-in PNGs without a build.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const icons = path.resolve(__dirname, '../icons');
const source = fs.readFileSync(path.join(icons, 'dom-inspector.svg'));
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', chromiumSandbox: true });
  try {
    const page = await browser.newPage();
    for (const size of [16, 32, 48, 128]) {
      const png = await page.evaluate(async ({ size, svg }) => {
        const image = new Image(size, size);
        image.src = 'data:image/svg+xml;base64,' + svg;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(image, 0, 0, size, size);
        return canvas.toDataURL('image/png').split(',')[1];
      }, { size, svg: source.toString('base64') });
      fs.writeFileSync(path.join(icons, 'icon-' + size + '.png'), Buffer.from(png, 'base64'));
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
