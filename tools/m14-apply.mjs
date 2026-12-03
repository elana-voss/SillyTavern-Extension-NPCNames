// Milestone 14's data change: the first name ماي goes back under arabic, which 10c moved to english; nothing else
// changes. Writes logs/work/14-changes.txt.
//
// Run: node tools/m14-apply.mjs (its assert refuses a database already changed)
import assert from 'node:assert/strict';
import { loadDb, saveWithChanges } from './db.mjs';

const db = loadDb();
const mai = db.first_names.filter(e => e.name === 'ماي');
assert.deepEqual(mai.map(e => e.language_ethnicity), ['english']);
mai[0].language_ethnicity = 'arabic';
console.log(saveWithChanges(db, '14', ['first | arabic | ماي | came back from english']));
