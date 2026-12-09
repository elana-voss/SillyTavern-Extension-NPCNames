// Our tool's calls: the chat lines SillyTavern shows for them, how many names one answer of
// the AI has had, and what one call answers.
import { limitAnswer, toolAnswer } from './advertisement.js';

// Marks the chat lines SillyTavern shows for tool calls. Its manual gives the
// `toolCall` class for hiding them with CSS; that class is on every tool's
// line, so this picks out the lines that hold nothing but our own tool.
export const HIDDEN_TOOL_CALL_CLASS = 'npc-names-hidden-tool-call';

function holdsOnlyTool(message, toolName) {
    const invocations = message?.extra?.tool_invocations;
    return Array.isArray(invocations)
        && invocations.length > 0
        && invocations.every(invocation => invocation.name === toolName);
}

export function markToolCallLines(lines, chat, toolName, show) {
    for (const line of lines) {
        const message = chat[Number(line.getAttribute('mesid'))];
        line.classList.toggle(HIDDEN_TOOL_CALL_CLASS, !show && holdsOnlyTool(message, toolName));
    }
}

export const DEFAULT_NAMES_PER_REPLY = 3;
const MIN_NAMES_PER_REPLY = 1;
const MAX_NAMES_PER_REPLY = 10;

// The setting as a whole number from 1 to 10; anything not a number, or text not holding
// one, keeps `fallback` (a stored null, true or list is not coerced).
export function readNamesPerReply(value, fallback = DEFAULT_NAMES_PER_REPLY) {
    const number = typeof value === 'number' ? value
        : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(number)) return fallback;
    return Math.min(MAX_NAMES_PER_REPLY, Math.max(MIN_NAMES_PER_REPLY, Math.round(number)));
}

// How many names one answer of the AI has had. SillyTavern (script.js Generate,
// tool-calling.js saveFunctionToolInvocations) emits GENERATION_STARTED for every generation;
// after a round of tool calls it saves them, emits TOOL_CALLS_PERFORMED and generates the
// answer's next round (type normal, up to 5 rounds). So a generation right after a saved
// round goes on with the answer; any other (a new reply, a swipe, a regenerate, a continue,
// a group's next speaker) starts a new answer at 0. A prompt dry run and a quiet generation
// call no tools and leave the count alone.
export function createAnswerCounter() {
    let calls = 0;
    let afterRound = false;
    return {
        generationStarted(type, dryRun) {
            if (dryRun || type === 'quiet') return;
            if (!afterRound) calls = 0;
            afterRound = false;
        },
        roundSaved() {
            afterRound = true;
        },
        // Whether this call may give a name, at most `limit` an answer; each call counts.
        mayName(limit) {
            calls += 1;
            return calls <= limit;
        },
    };
}

// The tags setting: off unless stored as on, so installs from before it get it off.
export function readSendTags(value) {
    return value === true;
}

// One call of the tool: a name while the answer is within the limit, else the notice. `pick`
// reads and writes the used names and applies the excluded and taken ones, so past the limit
// it does not run and they stay as they were.
export function answerCall(counter, limit, withTags, pick) {
    if (!counter.mayName(limit)) return limitAnswer(limit);
    return toolAnswer(pick(), withTags);
}
