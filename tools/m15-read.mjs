// Milestone 15's read: given names ordinary for both sexes in the 35 cultures without an ambiguous human name, and
// the held ambiguous names of the 12 cultures that have few (and english). Proposed by Wikidata (bearers by sex among the culture's
// people; the class unisex given name by language, tools/wikidata-sources.mjs) and by name-dataset's strings, read by
// 10a's three readers with a sex per people among unlabelled controls (tools/unisex.mjs). Nothing enters the database
// here: the names the readers call both's go to a review by another model first (logs/work/m15/review-*.txt).
//
// The second pass (--second) reads new names for the 8 held cultures the review left without one, on the database as
// the first pass's verdicts made it; it writes to logs/work/m15b and m15b-names.txt and shares the first's answers store.
//
// Run: node tools/m15-read.mjs [--second] [--cultures a,b] [--lists] [--budget 480000] [--write]
// --lists: the proposals only (no reader is asked). Wikidata's answers are stored under logs/work/m15/wd, the readers'
// under m15/answers, so a rerun costs nothing; no new request once the input stored there passes the budget.
// Key: env NANOGPT_API_KEY. Writes logs/work/m15/summary.txt, read.txt (every entry), proposed.json (the names that
// went forward), review-<n>.txt; with --write tools/m15-names.txt, the new ones in commonest-first order, at most SEND a culture.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { arg, flag } from './cli.mjs';
import { loadDb } from './db.mjs';
import { countriesOf, isMalformedName, loadLists } from './name-lists.mjs';
import { CULTURES, decide, firstNameTags, heldBy, namesFileText, readJobs } from './name-read.mjs';
import { ancientTags, commonnessFor, listRanks, scriptOf } from './name-tags.mjs';
import { client } from './nanogpt.mjs';
import { loadOverused } from './overused.mjs';
import { HELD, SECOND, bothBear, bothShare, controlCount, countingReaders, goesForward, isBoth, parseUnisex, readsCandidates, sexIn, shuffled, unisexPrompt } from './unisex.mjs';
import { nameOfLabel, nameQueries, rankRows, wikidata } from './wikidata.mjs';
import { UNISEX_SOURCES } from './wikidata-sources.mjs';
import { norm } from '../picker.js';

const second = flag('second');
const FIRST_OUT = new URL('../logs/work/m15/', import.meta.url);
const OUT = second ? new URL('../logs/work/m15b/', import.meta.url) : FIRST_OUT;
const ALSO = { nepalese: 'hindi' }; // Nepal's Hindu names are read as Indian (10b2).
/** Held in their own script, so a Latin string is a spelling of a held kind, never a name to add. */
const NATIVE_ONLY = new Set(['slavicRussian', 'ukrainian']);
const MOST = { wikidata: 120, class: 40, nd: 100, held: 60 }; // candidates read per culture and source, commonest first
const CHUNK = 100;  // strings in one question
const SEND = second ? 60 : 30; // names a culture sends to the review, so that 20 may stand after it (the second pass: short forms fill a list)
const BATCH = 120;  // names in one review file
const COMMIT = second ? '2b08093' : '405dfa6'; // the data this read found, so a rerun gives the same lists
const BUDGET = Number(arg('budget', 480000));
const only = arg('cultures', '') ? arg('cultures').split(',') : second ? SECOND : [...Object.keys(UNISEX_SOURCES).filter(c => !HELD.includes(c)), ...HELD];

mkdirSync(OUT, { recursive: true });
const nd = loadLists();
const db = loadDb(COMMIT);
const overused = loadOverused();
const heldOf = heldBy(db.first_names);
const human = c => db.first_names.filter(e => e.language_ethnicity === c && e.race === 'human');
const wd = wikidata(new URL('wd/', OUT));

/** Items of the class unisex given name in the culture's languages, with their labels. */
const classQuery = ({ languages, lang }) => `SELECT ?f ?ln ?lm ?le WHERE {
  VALUES ?lang { ${languages.map(q => `wd:${q}`).join(' ')} }
  ?f wdt:P31 wd:Q3409032; wdt:P407 ?lang.
  OPTIONAL { ?f rdfs:label ?ln FILTER(LANG(?ln)="${lang}") }
  OPTIONAL { ?f rdfs:label ?lm FILTER(LANG(?lm)="mul") }
  OPTIONAL { ?f rdfs:label ?le FILTER(LANG(?le)="en") }
}`;

