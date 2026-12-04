#!/usr/bin/env node
// Builds website-upload/: the exact runtime files the live site serves.
// Run before every upload or deploy: node scripts/build-upload.cjs
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'website-upload');
const FILES = [
  'index.html', 'coach.html', 'shared.js', 'sw.js',
  'design-tokens.css', 'app-ui.css', 'coach-ui.css',
  'manifest-client.json', 'manifest-coach.json',
  'data/foods.json', 'data/nutr-foods.js', 'data/nutr-foods.json', 'data/workouts.js', 'data/workouts.json',
  'fonts/barlow-condensed-OFL.txt', 'fonts/barlow-condensed-semibold.ttf', 'fonts/manrope-OFL.txt', 'fonts/manrope.ttf',
  'icons/apple-touch-icon.png', 'icons/coach-apple-touch-icon.png', 'icons/coach-icon-192.png', 'icons/coach-icon-512.png',
  'icons/coach-icon-maskable-512.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

for (const file of FILES) {
  const dest = path.join(out, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(root, file), dest);
  // Self-check: the bundle must be byte-identical to source.
  if (!fs.readFileSync(dest).equals(fs.readFileSync(path.join(root, file)))) throw new Error('copy mismatch: ' + file);
}

// Files left over from older releases would be uploaded too; report them instead of deleting.
const listed = new Set(FILES);
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.relative(out, path.join(dir, e.name)).split(path.sep).join('/')]);
const extra = walk(out).filter(f => !listed.has(f));
if (extra.length) { console.error('website-upload has files that are not part of the release:\n  ' + extra.join('\n  ')); process.exit(1); }
console.log(`website-upload: ${FILES.length} files, identical to source`);
