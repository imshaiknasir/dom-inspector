'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, launchBrowser } = require('../helpers/harness');

test('toolbar and store PNG icons have the correct dimensions and visible contrasting details', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    for (const size of [16, 32, 48, 128]) {
      const png = fs.readFileSync(path.join(ROOT, 'icons', `icon-${size}.png`));
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      const result = await page.evaluate(async ({ size, data }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, size, size).data;
        const counts = { dark: 0, cyan: 0, orange: 0 };
        for (let i = 0; i < pixels.length; i += 4) {
          const [r, g, b, a] = pixels.slice(i, i + 4);
          if (a > 200 && r < 70 && g < 80 && b < 110) counts.dark++;
          if (a > 150 && g > 100 && g > r * 1.3 && b > r * 1.2) counts.cyan++;
          if (a > 150 && r > 140 && r > g * 1.2 && g > b * 1.2) counts.orange++;
        }
        const corners = [0, size - 1, size * size - size, size * size - 1];
        const cornerAlpha = corners.map(index => pixels[index * 4 + 3]);
        return { width: img.naturalWidth, height: img.naturalHeight, counts, cornerAlpha };
      }, { size, data: png.toString('base64') });
      assert.equal(result.width, size);
      assert.equal(result.height, size);
      const area = size * size;
      assert.ok(result.cornerAlpha.every(alpha => alpha < 40), `${size}px transparent corners`);
      assert.ok(result.counts.dark >= area * 0.3, `${size}px dark background`);
      assert.ok(result.counts.cyan >= area * 0.06, `${size}px cyan frame`);
      assert.ok(result.counts.orange >= area * 0.06, `${size}px orange pointer`);
    }
  } finally {
    await browser.close();
  }
});
