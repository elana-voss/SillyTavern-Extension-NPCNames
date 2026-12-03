// Milestone 15's data change, after the names review (tools/m15-verdicts.txt: id | name | verdict | reason | origin |
// gender): reviewed new names for both sexes enter as ambiguous; a held ambiguous name reviewed men or women takes that
// gender, one reviewed not a name leaves. No other held name changes. The second pass (m15b-names.txt)
// follows the first in the same order of rules. Writes logs/work/15-changes.txt.
//
// Run: node tools/m15-apply.mjs (its count assert refuses a database already changed)
import assert from 'node:assert/strict';
import { addNames, loadDb, readLines, saveWithChanges } from './db.mjs';
import { loadOverused } from './overused.mjs';

const MOST = 20;
// Another spelling of a name entering (Eliya of אליה, זהר of זוהר: the commoner enters) or held (Chen, Soo-min, SangHee, Ji-woo, Puji, Yu).
const SPELLINGS = new Set(['hebrew/Eliya', 'hebrew/Hen', 'hebrew/זהר', 'korean/수민', 'korean/상희', 'korean/지우', 'indonesian/Pudji', 'japanese/Yuu']);
// The held doubled names carry no tone marks (Jingjing, Lingling).
const FORM = { 'chinese/Bīnbīn': 'Binbin' };
const db = loadDb();
assert.equal(db.first_names.length, 9807, 'first names');
const verdicts = readLines('m15-verdicts.txt').map(([id, name, verdict, reason, origin]) => ({ culture: id.split('/')[0], name, verdict, reason, origin }));
const of = new Map(verdicts.map(v => [`${v.culture}/${v.name}`, v]));
const n = new Map();
const entering = [...readLines('m15-names.txt'), ...readLines('m15b-names.txt')].filter(([, culture, name]) => {
    const id = `${culture}/${name}`, v = of.get(id);
    if (v?.origin !== 'new' || v.verdict !== 'both' || /less sure/.test(v.reason) || SPELLINGS.has(id)) return false;
    n.set(culture, (n.get(culture) ?? 0) + 1);
    return n.get(culture) <= MOST;
}).map(f => f.with(2, FORM[`${f[1]}/${f[2]}`] ?? f[2]));
const GENDER = { men: 'male', women: 'female' }, changes = [];
for (const v of verdicts.filter(x => x.origin === 'ambiguous')) {
    const at = db.first_names.filter(e => e.language_ethnicity === v.culture && e.name === v.name && e.gender === 'ambiguous');
    assert.equal(at.length, 1, `${v.culture}/${v.name}`);
    if (GENDER[v.verdict]) { at[0].gender = GENDER[v.verdict]; changes.push(`gender first ${v.culture} ${v.name} ${at[0].gender} (${v.reason})`); }
    if (v.verdict === 'not a name') { db.first_names.splice(db.first_names.indexOf(at[0]), 1); changes.push(`out first ${v.culture} ${v.name} (${v.reason})`); }
}
changes.push(...addNames(db, entering, loadOverused(), ['first']));
console.log([...n].map(([c, k]) => `${c} ${Math.min(k, MOST)}`).join(', '));
console.log(saveWithChanges(db, '15', changes));
