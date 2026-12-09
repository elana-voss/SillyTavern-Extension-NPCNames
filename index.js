// The extension inside SillyTavern: loads the names and the instructions, registers the tool,
// puts the instructions before the latest message, the names per reply, the tags tickbox, and
// the switch: tickbox, wand menu entry, /npcnames.
import {
    extension_settings,
    renderExtensionTemplateAsync,
    saveMetadataDebounced,
} from '../../../extensions.js';
import { chat, chat_metadata, name1, name2, saveSettingsDebounced } from '../../../../script.js';
import { eventSource, event_types } from '../../../events.js';
import { getGroupNames, selected_group } from '../../../group-chats.js';
import { ToolManager } from '../../../tool-calling.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { SlashCommandArgument } from '../../../slash-commands/SlashCommandArgument.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { pickName, deriveEnumValues, excludedKeys, readUsed, withoutNames } from './picker.js';
import { TOOL_DESCRIPTION, TOOL_NAME, buildToolParameters, fillAdvertisement, fillSettings, injectBeforeLatest } from './advertisement.js';
import { isInstalledIn } from './install.js';
import { DEFAULT_NAMES_PER_REPLY, answerCall, createAnswerCounter, markToolCallLines, readNamesPerReply, readSendTags } from './tool-calls.js';

const MODULE = 'npcNames';
const EXT_DIR = 'third-party/SillyTavern-Extension-NPCNames';
const LOG_TAG = '[NPCNames]';
const DEFAULT_SETTINGS = { enabled: true, debugLog: false, showToolCalls: false, excludedNames: '', namesPerReply: DEFAULT_NAMES_PER_REPLY, sendTags: false };
// Matches ST's own noToolCallTypes in tool-calling.js: generation types
// where tool calls are blocked, so injecting the advertisement on these
// would just be wasted context.
const SKIP_INTERCEPTOR_TYPES = new Set(['quiet', 'impersonate', 'continue']);

let firstNames = [];
let lastNames = [];
let enumValues = {};
let advertisement = '';
const answer = createAnswerCounter();

function namesPerReply() {
    return readNamesPerReply(extension_settings[MODULE].namesPerReply);
}

// Whether an answer of the AI is being generated, so a call is one of its tool rounds. SillyTavern
// marks the body `data-generating` from the start of a generation's request until it ends,
// across all its tool rounds (script.js deactivateSendButtons, activateSendButtons); a
// /tools-invoke, typed or from a Quick Reply, runs while it is unmarked (its command runs before
// the mark, script.js Generate). The mark is a UI lock that other code sets and clears, so the guess
// fails both ways: a quiet generation's end (another extension's) clears it while a non-streaming
// answer still waits on the model (script.js unblockGeneration), so that round's calls go
// uncounted; a Quick Reply's /tools-invoke clicked while an answer generates is counted against
// that answer. SillyTavern gives no surer signal: both paths call ToolManager.invokeFunctionTool.
function isAnswerRunning() {
    return document.body.dataset.generating === 'true';
}

function sendTags() {
    return readSendTags(extension_settings[MODULE].sendTags);
}

// The instructions or the tool's description with the settings in place.
function withSettings(text) {
    return fillSettings(text, namesPerReply(), sendTags());
}

function loadSettings() {
    extension_settings[MODULE] = Object.assign(
        {},
        DEFAULT_SETTINGS,
        extension_settings[MODULE] ?? {},
    );
}

