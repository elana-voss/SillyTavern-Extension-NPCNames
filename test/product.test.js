// The extension's own modules: the pick, what the AI is told, the tool-call lines and names per reply.
import { test } from 'node:test';
import { excludedKeys, pickName, readUsed, withoutNames } from '../picker.js';
import { REVEAL_NOTE, TOOL_DESCRIPTION, TOOL_NAME, buildToolParameters, fillSettings, injectBeforeLatest, limitAnswer, toolAnswer } from '../advertisement.js';
import { isInstalledIn } from '../install.js';
import { DEFAULT_NAMES_PER_REPLY, HIDDEN_TOOL_CALL_CLASS, answerCall, createAnswerCounter, markToolCallLines, readNamesPerReply, readSendTags } from '../tool-calls.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEntry, makeSurname, fixedRng, pickFresh, ROOT } from './helpers.js';

test('matches gender + culture filter exactly', () => {
    const firsts = [makeEntry({ name: 'Bo', gender: 'male', language_ethnicity: 'japanese' }), makeEntry({ name: 'Alice' }),
        makeEntry({ name: 'Hana', language_ethnicity: 'japanese' })];
    const pick = pickFresh(firsts, [makeSurname({ name: 'Tanaka', language_ethnicity: 'japanese' }), makeSurname({ name: 'Smith' })],
        { gender: 'female', language_ethnicity: 'japanese' });
    assert.equal(pick.first_name, 'Hana');
    assert.equal(pick.relaxed_filters, undefined);
});

test('drops filters in priority order when intersection is empty', () => {
    const firsts = [makeEntry({
        name: 'Mira', gender: 'female', language_ethnicity: 'slavicRussian', role: ['villain'], intelligence: 'bookish',
        allure: 'pretty', genre: ['horror', 'sliceOfLife'], themes: ['regal'],
    })];
    const lasts = [makeSurname({ name: 'Volkov', language_ethnicity: 'slavicRussian' })];
    const pick = pickFresh(firsts, lasts, { gender: 'female', language_ethnicity: 'slavicRussian', age: 'child',
        era: 'nearFuture', role: 'villain', intelligence: 'bookish', themes: ['celestial'] });
    assert.equal(pick.first_name, 'Mira');
    assert.ok(pick.relaxed_filters.includes('themes'));
    assert.ok(pick.relaxed_filters.includes('age'));
    assert.ok(pick.relaxed_filters.includes('era'));
    // themes drops before age per DROP_ORDER.
    assert.ok(pick.relaxed_filters.indexOf('themes') < pick.relaxed_filters.indexOf('age'));
});

test('resets the used set within the active slice when exhausted', () => {
    const firsts = [
        makeEntry({ name: 'Hana', gender: 'female', language_ethnicity: 'japanese' }),
        makeEntry({ name: 'Yuki', gender: 'female', language_ethnicity: 'japanese' }),
    ];
    const lasts = [makeSurname({ name: 'Tanaka', language_ethnicity: 'japanese' })];
    const usedFirst = new Set();
    const usedLast = new Set();
    pickName(firsts, lasts, { language_ethnicity: 'japanese' }, usedFirst, usedLast, fixedRng);
    pickName(firsts, lasts, { language_ethnicity: 'japanese' }, usedFirst, usedLast, fixedRng);
    assert.equal(usedFirst.size, 2);
    const third = pickName(firsts, lasts, { language_ethnicity: 'japanese' }, usedFirst, usedLast, fixedRng);
    assert.ok(['Hana', 'Yuki'].includes(third.first_name));
    assert.equal(usedFirst.size, 1);
    assert.ok(usedFirst.has(`japanese/${third.first_name}`));
});

test('surname culture always matches the first name even without a culture filter', () => {
    const lasts = [makeSurname({ name: 'Tanaka', language_ethnicity: 'japanese' }), makeSurname({ name: 'Smith' })];
    const pick = pickFresh([makeEntry({ name: 'Hana', language_ethnicity: 'japanese' })], lasts);
    assert.equal(pick.last_name, 'Tanaka');
});

test('multi-era entry matches each of its eras', () => {
    const firsts = [makeEntry({ name: 'Eleanor', era: ['victorian', 'midcentury'] }), makeEntry({ name: 'Beatrice', era: ['ancient'] })];
    for (const [era, name] of [['victorian', 'Eleanor'], ['midcentury', 'Eleanor'], ['ancient', 'Beatrice']]) {
        assert.equal(pickFresh(firsts, [makeSurname()], { era }).first_name, name);
    }
});

test('culture without surnames returns the first name alone', () => {
    const firsts = [makeEntry({ name: 'Paarthurnax', language_ethnicity: 'fantasyDragon', race: 'dragon' })];
    const lasts = [makeSurname({ name: 'Smith', language_ethnicity: 'english' })];
    const pick = pickFresh(firsts, lasts);
    assert.equal(pick.first_name, 'Paarthurnax');
    assert.equal('last_name' in pick, false);
    assert.equal('last_name_role' in pick, false);
});

test('a god gets no surname even when its culture has surnames', () => {
    const firsts = [makeEntry({ name: 'Shiva', language_ethnicity: 'hindi', race: 'mythical' })];
    const lasts = [makeSurname({ name: 'Sharma', language_ethnicity: 'hindi' })];
    const pick = pickFresh(firsts, lasts);
    assert.equal(pick.first_name, 'Shiva');
    assert.equal('last_name' in pick, false);
});

