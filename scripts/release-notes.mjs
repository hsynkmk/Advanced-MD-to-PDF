/**
 * Print the changelog section of a release, and fail if the tag, package.json
 * and CHANGELOG.md disagree:  node scripts/release-notes.mjs v2.6.0
 */
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf-8');
const fail = (message) => { console.error(message); process.exit(1); };

const tag = process.argv[2] ?? '';
const { version } = JSON.parse(read('package.json'));
if (tag !== `v${version}`) { fail(`Tag "${tag}" does not match version ${version} in package.json.`); }

const section = read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith(`[${version}]`));
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) { fail(`CHANGELOG.md has no notes for ${version}.`); }
console.log(notes);
