'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { files, makeZip } = require('../../scripts/package-extension');
const root = path.resolve(__dirname, '../..');

test('release archive is deterministic and contains exactly the allowlisted bytes', () => {
  const zip = makeZip();
  assert.deepEqual(zip, makeZip());
  const extracted = new Map();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const start = offset + 30 + nameLength + extraLength;
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString();
    extracted.set(name, zip.subarray(start, start + size));
    offset = start + size;
  }
  assert.deepEqual([...extracted.keys()], files);
  for (const file of files) assert.deepEqual(extracted.get(file), fs.readFileSync(path.join(root, file)), file);
  assert.ok(extracted.has('LICENSE'));
});

test('release allowlist contains manifest and HTML runtime dependencies', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const refs = [manifest.background.service_worker, manifest.action.default_popup,
    manifest.side_panel.default_path, manifest.devtools_page,
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap(script => [...script.js, ...script.css])];
  for (const html of files.filter(file => file.endsWith('.html'))) {
    const source = fs.readFileSync(path.join(root, html), 'utf8');
    for (const match of source.matchAll(/(?:src|href)="([^"#]+)"/g)) {
      if (!/^(?:https?:|data:)/.test(match[1])) refs.push(path.posix.join(path.posix.dirname(html), match[1]));
    }
  }
  for (const ref of refs) assert.ok(files.includes(ref), `Missing release dependency: ${ref}`);
});