async function loadDataset() {
    const url = new URL('./data/name_database.tagged.json', import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    firstNames = data.first_names;
    lastNames = data.last_names;
    enumValues = deriveEnumValues(firstNames);
}

async function loadAdvertisement() {
    const url = new URL('./assets/advertisement.txt', import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    advertisement = fillAdvertisement(await res.text(), enumValues);
}

function callPicker(args) {
    const meta = chat_metadata[MODULE] ?? {};
    const usedFirst = readUsed(meta.usedFirst, firstNames);
    const usedLast = readUsed(meta.usedLast, lastNames);
    const taken = [name1, ...(selected_group ? getGroupNames() : [name2])];
    const keys = excludedKeys(extension_settings[MODULE].excludedNames, taken);
    const result = pickName(
        withoutNames(firstNames, keys), withoutNames(lastNames, keys), args ?? {}, usedFirst, usedLast,
    );
    chat_metadata[MODULE] = {
        usedFirst: [...usedFirst],
        usedLast: [...usedLast],
    };
    saveMetadataDebounced();
    return result;
}

function registerTool() {
    ToolManager.registerFunctionTool({
        name: TOOL_NAME,
        displayName: 'Suggest NPC Name',
        description: withSettings(TOOL_DESCRIPTION),
        parameters: buildToolParameters(enumValues),
        shouldRegister: async () =>
            extension_settings[MODULE].enabled
            && ToolManager.isToolCallingSupported(),
        action: async (args) => {
            try {
                if (extension_settings[MODULE].debugLog) {
                    console.log(LOG_TAG, 'args:', args);
                }
                let named = false;
                const text = answerCall(answer, namesPerReply(), sendTags(), () => {
                    named = true;
                    const pick = callPicker(args);
                    if (extension_settings[MODULE].debugLog) console.log(LOG_TAG, 'pick:', pick);
                    return pick;
                }, isAnswerRunning());
                if (!named && extension_settings[MODULE].debugLog) console.log(LOG_TAG, 'names per reply reached');
                return text;
            } catch (e) {
                console.error(LOG_TAG, 'action error:', e);
                return JSON.stringify({ error: e.message });
            }
        },
        formatMessage: () => 'Picking a name…',
        stealth: false,
    });
}

function unregisterTool() {
    ToolManager.unregisterFunctionTool(TOOL_NAME);
}

function applyEnabled(active) {
    if (active) registerTool();
    else unregisterTool();
    updateStatusBadge();
    $('#npc_names_menu_state').text(active ? 'on' : 'off');
}

// The one way the extension is turned on or off: the tickbox, the wand menu entry and the slash command.
function setEnabled(active) {
    extension_settings[MODULE].enabled = active;
    saveSettingsDebounced();
    $('#npc_names_enabled').prop('checked', active);
    applyEnabled(active);
}

// An entry in SillyTavern's extensions (wand) menu beside the chat input, as its bundled extensions add theirs.
function addMenuEntry() {
    $('#extensionsMenu').append(`
        <div id="npc_names_menu" class="list-group-item flex-container flexGap5" title="Turn the NPC Name Suggester on or off">
            <div class="fa-solid fa-signature extensionsMenuExtensionButton"></div>
            <span>NPC names: <span id="npc_names_menu_state"></span></span>
        </div>`);
    $('#npc_names_menu').on('click', () => setEnabled(!extension_settings[MODULE].enabled));
}

const SWITCH_WORDS = ['on', 'off', 'toggle'];

// /npcnames on|off|toggle, for a Quick Reply button or a script; returns the state after it.
function registerSlashCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'npcnames',
        callback: (_args, value) => {
            const word = String(value ?? '').trim().toLowerCase() || 'toggle';
            if (!SWITCH_WORDS.includes(word)) {
                toastr.warning(`/npcnames takes on, off or toggle, not "${word}".`, 'NPC Name Suggester');
                return '';
            }
            setEnabled(word === 'toggle' ? !extension_settings[MODULE].enabled : word === 'on');
            return extension_settings[MODULE].enabled ? 'on' : 'off';
        },
        returns: 'on or off, the state after the command',
        unnamedArgumentList: [SlashCommandArgument.fromProps({
            description: 'on, off or toggle (the default)',
            enumList: SWITCH_WORDS,
        })],
        helpString: 'Turns the NPC Name Suggester on or off, like the tickbox in its settings.',
    }));
}

// ST's documented generate_interceptor hook. Runs just before each
// generation request with the chat array mutable. A request that fires
// before the advertisement has loaded ships without it.
globalThis.NPCNamesInjectAdvertisement = function (chat, _contextSize, _abort, type) {
    if (!extension_settings[MODULE]?.enabled) return;
    if (!advertisement) return;
    if (!ToolManager.isToolCallingSupported()) return;
    if (SKIP_INTERCEPTOR_TYPES.has(type)) return;
    injectBeforeLatest(chat, withSettings(advertisement), selected_group ? name1 : null);
};

function bindSettingCheckbox(selector, key, sideEffect) {
    $(selector)
        .prop('checked', extension_settings[MODULE][key])
        .on('change', function () {
            extension_settings[MODULE][key] = !!$(this).prop('checked');
            saveSettingsDebounced();
            sideEffect?.();
        });
}

// The slider and the number box beside it, as SillyTavern lays out its own number settings
// (the box under our own class, out of reach of SillyTavern's handlers, style.css); the box takes only whole numbers 1 to 10 and both show the stored value. The tool's
// description carries the number, so the tool is registered again. While the box is typed in
// it is left as typed; once it is left, it shows the value kept.
function bindNamesPerReply() {
    const range = $('#npc_names_per_reply');
    const box = $('#npc_names_per_reply_counter');
    const store = raw => {
        const value = readNamesPerReply(raw, namesPerReply());
        range.val(value);
        if (value !== extension_settings[MODULE].namesPerReply) {
            extension_settings[MODULE].namesPerReply = value;
            saveSettingsDebounced();
            if (extension_settings[MODULE].enabled) registerTool();
        }
        return value;
    };
    range.val(namesPerReply());
    box.val(namesPerReply());
    range.on('input', () => box.val(store(range.val())));
    box.on('input', () => store(box.val()));
    box.on('change', () => box.val(store(box.val())));
}

