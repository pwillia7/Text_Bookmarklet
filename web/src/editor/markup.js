// Turning note HTML into what the editor shows, and back again.
//
// A note is a list of lines: each top-level <div> is one line. A line can
// carry `md-h1`..`md-h3` (heading) or `md-quote`, and `data-indent` (1-6).
// Bullets are a leading "• " in the text; checkboxes are <input> elements
// in the editor and "[ ]" / "[x]" text in storage, so backups stay readable
// by the bookmarklet.

export var BULLET = '\u2022';
export var NBSP = '\u00a0';
export var MAX_INDENT = 6;

var LINE_CLASSES = ['md-h1', 'md-h2', 'md-h3', 'md-quote'];

// Stored notes and restored backups are untrusted: only these tags survive.
// Unknown tags are unwrapped (their text is kept); DROP tags go with their
// contents.
var KEEP = new Set(['div', 'p', 'br', 'span', 'font', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins',
    'sub', 'sup', 'mark', 'small', 'big', 'code', 'pre', 'kbd', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'blockquote', 'ul', 'ol', 'li', 'hr', 'img', 'input', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
    'dl', 'dt', 'dd']);
var DROP = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed',
    'applet', 'link', 'meta', 'base', 'title', 'head', 'svg', 'math', 'canvas', 'video', 'audio', 'source',
    'track', 'select', 'textarea', 'button', 'option', 'portal', 'dialog']);
var BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'center', 'dd', 'details', 'div', 'dl', 'dt',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup',
    'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'thead', 'tfoot', 'tr',
    'caption', 'ul']);

