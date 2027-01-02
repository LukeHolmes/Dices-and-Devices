const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
let esbuildAvailable = true;
try { require.resolve('esbuild'); } catch { esbuildAvailable = false; }

test('production build precompiles and minifies the game without source maps', {
  skip: esbuildAvailable ? false : 'esbuild is not installed; run npm ci',
}, () => {
  const sourcePath = path.join(ROOT, 'index.html');
  const before = fs.readFileSync(sourcePath);
  require('../scripts/build-prod.cjs').build();
  assert.deepEqual(fs.readFileSync(sourcePath), before);

  const out = path.join(ROOT, 'dist');
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.equal(/<script\b[^>]*type=["']text\/babel["']/i.test(html), false);
  assert.equal(html.includes('@babel/standalone'), false);
  const scripts = fs.readdirSync(path.join(out, 'build'));
  assert.equal(scripts.length, 1);
  const game = fs.readFileSync(path.join(out, 'build', scripts[0]), 'utf8');
  new vm.Script(game);
  assert.ok(game.includes('React.createElement'));
  assert.ok(html.includes('build/' + scripts[0]));
  assert.ok(!game.includes('sourceMappingURL') && !html.includes('sourceMappingURL'));

  for (const rel of ['favicon.ico', 'manifest.json', 'gutterbones-card.png',
    'assets/audio/gutterbones-audio.js', 'assets/art/dice/die-1.webp',
    'assets/fonts/Anton-Regular.woff2', 'assets/fonts/OFL-Anton.txt']) {
    assert.ok(fs.existsSync(path.join(out, rel)), rel);
  }
  assert.equal(fs.existsSync(path.join(out, 'tests')), false);
  assert.equal(fs.existsSync(path.join(out, 'assets', '_archive')), false);
});
