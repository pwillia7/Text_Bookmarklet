// Undo and redo for a note editor.
//
// The browser's own undo can't follow the formatting this editor does to
// the page (bullets, checkboxes, headings, pasted lines), so each editor
// keeps snapshots of its note instead. Typing within a word groups into
// one step; formatting, Enter, paste and every other change are steps of
// their own.

import { renderNote, serializeNote } from './markup.js';

var LIMIT = 200;
var GROUP_MS = 1500;
var states = new WeakMap();

function lineOf(editable, node) {
    while (node && node.parentNode !== editable) node = node.parentNode;
    return node;
}

function isAtom(node) {
    return node.nodeType === Node.ELEMENT_NODE && (node.localName === 'input' || node.localName === 'img' || node.localName === 'br');
}

// The caret as (line index, position counted in characters, with a
// checkbox, image or line break counting as one), which survives the
// note being rebuilt from its HTML.
export function caretOf(editable) {
    var sel = window.getSelection();
    if (!sel.rangeCount || !editable.contains(sel.anchorNode)) return null;
    var node = sel.anchorNode;
    if (node === editable) return { line: sel.anchorOffset, at: -1 };
    var line = lineOf(editable, node);
    var range = document.createRange();
    range.setStart(line, 0);
    range.setEnd(node, sel.anchorOffset);
    var frag = range.cloneContents();
    var at = frag.textContent.length + frag.querySelectorAll('input, img, br').length;
    if (isAtom(line) && sel.anchorOffset > 0) at = 1;
    return { line: Array.prototype.indexOf.call(editable.childNodes, line), at: at };
}

function sameCaret(a, b) {
    return !!a && !!b && a.line === b.line && a.at === b.at;
}

export function restoreCaret(editable, caret) {
    var sel = window.getSelection();
    var range = document.createRange();
    var line = caret && editable.childNodes[caret.line];
    if (!line || caret.at < 0) {
        var index = caret ? Math.min(caret.line, editable.childNodes.length) : editable.childNodes.length;
        range.setStart(editable, index);
    } else {
        var left = caret.at;
        var placed = false;
        var walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        var node = line.nodeType === Node.ELEMENT_NODE ? walker.nextNode() : line;
        while (node && !placed) {
            if (node.nodeType === Node.TEXT_NODE) {
                if (left <= node.data.length) {
                    range.setStart(node, left);
                    placed = true;
                }
                left -= node.data.length;
            } else if (isAtom(node)) {
                if (left === 0) {
                    range.setStartBefore(node);
                    placed = true;
                }
                left -= 1;
            }
            node = walker.nextNode();
        }
        if (!placed) range.setStart(line, line.childNodes.length);
    }
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
}

function snapshot(editable) {
    return { html: serializeNote(editable), caret: caretOf(editable) };
}

function stateOf(editable) {
    var state = states.get(editable);
    if (!state) {
        state = { undo: [], redo: [], present: snapshot(editable), kind: null, time: 0, caretAfter: null, broken: false };
        states.set(editable, state);
    }
    return state;
}

// Start a fresh history, e.g. when a note is (re)loaded into an editor.
export function resetHistory(editable) {
    states.delete(editable);
    stateOf(editable);
}

// Call after every change. `kind` groups changes: consecutive 'insert' or
// 'delete' changes made quickly, with the caret not moved in between,
// form one step. 'other' and 'convert' are always steps of their own.
// `breakAfter` ends the group after this change (used after a space, so
// undo goes back a word at a time).
export function record(editable, kind, breakAfter) {
    var state = stateOf(editable);
    var next = snapshot(editable);
    if (next.html === state.present.html) {
        state.present.caret = next.caret;
        state.caretAfter = next.caret;
        return;
    }
    var now = Date.now();
    var grouped = (kind === 'insert' || kind === 'delete') && kind === state.kind && !state.broken &&
        now - state.time < GROUP_MS;
    if (!grouped) {
        state.undo.push(state.present);
        if (state.undo.length > LIMIT) state.undo.shift();
    }
    state.redo.length = 0;
    state.present = next;
    state.kind = breakAfter ? null : kind;
    state.time = now;
    state.caretAfter = next.caret;
    state.broken = false;
}

// Keep the remembered caret current, and end the typing group when the
// caret moves somewhere else.
export function noteCaret(editable) {
    var state = states.get(editable);
    if (!state) return;
    var caret = caretOf(editable);
    if (!caret) return;
    state.present.caret = caret;
    if (!sameCaret(caret, state.caretAfter)) state.broken = true;
}

// True right after a formatting shortcut fired, while the caret is still
// where it left it: Backspace then puts back what was typed.
export function justConverted(editable) {
    var state = states.get(editable);
    return !!state && state.kind === 'convert' && !state.broken && sameCaret(caretOf(editable), state.caretAfter);
}

function apply(editable, target) {
    editable.replaceChildren(renderNote(target.html));
    if (!editable.firstChild) editable.innerHTML = '<div><br></div>';
    restoreCaret(editable, target.caret);
}

export function undo(editable) {
    var state = stateOf(editable);
    var target = state.undo.pop();
    if (!target) return false;
    state.redo.push(snapshot(editable));
    apply(editable, target);
    state.present = target;
    state.kind = null;
    state.caretAfter = caretOf(editable);
    return true;
}

export function redo(editable) {
    var state = stateOf(editable);
    var target = state.redo.pop();
    if (!target) return false;
    state.undo.push(snapshot(editable));
    apply(editable, target);
    state.present = target;
    state.kind = null;
    state.caretAfter = caretOf(editable);
    return true;
}
