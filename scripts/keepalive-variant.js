#!/usr/bin/env node
// Points package.json at the keepalive entry. Used to cut the vX.Y.Z-keepalive tag.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
pkg.main = 'keepalive.js';
pkg.types = 'types/keepalive.d.ts';
fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
console.log(`package.json: main=${pkg.main} types=${pkg.types}`);