/**
 * A culture's names as Wikidata and name-dataset have them: entries by spelling key, {name, key, male, female,
 * rank (best of both lists), latin, via}, and `aliases`, a key to the keys of the same item in another script.
 */
async function namesOf(culture) {
    const src = readsCandidates(culture, second) ? UNISEX_SOURCES[culture] : null;
    const byKey = new Map(), aliases = new Map(), items = new Map();
    const add = (name, rank, via, more) => {
        const key = norm(name);
        if (key.length < 2) return;
        const e = byKey.get(key) ?? { name, key, male: 0, female: 0, rank: Infinity, via: new Set(), nd: null, latin: null };
        Object.assign(e, more, { rank: Math.min(e.rank, rank) });
        if (via) e.via.add(via);
        byKey.set(key, e);
    };
    if (src) {
        const rows = await wd.queryAll(nameQueries(src, 'P735', true), culture);
        const classRows = await wd.query(classQuery(src), `${culture}-class`);
        if (!classRows) throw new Error(`Wikidata gave up ${culture}-class; see wikidata.log`);
        for (const r of [...rows, ...classRows]) {
            const id = r.f.split('/').pop(), key = norm(r.ln || r.lm || r.le || '');
            const it = items.get(id) ?? items.set(id, { id, key, male: 0, female: 0 }).get(id);
            const sex = { Q6581097: 'male', Q6581072: 'female' }[(r.g ?? '').split('/').pop()];
            if (sex) it[sex] += Number(r.c) || 0;
        }
        for (const e of rankRows(rows)) {
            const name = nameOfLabel(e.name);
            if (name) add(name, e.rank, bothBear(e) && 'wikidata', { male: e.male, female: e.female });
        }
        for (const r of classRows) { const name = nameOfLabel(r.ln || r.lm || r.le || ''); if (name) add(name, Infinity, 'class', {}); }
        for (const r of [...rows, ...classRows]) {
            const own = r.ln || r.lm || r.le, latin = [r.ln, r.lm, r.le].find(x => x && scriptOf(x) === 'Latin');
            if (!own || !latin || scriptOf(own) === 'Latin') continue;
            const [a, b] = [norm(own), norm(latin)];
            for (const [x, y] of [[a, b], [b, a]]) aliases.set(x, (aliases.get(x) ?? new Set()).add(y));
            if (byKey.has(a)) byKey.get(a).latin ??= latin;
        }
    }
    for (const cc of countriesOf(nd, culture)) for (const row of nd.first[cc]) {
        const was = byKey.get(norm(row[1]))?.nd;
        if (!src && !was && !bothShare(row)) continue;
        add(row[1], row[0], bothShare(row) && 'nd', was && was[0] <= row[0] ? {} : { nd: [row[0], row[2], row[3], cc] });
    }
    return { byKey, aliases, items: [...items.values()] };
}

/**
 * The characters the entries' names are written in, as `forms`: [{form, male, female}], commonest first. Of a name's
 * items, read: the six with the most bearers and those both sexes bear; an item without characters is a romanisation.
 */
async function addForms(entries, items, lang, culture) {
    const all = it => it.male + it.female;
    const wanted = entries.map(e => items.filter(it => it.key === e.key).sort((a, b) => all(b) - all(a)).filter((it, i) => i < 6 || bothBear(it)));
    const ids = [...new Set(wanted.flat().map(it => it.id))].sort(), written = new Map();
    for (let i = 0; i < ids.length; i += 400) {
        const rows = await wd.query(`SELECT ?f ?l ?n WHERE { VALUES ?f { ${ids.slice(i, i + 400).map(q => `wd:${q}`).join(' ')} }
  OPTIONAL { ?f rdfs:label ?l FILTER(LANG(?l)="${lang}") } OPTIONAL { ?f wdt:P1705 ?n } }`, `${culture}-forms-${i}`);
        if (!rows) throw new Error(`Wikidata gave up ${culture}-forms-${i}; see wikidata.log`);
        for (const r of rows) {
            const form = [r.n, r.l].map(x => nameOfLabel(x ?? '')).find(x => x && /^\p{Script=Han}+$/u.test(x));
            if (form) written.set(r.f.split('/').pop(), form);
        }
    }
    for (const [i, e] of entries.entries()) {
        const forms = new Map();
        for (const it of wanted[i]) {
            const form = written.get(it.id) ?? (/\p{Script=Han}/u.test(e.name) ? e.name : null);
            if (!form) continue;
            const was = forms.get(form) ?? { form, male: 0, female: 0 };
            forms.set(form, { form, male: was.male + it.male, female: was.female + it.female });
        }
        e.forms = [...forms.values()].sort((a, b) => all(b) - all(a));
    }
}