test('surname never repeats the first name', () => {
    const firsts = [makeEntry({ name: 'Agus' })];
    const lasts = [makeSurname({ name: 'Agus' }), makeSurname({ name: 'Wijaya' })];
    const pick = pickFresh(firsts, lasts);
    assert.equal(pick.last_name, 'Wijaya');
});

test('a genre prefers names carrying it, and an untagged one after them is no relaxed filter', () => {
    const firsts = [makeEntry({ name: 'Plain', genre: [] }), makeEntry({ name: 'Watt', genre: ['steampunk'] })];
    const lasts = [makeSurname()];
    const usedFirst = new Set();
    const one = pickName(firsts, lasts, { genre: 'steampunk' }, usedFirst, new Set(), fixedRng);
    assert.equal(one.first_name, 'Watt');
    assert.equal(one.relaxed_filters, undefined);
    const two = pickName(firsts, lasts, { genre: 'steampunk' }, usedFirst, new Set(), fixedRng);
    assert.equal(two.first_name, 'Plain');
    assert.equal(two.relaxed_filters, undefined);
});

test('R12: an age is ignored, not relaxed, when every era asked is past', () => {
    const firsts = [makeEntry({ name: 'Bess', age: ['adult', 'elder'], era: ['victorian'] }), makeEntry({ name: 'Zoe', age: ['child'], era: ['contemporary'] })];
    const ask = era => pickFresh(firsts, [], { age: 'child', era });
    for (const era of ['victorian', ['victorian', 'ancient', 'nineteenTwenties', 'midcentury']]) {
        assert.equal(ask(era).first_name, 'Bess');
        assert.equal(ask(era).relaxed_filters, undefined);
    }
    assert.equal(ask('contemporary').first_name, 'Zoe');
    assert.equal(ask(['victorian', 'modern']).first_name, 'Bess');
    assert.deepEqual(ask(['victorian', 'modern']).relaxed_filters, ['age'], 'a present era among them keeps the age');
    assert.equal(ask(undefined).first_name, 'Zoe', 'no era keeps the age');
    const other = ask('midcentury');
    assert.deepEqual(other.relaxed_filters, ['era'], 'the ignored age does not come back with the era relaxed');
});

test('C1: a genre never leaves a name out, nor makes another filter drop', () => {
    const firsts = [makeEntry({ name: 'Ann', age: ['child'], genre: ['horror'] }), makeEntry({ name: 'Bea', genre: ['sliceOfLife'] })];
    const pick = pickFresh(firsts, [makeSurname()], { age: 'adult', genre: 'horror' });
    assert.equal(pick.first_name, 'Bea');
    assert.equal(pick.relaxed_filters, undefined);
});

// rng calls in order: the genre's chance, then leanPick's ticket (0 = the first unused name).
const scripted = (...shares) => { let i = 0; return max => Math.floor((shares[i++] ?? 0) * max); };

test('C1: T unused names carrying the genre take a pick with chance T/20, at 20 always', () => {
    const plain = Array.from({ length: 5 }, (_, i) => makeEntry({ name: `P${i}`, genre: ['sliceOfLife'] }));
    const tagged = n => Array.from({ length: n }, (_, i) => makeEntry({ name: `H${i}`, genre: ['horror'] }));
    const at = (firsts, chance) => pickName(firsts, [makeSurname()], { genre: 'horror' }, new Set(), new Set(), scripted(chance, 0)).first_name;
    assert.equal(at([...plain, ...tagged(3)], 0.14), 'H0', '3 of 20 = 0.15');
    assert.equal(at([...plain, ...tagged(3)], 0.16), 'P0');
    assert.equal(at([...plain, ...tagged(20)], 0.999), 'H0');
    const used = new Set(['english/H0', 'english/H1']);
    const left = pickName([...plain, ...tagged(3)], [makeSurname()], { genre: 'horror' }, used, new Set(), scripted(0.06, 0));
    assert.equal(left.first_name, 'P0', 'one unused horror name: chance 0.05');
});

test('C1: with a genre the first draw is always its chance, so a sweep can feed it apart (tools/lean-measure.mjs)', () => {
    const plain = Array.from({ length: 5 }, (_, i) => makeEntry({ name: `P${i}`, genre: ['sliceOfLife'] }));
    const pick = pickName(plain, [makeSurname()], { genre: 'horror' }, new Set(), new Set(), scripted(0.999, 0));
    assert.equal(pick.first_name, 'P0');
});

test('relaxing keeps every filter that was not part of the conflict', () => {
    const firsts = [
        makeEntry({ name: 'Hana', gender: 'female', language_ethnicity: 'japanese', commonness: 'rare' }),
        makeEntry({ name: 'Alice', gender: 'female', language_ethnicity: 'english', commonness: 'common' }),
    ];
    const lasts = [makeSurname({ language_ethnicity: 'japanese' }), makeSurname({ name: 'Smith' })];
    const pick = pickFresh(firsts, lasts, { gender: 'nonbinary', language_ethnicity: 'japanese', commonness: 'rare' });
    assert.equal(pick.first_name, 'Hana');
    assert.deepEqual(pick.relaxed_filters, ['gender']);
});

test('tolerates themes sent as a single string and null filters', () => {
    const firsts = [makeEntry({ name: 'Bob' }), ...Array.from({ length: 20 }, (_, i) => makeEntry({ name: `Rex${i}`, themes: ['regal'] }))];
    const pick = pickFresh(firsts, [makeSurname()], { themes: 'regal', gender: null, language_ethnicity: 'nope' });
    assert.equal(pick.first_name, 'Rex0');
    assert.deepEqual(pick.relaxed_filters, ['language_ethnicity']);
});

