#!/usr/bin/env node
// `npm test`: run jest once (extra arguments, e.g. --watch or a test path, are passed on).
const { spawnSyncWithAutoShell } = require('./util');

const result = spawnSyncWithAutoShell('jest', process.argv.slice(2), { stdio: 'inherit' });
process.exit(result.status ?? 1);