/** A culture's entries to read: candidates (new), held names of one sex the sources propose, held ambiguous ones, controls. */
async function entriesOf(culture) {
    const held = new Map(human(culture).map(e => [norm(e.name), e]));
    const anyRace = heldOf(culture);
    const { byKey, aliases, items } = await namesOf(culture);
    const keysOf = k => [k, ...(aliases.get(k) ?? [])];
    const candidates = [], proposedHeld = new Map(), taken = new Set();
    for (const e of readsCandidates(culture, second) ? [...byKey.values()].sort((a, b) => a.rank - b.rank) : []) {
        if (!e.via.size) continue;
        const keys = keysOf(e.key);
        const heldKey = keys.find(k => held.has(k));
        if (heldKey) { const h = held.get(heldKey); proposedHeld.set(h.name, { ...e, name: h.name, key: heldKey, origin: 'held', gender: h.gender }); continue; }
        if (keys.some(k => anyRace.has(k) || overused.has(k) || taken.has(k)) || isMalformedName(e.name)) continue;
        if (NATIVE_ONLY.has(culture) && scriptOf(e.name) === 'Latin') continue;
        const via = ['wikidata', 'class', 'nd'].find(v => e.via.has(v));
        if (candidates.filter(c => c.first === via).length >= MOST[via]) continue;
        keys.forEach(k => taken.add(k));
        candidates.push({ ...e, origin: 'new', first: via });
    }
    const heldEntry = h => ({ ...(byKey.get(norm(h.name)) ?? { male: 0, female: 0, rank: Infinity, via: new Set(), nd: null, latin: null }),
        name: h.name, key: norm(h.name), gender: h.gender });
    const ambiguous = human(culture).filter(e => e.gender === 'ambiguous').map(h => ({ ...heldEntry(h), origin: 'ambiguous' }));
    const main = [...candidates, ...[...proposedHeld.values()].slice(0, MOST.held), ...ambiguous];
    // A control: a held name of one sex that nothing proposes; first those of 5 bearers or more on Wikidata, nearly all of one sex.
    const oneSex = human(culture).filter(h => h.gender !== 'ambiguous' && !proposedHeld.has(h.name)).map(heldEntry)
        .filter(e => !e.via.size && !keysOf(e.key).some(k => byKey.get(k)?.via.size));
    const sure = e => e.male + e.female >= 5 && Math.min(e.male, e.female) * 20 <= e.male + e.female;
    const pool = shuffled(oneSex, culture);
    const controls = main.length ? [...pool.filter(sure), ...pool.filter(e => !sure(e))].slice(0, controlCount(main.length)).map(e => ({ ...e, origin: 'control' })) : [];
    const { forms } = readsCandidates(culture, second) ? UNISEX_SOURCES[culture] : {};
    if (forms) await addForms([...main, ...controls], items, forms, culture);
    return { culture, aliases, entries: shuffled([...main, ...controls], culture), counts: { new: candidates.length, ...Object.fromEntries(
        ['wikidata', 'class', 'nd'].map(v => [v, candidates.filter(c => c.first === v).length])) } };
}

/** A culture's entries read: each gets `sexes` (per reader), `said`, and where the rule passes it `forward` with its tags. */
function judge(list) {
    const { culture, jobs, aliases } = list;
    const also = ALSO[culture] ?? null, held = k => heldOf(culture).has(k);
    for (const j of jobs) for (const [i, e] of j.entries.entries()) {
        const a = j.answers.map(x => x.get(i + 1));
        if (e.forms && scriptOf(e.name) !== 'Latin') e.latin ??= a.map(x => x?.latin).find(Boolean) ?? null;
        e.sexes = a.map(x => sexIn(x, culture, also));
        e.said = a.map(x => (x ? `${[...(x.sexes ?? [])].map(p => p.join(':')).join(',') || '?'} ${x.kind}` : 'none')).join(' ; ');
    }
    Object.assign(list, countingReaders(list.entries));
    const taken = new Set();
    for (const j of jobs) {
        const groups = decide(j.entries.map(e => e.name), j.answers, culture, held, 'first', { also });
        for (const [i, e] of j.entries.entries()) {
            e.both = (e.origin === 'new' ? goesForward : isBoth)(e, list.counting);
            const g = groups.find(x => x.members.includes(i + 1));
            if (e.origin !== 'new' || !e.both) continue;
            e.why = !g ? 'no name on two of three' : g.form !== i + 1 ? `same as ${j.entries[g.form - 1].name}` : g.present ? 'held by another spelling'
                : g.keys.some(k => overused.has(k)) ? 'overused' : null;
            if (!e.why) { e.keys = [...new Set([...g.keys, e.key, ...(aliases.get(e.key) ?? [])])]; e.tags = firstNameTags(g); }
        }
    }
    const ahead = list.entries.filter(e => e.origin === 'new' && e.both && !e.why).sort((a, b) => a.rank - b.rank);
    for (const e of ahead) {
        if (e.keys.some(k => taken.has(k))) { e.why = 'spelling of a commoner one'; continue; }
        e.keys.forEach(k => taken.add(k));
        e.forward = true;
    }
    list.forward = ahead.filter(e => e.forward);
}

