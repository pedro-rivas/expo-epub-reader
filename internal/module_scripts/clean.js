#!/usr/bin/env node
// `npm run clean`: remove build/.
const fs = require('fs');
const path = require('path');

fs.rmSync(path.join(process.cwd(), 'build'), { recursive: true, force: true });
