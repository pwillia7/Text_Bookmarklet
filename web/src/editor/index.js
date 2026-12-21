// The note editor's formatting shortcuts, lists, links, paste and undo.
// The app hands over its editor area with initEditor() and gets a call to
// onChange whenever a note's content changes.

import { BULLET, NBSP, MAX_INDENT, safeHref, urlAtEnd, makeCheckbox, renderNote, textToLines, htmlToLines } from './markup.js';
import { record, noteCaret, justConverted, undo, redo, resetHistory, caretOf, restoreCaret } from './history.js';

export { serializeNote, noteToText, notePreview } from './markup.js';

var IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
var MOD_NAME = IS_MAC ? '\u2318' : 'Ctrl';
var busy = 0;
var pendingEnter = null;
var onChange = function() {};

// ---- Loading ------------------------------------------------------------

export function ensureLine(editable) {
    var html = editable.innerHTML.trim();
    if (html === '' || html === '<br>') editable.innerHTML = '<div><br></div>';
}

export function loadNote(editable, html) {
    editable.replaceChildren(renderNote(html));
    ensureLine(editable);
    resetHistory(editable);
}

// ---- Helpers ------------------------------------------------------------

function editableOf(node) {
    var el = node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    return el && el.closest ? el.closest('.content-editable') : null;
}

function exec(command, value) {
    busy++;
    try {
        return document.execCommand(command, false, value);
    } finally {
        busy--;
    }
}

// Run a change the editor makes itself, as one undo step.
function change(editable, fn) {
    busy++;
    try {
        fn();
    } finally {
        busy--;
    }
    ensureLine(editable);
    record(editable, 'other');
    onChange(editable);
}

function placeCaret(node, offset) {
    var range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
}

function caretToLineStart(line) {
    var first = line.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) placeCaret(first, 0);
    else placeCaret(line, 0);
}

function getCaretLine(editable) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return null;
    var node = sel.anchorNode;
    if (!node || node === editable || !editable.contains(node)) return null;
    while (node.parentNode !== editable) node = node.parentNode;
    return node.nodeType === Node.ELEMENT_NODE ? node : null;
}

function lineKind(line) {
    var first = line.firstChild;
    if (!first) return null;
    if (first.nodeName === 'INPUT' && first.type === 'checkbox') return 'check';
    if (first.nodeType === Node.TEXT_NODE && /^\u2022[ \u00a0]/.test(first.data)) return 'bullet';
    return null;
}

function isBlank(line) {
    return !line.textContent.replace(/[\s\u00a0\u200b]/g, '') && !line.querySelector('input, img');
}

function lineIsEmptyItem(line, kind) {
    var text = kind === 'bullet' ? line.textContent.slice(2) : line.textContent;
    return !text.replace(/[\s\u00a0\u200b]/g, '') && !line.querySelector('img');
}

function headingLevel(line) {
    for (var level = 1; level <= 3; level++) {
        if (line.classList.contains('md-h' + level)) return level;
    }
    return 0;
}

function tidyClass(line) {
    if (line.getAttribute('class') === '') line.removeAttribute('class');
}

function setHeading(line, level) {
    line.classList.remove('md-h1', 'md-h2', 'md-h3');
    if (level) line.classList.add('md-h' + level);
    tidyClass(line);
}

function setQuote(line, on) {
    line.classList.toggle('md-quote', on);
    tidyClass(line);
}

function indentOf(line) {
    return parseInt(line.getAttribute('data-indent'), 10) || 0;
}

function setIndent(line, level) {
    level = Math.max(0, Math.min(MAX_INDENT, level));
    if (level) line.setAttribute('data-indent', String(level));
    else line.removeAttribute('data-indent');
}

// What sits between the start of a line and the caret.
function beforeCaret(line) {
    var sel = window.getSelection();
    var range = document.createRange();
    range.setStart(line, 0);
    range.setEnd(sel.anchorNode, sel.anchorOffset);
    var frag = range.cloneContents();
    return { text: frag.textContent, box: !!frag.querySelector('input') };
}