// 40 names, the first n of them rustic and striking.
const mixed = n => Array.from({ length: 40 }, (_, i) => makeEntry(i < n ? { name: `T${i}`, themes: ['rustic'], allure: 'striking' } : { name: `P${i}` }));

test('R15-2: under 20 matching names, themes, allure, intelligence and role are dropped until 20 match', () => {
    const picked = (n, filters) => pickName(mixed(n), [makeSurname()], filters, new Set(), new Set(), max => max - 1);
    assert.deepEqual(picked(19, { themes: ['rustic'], gender: 'female' }).relaxed_filters, ['themes']);
    assert.equal(picked(19, { themes: ['rustic'] }).first_name, 'P39');
    const kept = picked(20, { themes: ['rustic'] });
    assert.equal(kept.first_name, 'T19');
    assert.equal(kept.relaxed_filters, undefined);
    const allureTo20 = mixed(20).map((e, i) => (i < 3 ? { ...e, themes: ['regal'] } : { ...e, themes: [] }));
    const pick = pickName(allureTo20, [makeSurname()], { themes: ['regal'], allure: 'striking', role: 'neutral' }, new Set(), new Set(), max => max - 1);
    assert.equal(pick.allure, 'striking');
    assert.deepEqual(pick.relaxed_filters, ['themes']);
});

test('R15-2: no other filter is dropped for a small group of names', () => {
    const firsts = [...Array.from({ length: 30 }, (_, i) => makeEntry({ name: `E${i}` })), makeEntry({ name: 'Nia', gender: 'male', age: ['child'], commonness: 'rare', role: ['villain'] })];
    const pick = pickFresh(firsts, [makeSurname()], { gender: 'male', age: 'child', commonness: 'rare', role: 'villain' });
    assert.equal(pick.first_name, 'Nia');
    assert.deepEqual(pick.relaxed_filters, ['role']);
});

test('R15-2: a filter that conflicted only with one dropped for too few names comes back', () => {
    const firsts = [
        ...Array.from({ length: 5 }, (_, i) => makeEntry({ name: `H${i}`, role: ['hero'], commonness: 'common' })),
        ...Array.from({ length: 30 }, (_, i) => makeEntry({ name: `R${i}`, role: ['neutral'], commonness: 'rare' })),
    ];
    const pick = pickFresh(firsts, [makeSurname()], { commonness: 'rare', role: 'hero' });
    assert.equal(pick.commonness, 'rare');
    assert.deepEqual(pick.relaxed_filters, ['role']);
});

test('a filter sent as a list matches any of its values, in every kind of field', () => {
    const firsts = [
        makeEntry({ name: 'Ann', gender: 'female', age: ['child'], commonness: 'common', genre: ['horror'] }),
        makeEntry({ name: 'Bob', gender: 'male', age: ['elder'], commonness: 'rare', genre: ['western'] }),
    ];
    for (const [filters, name] of [
        [{ gender: ['male'] }, 'Bob'], [{ age: ['elder', 'nope'] }, 'Bob'], [{ commonness: ['rare'] }, 'Bob'],
        [{ genre: ['western', 'nope'] }, 'Bob'], [{ themes: [], age: [] }, 'Ann'],
    ]) {
        const pick = pickFresh(firsts, [makeSurname()], filters);
        assert.equal(pick.first_name, name, JSON.stringify(filters));
        assert.equal(pick.relaxed_filters, undefined, JSON.stringify(filters));
    }
});

const sharedFirsts = [makeEntry({ name: 'Noah', language_ethnicity: 'hebrew' }), makeEntry({ name: 'Noah' }), makeEntry({ name: 'Eli' })];

test('a first name and a surname used in one culture stay free in another', () => {
    const lasts = [makeSurname({ name: 'Cohen', language_ethnicity: 'hebrew' }), makeSurname({ name: 'Cohen' }), makeSurname({ name: 'Smith' })];
    const usedFirst = new Set();
    const usedLast = new Set();
    pickName(sharedFirsts, lasts, { language_ethnicity: 'hebrew' }, usedFirst, usedLast, fixedRng);
    const other = pickName(sharedFirsts, lasts, { language_ethnicity: 'english' }, usedFirst, usedLast, fixedRng);
    assert.equal(other.first_name, 'Noah');
    assert.equal(other.last_name, 'Cohen');
});

test('a used list from an earlier version counts its names in every culture and survives anything else', () => {
    assert.deepEqual([...readUsed(['Noah', 'Gone', 5, null], sharedFirsts)].sort(), ['english/Noah', 'hebrew/Noah']);
    assert.deepEqual([...readUsed(['hebrew/Noah'], sharedFirsts)], ['hebrew/Noah']);
    for (const stored of [undefined, null, 'Noah', {}]) assert.equal(readUsed(stored, sharedFirsts).size, 0);
});

test('a reset of the used names leaves tagged names first', () => {
    const firsts = [makeEntry({ name: 'Plain', genre: [] }), makeEntry({ name: 'Watt', genre: ['steampunk'] })];
    const usedFirst = new Set(['english/Plain', 'english/Watt']);
    const pick = pickName(firsts, [makeSurname()], { genre: 'steampunk' }, usedFirst, new Set(), fixedRng);
    assert.equal(pick.first_name, 'Watt');
    assert.equal(pick.relaxed_filters, undefined);
    assert.deepEqual([...usedFirst], ['english/Watt']);
});

