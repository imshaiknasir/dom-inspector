'use strict';

// The archive uses stored ZIP entries, fixed timestamps and sorted paths so
// identical source files always produce identical bytes without external tools.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const files = [
  'LICENSE', 'manifest.json',
  'icons/icon-16.png', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/icon-128.png',
  'src/background.js', 'src/pick-summary.js',
  'src/content/css.js', 'src/content/formats.js', 'src/content/overlay.css',
  'src/content/insights.js', 'src/panel/preferences.js', 'src/panel/autocomplete.js',
  'src/content/picker.js', 'src/content/playwright.js', 'src/content/repair.js',
  'src/content/util.js', 'src/content/validate.js', 'src/content/xpath.js',
  'src/devtools/devtools.html', 'src/devtools/devtools.js',
  'src/panel/maintenance.js', 'src/panel/panel-actions.js', 'src/panel/panel-converters.js',
  'src/panel/panel.css', 'src/panel/panel.html', 'src/panel/panel.js',
  'src/panel/studio.css', 'src/panel/studio.js',
  'src/popup/popup.css', 'src/popup/popup.html', 'src/popup/popup.js'
].sort();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip() {
  const local = [], central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file);
    const data = fs.readFileSync(path.join(root, file));
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x21, 12); // 1980-01-01 00:00:00
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    local.push(header, name, data);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x21, 14); record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(data.length, 20); record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(name.length, 28); record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += header.length + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
if (require.main === module) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (!/^\d+(?:\.\d+){0,3}$/.test(manifest.version)) throw new Error('Invalid manifest version');
  const dist = path.join(root, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const output = path.join(dist, `dom-inspector-${manifest.version}.zip`);
  fs.writeFileSync(output, makeZip());
  console.log(`Created ${path.relative(root, output)}`);
}
module.exports = { files, makeZip };