export function safeHref(value) {
    if (!value) return null;
    var url;
    try {
        url = new URL(String(value).trim());
    } catch (e) {
        return null;
    }
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

function count(text, ch) {
    return text.split(ch).length - 1;
}

// Drop punctuation that ends a sentence rather than the URL, and closing
// brackets that have no opening partner inside it.
function trimUrl(url) {
    for (;;) {
        var last = url.slice(-1);
        if (/[.,;:!?'"*~]/.test(last)) {
            url = url.slice(0, -1);
        } else if (last === ')' && count(url, '(') < count(url, ')')) {
            url = url.slice(0, -1);
        } else if (last === ']' && count(url, '[') < count(url, ']')) {
            url = url.slice(0, -1);
        } else {
            return url;
        }
    }
}

// Every http(s) URL in a run of text: [{ start, end, href }].
export function findUrls(text) {
    var found = [];
    var re = /https?:\/\/[^\s\u00a0<>"]+/gi;
    var m;
    while ((m = re.exec(text))) {
        if (m.index > 0 && /\w/.test(text[m.index - 1])) continue;
        var url = trimUrl(m[0]);
        var href = safeHref(url);
        if (href && /^https?:\/\/[^/?#]+/i.test(url)) found.push({ start: m.index, end: m.index + url.length, href: href });
    }
    return found;
}

// The URL that ends a piece of text, if any (used when a space or Enter
// follows it).
export function urlAtEnd(text) {
    var urls = findUrls(text);
    var last = urls[urls.length - 1];
    return last && /^[.,;:!?'")\]*~]*$/.test(text.slice(last.end)) ? last : null;
}

function cleanStyle(value) {
    return /url\s*\(|expression|javascript:|@import|behavior/i.test(value) ? null : value;
}

function sanitizeElement(el) {
    var tag = el.localName;
    if (tag === 'input' && el.getAttribute('type') !== 'checkbox') return false;
    if (tag === 'img') {
        var src = el.getAttribute('src') || '';
        if (!safeHref(src) && !/^data:image\/(png|gif|jpe?g|webp);/i.test(src)) return false;
    }
    Array.from(el.attributes).forEach(function(attr) {
        var name = attr.name.toLowerCase();
        var value = attr.value;
        var keep = null;
        if (name === 'class' && tag === 'div') {
            keep = value.split(/\s+/).filter(function(c) { return LINE_CLASSES.indexOf(c) !== -1; }).join(' ') || null;
        } else if (name === 'data-indent' && tag === 'div') {
            var n = parseInt(value, 10);
            keep = n >= 1 && n <= MAX_INDENT ? String(n) : null;
        } else if (name === 'style') {
            keep = cleanStyle(value);
        } else if (name === 'href' && tag === 'a') {
            keep = safeHref(value) ? value : null;
        } else if ((name === 'src' || name === 'alt' || name === 'width' || name === 'height') && tag === 'img') {
            keep = value;
        } else if ((name === 'color' || name === 'face' || name === 'size') && tag === 'font') {
            keep = value;
        } else if ((name === 'type' || name === 'checked') && tag === 'input') {
            keep = value;
        } else if ((name === 'colspan' || name === 'rowspan') && (tag === 'td' || tag === 'th')) {
            keep = value;
        }
        if (keep === null) el.removeAttribute(attr.name);
        else if (keep !== value) el.setAttribute(attr.name, keep);
    });
    return true;
}

function sanitizeTree(root) {
    Array.from(root.childNodes).forEach(function(node) {
        if (node.nodeType === Node.TEXT_NODE) return;
        if (node.nodeType !== Node.ELEMENT_NODE) {
            node.remove();
            return;
        }
        var tag = node.localName;
        if (DROP.has(tag)) {
            node.remove();
            return;
        }
        sanitizeTree(node);
        if (!KEEP.has(tag)) {
            node.replaceWith.apply(node, Array.from(node.childNodes));
        } else if (!sanitizeElement(node)) {
            node.remove();
        }
    });
}

function isBlockNode(node) {
    return node.nodeType === Node.ELEMENT_NODE && BLOCK.has(node.localName);
}

// Text or inline elements sitting directly in the note (old content can
// have them) are gathered into line divs so every line is a div.
function wrapLooseLines(root) {
    var run = null;
    Array.from(root.childNodes).forEach(function(node) {
        if (isBlockNode(node)) {
            run = null;
            return;
        }
        if (!run) {
            if (node.nodeType === Node.TEXT_NODE && !node.data.trim()) {
                node.remove();
                return;
            }
            run = document.createElement('div');
            root.insertBefore(run, node);
        }
        run.appendChild(node);
    });
}

export function makeCheckbox(checked) {
    var box = document.createElement('input');
    box.type = 'checkbox';
    if (checked) {
        box.checked = true;
        box.setAttribute('checked', '');
    }
    return box;
}

// A stored "[ ]" or "[x]" at the start of a line becomes a checkbox again.
// Lists the old version indented with spaces get a real indent instead.
function upgradeLine(line, topLevel) {
    var first = line.firstChild;
    if (!first || first.nodeType !== Node.TEXT_NODE) return;
    var m = first.data.match(/^([ \u00a0\t]*)(\[([ xX])\]|\u2022(?=[ \u00a0]))/);
    if (!m) return;
    var lead = m[1].replace(/\t/g, '    ').length;
    if (lead && !topLevel) return;
    if (lead && !line.hasAttribute('data-indent')) {
        var levels = Math.max(1, Math.min(MAX_INDENT, Math.round(lead / 4)));
        line.setAttribute('data-indent', String(levels));
    }
    if (m[3] !== undefined) {
        first.data = first.data.slice(m[0].length);
        line.insertBefore(makeCheckbox(m[3] !== ' '), first);
        if (!first.data) first.remove();
    } else {
        first.data = first.data.slice(m[1].length);
    }
}

// Note HTML (from storage, a backup or the undo history) to a fragment
// ready to place in the editor.
export function renderNote(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    var root = tpl.content;
    sanitizeTree(root);
    wrapLooseLines(root);
    Array.from(root.children).forEach(function(line) {
        if (line.localName === 'div') upgradeLine(line, true);
        line.querySelectorAll('div').forEach(function(inner) { upgradeLine(inner, false); });
    });
    return document.importNode(root, true);
}

// The editor's lines to note HTML for storage.
export function serializeNote(editable) {
    var clone = editable.cloneNode(true);
    clone.querySelectorAll('input[type="checkbox"]').forEach(function(box) {
        box.replaceWith(box.checked ? '[x]' : '[ ]');
    });
    clone.querySelectorAll('[title]').forEach(function(el) { el.removeAttribute('title'); });
    clone.querySelectorAll('[class=""]').forEach(function(el) { el.removeAttribute('class'); });
    return clone.innerHTML;
}

function parseInert(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    sanitizeTree(tpl.content);
    return tpl.content;
}

export function notePreview(html) {
    if (!html) return '';
    var root = parseInert(html);
    root.querySelectorAll('div, p, li, br').forEach(function(el) {
        el.before(' ');
    });
    return (root.textContent || '').replace(/\[[ x]\]/g, '').replace(/\s+/g, ' ').trim();
}

// ---- Plain text export --------------------------------------------------

function wrapMarker(inner, mark) {
    var m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[2] ? m[1] + mark + m[2] + mark + m[3] : inner;
}

function inlineText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    var tag = node.localName;
    if (tag === 'br') return '\n';
    if (tag === 'input') return node.checked ? '[x]' : '[ ]';
    var inner = Array.from(node.childNodes).map(inlineText).join('');
    if (tag === 'b' || tag === 'strong') return wrapMarker(inner, '**');
    if (tag === 'i' || tag === 'em') return wrapMarker(inner, '*');
    if (tag === 's' || tag === 'strike' || tag === 'del') return wrapMarker(inner, '~~');
    if (tag === 'a') {
        var href = node.getAttribute('href');
        var label = inner.trim();
        if (!href || !label) return inner;
        return label === href || safeHref(label) === safeHref(href) ? label : '[' + label + '](' + href + ')';
    }
    return inner;
}

function linePrefix(ctx) {
    return '  '.repeat(ctx.indent) + (ctx.quote ? '> ' : '') + (ctx.heading ? '#'.repeat(ctx.heading) + ' ' : '');
}

function collectText(container, ctx, out) {
    var buf = null;
    function flush() {
        if (buf === null) return;
        var text = buf.replace(/\u00a0/g, ' ').replace(/^\u2022 /, '- ');
        out.push(linePrefix(ctx) + text.replace(/\n(?!$)/g, '\n' + linePrefix(ctx)).replace(/\n$/, ''));
        buf = null;
    }
    Array.from(container.childNodes).forEach(function(node) {
        if (!isBlockNode(node)) {
            buf = (buf || '') + inlineText(node);
            return;
        }
        flush();
        var tag = node.localName;
        var c = Object.assign({}, ctx);
        var h = /^h([1-6])$/.exec(tag);
        if (h) c.heading = Math.min(3, +h[1]);
        if (tag === 'blockquote') c.quote = true;
        if (tag === 'div') {
            if (node.classList.contains('md-quote')) c.quote = true;
            for (var level = 1; level <= 3; level++) {
                if (node.classList.contains('md-h' + level)) c.heading = level;
            }
            c.indent += parseInt(node.getAttribute('data-indent'), 10) || 0;
        }
        collectText(node, c, out);
    });
    flush();
}

// A note as plain text, with markdown marks for its formatting.
export function noteToText(html) {
    var out = [];
    collectText(renderNote(html), { indent: 0, quote: false, heading: 0 }, out);
    return out.join('\n');
}

// ---- Paste --------------------------------------------------------------

// Spaces the editor would otherwise collapse.
function keepSpaces(text) {
    return text.replace(/ {2}/g, ' ' + NBSP).replace(/^ /, NBSP);
}

// Text to nodes, with http(s) URLs as links.
function linkedText(text, inLink) {
    var frag = document.createDocumentFragment();
    var at = 0;
    (inLink ? [] : findUrls(text)).forEach(function(url) {
        if (url.start > at) frag.appendChild(document.createTextNode(text.slice(at, url.start)));
        var a = document.createElement('a');
        a.setAttribute('href', url.href);
        a.textContent = text.slice(url.start, url.end);
        frag.appendChild(a);
        at = url.end;
    });
    if (at < text.length) frag.appendChild(document.createTextNode(text.slice(at)));
    return frag;
}

function finishLine(line) {
    var last = line.lastChild;
    if (last && last.nodeType === Node.TEXT_NODE) last.data = last.data.replace(/[ ]+$/, '');
    if (!line.firstChild || (!line.textContent && !line.querySelector('input, img'))) line.replaceChildren(document.createElement('br'));
    mergeSiblings(line);
    return line;
}

function mergeSiblings(el) {
    var node = el.firstChild;
    while (node) {
        var next = node.nextSibling;
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (next && next.nodeType === Node.ELEMENT_NODE && next.localName === node.localName &&
                node.getAttribute('href') === next.getAttribute('href')) {
                while (next.firstChild) node.appendChild(next.firstChild);
                next.remove();
                continue;
            }
            mergeSiblings(node);
        }
        node = next;
    }
}

function checkboxPrefix(line, text) {
    var m = text.match(/^\[([ xX]?)\](?=[ \u00a0]|$)/);
    if (!m) return text;
    line.appendChild(makeCheckbox(/x/i.test(m[1])));
    var rest = text.slice(m[0].length);
    return rest ? NBSP + rest.replace(/^[ \u00a0]/, '') : NBSP;
}

export function textToLines(text) {
    return text.replace(/\r\n?/g, '\n').split('\n').map(function(raw) {
        var line = document.createElement('div');
        var rest = checkboxPrefix(line, raw.replace(/\t/g, '    '));
        if (rest) line.appendChild(linkedText(keepSpaces(rest)));
        return finishLine(line);
    });
}

function wrapFormat(node, fmt, inHeading) {
    var out = node;
    if (fmt.u && !fmt.href) out = wrapIn('u', out);
    if (fmt.s) out = wrapIn('s', out);
    if (fmt.i) out = wrapIn('i', out);
    if (fmt.b && !inHeading) out = wrapIn('b', out);
    if (fmt.href) {
        var a = document.createElement('a');
        a.setAttribute('href', fmt.href);
        a.appendChild(out);
        out = a;
    }
    return out;
}

function wrapIn(tag, child) {
    var el = document.createElement(tag);
    el.appendChild(child);
    return el;
}

function formatFor(node, fmt) {
    var f = Object.assign({}, fmt);
    var tag = node.localName;
    var style = node.style || {};
    if (tag === 'b' || tag === 'strong') f.b = true;
    if (tag === 'i' || tag === 'em') f.i = true;
    if (tag === 's' || tag === 'strike' || tag === 'del') f.s = true;
    if (tag === 'u' || tag === 'ins') f.u = true;
    var weight = style.fontWeight;
    if (/^(bold|bolder|[6-9]00)$/.test(weight)) f.b = true;
    else if (/^(normal|lighter|[1-5]00)$/.test(weight)) f.b = false;
    if (style.fontStyle) f.i = /italic|oblique/.test(style.fontStyle);
    var deco = style.textDecorationLine || style.textDecoration || '';
    if (/line-through/.test(deco)) f.s = true;
    if (/underline/.test(deco)) f.u = true;
    if (tag === 'a') {
        var href = safeHref(node.getAttribute('href'));
        if (href) f.href = href;
    }
    return f;
}

function firstContent(node) {
    var walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walker.nextNode())) {
        if (n.nodeType === Node.TEXT_NODE ? n.data.trim() : n.localName === 'input' || n.localName === 'img') return n;
    }
    return null;
}

// Clipboard HTML to clean editor lines: bold, italic, strikethrough,
// underline, http(s) links, headings, quotes, lists and checkboxes are
// kept; fonts, colors, sizes and everything else are dropped.
export function htmlToLines(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var lines = [];
    var cur = null;

    function lineFor(ctx) {
        if (!cur) {
            var el = document.createElement('div');
            if (ctx.heading) el.classList.add('md-h' + ctx.heading);
            if (ctx.quote) el.classList.add('md-quote');
            var indent = Math.min(MAX_INDENT, ctx.indent);
            if (indent > 0) el.setAttribute('data-indent', String(indent));
            cur = { el: el, hasText: false };
            lines.push(cur);
        }
        return cur;
    }

    function emitText(text, ctx, fmt) {
        var line = lineFor(ctx);
        if (!line.hasText && !line.el.firstChild) text = checkboxPrefix(line.el, text);
        if (!text) return;
        line.hasText = true;
        line.el.appendChild(wrapFormat(linkedText(keepSpaces(text), !!fmt.href), fmt, ctx.heading));
    }

    function walk(node, ctx, fmt) {
        if (node.nodeType === Node.TEXT_NODE) {
            if (ctx.pre) {
                node.data.split('\n').forEach(function(part, i) {
                    if (i > 0) {
                        lineFor(ctx);
                        cur = null;
                    }
                    if (part) emitText(part.replace(/\t/g, '    '), ctx, fmt);
                });
                return;
            }
            var text = node.data.replace(/[\t\n\r ]+/g, ' ');
            if (!cur || !cur.hasText) text = text.replace(/^ +/, '');
            if (text) emitText(text, ctx, fmt);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        var tag = node.localName;
        if (tag === 'br') {
            lineFor(ctx);
            cur = null;
            return;
        }
        if (tag === 'input') {
            if (node.type === 'checkbox' && (!cur || !cur.hasText)) {
                var line = lineFor(ctx);
                line.el.appendChild(makeCheckbox(node.checked || node.hasAttribute('checked')));
                line.el.appendChild(document.createTextNode(NBSP));
                line.hasText = false;
            }
            return;
        }
        if (DROP.has(tag) || tag === 'img' || tag === 'picture' || tag === 'hr') {
            if (tag === 'hr') cur = null;
            return;
        }
        var f = formatFor(node, fmt);
        var whiteSpace = (node.style && node.style.whiteSpace) || '';
        var block = isBlockNode(node);
        var c = ctx;
        if (block || /pre/.test(whiteSpace)) {
            c = Object.assign({}, ctx);
            if (/pre/.test(whiteSpace) || tag === 'pre') c.pre = true;
        }
        if (block) {
            var h = /^h([1-6])$/.exec(tag);
            if (h) c.heading = Math.min(3, +h[1]);
            if (tag === 'blockquote') c.quote = true;
            if (tag === 'div' && node.classList) {
                if (node.classList.contains('md-quote')) c.quote = true;
                for (var level = 1; level <= 3; level++) {
                    if (node.classList.contains('md-h' + level)) c.heading = level;
                }
                c.indent += parseInt(node.getAttribute('data-indent'), 10) || 0;
            }
            if (tag === 'ul' || tag === 'ol') {
                c.indent = ctx.listDepth ? ctx.indent + 1 : ctx.indent;
                c.listDepth = (ctx.listDepth || 0) + 1;
                c.ordered = tag === 'ol' ? { n: 0 } : null;
            }
            cur = null;
            if (tag === 'li') {
                var first = firstContent(node);
                var marked = lineFor(c);
                if (!(first && first.nodeType === Node.ELEMENT_NODE && first.localName === 'input')) {
                    var marker = ctx.ordered ? (++ctx.ordered.n) + '.' + NBSP : BULLET + NBSP;
                    marked.el.appendChild(document.createTextNode(marker));
                }
            }
        }
        Array.from(node.childNodes).forEach(function(child) { walk(child, c, f); });
        if (block) cur = null;
    }

    walk(doc.body, { indent: 0, quote: false, heading: 0, pre: false, listDepth: 0, ordered: null }, {});
    return lines.map(function(line) { return finishLine(line.el); });
}