test('in a group chat the advertisement bears the user\'s name, which SillyTavern does not prefix', () => {
    const chat = [{ mes: 'latest' }];
    injectBeforeLatest(chat, 'ad', 'Me');
    assert.equal(chat[0].name, 'Me');
    injectBeforeLatest(chat, 'ad');
    assert.equal(chat[1].name, 'NPC Name Suggester');
});

test('only lines holding nothing but our tool are hidden, and only while showing is off', () => {
    const chat = [
        { extra: { tool_invocations: [{ name: 'ours' }, { name: 'ours' }] } },
        { extra: { tool_invocations: [{ name: 'ours' }, { name: 'theirs' }] } },
        { extra: { tool_invocations: [{ name: 'theirs' }] } },
        { extra: { tool_invocations: [] } },
        { extra: {} },
    ];
    const lines = chat.map((_, id) => {
        const classes = new Set();
        return {
            classes,
            getAttribute: () => String(id),
            classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
        };
    });
    const hidden = () => lines.map(line => line.classes.has(HIDDEN_TOOL_CALL_CLASS));
    markToolCallLines(lines, chat, 'ours', false);
    assert.deepEqual(hidden(), [true, false, false, false, false]);
    markToolCallLines(lines, chat, 'ours', true);
    assert.deepEqual(hidden(), [false, false, false, false, false]);
});

test('C5: the tool is named once, and the description calls it by that name', () => {
    assert.equal(TOOL_NAME, 'suggest_npc_name');
    assert.ok(TOOL_DESCRIPTION.includes(`call ${TOOL_NAME}, with`));
});

test('the install folder is told from the module\'s address', () => {
    const at = folder => `http://host:1/scripts/extensions/third-party/${folder}/index.js?v=1`;
    assert.ok(isInstalledIn(at('Right'), 'third-party/Right'));
    assert.ok(!isInstalledIn(at('Right-main'), 'third-party/Right'));
});

test('the AI is told how to ask for an elf, a dwarf or a dragon', () => {
    const text = [readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8'), TOOL_DESCRIPTION];
    for (const race of ['elf', 'dwarf', 'dragon']) assert.ok(text.every(t => t.includes(`race: ${race}`)), race);
});

test('10e: the AI passes a commonness only when the story calls for it', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    const only = 'only when the story calls for it';
    assert.ok(/`commonness`: common, uncommon, rare\. Pass it only when the story calls for it/.test(ad), 'instructions');
    assert.ok(TOOL_DESCRIPTION.includes(`Pass commonness ${only}`), 'tool description');
    assert.ok(buildToolParameters({}).properties.commonness.description.includes(only), 'commonness field');
});

test('R15-2: the AI passes role, intelligence, allure and themes only when the story calls for a name that sounds so', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    const only = 'only when the story calls for a name that sounds so';
    assert.ok(ad.includes(`Pass \`role\`, \`intelligence\`, \`allure\` and \`themes\` ${only}; otherwise leave them out`), 'instructions');
    assert.ok(TOOL_DESCRIPTION.includes(`Pass role, intelligence, allure and themes ${only}; otherwise leave them out`), 'tool description');
    const fields = buildToolParameters({}).properties;
    for (const field of ['role', 'intelligence', 'allure', 'themes']) {
        assert.ok(fields[field].description.includes(`Pass ${only}`), field);
        assert.match(ad, new RegExp(`^- \`${field}\`: .* Pass it ${only}; otherwise leave it out\.`, 'm'), field);
    }
    assert.ok(!/richer the filter|some, or all/.test(ad), 'nothing pushes more filters');
});

test('C1: the AI is told a genre makes names likelier and leaves none out', () => {
    assert.equal(buildToolParameters({}).properties.genre.description, "The story's flavour; names fitting it become likelier, none is left out.");
});

test('the AI calls the tool when a name is learned, not when a character arrives', () => {
    const [ad, code] = [readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8'), TOOL_DESCRIPTION];
    const timing = 'call suggest_npc_name, with filters that fit the character as already established, at the latest before the reply in which';
    assert.ok(ad.startsWith(`Settle a new character's name: ${timing}`), 'instructions open with the timing');
    assert.ok(ad.includes('A name appears only when {{user}} would learn it'), 'when a name is learned');
    assert.ok(ad.includes('fit the character as already established'), 'filters for a late call');
    assert.ok(code.includes(timing), 'tool description');
    for (const [label, text] of [['advertisement', ad], ['advertisement.js', code], ['field descriptions', JSON.stringify(buildToolParameters({}).properties)]]) {
        assert.ok(!/new NPC you introduce|about to introduce|once per new NPC/.test(text), `${label}: arrival timing left`);
    }
});

test('R13: the tool\'s answer keeps the name the narrator\'s until the user\'s character hears or reads it', () => {
    const pick = { first_name: 'Ana', last_name: 'Lima', age: ['adult'] };
    assert.deepEqual(JSON.parse(toolAnswer(pick, true)), { ...pick, reveal: REVEAL_NOTE });
    assert.deepEqual(JSON.parse(toolAnswer(pick, false)), { first_name: 'Ana', last_name: 'Lima', reveal: REVEAL_NOTE });
    assert.ok(/narrator's knowledge.*only once the user's character hears or reads it.*card or the user's instructions/.test(REVEAL_NOTE), REVEAL_NOTE);
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    assert.ok(ad.includes('`reveal`'), 'the instructions name the field');
});

test('R13: a name may be settled early and kept back until it is revealed', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    for (const [label, text] of [['advertisement', ad], ['advertisement.js', TOOL_DESCRIPTION]]) {
        assert.ok(text.includes('An earlier call is fine if you keep the name back'), `${label}: early call`);
    }
    assert.ok(TOOL_DESCRIPTION.includes('the user\'s character hears or reads it'), 'tool description: reveal condition');
    assert.ok(!ad.includes('into your narration naturally'), 'the old weave line is gone');
});

test('R15: the narration describes the person until the line that says the name; a short form is allowed', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    for (const text of [ad, REVEAL_NOTE]) assert.ok(text.includes('the narration keeps describing the person until the line that says or shows it'), text);
    assert.ok(/short form or nickname of it, in every culture/.test(ad), 'short form');
    assert.ok(!ad.includes('use this one'), 'nothing forbids a short form');
});