const lists = [];
for (const c of only) lists.push(await entriesOf(c));
console.log(`wikidata: asked ${wd.stats.asked}, stored ${wd.stats.cached}, failed tries ${wd.stats.fail}, 429 ${wd.stats.limited}; `
    + `strings to read ${lists.reduce((n, l) => n + l.entries.length, 0)}`);
if (flag('lists')) {
    writeFileSync(new URL('lists.txt', OUT), lists.map(l => `${l.culture}\t${JSON.stringify(l.counts)}\t${l.entries.filter(e => e.origin === 'new')
        .sort((a, b) => a.rank - b.rank).map(e => e.name).join(', ')}`).join('\n') + '\n');
    process.exit(0);
}

const llm = client(new URL('answers/', FIRST_OUT));
for (const l of lists) {
    const size = Math.ceil(l.entries.length / Math.max(1, Math.ceil(l.entries.length / CHUNK)));
    l.jobs = [];
    for (let i = 0; i < l.entries.length; i += size) l.jobs.push({ culture: l.culture, tag: `${l.culture}-${i}`, entries: l.entries.slice(i, i + size) });
}
await readJobs(llm, lists.flatMap(l => l.jobs), 'first', BUDGET, { ask: j => unisexPrompt(j.entries.map(e => e.name)), parse: parseUnisex });
lists.forEach(judge);

const ranks = listRanks(nd, 'first', Object.keys(CULTURES));
for (const l of lists) for (const e of l.forward) {
    e.tags.commonness = commonnessFor({ name: e.name, language_ethnicity: l.culture, commonness: 'uncommon' }, ranks, null);
    if (l.culture === 'latin') e.tags = ancientTags(e.tags);
}

// The review lists: per culture what goes forward, the held names read both's, the held ambiguous ones, and controls
// (one in five, three at least), in one shuffled run; a culture with nothing to judge has none.
const formsText = e => e.forms.slice(0, 6).map(f => (f.male + f.female ? `${f.form} ${f.male}m ${f.female}f` : f.form)).join(', ');
const line = e => [e.name, (e.forms?.length && scriptOf(e.name) === 'Latin' ? formsText(e) : e.latin) ?? '-', e.male + e.female ? `${e.male}m ${e.female}f` : '-', e.nd ? `${e.nd[3]} ${e.nd[0]}` : '-',
    e.origin === 'new' ? 'new' : 'held', e.said].join(' | ');
for (const f of readdirSync(OUT)) if (/^review-.*\.txt$/.test(f)) rmSync(new URL(f, OUT));
const blocks = lists.map(l => {
    const judged = [...l.forward.slice(0, SEND), ...l.entries.filter(e => (e.origin === 'held' && e.both) || e.origin === 'ambiguous')];
    const controls = l.entries.filter(e => e.origin === 'control').slice(0, Math.max(3, Math.ceil(judged.length / 4)));
    return judged.length ? { culture: l.culture, entries: shuffled([...judged, ...controls], `review ${l.culture}`) } : null;
}).filter(Boolean);
const parts = blocks.flatMap(b => Array.from({ length: Math.ceil(b.entries.length / BATCH) }, (_, k) => ({ ...b, entries: b.entries.slice(k * BATCH, (k + 1) * BATCH) })));
const files = [];
for (const b of parts) {
    const f = files.at(-1);
    if (f && f.n + b.entries.length <= BATCH) { f.n += b.entries.length; f.blocks.push(b); } else files.push({ n: b.entries.length, blocks: [b] });
}
files.forEach((f, i) => writeFileSync(new URL(`review-${String(i + 1).padStart(2, '0')}.txt`, OUT),
    `# culture/number | name | Latin spelling${second ? ', or the characters (each with its bearers)' : ''} | Wikidata bearers men, women | name-dataset country and rank | new or held | three readers: people:sex (m, f, b both), kind (g given name)\n`
    + f.blocks.map(b => `\n## ${b.culture}\n` + b.entries.map((e, k) => `${b.culture}/${k + 1} | ${line(e)}`).join('\n') + '\n').join('')));

