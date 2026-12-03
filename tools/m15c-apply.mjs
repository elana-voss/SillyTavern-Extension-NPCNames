// Milestone 15's last data change: the 36 held one-sex first names the names review calls both (tools/m15-verdicts.txt:
// origin held or control, verdict both) get all three genders; nothing else changes. Writes logs/work/15c-changes.txt.
//
// Run: node tools/m15c-apply.mjs (its assert refuses a database already changed)
import assert from 'node:assert/strict';
import { loadDb, readLines, saveWithChanges } from './db.mjs';

const db = loadDb();
const both = readLines('m15-verdicts.txt').filter(([, , verdict, , origin]) => verdict === 'both' && ['held', 'control'].includes(origin));
assert.equal(both.length, 36);
const changes = both.map(([id, name, , , , gender]) => {
    const culture = id.split('/')[0];
    const at = db.first_names.filter(e => e.language_ethnicity === culture && e.name === name);
    assert.deepEqual(at.map(e => e.gender), [gender], `${culture}/${name}`);
    at[0].gender = ['female', 'male', 'ambiguous'];
    return `gender first ${culture} ${name} ${gender} -> female, male, ambiguous`;
});
console.log(saveWithChanges(db, '15c', changes));
