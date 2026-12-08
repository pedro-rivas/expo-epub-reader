#!/usr/bin/env node
// `prepare` (before packing and publishing): a clean CommonJS build in build/ (Node and
// bundlers); apps use src through the 'react-native' field.
const fs = require('fs');
const path = require('path');

const { spawnSyncWithAutoShell } = require('./util');

fs.rmSync(path.join(process.cwd(), 'build'), { recursive: true, force: true });
const result = spawnSyncWithAutoShell('tsc', ['-p', 'tsconfig.build.json'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