test('advertisement goes right before the latest message, so long chats keep it', () => {
    const chat = [{ mes: 'old' }, { mes: 'latest' }];
    injectBeforeLatest(chat, 'ad');
    assert.equal(chat.length, 3);
    assert.equal(chat[1].mes, 'ad');
    assert.equal(chat[1].extra.type, 'narrator');
    assert.equal(chat[2].mes, 'latest');
    const empty = [];
    injectBeforeLatest(empty, 'ad');
    assert.equal(empty[0].mes, 'ad');
});

test('a surname of the other gender is never given; one without a gender is', () => {
    const firsts = [makeEntry({ name: 'Piotr', gender: 'male' })];
    const kowalska = makeSurname({ name: 'Kowalska', gender: 'female' });
    const wojcik = makeSurname({ name: 'Wojcik' });
    assert.equal(pickFresh(firsts, [kowalska, wojcik]).last_name, 'Wojcik');
    assert.equal('last_name' in pickFresh(firsts, [kowalska]), false);
});

test('an ambiguous character takes a surname of any gender', () => {
    const firsts = [makeEntry({ name: 'Sasha', gender: 'ambiguous' })];
    const lasts = [makeSurname({ name: 'Kowalska', gender: 'female' })];
    assert.equal(pickFresh(firsts, lasts).last_name, 'Kowalska');
});

test('a name of several genders answers with one the request asked for, else female or male, and its surname follows', () => {
    const firsts = [makeEntry({ name: 'Sasha', gender: ['female', 'male', 'ambiguous'] })];
    const lasts = [makeSurname({ name: 'Kovar', gender: 'male' }), makeSurname({ name: 'Kovarova', gender: 'female' })];
    const answers = filters => [0, 0.5, 0.99].flatMap(a => [0, 0.99].map(b => {
        let draw = 0;
        const p = pickName(firsts, lasts, filters, new Set(), new Set(), max => Math.floor([0, a, b][Math.min(draw++, 2)] * max));
        return `${p.first_name} ${p.gender} ${p.last_name}${p.relaxed_filters ? ' relaxed' : ''}`;
    }));
    const all = filters => [...new Set(answers(filters))].sort();
    const [man, woman] = ['Sasha male Kovar', 'Sasha female Kovarova'];
    const either = ['Sasha ambiguous Kovar', 'Sasha ambiguous Kovarova'];
    assert.deepEqual(all({ gender: 'male' }), [man]);
    assert.deepEqual(all({ gender: 'female' }), [woman]);
    assert.deepEqual(all({ gender: 'ambiguous' }), either);
    assert.deepEqual(all({}), [woman, man]);
    assert.deepEqual(all({ gender: 'nonbinary' }), [`${woman} relaxed`, `${man} relaxed`]);
    assert.deepEqual(all({ gender: ['male', 'ambiguous'] }), [...either, man]);
});

test('settling the gender draws only for a name with several left', () => {
    const draws = (gender, filters) => {
        const asked = [];
        pickName([makeEntry({ gender })], [makeSurname()], filters, new Set(), new Set(), max => { asked.push(max); return 0; });
        return asked;
    };
    for (const gender of ['female', 'male', 'ambiguous']) {
        assert.deepEqual(draws(gender, {}), [2 ** 32, 1]);
        assert.deepEqual(draws(gender, { gender }), [2 ** 32, 1]);
    }
    const several = ['female', 'male', 'ambiguous'];
    assert.deepEqual(draws(several, { gender: 'male' }), [2 ** 32, 1]);
    assert.deepEqual(draws(several, {}), [2 ** 32, 2, 1]);
});


// 10d: first names of `common`, `uncommon` and `rare` sizes; the share of each class over evenly spread draws, each on a fresh used set unless one is given.
const classList = sizes => Object.entries(sizes).flatMap(([commonness, n]) =>
    Array.from({ length: n }, (_, i) => makeEntry({ name: `${commonness}${i}`, commonness })));
function classShares(firsts, filters = {}, used = () => new Set(), draws = 2000) {
    const count = { common: 0, uncommon: 0, rare: 0 };
    for (let k = 0; k < draws; k++) {
        const pick = pickName(firsts, [makeSurname()], filters, used(), new Set(), max => Math.floor(k / draws * max));
        count[pick.commonness]++;
    }
    return Object.fromEntries(Object.entries(count).map(([c, n]) => [c, Math.round(100 * n / draws)]));
}

test('R15: common names come 85 picks in 100 in any list, a less usual name never likelier, a common one at most 6x an uncommon, 36x a rare one', () => {
    assert.equal(classShares(classList({ common: 20, uncommon: 10, rare: 10 })).common, 85);
    assert.equal(classShares(classList({ common: 10, uncommon: 5, rare: 20 })).common, 85);
    assert.equal(classShares(classList({ common: 18, uncommon: 1, rare: 1 })).common, 90);
    assert.equal(classShares(classList({ common: 1, rare: 20 })).common, Math.round(100 * 36 / 56));
    assert.equal(classShares(classList({ common: 1, uncommon: 20 })).common, Math.round(100 * 6 / 26));
});