const sample = xs => xs.slice(0, 5).map(e => e.name).join(', ') || '-';
const summary = ['culture\tcandidates(wikidata/class/nd)\tread\tanswered(per reader)\tcontrols\tcontrols called both(per reader)\treaders counting\tall three both\trule both\theld one-sex called both by all three\tlist size\tsamples'];
for (const l of lists) {
    const all = e => e.sexes.every(s => s === 'b');
    const fresh = l.entries.filter(e => e.origin === 'new');
    summary.push([l.culture, `${fresh.length}(${l.counts.wikidata}/${l.counts.class}/${l.counts.nd})`, l.entries.length,
        [0, 1, 2].map(k => l.jobs.reduce((n, j) => n + j.answers[k].size, 0)).join('/'), l.controls, l.both.join('/'), l.counting.length,
        fresh.filter(all).length, l.forward.length, l.entries.filter(e => e.origin === 'held' && all(e)).length, Math.min(SEND, l.forward.length), sample(l.forward)].join('\t'));
}
summary.push('', 'Held ambiguous names: culture | name | sexes per reader there (m, f, b, - none) | readers');
for (const l of lists) for (const e of l.entries.filter(x => x.origin === 'ambiguous')) summary.push([l.culture, e.name, e.sexes.map(s => s ?? '-').join(''), e.said].join(' | '));
summary.push('', 'Held names of one sex called both by all three: ' + lists.map(l => [l.culture, l.entries.filter(e => e.origin === 'held' && e.sexes.every(s => s === 'b'))
    .map(e => `${e.name} ${e.gender[0]}`)]).filter(([, n]) => n.length).map(([c, n]) => `${c}: ${n.join(', ')}`).join('; '));
writeFileSync(new URL('summary.txt', OUT), summary.join('\n') + '\n');
writeFileSync(new URL('read.txt', OUT), 'culture | origin | gender held | both | name | Latin | Wikidata | name-dataset | via | why not | readers\n'
    + lists.flatMap(l => l.entries.map(e => [l.culture, e.origin, e.gender ?? '-', e.both ? 'both' : '-', e.name, e.latin ?? '-', `${e.male}m ${e.female}f`,
        e.nd ? e.nd.join(' ') : '-', [...e.via].join(','), e.why ?? '-', e.said].join(' | '))).join('\n') + '\n');
writeFileSync(new URL('proposed.json', OUT), JSON.stringify(parts.flatMap(b => b.entries.map((e, k) => ({ id: `${b.culture}/${k + 1}`, culture: b.culture, name: e.name, origin: e.origin, gender: e.gender ?? null }))), null, 1));
if (flag('write')) writeFileSync(new URL(second ? 'm15b-names.txt' : 'm15-names.txt', import.meta.url), namesFileText([
    'Milestone 15: given names for both sexes that the cultures without an ambiguous human name lacked, proposed by Wikidata and',
    'name-dataset, called both by two counting readers of three vendors, or by one and by Wikidata; made by tools/m15-read.mjs, commonest first per culture.',
    'Not all enter: only those the review calls both, at most 20 a culture. Fields: first | culture | name | gender | source |',
    'ages | eras | roles | intelligence | allure | commonness | genres | themes'],
lists.flatMap(l => l.forward.slice(0, SEND).map(e => ({ culture: l.culture, name: e.name, gender: 'ambiguous', tags: e.tags,
    source: e.first === 'nd' ? `name-dataset ${e.nd[3]}` : 'Wikidata' }))), 'first'));
console.log(`input tokens: stored ${llm.spent()}, this run ${llm.stats.input}; calls ${llm.stats.calls}, cached ${llm.stats.cached}, failed tries ${llm.stats.fail}, stopped by budget ${llm.stats.stopped}`);
console.log(`names forward ${lists.reduce((n, l) => n + l.forward.length, 0)}; none in: ${lists.filter(l => !l.forward.length && readsCandidates(l.culture, second)).map(l => l.culture).join(', ') || '-'}; review files ${files.length}, names in them ${files.reduce((n, f) => n + f.n, 0)}`);
