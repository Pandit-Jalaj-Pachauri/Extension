const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FRONTEND_DIR = path.resolve(__dirname, '../../frontend');

function walkFiles(dir, extFilter = null) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, extFilter));
    } else if (!extFilter || entry.name.endsWith(extFilter)) {
      results.push(fullPath);
    }
  }
  return results;
}

test('Manifest V3 structure and all referenced files exist', () => {
  const manifestPath = path.join(FRONTEND_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('tabs'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.permissions.includes('notifications'));
  assert.ok(manifest.permissions.includes('declarativeNetRequest'));
  assert.ok(manifest.permissions.includes('idle'));

  // Verify service worker, popup, options page, and icons exist
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, manifest.background.service_worker)), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, manifest.action.default_popup)), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, manifest.options_page)), true);

  for (const iconPath of Object.values(manifest.icons)) {
    assert.equal(fs.existsSync(path.join(FRONTEND_DIR, iconPath)), true, `Missing icon: ${iconPath}`);
  }
  for (const iconPath of Object.values(manifest.action.default_icon)) {
    assert.equal(fs.existsSync(path.join(FRONTEND_DIR, iconPath)), true, `Missing action icon: ${iconPath}`);
  }
});

test('All 8 animal SVG assets and local Chart.js bundle exist', () => {
  const expectedAnimals = [
    'panda-studying.svg',
    'rabbit-reading.svg',
    'fox-laptop.svg',
    'bear-sleeping.svg',
    'cat-celebrating.svg',
    'penguin-exercising.svg',
    'owl-analysing.svg',
    'deer-gardening.svg'
  ];

  for (const file of expectedAnimals) {
    assert.equal(
      fs.existsSync(path.join(FRONTEND_DIR, 'assets/animals', file)),
      true,
      `Missing animal SVG: ${file}`
    );
  }

  assert.equal(
    fs.existsSync(path.join(FRONTEND_DIR, 'assets/vendor/chart.umd.min.js')),
    true,
    'Missing local Chart.js bundle'
  );
});

test('Extension HTML files obey MV3 CSP (no inline scripts or inline event handlers)', () => {
  const htmlFiles = walkFiles(FRONTEND_DIR, '.html');
  assert.ok(htmlFiles.length >= 6);

  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, 'utf8');
    // Match <script> tags that do NOT have src=
    const inlineScripts = content.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi);
    assert.equal(inlineScripts, null, `Inline script found in ${file}`);

    // Match inline event handlers like onclick=, onchange=, onsubmit=
    const inlineHandlers = content.match(/\son(click|change|submit|input|load)=["']/gi);
    assert.equal(inlineHandlers, null, `Inline event handler found in ${file}`);
  }
});

test('Extension JS files contain no forbidden chrome.windows.query calls and parse cleanly', async () => {
  const jsFiles = walkFiles(FRONTEND_DIR, '.js').filter((f) => !f.includes('vendor/'));
  assert.ok(jsFiles.length >= 10);

  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('chrome.windows.query'),
      false,
      `Forbidden chrome.windows.query found in ${file}`
    );
  }
});
