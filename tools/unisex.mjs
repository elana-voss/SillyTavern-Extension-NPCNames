// Milestone 15's reading of names for both sexes: which names propose themselves (Wikidata's bearers by sex, the
// class unisex given name, name-dataset's shares), the readers' blind question with a sex per people and its parser,
// the controls (held names of one sex, unlabelled among the candidates) that say whether a reader counts in a
// culture, and the rule: a name goes to the review where two readers that count call it a given name of both sexes
// there, or one and Wikidata's bearers. Run by tools/m15-read.mjs; the first-name question's other fields and the spelling keys are name-read.mjs's.
import { createHash } from 'node:crypto';
import { CULTURES, parseAnswers, promptFor } from './name-read.mjs';

/** Wikidata's bearers propose a name for both sexes: at least 3 of each and a fifth or more. */
export const bothBear = ({ male = 0, female = 0 }) => Math.min(male, female) >= Math.max(3, (male + female) / 5);

/** name-dataset's row [rank, name, M, F] proposes one: 0.3 or more on each sex (a worldwide share, so it proves nothing). */
export const bothShare = ([, , m, f]) => m >= 0.3 && f >= 0.3;

/** The cultures whose held ambiguous names are read first; a new name enters one only where none of them holds. */
export const HELD = ['chinese', 'english', 'german', 'ghanaian', 'japanese', 'nigerian', 'portuguese', 'swahili', 'irishGaelic', 'mongolian', 'spanish', 'icelandic'];
/** Those of them the review left without a confirmed one: the second pass reads new names there. */
export const SECOND = ['chinese', 'german', 'ghanaian', 'icelandic', 'japanese', 'nigerian', 'portuguese', 'spanish'];
/** Whether a pass reads new names for a culture. */
export const readsCandidates = (culture, second) => (second ? SECOND.includes(culture) : !HELD.includes(culture));

const PEOPLES = /^peoples: .*$/m;
const EXAMPLES = [['7 english,irishGaelic g', '7 english:b,irishGaelic:m g'], ['9 arabic g', '9 arabic:m g']];
const SEX_OF = 'peoples: the peoples among whom it is an ordinary given name, as it is written here, each with a colon and the sex it is given to among them, m men, f women, b both, comma-separated with no spaces (a name may be italian:m,german:f); '
    + 'b only where that people gives it as an ordinary name to both men and women, not where one sex bears it rarely, or only as a nickname of other names or as a second name; ? if none or you do not know; the peoples are from this list:';

/** The question for one list of strings: 10a's with a sex per people. */
export function unisexPrompt(names) {
    const text = promptFor(names);
    const asked = EXAMPLES.reduce((t, [a, b]) => t.replace(a, b), text.replace(PEOPLES, SEX_OF));
    if (!PEOPLES.test(text) || EXAMPLES.some(([, b]) => !asked.includes(b))) throw new Error('the first-name question changed');
    return asked;
}

/** Answer text to a map number -> name-read.mjs parseAnswers' fields and `sexes`: people -> m, f or b. */
export function parseUnisex(text) {
    const lines = (text ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').split(/\r?\n/);
    const answers = parseAnswers(lines.map(l => l.replace(/:([mfb])(?=[,\s]|$)/g, '')).join('\n'));
    for (const l of lines) {
        const a = answers.get(Number(l.trim().replace(/[`*]/g, '').match(/^(\d+)[.:]?\s/)?.[1]));
        if (a) a.sexes = new Map([...l.matchAll(/([A-Za-z]+):([mfb])(?=[,\s]|$)/g)].filter(m => m[1] in CULTURES).map(m => [m[1], m[2]]));
    }
    return answers;
}

/** The sex a reader's answer gives a name in a culture: m, f, b, or null (no given name of it); `also` names a people that counts as it. */
export const sexIn = (answer, culture, also = null) => (answer?.kind === 'g' ? answer.sexes?.get(culture) ?? answer.sexes?.get(also) ?? null : null);

/**
 * The readers (indexes) that count in a culture: `rows` are its entries {origin, sexes: a sex per reader}. One that
 * calls controls both more than now and then (over one in ten, and more than once) counts for nothing.
 */
export function countingReaders(rows) {
    const controls = rows.filter(r => r.origin === 'control');
    const both = [0, 1, 2].map(k => controls.filter(r => r.sexes[k] === 'b').length);
    return { controls: controls.length, both, counting: [0, 1, 2].filter(k => both[k] <= 1 || both[k] * 10 <= controls.length) };
}

/** Whether every reader that counts, two at least, calls a name both sexes'. */
export const isBoth = (row, counting) => counting.length >= 2 && counting.every(k => row.sexes[k] === 'b');

/**
 * Whether a new name goes to the review: two counting readers call it both sexes', or one where Wikidata's bearers do
 * too. With `forms` (the characters of a romanised name, each with its bearers) one form's bearers must.
 */
export const goesForward = (row, counting) => counting.filter(k => row.sexes[k] === 'b').length >= ((row.forms ? row.forms.some(bothBear) : bothBear(row)) ? 1 : 2);

/** A fixed shuffle, so a rerun asks the same question: by the hash of culture and name. */
export const shuffled = (items, salt, keyOf = e => e.name) => items
    .map(e => [createHash('sha256').update(`${salt}/${keyOf(e)}`).digest('hex'), e])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, e]) => e);

/** How many controls stand among n names: one in five of the list, and enough (10) to tell a reader who says both too often. */
export const controlCount = n => Math.max(Math.ceil(n / 4), 10);
