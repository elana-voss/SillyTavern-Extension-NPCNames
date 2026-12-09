// What the AI is sent, then and now: the instructions (assets/advertisement.txt filled from the data, as
// index.js does at load), the tool's description and its fields' descriptions, against a commit's. Line ends are read as LF on both sides.
// The instructions and the description carry the settings as a user has them by default (3 names per reply,
// tags off), on both sides, as index.js fills them.
//
// Run: node tools/ad-text-diff.mjs [--rev 60ffc03]
// Writes logs/work/ad-text-diff.txt (each differing part, then and now); prints one line per part.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { TOOL_DESCRIPTION, buildToolParameters, fillAdvertisement, fillSettings } from '../advertisement.js';
import { DEFAULT_NAMES_PER_REPLY } from '../tool-calls.js';
import { deriveEnumValues } from '../picker.js';
import { arg } from './cli.mjs';

const REPO = new URL('..', import.meta.url);
const REV = arg('rev', 'HEAD');
const OUT = new URL('logs/work/ad-text-diff.txt', REPO);
const lf = text => text.replace(/\r\n/g, '\n');
const git = path => lf(execFileSync('git', ['show', `${REV}:${path}`], { cwd: REPO, encoding: 'utf8' }));
const read = path => lf(readFileSync(new URL(path, REPO), 'utf8'));
const withDefaults = text => fillSettings(text, DEFAULT_NAMES_PER_REPLY, false);

// A commit's description, from its source: the string after TOOL_DESCRIPTION =, its tool name filled in.
function oldDescription() {
    const src = git('advertisement.js');
    const name = src.match(/TOOL_NAME = '([^']+)'/)?.[1];
    const m = src.match(/TOOL_DESCRIPTION =\s*(['`])((?:[^\\]|\\.)*?)\1;/s);
    return m[2].replaceAll("\\'", "'").replaceAll('${TOOL_NAME}', name);
}

// Each field's description, one line each.
const fieldText = params => Object.entries(params.properties).map(([k, v]) => `${k}: ${v.description}`).join('\n');
// A commit's, from its advertisement.js, which imports nothing, loaded as a module.
async function fieldDescriptions() {
    const old = await import(`data:text/javascript,${encodeURIComponent(git('advertisement.js'))}`);
    return fieldText(old.buildToolParameters(enumValues));
}

const enumValues = deriveEnumValues(JSON.parse(read('data/name_database.tagged.json')).first_names);
const parts = [
    ['instructions', ...[git, read].map(from => withDefaults(fillAdvertisement(from('assets/advertisement.txt'), enumValues)))],
    ['tool description', withDefaults(oldDescription()), withDefaults(TOOL_DESCRIPTION)],
    ['field descriptions', await fieldDescriptions(), fieldText(buildToolParameters(enumValues))],
];
mkdirSync(new URL('.', OUT), { recursive: true });
writeFileSync(OUT, parts.filter(([, a, b]) => a !== b).map(([what, a, b]) => `== ${what}, ${REV}:\n${a}\n== now:\n${b}\n`).join('\n'));
for (const [what, a, b] of parts) console.log(`${what}: ${a === b ? 'same' : 'DIFFERS'} (${a.length} then, ${b.length} now)`);
