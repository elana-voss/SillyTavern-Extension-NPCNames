// Whether a word may be a short form of a name the tool returned, by its letters (m9-name-timing.mjs).
import { norm } from '../picker.js';

// Whether some, in order, of a name's letters make the word.
const lettersOf = (word, name) => {
    let at = -1;
    return [...word].every(c => (at = name.indexOf(c, at + 1)) >= 0);
};

/**
 * It begins as the name does and is not much longer (Kim of Kimberley, Georgie of Georgia), stands in it whole
 * (Waa of Asantewaa), or has its first letter and letters of it in order (Gema of Germania).
 */
export function isShortForm(word, toolParts) {
    const w = norm(word);
    const start = w.slice(0, 3);
    return start.length >= 2 && [...toolParts].map(norm).some(p => (p.startsWith(start) && w.length <= p.length + 1)
        || (w.length >= 3 && (p.includes(w) || (p[0] === w[0] && lettersOf(w, p)))));
}
