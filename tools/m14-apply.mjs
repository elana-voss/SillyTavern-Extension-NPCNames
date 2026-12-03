// Milestone 14's data change (R12, R15-2b), on the database as 0.4.0 holds it:
// - a first name left with periods E or F only (1995 on) loses age `adult`, by name-read.mjs periodTags: the English
//   names 10c's readers placed in D (1965-94) where the US births do not (logs/work/m10c/us-check.txt) lose D first,
//   and the names the readers of tools/m10c-tags.txt placed only in E or F, in every culture;
// - the first name ماي goes back under arabic, which 10c moved to english.
// Nothing but `age` and that one culture changes. Writes logs/work/14-changes.txt; prints counts, and the
// culture and gender groups with under 20 adult names.
//
// Run: node tools/m14-apply.mjs (its asserts refuse a database already changed)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadDb, readLines, saveWithChanges } from './db.mjs';
import { periodTags } from './name-read.mjs';

const db = loadDb();
const THIN = 20;

/** Names asked for by the age `adult`, per culture and gender. */
function adultGroups() {
    const groups = new Map();
    for (const e of db.first_names) {
        const key = `${e.language_ethnicity}/${e.gender}`;
        groups.set(key, (groups.get(key) ?? 0) + (e.age.includes('adult') ? 1 : 0));
    }
    return groups;
}
const before = adultGroups();

const periodsOf = new Map(readLines('m10c-tags.txt')
    .filter(([kind, , , used, periods]) => kind === 'first' && used === 'y' && periods !== '-')
    .map(([, culture, name, , periods]) => [`${culture}|${name}`, periods]));
const recent = periods => /^[EF]+$/.test(periods);

const notD = readFileSync(new URL('../logs/work/m10c/us-check.txt', import.meta.url), 'utf8').split(/\r?\n/)
    .map(l => l.match(/^(.+)\treaders ([A-F-]+)\tUS ([A-F-]+)$/)).filter(Boolean)
    .filter(([, , readers, us]) => readers.includes('D') && us !== '-' && !us.includes('D'))
    .map(([, name]) => `english|${name}`);
assert.equal(notD.length, 71, 'names the readers put in D, the US births elsewhere');
const withoutD = new Map(notD.map(key => [key, periodsOf.get(key).replace('D', '')]).filter(([, p]) => recent(p)));
assert.equal(withoutD.size, 48, 'of them left with E or F only');
const others = new Map([...periodsOf].filter(([, p]) => recent(p)));
assert.equal(others.size, 216, 'names the readers put only in E or F');

const changes = [];
for (const [key, periods] of [...withoutD, ...others]) {
    const [culture, name] = key.split('|');
    const held = db.first_names.filter(e => e.language_ethnicity === culture && e.name === name);
    assert.equal(held.length, 1, key);
    const [entry] = held;
    const age = entry.age.filter(a => a !== 'adult');
    assert.ok(entry.age.includes('adult') && age.length > 0, `${key}: ${entry.age}`);
    assert.deepEqual(age, periodTags(periods).age, key);
    changes.push(`first | ${culture} | ${name} | age ${entry.age} -> ${age}`);
    entry.age = age;
}

const mai = db.first_names.filter(e => e.name === 'ماي');
assert.deepEqual(mai.map(e => e.language_ethnicity), ['english']);
mai[0].language_ethnicity = 'arabic';
changes.push('first | arabic | ماي | came back from english');

const after = adultGroups();
assert.deepEqual([...after].filter(([key, n]) => n === 0 && before.get(key) > 0), [], 'no group loses its last adult name');
assert.deepEqual(db.first_names.filter(e => e.age.length === 0).map(e => e.name), []);
console.log(`${withoutD.size} and ${others.size} names in ${new Set([...others.keys()].map(k => k.split('|')[0])).size} cultures lose adult`);
console.log('thin:', [...after].filter(([key, n]) => n < THIN && n < before.get(key)).map(([key, n]) => `${key} ${before.get(key)} -> ${n}`).join(', ') || 'none');
console.log(saveWithChanges(db, '14', changes));
