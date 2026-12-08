#!/usr/bin/env node
// `npm run build`: type-check and compile with tsc (extra arguments, e.g. --watch, are passed on).
const { spawnSyncWithAutoShell } = require('./util');

const result = spawnSyncWithAutoShell('tsc', process.argv.slice(2), { stdio: 'inherit' });
process.exit(result.status ?? 1);