test('10d: the lean is set from the unused names, an uncommon one 6x a rare one once the common names are used', () => {
    const firsts = classList({ common: 10, uncommon: 10, rare: 10 });
    const commonUsed = () => new Set(firsts.filter(e => e.commonness === 'common').map(e => `english/${e.name}`));
    assert.deepEqual(classShares(firsts, {}, commonUsed), { common: 0, uncommon: 86, rare: 14 });
});

test('10d: a commonness the AI passes keeps an even pick among the names it allows', () => {
    assert.equal(classShares(classList({ common: 1, rare: 19 }), { commonness: ['common', 'rare'] }).common, 5);
});

test('R15-1: an excluded name is never given, as a whole name, whatever its capitals, accents or script', () => {
    const keys = excludedKeys('  chloe,TIFFANY\r\nLeo، ليلى，李 、มานี,, \n -', []);
    assert.deepEqual([...keys].sort(), ['chloe', 'tiffany', 'leo', 'ليلى', '李', 'มาน'].sort());
    const names = ['Chloé', 'Tiffany', 'Leo', 'Leon', 'ليلى', 'มานี', 'R2-D2', '42'].map(name => makeEntry({ name }));
    assert.deepEqual(withoutNames(names, keys).map(e => e.name), ['Leon', 'R2-D2', '42']);
});

test('R15-1: semicolons of any script separate too; a space never does', () => {
    assert.deepEqual([...excludedKeys('Chloe; Tiffany；Leo؛ Mary Ann', [])], ['chloe', 'tiffany', 'leo', 'maryann']);
});

test('R15-1: a name typed in plain letters excludes the name with letters of its own (Soren, Søren)', () => {
    const names = ['Søren', 'Voß', 'Błażej', 'Sævar', 'Aslıhan', 'Arnfríður', 'Aþena', 'Həsən', 'Kahaʻi', 'Lœuiz', 'Đỗ'].map(name => makeEntry({ name }));
    const keys = excludedKeys('soren, Voss, Blazej, Saevar, ASLIHAN, Arnfridur, Athena, Hasan, Kahai, Loeuiz, Do', []);
    assert.deepEqual(withoutNames(names, keys).map(e => e.name), []);
});

test('R4: of a taken name only the first and the last word count, not a particle between them', () => {
    const keys = excludedKeys('', ['Ludwig van Beethoven', 'Pell', '- Ana de la Cruz -']);
    const names = ['Văn', 'Dela', 'Ludwig', 'Beethoven', 'Pell', 'Ana', 'Cruz'].map(name => makeEntry({ name }));
    assert.deepEqual(withoutNames(names, keys).map(e => e.name), ['Văn', 'Dela']);
});

test('R4: a first or last name of several words is taken as one', () => {
    const keys = excludedKeys('', ['Ahura Mazda', 'Aida Marcela Pell', 'Ana Da Cruz']);
    const names = ['Ahura Mazda', 'Aida Marcela', 'Da Cruz', 'Marcela', 'Da'].map(name => makeEntry({ name }));
    assert.deepEqual(withoutNames(names, keys).map(e => e.name), ['Marcela', 'Da']);
});

test('R4: the first and last word of the persona, character and group names is taken; a missing name is none', () => {
    const keys = excludedKeys('', ['Anna-Lena Voß', 'Mr. Crane', undefined, '']);
    assert.deepEqual([...keys].sort(), ['annalena', 'annalenavoss', 'crane', 'mr', 'mrcrane', 'voss']);
});

test('R15-1: a class the list empties relaxes; a culture whose surnames it empties gives none', () => {
    const keys = excludedKeys('Leo, Smith', []);
    const firsts = withoutNames([makeEntry({ name: 'Leo', commonness: 'common' }), makeEntry({ name: 'Ada' })], keys);
    const pick = pickFresh(firsts, withoutNames([makeSurname({ name: 'Smith' })], keys), { commonness: 'common' });
    assert.equal(pick.first_name, 'Ada');
    assert.deepEqual(pick.relaxed_filters, ['commonness']);
    assert.equal('last_name' in pick, false);
});

// Milestone 16: names per reply, counted per answer of the AI. SillyTavern (script.js,
// tool-calling.js) emits GENERATION_STARTED for every generation, TOOL_CALLS_PERFORMED when it
// saves a round's calls, and then starts the answer's next round as a new generation.
const AIKO = () => ({ first_name: 'Aiko', gender: 'female' });

// One call of the tool inside an answer of the AI: whether it gave a name.
function named(counter, limit) {
    return 'first_name' in JSON.parse(answerCall(counter, limit, false, AIKO));
}

function answerWithCalls(counter, type, ...rounds) {
    const results = [];
    counter.generationStarted(type, false);
    for (const calls of rounds) {
        for (let i = 0; i < calls; i++) results.push(named(counter, 3));
        counter.roundSaved();
        counter.generationStarted('normal', false);
    }
    return results;
}

test('16: the calls of one answer count across its rounds; each name given counts', () => {
    const counter = createAnswerCounter();
    assert.deepEqual(answerWithCalls(counter, 'normal', 2, 2, 1), [true, true, true, false, false]);
});

test('16: the same speaker\'s next reply starts at 0', () => {
    const counter = createAnswerCounter();
    answerWithCalls(counter, 'normal', 3);
    assert.deepEqual(answerWithCalls(counter, 'normal', 1), [true]);
});

