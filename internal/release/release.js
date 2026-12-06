#!/usr/bin/env node
/**
 * Release helpers for .github/workflows/release.yml (and for checking a release locally).
 *
 *   node internal/release/release.js check v0.3.0   # tag matches package.json, CHANGELOG has the entry
 *   node internal/release/release.js notes 0.3.0    # GitHub release notes from the CHANGELOG entry
 *   node internal/release/release.js dist-tag 0.3.0 # npm dist-tag: "latest", or "next" for pre-releases
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

/** The CHANGELOG section for `version` (without its heading), or undefined. */
function changelogEntry(version) {
  const text = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const lines = text.split('\n');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = lines.findIndex((l) => new RegExp(`^## ${escaped}(\\s|$)`).test(l));
  if (start === -1) return undefined;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

const isPrerelease = (version) => version.includes('-');

const [command, arg] = process.argv.slice(2);
switch (command) {
  case 'check': {
    const tag = arg ?? '';
    if (tag !== `v${pkg.version}`) fail(`tag "${tag}" doesn't match package.json version ${pkg.version} (expected v${pkg.version})`);
    if (!changelogEntry(pkg.version)) fail(`CHANGELOG.md has no "## ${pkg.version}" entry`);
    console.log(`release: ${tag} matches package.json and has a CHANGELOG entry`);
    break;
  }
  case 'notes': {
    const version = arg ?? pkg.version;
    const entry = changelogEntry(version);
    if (!entry) fail(`CHANGELOG.md has no "## ${version}" entry`);
    const install = isPrerelease(version) ? `npx expo install ${pkg.name}@next` : `npx expo install ${pkg.name}`;
    process.stdout.write(`Install: \`${install}\` · npm: https://www.npmjs.com/package/${pkg.name}/v/${version}\n\n${entry}\n`);
    break;
  }
  case 'dist-tag':
    process.stdout.write(isPrerelease(arg ?? pkg.version) ? 'next' : 'latest');
    break;
  default:
    fail('usage: release.js check <tag> | notes [version] | dist-tag [version]');
}