function selectedLines(editable) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return [];
    var range = sel.getRangeAt(0);
    if (range.collapsed) {
        var line = getCaretLine(editable);
        return line ? [line] : [];
    }
    var lines = Array.from(editable.children).filter(function(l) { return range.intersectsNode(l); });
    if (lines.length > 1) {
        var last = lines[lines.length - 1];
        var tail = document.createRange();
        tail.setStart(last, 0);
        tail.setEnd(range.endContainer, range.endOffset);
        if (!tail.toString() && !tail.cloneContents().querySelector('input')) lines.pop();
    }
    return lines;
}

// ---- Shortcuts typed at the start of a line -----------------------------

// Remove a now-empty text node along with any formatting that only
// wrapped it.
function removeEmpty(line, node) {
    var target = node;
    while (target.parentNode !== line && !target.parentNode.textContent &&
        !target.parentNode.querySelector('input, img, br')) {
        target = target.parentNode;
    }
    target.remove();
    if (!line.firstChild) line.appendChild(document.createElement('br'));
}

function stripMarker(line, node, rest) {
    node.data = rest;
    if (rest) {
        placeCaret(node, 0);
    } else {
        removeEmpty(line, node);
        caretToLineStart(line);
    }
}

function lineShortcut(editable) {
    var sel = window.getSelection();
    var node = sel.anchorNode;
    var line = getCaretLine(editable);
    if (!sel.isCollapsed || !line || !node || node.nodeType !== Node.TEXT_NODE) return false;
    var first = line.firstChild;
    var m;

    // "[x] " typed right after an existing checkbox sets its state.
    if (first && lineKind(line) === 'check' && node === first.nextSibling) {
        m = node.data.slice(0, sel.anchorOffset).match(/^[ \u00a0]*\[([ \u00a0xX]?)\][ \u00a0]$/);
        if (!m) return false;
        first.checked = /x/i.test(m[1]);
        first.toggleAttribute('checked', first.checked);
        node.data = NBSP + node.data.slice(m[0].length);
        placeCaret(node, 1);
        return true;
    }

    // The marker must be everything before the caret on this line. It
    // may sit inside formatting (Ctrl+B pressed first), in which case the
    // bullet or checkbox still goes at the very start of the line.
    var before = node.data.slice(0, sel.anchorOffset);
    var lead = beforeCaret(line);
    if (lead.box || lead.text !== before) return false;
    var rest = node.data.slice(sel.anchorOffset);
    var direct = node === first;

    function putMarker(markerNodes, caretOffset) {
        if (direct) {
            node.data = rest;
            for (var i = markerNodes.length - 1; i >= 0; i--) {
                var item = markerNodes[i];
                if (item.nodeType === Node.TEXT_NODE && node.parentNode) {
                    node.data = item.data + node.data;
                } else {
                    line.insertBefore(item, line.firstChild);
                }
            }
            placeCaret(node, caretOffset);
        } else {
            node.data = rest;
            markerNodes.slice().reverse().forEach(function(item) { line.insertBefore(item, line.firstChild); });
            if (rest) {
                placeCaret(node, 0);
            } else {
                // Nothing typed inside the formatting yet: drop the empty
                // wrapper and continue after the marker.
                var after = markerNodes[markerNodes.length - 1];
                removeEmpty(line, node);
                if (after.nodeType === Node.TEXT_NODE) placeCaret(after, after.data.length);
                else placeCaret(line, Array.prototype.indexOf.call(line.childNodes, after) + 1);
            }
        }
    }

    if ((m = before.match(/^\[([ \u00a0xX]?)\][ \u00a0]$/))) {
        putMarker([makeCheckbox(/x/i.test(m[1])), document.createTextNode(NBSP)], 1);
    } else if (/^[*-][ \u00a0]$/.test(before)) {
        putMarker([document.createTextNode(BULLET + NBSP)], 2);
    } else if ((m = before.match(/^(#{1,3})[ \u00a0]$/))) {
        stripMarker(line, node, rest);
        setHeading(line, m[1].length);
    } else if (/^>[ \u00a0]$/.test(before) && !line.classList.contains('md-quote')) {
        stripMarker(line, node, rest);
        setQuote(line, true);
    } else {
        return false;
    }
    return true;
}

// ---- Bold, italic and strikethrough -------------------------------------

function content(mark) {
    return '([^' + mark + '\\s\\u00a0](?:[^' + mark + ']*[^' + mark + '\\s\\u00a0])?)';
}

var INLINE_RULES = [
    { ch: '*', re: new RegExp('(^|[^*\\w])\\*\\*' + content('*') + '\\*\\*$'), tag: 'b', command: 'bold', within: 'b, strong' },
    { ch: '*', re: new RegExp('(^|[^*\\w])\\*' + content('*') + '\\*$'), tag: 'i', command: 'italic', within: 'i, em' },
    { ch: '~', re: new RegExp('(^|[^~\\w])~~' + content('~') + '~~$'), tag: 's', command: 'strikeThrough', within: 's, strike, del' }
];

function inlineShortcut(ch) {
    var sel = window.getSelection();
    var node = sel.anchorNode;
    if (!sel.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE) return false;
    var before = node.data.slice(0, sel.anchorOffset);
    for (var i = 0; i < INLINE_RULES.length; i++) {
        var rule = INLINE_RULES[i];
        var m = rule.ch === ch && before.match(rule.re);
        if (!m) continue;
        var range = document.createRange();
        range.setStart(node, m.index + m[1].length);
        range.setEnd(node, sel.anchorOffset);
        range.deleteContents();
        var el = document.createElement(rule.tag);
        el.textContent = m[2];
        range.insertNode(el);
        var after = document.createRange();
        after.setStartAfter(el);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
        // Keep what's typed next out of the new formatting. (Headings are
        // bold already; turning bold off there would add a normal-weight span.)
        var line = el.parentElement.closest('.content-editable > *');
        var inHeading = rule.tag === 'b' && line && headingLevel(line);
        if (!inHeading && !el.parentElement.closest(rule.within) && document.queryCommandState(rule.command)) exec(rule.command);
        return true;
    }
    return false;
}

// ---- Links --------------------------------------------------------------

function wrapLink(node, url) {
    var range = document.createRange();
    range.setStart(node, url.start);
    range.setEnd(node, url.end);
    var a = document.createElement('a');
    a.setAttribute('href', url.href);
    range.surroundContents(a);
    return a;
}

// A URL just before the space that was typed becomes a link.
function linkBeforeCaret() {
    var sel = window.getSelection();
    var node = sel.anchorNode;
    if (!sel.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || node.parentElement.closest('a')) return false;
    var end = sel.anchorOffset - 1;
    var url = urlAtEnd(node.data.slice(0, end));
    if (!url) return false;
    var a = wrapLink(node, url);
    placeCaret(a.nextSibling, end - url.end + 1);
    return true;
}

// A URL at the end of a line becomes a link when Enter is pressed after it.
function linkLineEnd(line) {
    var walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    var last = null;
    var n;
    while ((n = walker.nextNode())) {
        if (n.data.replace(/[\s\u00a0]/g, '')) last = n;
    }
    if (!last || last.parentElement.closest('a')) return;
    var url = urlAtEnd(last.data.replace(/[\s\u00a0]+$/, ''));
    if (url) wrapLink(last, url);
}

function openLink(e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var a = e.target.closest && e.target.closest('.content-editable a[href]');
    var href = a && safeHref(a.getAttribute('href'));
    if (!href) return;
    e.preventDefault();
    window.open(href, '_blank', 'noopener,noreferrer');
}

function linkHint(e) {
    var a = e.target.closest && e.target.closest('.content-editable a[href]');
    if (!a) return;
    if (e.type === 'mouseout') {
        a.removeAttribute('title');
    } else if (safeHref(a.getAttribute('href'))) {
        a.title = a.getAttribute('href') + '\n' + MOD_NAME + '+click to open';
    }
}

function setLinkKey(on) {
    document.body.classList.toggle('link-key', on);
}

// ---- Lists, Enter, Tab and Backspace ------------------------------------

function continueList(editable, kind) {
    var line = getCaretLine(editable);
    if (!line || lineKind(line)) return;
    if (line.childNodes.length === 1 && line.firstChild.nodeName === 'BR') line.removeChild(line.firstChild);
    var first = line.firstChild;
    if (kind === 'check') {
        var space;
        if (first && first.nodeType === Node.TEXT_NODE) {
            first.data = NBSP + first.data.replace(/^[ \u00a0]/, '');
            space = first;
        } else {
            space = document.createTextNode(NBSP);
            line.insertBefore(space, first);
        }
        line.insertBefore(makeCheckbox(false), space);
        placeCaret(space, 1);
    } else {
        var marker;
        if (first && first.nodeType === Node.TEXT_NODE) {
            first.data = BULLET + NBSP + first.data.replace(/^[ \u00a0]/, '');
            marker = first;
        } else {
            marker = document.createTextNode(BULLET + NBSP);
            line.insertBefore(marker, first);
        }
        placeCaret(marker, 2);
    }
}

function removeMarker(line, kind) {
    if (kind === 'bullet') {
        var text = line.firstChild;
        text.data = text.data.slice(2);
        if (!text.data) text.remove();
    } else {
        var box = line.firstChild;
        var next = box.nextSibling;
        box.remove();
        if (next && next.nodeType === Node.TEXT_NODE) {
            next.data = next.data.replace(/^[ \u00a0]/, '');
            if (!next.data) next.remove();
        }
    }
    if (!line.firstChild) line.appendChild(document.createElement('br'));
    caretToLineStart(line);
}

function onEnter(e, editable) {
    pendingEnter = null;
    if (e.shiftKey || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    var line = getCaretLine(editable);
    if (!line) return;
    var kind = lineKind(line);
    if (kind && lineIsEmptyItem(line, kind)) {
        // Enter on an empty item moves it out a level, then ends the list.
        e.preventDefault();
        change(editable, function() {
            if (indentOf(line) > 0) {
                setIndent(line, indentOf(line) - 1);
            } else {
                line.replaceChildren(document.createElement('br'));
                placeCaret(line, 0);
            }
        });
        return;
    }
    if (!kind && line.classList.contains('md-quote') && isBlank(line)) {
        e.preventDefault();
        change(editable, function() { setQuote(line, false); });
        return;
    }
    pendingEnter = { kind: kind };
}

// The browser has split the line; the new line copies the old one's
// classes, which is right for quotes and indents but not for a heading
// that was ended with Enter.
function afterEnter(editable) {
    var line = getCaretLine(editable);
    if (!line) return;
    var prev = line.previousElementSibling;
    if (prev) linkLineEnd(prev);
    [prev, line].forEach(function(l) {
        if (l && headingLevel(l) && isBlank(l)) setHeading(l, 0);
    });
    if (pendingEnter && pendingEnter.kind) continueList(editable, pendingEnter.kind);
}

function onTab(e, editable) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    var lines = selectedLines(editable);
    if (!lines.length) return;
    if (lines.length === 1 && !lineKind(lines[0]) && !e.shiftKey) {
        document.execCommand('insertText', false, NBSP + NBSP + NBSP + NBSP);
        return;
    }
    var delta = e.shiftKey ? -1 : 1;
    change(editable, function() {
        lines.forEach(function(l) { setIndent(l, indentOf(l) + delta); });
    });
}

// Backspace at the start of a formatted line removes the formatting one
// layer at a time (marker, heading, quote, indent) before joining lines.
function onBackspace(e, editable) {
    if (justConverted(editable)) {
        e.preventDefault();
        if (undo(editable)) onChange(editable);
        return;
    }
    var sel = window.getSelection();
    if (!sel.isCollapsed) return;
    var line = getCaretLine(editable);
    if (!line) return;
    var kind = lineKind(line);
    var lead = beforeCaret(line);
    var action = null;
    if (kind === 'bullet' && !lead.box && /^\u2022[ \u00a0]$/.test(lead.text)) {
        action = function() { removeMarker(line, kind); };
    } else if (kind === 'check' && lead.box && /^[ \u00a0]?$/.test(lead.text)) {
        action = function() { removeMarker(line, kind); };
    } else if (!lead.text && !lead.box) {
        if (headingLevel(line)) action = function() { setHeading(line, 0); };
        else if (line.classList.contains('md-quote')) action = function() { setQuote(line, false); };
        else if (indentOf(line)) action = function() { setIndent(line, indentOf(line) - 1); };
    }
    if (!action) return;
    e.preventDefault();
    change(editable, action);
}

function moveCheckboxLine(e, editable) {
    var line = getCaretLine(editable);
    if (!line || lineKind(line) !== 'check') return;
    var up = e.key === 'ArrowUp';
    var sibling = up ? line.previousElementSibling : line.nextElementSibling;
    if (!sibling || lineKind(sibling) !== 'check') return;
    e.preventDefault();
    var caret = caretOf(editable);
    change(editable, function() {
        if (up) sibling.before(line);
        else sibling.after(line);
        if (caret) {
            caret.line += up ? -1 : 1;
            restoreCaret(editable, caret);
        }
    });
}

function onKeyDown(e) {
    var editable = editableOf(e.target);
    if (!editable) return;
    var mod = e.ctrlKey || e.metaKey;
    var key = e.key;
    if (mod && !e.altKey && /^[zy]$/i.test(key)) {
        e.preventDefault();
        var again = key.toLowerCase() === 'y' || e.shiftKey;
        if (again ? redo(editable) : undo(editable)) onChange(editable);
    } else if (mod && e.shiftKey && !e.altKey && key.toLowerCase() === 'x') {
        e.preventDefault();
        document.execCommand('strikeThrough');
    } else if (e.ctrlKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
        moveCheckboxLine(e, editable);
    } else if (key === 'Enter') {
        onEnter(e, editable);
    } else if (key === 'Tab') {
        onTab(e, editable);
    } else if (key === 'Backspace' && !mod && !e.altKey && !e.shiftKey) {
        onBackspace(e, editable);
    }
}

// ---- Deleting across lines ----------------------------------------------
//
// When the browser joins two lines it copies the look of the removed text
// (heading size, quote color) onto the result as inline styles, which then
// stick to whatever is typed next. The editor joins lines itself instead.

function topLine(editable, node) {
    while (node && node.parentNode !== editable) node = node.parentNode;
    return node;
}

function isLoneBreak(line) {
    return line.childNodes.length === 1 && line.firstChild.nodeName === 'BR';
}

function copyLineAttributes(from, to) {
    Array.from(to.attributes).forEach(function(attr) { to.removeAttribute(attr.name); });
    Array.from(from.attributes).forEach(function(attr) { to.setAttribute(attr.name, attr.value); });
}

// Drop empty text and empty inline elements a deletion leaves behind.
function pruneEmpty(node) {
    Array.from(node.childNodes).forEach(function(child) {
        if (child.nodeType === Node.TEXT_NODE) {
            if (!child.data) child.remove();
        } else if (child.nodeType === Node.ELEMENT_NODE && !/^(BR|INPUT|IMG)$/.test(child.nodeName)) {
            pruneEmpty(child);
            if (!child.firstChild) child.remove();
        }
    });
}

// Move `next`'s content onto the end of `line` and drop `next`; the caret
// goes where they meet.
function joinLines(line, next) {
    pruneEmpty(line);
    pruneEmpty(next);
    if (isLoneBreak(line)) line.replaceChildren();
    if (isLoneBreak(next)) next.replaceChildren();
    var join = line.lastChild;
    while (next.firstChild) line.appendChild(next.firstChild);
    next.remove();
    if (!line.firstChild) {
        line.appendChild(document.createElement('br'));
        placeCaret(line, 0);
    } else if (!join) {
        caretToLineStart(line);
    } else if (join.nodeType === Node.TEXT_NODE) {
        placeCaret(join, join.data.length);
    } else {
        var range = document.createRange();
        range.setStartAfter(join);
        range.collapse(true);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
    }
}

function deleteSelection(editable) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    var range = sel.getRangeAt(0).cloneRange();
    if (range.startContainer === editable) {
        var startLine = editable.childNodes[range.startOffset] || editable.lastChild;
        if (startLine) range.setStart(startLine, 0);
    }
    if (range.endContainer === editable) {
        var endLine = editable.childNodes[Math.max(0, range.endOffset - 1)];
        if (endLine) range.setEnd(endLine, endLine.childNodes.length);
    }
    var first = topLine(editable, range.startContainer);
    var last = topLine(editable, range.endContainer);
    if (!first || !last || first.nodeType !== Node.ELEMENT_NODE || last.nodeType !== Node.ELEMENT_NODE) {
        // Text sitting outside any line: delete, then tidy up the lines.
        range.deleteContents();
        Array.from(editable.childNodes).forEach(function(node) {
            if (node.nodeType === Node.TEXT_NODE && !node.data) node.remove();
            else if (node.nodeType === Node.ELEMENT_NODE && !node.firstChild) node.appendChild(document.createElement('br'));
        });
        ensureLine(editable);
        if (range.startContainer.isConnected && editable.contains(range.startContainer)) placeCaret(range.startContainer, range.startOffset);
        else caretToLineStart(editable.firstChild);
        return;
    }
    var lead = document.createRange();
    lead.setStart(first, 0);
    lead.setEnd(range.startContainer, range.startOffset);
    var fromLineStart = !lead.toString() && !lead.cloneContents().querySelector('input, img');
    range.deleteContents();
    if (first === last) {
        if (isBlank(first) && !first.querySelector('br')) {
            first.replaceChildren(document.createElement('br'));
            placeCaret(first, 0);
        } else {
            placeCaret(range.startContainer, range.startOffset);
        }
        return;
    }
    // Deleting from the very start of a line keeps the formatting of the
    // line whose text survives.
    if (fromLineStart) copyLineAttributes(last, first);
    joinLines(first, last);
    if (isBlank(first)) copyLineAttributes(document.createElement('div'), first);
}

function caretAtLineEdge(line, forward) {
    var sel = window.getSelection();
    var range = document.createRange();
    if (forward) {
        range.setStart(sel.anchorNode, sel.anchorOffset);
        range.setEnd(line, line.childNodes.length);
    } else {
        range.setStart(line, 0);
        range.setEnd(sel.anchorNode, sel.anchorOffset);
    }
    return !range.toString() && !range.cloneContents().querySelector('input, img');
}

var BACKWARD = /^delete(Content|Word|SoftLine|HardLine)Backward$/;
var FORWARD = /^delete(Content|Word|SoftLine|HardLine)Forward$/;
var REPLACES_SELECTION = /^(insertText|insertParagraph|insertLineBreak|insertReplacementText|deleteByCut|delete)/;

function onBeforeInput(e) {
    var editable = editableOf(e.target);
    if (!editable || busy) return;
    var type = e.inputType;
    if (type === 'historyUndo' || type === 'historyRedo') {
        e.preventDefault();
        if ((type === 'historyUndo' ? undo : redo)(editable)) onChange(editable);
        return;
    }
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    if (!sel.isCollapsed) {
        var range = sel.getRangeAt(0);
        if (topLine(editable, range.startContainer) === topLine(editable, range.endContainer) &&
            range.startContainer !== editable && range.endContainer !== editable) return;
        if (!REPLACES_SELECTION.test(type)) return;
        e.preventDefault();
        change(editable, function() { deleteSelection(editable); });
        if (type === 'insertText' || type === 'insertReplacementText') {
            if (e.data) document.execCommand('insertText', false, e.data);
        } else if (type === 'insertParagraph') {
            document.execCommand('insertParagraph');
        } else if (type === 'insertLineBreak') {
            document.execCommand('insertLineBreak');
        }
        return;
    }
    var backward = BACKWARD.test(type);
    if (!backward && !FORWARD.test(type)) return;
    var line = getCaretLine(editable);
    if (!line || !caretAtLineEdge(line, !backward)) return;
    var other = backward ? line.previousElementSibling : line.nextElementSibling;
    e.preventDefault();
    if (!other) return;
    change(editable, function() {
        var upper = backward ? other : line;
        var lower = backward ? line : other;
        if (isBlank(upper) && !isBlank(lower)) {
            // Removing an empty line keeps the next line as it is.
            upper.remove();
            caretToLineStart(lower);
        } else {
            joinLines(upper, lower);
        }
    });
}

// ---- Typing -------------------------------------------------------------

function afterType(editable, data) {
    if (data === ' ') return lineShortcut(editable) || linkBeforeCaret();
    if (data === '*' || data === '~') return inlineShortcut(data);
    return false;
}

function onInput(e) {
    var editable = editableOf(e.target);
    if (!editable || busy) return;
    if (e.target !== editable && e.target.localName === 'input') {
        // A checkbox was ticked: keep the attribute in step so copies and
        // undo snapshots see it.
        e.target.toggleAttribute('checked', e.target.checked);
        record(editable, 'other');
        onChange(editable);
        return;
    }
    ensureLine(editable);
    var type = e.inputType || '';
    if (type === 'insertParagraph') {
        busy++;
        try {
            afterEnter(editable);
        } finally {
            busy--;
        }
        record(editable, 'other');
    } else if (type === 'insertText' || type === 'insertCompositionText') {
        record(editable, 'insert', e.data === ' ');
        var converted = false;
        busy++;
        try {
            converted = afterType(editable, e.data);
        } finally {
            busy--;
        }
        if (converted) record(editable, 'convert');
    } else {
        record(editable, /^delete(Content|Word|SoftLine|HardLine)/.test(type) ? 'delete' : 'other');
    }
    pendingEnter = null;
    onChange(editable);
}

// ---- Paste --------------------------------------------------------------

function emptyFragment(frag) {
    return !frag.textContent && !frag.querySelector('input, img');
}

// Put clean lines in at the caret: the first joins the current line, the
// rest follow it, and whatever was after the caret ends up after the last.
function insertLines(editable, lines) {
    var sel = window.getSelection();
    if (!sel.rangeCount || !lines.length) return;
    if (!sel.isCollapsed) deleteSelection(editable);
    ensureLine(editable);
    var line = getCaretLine(editable);
    if (!line) {
        line = editable.lastElementChild;
        placeCaret(line, line.childNodes.length);
    }
    var range = sel.getRangeAt(0);
    var tailRange = document.createRange();
    tailRange.setStart(range.startContainer, range.startOffset);
    tailRange.setEnd(line, line.childNodes.length);
    var tail = tailRange.extractContents();
    if (emptyFragment(tail)) tail = null;

    var first = lines[0];
    if (isBlank(line)) {
        line.replaceChildren();
        if (!line.hasAttribute('class') && !line.hasAttribute('data-indent')) {
            Array.from(first.attributes).forEach(function(attr) { line.setAttribute(attr.name, attr.value); });
        }
    }
    function adopt(target, source) {
        if (source.childNodes.length === 1 && source.firstChild.nodeName === 'BR') return;
        while (source.firstChild) target.appendChild(source.firstChild);
    }
    adopt(line, first);
    var last = line;
    for (var i = 1; i < lines.length; i++) {
        last.after(lines[i]);
        last = lines[i];
    }
    if (tail && last.childNodes.length === 1 && last.firstChild.nodeName === 'BR') last.replaceChildren();
    var caretAt = last.childNodes.length;
    if (tail) last.appendChild(tail);
    [line, last].forEach(function(l) {
        if (!l.firstChild) l.appendChild(document.createElement('br'));
    });
    placeCaret(last, Math.min(caretAt, last.childNodes.length));
}

function onPaste(e) {
    var editable = editableOf(e.target);
    if (!editable || !e.clipboardData) return;
    var text = e.clipboardData.getData('text/plain');
    var html = e.clipboardData.getData('text/html');
    if (!text && !html) return;
    e.preventDefault();
    var sel = window.getSelection();
    var pasted = text.trim();
    var href = pasted && !/\s/.test(pasted) && safeHref(pasted);
    change(editable, function() {
        if (href && !sel.isCollapsed) {
            // A link pasted over selected text links that text.
            exec('createLink', href);
            return;
        }
        insertLines(editable, html ? htmlToLines(html) : textToLines(text));
    });
}

// ---- Setup --------------------------------------------------------------

export function initEditor(root, options) {
    onChange = options.onChange;
    document.execCommand('defaultParagraphSeparator', false, 'div');
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('input', onInput);
    root.addEventListener('paste', onPaste);
    root.addEventListener('click', openLink);
    root.addEventListener('mouseover', linkHint);
    root.addEventListener('mouseout', linkHint);
    root.addEventListener('beforeinput', onBeforeInput);
    document.addEventListener('selectionchange', function() {
        var sel = window.getSelection();
        var editable = sel.rangeCount && editableOf(sel.anchorNode);
        if (editable) noteCaret(editable);
    });
    window.addEventListener('keydown', function(e) {
        if (e.key === 'Control' || e.key === 'Meta') setLinkKey(true);
    });
    window.addEventListener('keyup', function(e) {
        if (e.key === 'Control' || e.key === 'Meta') setLinkKey(false);
    });
    window.addEventListener('blur', function() { setLinkKey(false); });
}