test('16: a swipe starts at 0', () => {
    const counter = createAnswerCounter();
    answerWithCalls(counter, 'normal', 3);
    assert.deepEqual(answerWithCalls(counter, 'swipe', 1), [true]);
});

test('16: a regenerate starts at 0', () => {
    const counter = createAnswerCounter();
    answerWithCalls(counter, 'normal', 3);
    assert.deepEqual(answerWithCalls(counter, 'regenerate', 1), [true]);
});

test('16: a continue starts at 0', () => {
    const counter = createAnswerCounter();
    answerWithCalls(counter, 'normal', 3);
    counter.generationStarted('continue', false);
    assert.equal(named(counter, 3), true);
});

test('16: a prompt dry run or a quiet generation between rounds does not end the answer', () => {
    const counter = createAnswerCounter();
    counter.generationStarted('normal', false);
    [1, 2, 3].forEach(() => named(counter, 3));
    counter.roundSaved();
    counter.generationStarted('normal', true);
    counter.generationStarted('quiet', false);
    counter.generationStarted('normal', false);
    assert.equal(named(counter, 3), false);
});

test('16: limit 1 and limit 10', () => {
    const one = createAnswerCounter();
    one.generationStarted('normal', false);
    assert.deepEqual([named(one, 1), named(one, 1)], [true, false]);
    const ten = createAnswerCounter();
    ten.generationStarted('normal', false);
    assert.deepEqual(Array.from({ length: 11 }, () => named(ten, 10)).slice(9), [true, false]);
});

test('16: a stored value missing (old settings) or not a number or text means 3', () => {
    assert.equal(DEFAULT_NAMES_PER_REPLY, 3);
    assert.deepEqual([undefined, null, false, true, [], [5], {}].map(value => readNamesPerReply(value)), [3, 3, 3, 3, 3, 3, 3]);
});

test('16: the number box given 0, 11, 2.5 or text keeps a value in 1 to 10', () => {
    assert.deepEqual([0, 11, 2.5, '7', ' 4 '].map(value => readNamesPerReply(value)), [1, 10, 3, 7, 4]);
    assert.equal(readNamesPerReply('many', 5), 5, 'text keeps the value before it');
    assert.equal(readNamesPerReply('', 5), 5);
});

test('16: the instructions carry the number set; past it the AI is told to describe the rest unnamed', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    for (const [label, text] of [['advertisement', ad], ['advertisement.js', TOOL_DESCRIPTION]]) {
        const filled = fillSettings(text, 7, false);
        assert.ok(!filled.includes('%LIMIT%') && filled.includes('At most 7 names per reply'), label);
        assert.ok(filled.includes('Name only a character who speaks or matters to the scene; a crowd or a group stays unnamed'), label);
    }
    const notice = JSON.parse(limitAnswer(3));
    assert.equal(notice.first_name, undefined);
    assert.ok(/No more names in this reply.*3 names per reply.*Describe the other people without names/.test(notice.note), notice.note);
});

test('16: past the limit the instructions, the description and the notice say to describe and call no more', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    const past = 'describe the other people without names and do not call the tool again in this reply';
    for (const [label, text] of [['advertisement', ad], ['advertisement.js', TOOL_DESCRIPTION], ['notice', JSON.parse(limitAnswer(3)).note]]) {
        assert.ok(text.toLowerCase().includes(past), label);
    }
    assert.ok(!ad.includes('once per character'), 'no call for every character past the limit');
    assert.ok(ad.includes('Never invent a name yourself'));
});

test('16: earlier rounds of the same answer count, with the speaker\'s saved text between, up to 5 rounds', () => {
    // A round's text is saved as a message (no GENERATION_STARTED); only the events counted here move the count.
    const counter = createAnswerCounter();
    assert.deepEqual(answerWithCalls(counter, 'normal', 1, 1, 1, 1, 1), [true, true, true, false, false]);
});

test('16: another character\'s answer starts at 0', () => {
    // A group's next speaker is generated as type normal (group-chats.js generateGroupWrapper).
    const counter = createAnswerCounter();
    answerWithCalls(counter, 'normal', 2, 2);
    assert.deepEqual(answerWithCalls(counter, 'normal', 1), [true]);
});

test('16: a call past the limit gives the notice and leaves the used, excluded and taken names untouched', () => {
    const counter = createAnswerCounter();
    counter.generationStarted('normal', false);
    let picks = 0;
    const pick = () => { picks += 1; return { first_name: 'Aiko', gender: 'female' }; };
    const answers = [1, 2].map(() => answerCall(counter, 1, false, pick));
    assert.equal(JSON.parse(answers[0]).first_name, 'Aiko');
    assert.deepEqual(JSON.parse(answers[1]), JSON.parse(limitAnswer(1)));
    assert.equal(picks, 1, 'the picker, which reads and writes those names, ran only for the name given');
});

test('16: a call outside an answer of the AI (/tools-invoke) always gets a name and is not counted', () => {
    const counter = createAnswerCounter();
    counter.generationStarted('normal', false);
    assert.deepEqual([named(counter, 3), named(counter, 3)], [true, true]);
    const invoked = Array.from({ length: 4 }, () => 'first_name' in JSON.parse(answerCall(counter, 3, false, AIKO, false)));
    assert.deepEqual(invoked, [true, true, true, true]);
    assert.deepEqual([named(counter, 3), named(counter, 3)], [true, false], 'the answer still has its third name');
});

