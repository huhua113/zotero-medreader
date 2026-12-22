const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, '..', 'src');
const manifest = require(path.join(src, 'manifest.json'));
for (const [size, file] of Object.entries(manifest.icons)) {
  const img = fs.readFileSync(path.join(src,file));
  assert.equal(img.toString('ascii',1,4),'PNG');
  assert.equal(img.readUInt32BE(16),+size);
  assert.equal(img.readUInt32BE(20),+size);
}
console.log('Icon files and manifest verified');
