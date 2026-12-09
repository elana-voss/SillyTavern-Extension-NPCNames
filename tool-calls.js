// Our tool's calls in the chat: the lines SillyTavern shows for them, and how many
// names one reply has had.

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

// The setting as a whole number from 1 to 10; anything not a number keeps `fallback`.
export function readNamesPerReply(value, fallback = DEFAULT_NAMES_PER_REPLY) {
    const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(MAX_NAMES_PER_REPLY, Math.max(MIN_NAMES_PER_REPLY, Math.round(number)));
}

function callsOf(message, toolName) {
    const invocations = message?.extra?.tool_invocations;
    return Array.isArray(invocations) ? invocations.filter(invocation => invocation.name === toolName).length : 0;
}

// SillyTavern (tool-calling.js, script.js) saves each round of calls as one system message
// after the round, and the text the AI writes beside its calls as the speaker's own message.
// So a reply is the run of call messages and the speaker's own text at the chat's end; a user
// message, another speaker's (a group's last speaker) or any other message ends it.
function callsThisReply(chat, toolName, speaker) {
    let count = 0;
    for (let i = chat.length - 1; i >= 0; i--) {
        const message = chat[i];
        if (Array.isArray(message?.extra?.tool_invocations)) count += callsOf(message, toolName);
        else if (message?.is_user || message?.is_system || message?.name !== speaker) break;
    }
    return count;
}

// Whether the next call may give a name, at most `limit` a reply; each call counts. The calls
// of one round run before SillyTavern saves any of them, so those are kept here until the
// chat's last message changes.
export function createReplyLimiter(toolName) {
    let roundAfter = null;
    let roundCalls = 0;
    return (chat, speaker, limit) => {
        const last = chat[chat.length - 1] ?? null;
        if (last !== roundAfter) {
            roundAfter = last;
            roundCalls = 0;
        }
        const calls = callsThisReply(chat, toolName, speaker) + roundCalls;
        roundCalls += 1;
        return calls < limit;
    };
}