function applyToolCallVisibility() {
    markToolCallLines(
        document.querySelectorAll('#chat .mes.toolCall'),
        chat,
        TOOL_NAME,
        extension_settings[MODULE].showToolCalls,
    );
}

// ST draws chat lines from several places, not all followed by an event, and
// a redrawn line loses our class. Removals are skipped: while lines are being
// deleted their ids may not match the chat yet.
function watchChatLines() {
    new MutationObserver(records => {
        if (records.some(record => record.addedNodes.length > 0)) applyToolCallVisibility();
    }).observe(document.getElementById('chat'), { childList: true });
}

function updateStatusBadge() {
    const el = document.getElementById('npc_names_status');
    if (!el) return;
    if (!extension_settings[MODULE].enabled) {
        el.textContent = 'Extension turned off.';
        el.classList.remove('ok', 'warn');
    } else if (ToolManager.isToolCallingSupported()) {
        el.textContent = 'Tool calling supported. Extension active.';
        el.classList.remove('warn');
        el.classList.add('ok');
    } else {
        el.textContent = 'Current backend does not support tool calling. Extension inactive.';
        el.classList.remove('ok');
        el.classList.add('warn');
    }
}

jQuery(async () => {
    loadSettings();
    // First, so old lines stay hidden while the data loads and if it cannot.
    watchChatLines();
    applyToolCallVisibility();
    if (!isInstalledIn(import.meta.url, EXT_DIR)) {
        const text = `Installed in the wrong folder. Rename its folder to ${EXT_DIR.split('/').pop()} and reload.`;
        console.error(LOG_TAG, text);
        toastr.error(text, 'NPC Name Suggester', { timeOut: 0, extendedTimeOut: 0 });
        return;
    }
    try {
        await loadDataset();
    } catch (e) {
        console.error(LOG_TAG, 'dataset load failed; tool will not register:', e);
        return;
    }
    // Advertisement is nice-to-have flavour; don't let its failure block
    // tool registration. The generate_interceptor reads the cached text
    // at call time, so a late-arriving load just means the first request
    // (if it fires before the load resolves) ships without the ad.
    loadAdvertisement().catch(e =>
        console.warn(LOG_TAG, 'advertisement load failed; tool registers without it:', e),
    );

    const html = await renderExtensionTemplateAsync(EXT_DIR, 'settings');
    $('#extensions_settings2').append(html);

    $('#npc_names_enabled').prop('checked', extension_settings[MODULE].enabled).on('change', function () {
        setEnabled(!!$(this).prop('checked'));
    });
    addMenuEntry();
    registerSlashCommand();
    bindSettingCheckbox('#npc_names_debug', 'debugLog');
    bindSettingCheckbox('#npc_names_show_tool_calls', 'showToolCalls', applyToolCallVisibility);
    bindNamesPerReply();
    // The tool's description says whether tags come back, so the tool is registered again.
    bindSettingCheckbox('#npc_names_send_tags', 'sendTags', () => {
        if (extension_settings[MODULE].enabled) registerTool();
    });
    $('#npc_names_excluded').val(extension_settings[MODULE].excludedNames).on('input', function () {
        extension_settings[MODULE].excludedNames = String($(this).val());
        saveSettingsDebounced();
    });

    // Source / model change events don't fire when the user toggles the
    // standalone `Enable function calling` checkbox or loads an OAI preset
    // that flips it, so also re-poll on the broader settings-change events.
    for (const evt of [
        event_types.MAIN_API_CHANGED,
        event_types.CHATCOMPLETION_SOURCE_CHANGED,
        event_types.CHATCOMPLETION_MODEL_CHANGED,
        event_types.OAI_PRESET_CHANGED_AFTER,
        event_types.SETTINGS_UPDATED,
    ]) {
        eventSource.on(evt, updateStatusBadge);
    }

    // Names per reply count per answer of the AI (tool-calls.js createAnswerCounter).
    eventSource.on(event_types.GENERATION_STARTED, (type, _options, dryRun) => answer.generationStarted(type, dryRun));
    eventSource.on(event_types.TOOL_CALLS_PERFORMED, () => answer.roundSaved());

    applyEnabled(extension_settings[MODULE].enabled);
});