test('16: a call whose pick fails is not counted', () => {
    const counter = createAnswerCounter();
    counter.generationStarted('normal', false);
    assert.throws(() => answerCall(counter, 1, false, () => { throw new Error('No first names to pick from'); }));
    assert.equal(named(counter, 1), true, 'the retry in the same answer gets a name');
});

test('16: one name, more names: the limit reads right at 1 in the instructions, the description and the notice', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    // A plural after the number 1, also with words between ("1 different names").
    const pluralAfterOne = /\b1 (?:[\w-]+ ){0,3}names\b/i;
    const atOne = [JSON.parse(limitAnswer(1)).note];
    for (const [label, text] of [['advertisement', ad], ['advertisement.js', TOOL_DESCRIPTION]]) {
        assert.ok(fillSettings(text, 1, false).includes('At most 1 name per reply'), label);
        atOne.push(fillSettings(text, 1, false), fillSettings(text, 1, true));
        assert.ok(fillSettings(text, 2, false).includes('At most 2 names per reply'), label);
    }
    for (const text of atOne) assert.doesNotMatch(text, pluralAfterOne);
    assert.ok(JSON.parse(limitAnswer(1)).note.includes('the limit of 1 name per reply is reached'));
    assert.ok(JSON.parse(limitAnswer(2)).note.includes('the limit of 2 names per reply is reached'));
});

const TAGGED_PICK = {
    first_name: 'Aiko', gender: 'female', language_ethnicity: 'japanese', race: 'human', age: ['adult'], era: ['modern'],
    role: ['neutral'], intelligence: 'average', allure: 'pretty', commonness: 'common', genre: [], themes: ['floral'],
    last_name: 'Sato', last_name_role: ['neutral'], last_name_allure: 'pleasant', last_name_commonness: 'common',
    last_name_genre: [], last_name_themes: [], mythology: 'japanese', relaxed_filters: ['era'],
};

test('16: tags off, the answer holds the names, the gender, relaxed_filters and the reveal note only', () => {
    assert.deepEqual(JSON.parse(toolAnswer(TAGGED_PICK, false)), {
        first_name: 'Aiko', last_name: 'Sato', gender: 'female', relaxed_filters: ['era'], reveal: REVEAL_NOTE,
    });
    assert.deepEqual(Object.keys(JSON.parse(toolAnswer({ first_name: 'Aiko', gender: 'female', race: 'human' }, false))),
        ['first_name', 'gender', 'reveal'], 'no last_name or relaxed_filters when the pick has none');
});

test('16: tags on, the answer is the whole pick with the reveal note', () => {
    assert.equal(toolAnswer(TAGGED_PICK, true), JSON.stringify({ ...TAGGED_PICK, reveal: REVEAL_NOTE }));
});

test('16: the instructions fill alike with LF and CRLF line ends (git on Windows checks them out as CRLF)', () => {
    const lf = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8').replace(/\r\n/g, '\n');
    const crlf = lf.replace(/\n/g, '\r\n');
    for (const withTags of [true, false]) {
        const fromLf = fillSettings(lf, 1, withTags);
        const fromCrlf = fillSettings(crlf, 1, withTags);
        assert.equal(fromCrlf.replace(/\r\n/g, '\n'), fromLf, `tags ${withTags}: same text apart from line ends`);
        assert.ok(!/\r(?!\n)|(?<!\r)\n/.test(fromCrlf), `tags ${withTags}: CRLF kept whole`);
        assert.ok(!/\[\/?tags\]/.test(fromLf) && !/\n\n\n/.test(fromLf) && !/given for\.\n- /.test(fromLf), `tags ${withTags}: no marker, blank lines single`);
        assert.ok(fromLf.includes('1 name') && !fromLf.includes('1 names') && !fromLf.includes('%LIMIT%'), `tags ${withTags}: singular`);
    }
});

test('16: a stored tags setting missing (old settings) means off', () => {
    assert.equal(readSendTags(undefined), false);
    assert.equal(readSendTags(true), true);
});

test('16: the instructions and TOOL_DESCRIPTION follow the tags tickbox; relaxed_filters, gender and last_name sentences stay', () => {
    const ad = readFileSync(new URL('./assets/advertisement.txt', ROOT), 'utf8');
    const tagLines = ['`intelligence` and `allure` describe how the name itself sounds', 'The `last_name_*` keys', 'The other fields describe'];
    const kept = ['`relaxed_filters` is present', '`gender` is the gender the name is given for', 'come with no `last_name`', 'Never invent a name yourself'];
    const on = fillSettings(ad, 3, true);
    const off = fillSettings(ad, 3, false);
    for (const [label, text] of [['on', on], ['off', off]]) {
        assert.ok(!/\[\/?tags\]/.test(text), `${label}: no marker left`);
        for (const line of kept) assert.ok(text.includes(line), `${label}: ${line}`);
    }
    for (const line of tagLines) {
        assert.ok(on.includes(line), `on: ${line}`);
        assert.ok(!off.includes(line), `off: ${line}`);
    }
    assert.match(off, /given for\.\r?\n\r?\n- `relaxed_filters`/, 'off: relaxed_filters follows the answer\'s paragraph');
    assert.ok(fillSettings(TOOL_DESCRIPTION, 3, true).includes('and classification tags (era, role, intelligence, allure, etc).'));
    assert.ok(!fillSettings(TOOL_DESCRIPTION, 3, false).includes('classification tags'));
    assert.ok(fillSettings(TOOL_DESCRIPTION, 3, false).includes('where the culture has surnames. Do NOT invent'));
});
