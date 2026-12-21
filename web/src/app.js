import { readSnapshot, writeSnapshot, onRemoteSave, requestPersistence } from './storage.js';
import { initBackdrop, getBackdrop, setBackdrop, refreshBackdropColors, backdropUsesGpu, STYLES as BACKDROP_STYLES, PALETTES as BACKDROP_PALETTES, DEFAULTS as BACKDROP_DEFAULTS } from './backdrop/index.js';

function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var key in attrs) {
        el.setAttribute(key, attrs[key]);
    }
    return el;
}

function createIcon(children) {
    var svg = svgEl('svg', {
        viewBox: '0 0 24 24',
        width: '18',
        height: '18',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true'
    });
    svg.classList.add('icon');
    children.forEach(function(child) {
        svg.appendChild(svgEl(child.tag, child.attrs));
    });
    return svg;
}

var ICONS = {
    plus: [
        { tag: 'line', attrs: { x1: 12, y1: 5, x2: 12, y2: 19 } },
        { tag: 'line', attrs: { x1: 5, y1: 12, x2: 19, y2: 12 } }
    ],
    trash: [
        { tag: 'path', attrs: { d: 'M4 7h16' } },
        { tag: 'path', attrs: { d: 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12' } },
        { tag: 'path', attrs: { d: 'M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7' } }
    ],
    panel: [
        { tag: 'rect', attrs: { x: 3, y: 4, width: 18, height: 16, rx: 2.5 } },
        { tag: 'path', attrs: { d: 'M9 4v16' } }
    ],
    help: [
        { tag: 'circle', attrs: { cx: 12, cy: 12, r: 9 } },
        { tag: 'path', attrs: { d: 'M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.1-2.4 3.4' } },
        { tag: 'path', attrs: { d: 'M12 17h.01' } }
    ],
    close: [
        { tag: 'path', attrs: { d: 'M17 7L7 17' } },
        { tag: 'path', attrs: { d: 'M7 7l10 10' } }
    ],
    exportTxt: [
        { tag: 'path', attrs: { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' } },
        { tag: 'path', attrs: { d: 'M14 3v5h5' } },
        { tag: 'path', attrs: { d: 'M12 11v6' } },
        { tag: 'path', attrs: { d: 'M9.5 14.5L12 17l2.5-2.5' } }
    ],
    palette: [
        { tag: 'path', attrs: { d: 'M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z' } },
        { tag: 'circle', attrs: { cx: 7.5, cy: 11.5, r: 1 } },
        { tag: 'circle', attrs: { cx: 10.5, cy: 7.5, r: 1 } },
        { tag: 'circle', attrs: { cx: 15.5, cy: 8.5, r: 1 } }
    ],
    check: [{ tag: 'path', attrs: { d: 'M5 12.5l4.5 4.5L19 7.5' } }],
    download: [
        { tag: 'path', attrs: { d: 'M12 4v11' } },
        { tag: 'path', attrs: { d: 'M7.5 10.5L12 15l4.5-4.5' } },
        { tag: 'path', attrs: { d: 'M5 20h14' } }
    ],
    upload: [
        { tag: 'path', attrs: { d: 'M12 20V9' } },
        { tag: 'path', attrs: { d: 'M7.5 13.5L12 9l4.5 4.5' } },
        { tag: 'path', attrs: { d: 'M5 4h14' } }
    ],
    calendar: [
        { tag: 'rect', attrs: { x: 3.5, y: 5, width: 17, height: 15.5, rx: 2.5 } },
        { tag: 'path', attrs: { d: 'M3.5 10h17' } },
        { tag: 'path', attrs: { d: 'M8 3v4' } },
        { tag: 'path', attrs: { d: 'M16 3v4' } }
    ],
    calendarExport: [
        { tag: 'path', attrs: { d: 'M20.5 12V7.5A2.5 2.5 0 0 0 18 5H6a2.5 2.5 0 0 0-2.5 2.5V18A2.5 2.5 0 0 0 6 20.5h6' } },
        { tag: 'path', attrs: { d: 'M3.5 10h17' } },
        { tag: 'path', attrs: { d: 'M8 3v4' } },
        { tag: 'path', attrs: { d: 'M16 3v4' } },
        { tag: 'path', attrs: { d: 'M18 14.5v6' } },
        { tag: 'path', attrs: { d: 'M15.5 18l2.5 2.5 2.5-2.5' } }
    ],
    copy: [
        { tag: 'rect', attrs: { x: 8.5, y: 8.5, width: 12, height: 12, rx: 2 } },
        { tag: 'path', attrs: { d: 'M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3' } }
    ],
    arrowRight: [
        { tag: 'path', attrs: { d: 'M5 12h14' } },
        { tag: 'path', attrs: { d: 'M13 6l6 6-6 6' } }
    ]
};

var DEFAULT_COLOR = '#ffffff';
var LABEL_COLORS = [
    ['Red', '#dc2626'], ['Orange', '#ea580c'], ['Amber', '#d97706'], ['Green', '#16a34a'],
    ['Blue', '#2563eb'], ['Violet', '#7c3aed']
];
var PAGE_COLORS = [
    ['Cream', '#fbf3df'], ['Rose', '#fbe4e2'], ['Butter', '#fdf2c4'], ['Mint', '#dff3e4'],
    ['Sky', '#ddeefb'], ['Lavender', '#ece6fa']
];
var THEMES = [
    { id: 'blank', name: 'Blank Page', chips: ['#f2f0ef', '#c9c8c7', '#949392', '#66615e'] },
    { id: 'spring', name: 'Spring', chips: ['#ccdcdb', '#a1d8b5', '#4cb572', '#135e4b'] },
    { id: 'cascade', name: 'Cascade', chips: ['#e8edf2', '#8ca4bb', '#6a89a7', '#516e89'] },
    { id: 'driftwood', name: 'Driftwood', chips: ['#cccdc7', '#e4a499', '#bc7b6f', '#5a322a'] },
    { id: 'rose', name: 'Rose', chips: ['#dfd9d8', '#fc8f8f', '#b44446', '#64242f'] },
    { id: 'walnut', name: 'Walnut', chips: ['#4a413c', '#bb6c43', '#c8906d', '#ccb499'] },
    { id: 'forest', name: 'Forest', chips: ['#1b1b1b', '#1c4c2d', '#429155', '#b69ad2'] }
];
var DEFAULT_THEME = 'blank';
var currentTheme = DEFAULT_THEME;

function applyTheme(id) {
    var known = THEMES.some(function(t) { return t.id === id; });
    currentTheme = known ? id : DEFAULT_THEME;
    if (currentTheme === DEFAULT_THEME) {
        document.documentElement.removeAttribute('data-theme');
    } else {
        document.documentElement.setAttribute('data-theme', currentTheme);
    }
}

var MOBILE_QUERY = window.matchMedia('(max-width: 720px)');

function createIconButton(iconPaths, label) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.appendChild(createIcon(iconPaths));
    return button;
}

function createTextButton(iconPaths, label, hint) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-btn';
    if (hint) button.title = hint;
    button.appendChild(createIcon(iconPaths));
    button.appendChild(document.createTextNode(label));
    return button;
}

function savePaneContent() {
    var allPanes = entryContent.querySelectorAll('.entry-pane');
    allPanes.forEach(pane => {
        var entryId = pane.dataset.entryId;
        var contentDiv = pane.querySelector('div[contenteditable="true"]');
        if (contentDiv && entryId !== undefined) {
            var entryIndex = entries.findIndex(entry => entry.id.toString() === entryId);
            if (entryIndex !== -1) {
                var clone = contentDiv.cloneNode(true);
                clone.querySelectorAll('input[type="checkbox"]').forEach(checkbox => {
                    var textNode = document.createTextNode(checkbox.checked ? '[x]' : '[ ]');
                    checkbox.parentNode.replaceChild(textNode, checkbox);
                });
                entries[entryIndex].content = clone.innerHTML;
                updateEntryPreview(entries[entryIndex]);
            }
        }
    });
    saveEntries();
}

function saveEntries() {
    entryContentStorage.value = JSON.stringify(entries);
    persistEntries();
}

// Notes live in IndexedDB on this origin, so they survive refreshes, closed
// tabs and restarts. Saves are debounced and flushed when the page is hidden.
var SAVE_DELAY = 250;
var saveTimer = null;
var savePending = false;
var lastSavedAt = 0;
var restoredOpenId = null;

function snapshotNow() {
    var open = entries[current];
    return {
        savedAt: Date.now(),
        entries: entries,
        theme: currentTheme,
        backdrop: getBackdrop(),
        openId: open ? open.id : null
    };
}

function persistEntries() {
    savePending = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, SAVE_DELAY);
}

var saveErrorShown = false;

function flushSave() {
    clearTimeout(saveTimer);
    if (!savePending) return Promise.resolve();
    savePending = false;
    var snapshot = snapshotNow();
    lastSavedAt = snapshot.savedAt;
    return writeSnapshot(snapshot).then(function() {
        saveErrorShown = false;
    }).catch(function(e) {
        console.error('Error saving notes:', e);
        if (!saveErrorShown) {
            saveErrorShown = true;
            showToast({ text: 'Couldn\u2019t save your notes', detail: 'Use Back up to keep a copy while this is sorted out.', timeout: 15000 });
        }
    });
}

function applySnapshot(snapshot) {
    if (snapshot.theme) applyTheme(snapshot.theme);
    setBackdrop(Object.assign({}, BACKDROP_DEFAULTS, snapshot.backdrop || {}));
    restoredOpenId = snapshot.openId;
    lastSavedAt = snapshot.savedAt || 0;
    entryContentStorage.value = JSON.stringify(snapshot.entries);
    loadEntries();
}

// Another tab saved. Pick up its changes when this tab isn't the one being
// typed in, so two open tabs don't overwrite each other.
var remoteChanged = false;

function reloadIfStale() {
    if (!remoteChanged || savePending) return;
    remoteChanged = false;
    readSnapshot().then(function(snapshot) {
        if (snapshot && snapshot.savedAt > lastSavedAt) {
            var open = entries[current];
            applySnapshot(Object.assign({}, snapshot, { openId: open ? open.id : snapshot.openId }));
        }
    }).catch(function(e) {
        console.error('Error reloading notes:', e);
    });
}

onRemoteSave(function() {
    remoteChanged = true;
    if (document.hidden || !document.hasFocus()) reloadIfStale();
});

function loadEntries() {
    var storedEntries = entryContentStorage.value;
    if (!storedEntries) {
        entries = [];
        var defaultEntry = addNewEntry("Notes");
        current = 0;
        updateEntryList();
        clearAndLoadEntry(defaultEntry);
        return;
    }
    try {
        entries = JSON.parse(storedEntries);
        nextEntryId = entries.reduce(function(max, entry) { return Math.max(max, entry.id); }, -1) + 1;
        entries.forEach(function(entry) {
            if (isSchedule(entry)) normalizeSchedule(entry);
        });
        var reopen = restoredOpenId === null ? -1 : entries.findIndex(function(entry) { return entry.id === restoredOpenId; });
        restoredOpenId = null;
        current = entries.length > 0 ? Math.max(reopen, 0) : -1;
        updateEntryList();
        updateEntryContent();
    } catch (e) {
        console.error('Error parsing entries:', e);
    }
}

function ensureDivWrapper(contentEditableDiv) {
    if (!contentEditableDiv) return;
    var htmlContent = contentEditableDiv.innerHTML.trim();
    if (htmlContent === "" || htmlContent === "<br>") {
        contentEditableDiv.innerHTML = "<div><br></div>";
    }
}

function addNewEntry(title) {
    var newEntry = {
        id: nextEntryId++,
        title: title,
        content: "",
        titleBarColor: DEFAULT_COLOR,
        contentBackgroundColor: DEFAULT_COLOR
    };
    entries.push(newEntry);
    saveEntries();
    return newEntry;
}

function reorderEntries(sourceIndex, targetIndex) {
    if (isNaN(sourceIndex) || sourceIndex === targetIndex) return;
    var currentEntry = entries[current];
    const movedItem = entries.splice(sourceIndex, 1)[0];
    entries.splice(targetIndex, 0, movedItem);
    current = entries.indexOf(currentEntry);
    updateEntryList();
    saveEntries();
}

function getContentPreview(html) {
    if (!html) return '';
    var tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    tempDiv.querySelectorAll('div, p, li, br').forEach(function(el) {
        el.before(' ');
    });
    var text = (tempDiv.textContent || '').replace(/\[[ x]\]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    return text.length > 80 ? text.slice(0, 80) + '\u2026' : text;
}

function updateEntryPreview(entry) {
    var idx = entries.indexOf(entry);
    if (idx === -1) return;
    var row = entryList.querySelector('.entry-item[data-index="' + idx + '"]');
    if (!row) return;
    var previewEl = row.querySelector('.entry-item-preview');
    if (previewEl) previewEl.textContent = entryPreview(entry);
}

function isDefaultColor(color) {
    return !color || color.toLowerCase() === DEFAULT_COLOR;
}

function applyColorDotStyle(dotEl, color) {
    if (isDefaultColor(color)) {
        dotEl.style.removeProperty('--dot');
        dotEl.classList.add('color-dot-empty');
    } else {
        dotEl.style.setProperty('--dot', color);
        dotEl.classList.remove('color-dot-empty');
    }
}

function applyPageColor(pane, color) {
    if (isDefaultColor(color)) {
        pane.style.backgroundColor = '';
        pane.style.color = '';
        pane.classList.remove('has-page-color');
    } else {
        pane.style.backgroundColor = color;
        pane.style.color = isColorLight(color) ? '#1d1b18' : '#f3efe9';
        pane.classList.add('has-page-color');
    }
}

function syncEntryColorUI(entry) {
    var idx = entries.indexOf(entry);
    if (idx !== -1) {
        var sidebarDot = entryList.querySelector('.entry-item[data-index="' + idx + '"] .color-dot');
        if (sidebarDot) applyColorDotStyle(sidebarDot, entry.titleBarColor);
    }
    document.querySelectorAll('.entry-pane[data-entry-id="' + entry.id + '"]').forEach(function(pane) {
        var titleDot = pane.querySelector('.pane-color-dot');
        if (titleDot) applyColorDotStyle(titleDot, entry.titleBarColor);
        applyPageColor(pane, entry.contentBackgroundColor);
    });
}

function attachInlineRename(entry, spanEl, inputEl, draggableToggleEl, onAfterCommit, trigger) {
    function enterEditMode(event) {
        if (event) event.stopPropagation();
        inputEl.value = entry.title;
        spanEl.style.display = 'none';
        inputEl.style.display = '';
        if (draggableToggleEl) draggableToggleEl.draggable = false;
        inputEl.focus();
        inputEl.select();
    }
    function exitEditMode() {
        var newTitle = inputEl.value.trim();
        if (newTitle && newTitle !== entry.title) {
            entry.title = newTitle;
            delete entry.autoTitle;
            saveEntries();
        }
        spanEl.textContent = entry.title;
        inputEl.style.display = 'none';
        spanEl.style.display = '';
        if (draggableToggleEl) draggableToggleEl.draggable = true;
        if (onAfterCommit) onAfterCommit();
    }
    spanEl.addEventListener(trigger || 'dblclick', enterEditMode);
    spanEl._rename = enterEditMode;
    inputEl.addEventListener('blur', exitEditMode);
    inputEl.addEventListener('click', function(e) { e.stopPropagation(); });
    inputEl.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            inputEl.blur();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            inputEl.value = entry.title;
            inputEl.blur();
        }
    });
    return { enter: enterEditMode };
}

function openEntry(index) {
    current = index;
    entryList.querySelectorAll('.entry-item').forEach(function(item) {
        item.classList.toggle('active', item.getAttribute('data-index') === String(index));
    });
    clearAndLoadEntry(entries[index]);
    closeDrawer();
    persistEntries();
}

function updateEntryList() {
    var entryListContainer = document.createElement("div");
    noteCount.textContent = entries.length;
    entries.forEach(function(entry, index) {
        var e = document.createElement("div");
        e.className = "entry-item" + (isSchedule(entry) ? " is-schedule" : "");
        e.setAttribute('data-index', index.toString());
        e.draggable = true;

        e.ondragstart = function(event) {
            event.dataTransfer.setData("text/index", index.toString());
            event.dataTransfer.setData("entry-index", index.toString());
            e.classList.add('dragging');
        };
        e.ondragend = function() {
            e.classList.remove('dragging');
            entryContent.classList.remove('drop-target');
        };
        e.ondragover = function(event) {
            if (event.dataTransfer.types.indexOf('text/index') === -1) return;
            event.preventDefault();
            e.classList.add('drag-over');
        };
        e.ondragleave = function() {
            e.classList.remove('drag-over');
        };
        e.ondrop = function(event) {
            event.preventDefault();
            e.classList.remove('drag-over');
            reorderEntries(parseInt(event.dataTransfer.getData("text/index")), index);
        };

        var colorDot = document.createElement("button");
        colorDot.type = "button";
        colorDot.className = "color-dot";
        colorDot.title = "Note colors";
        colorDot.setAttribute('aria-label', 'Colors for ' + entry.title);
        applyColorDotStyle(colorDot, entry.titleBarColor);
        colorDot.onclick = function(event) {
            event.stopPropagation();
            showColorPopover(entry, colorDot);
        };
        e.appendChild(colorDot);

        var textWrap = document.createElement("div");
        textWrap.className = "entry-item-text";

        var titleSpan = document.createElement("span");
        titleSpan.className = "entry-item-title";
        titleSpan.title = "Double-click to rename";
        titleSpan.textContent = entry.title;

        var titleInput = document.createElement("input");
        titleInput.type = "text";
        titleInput.className = "entry-item-title-input";
        titleInput.setAttribute('aria-label', 'Note title');
        titleInput.style.display = "none";

        attachInlineRename(entry, titleSpan, titleInput, e, function() {
            document.querySelectorAll('.entry-pane[data-entry-id="' + entry.id + '"] .pane-title-text').forEach(function(el) {
                el.textContent = entry.title;
            });
        });

        var titleRow = document.createElement("div");
        titleRow.className = "entry-item-title-row";
        if (isSchedule(entry)) {
            var typeIcon = createIcon(ICONS.calendar);
            typeIcon.classList.add('entry-type-icon');
            titleRow.appendChild(typeIcon);
        }
        titleRow.appendChild(titleSpan);
        titleRow.appendChild(titleInput);
        textWrap.appendChild(titleRow);

        var previewSpan = document.createElement("span");
        previewSpan.className = "entry-item-preview";
        previewSpan.textContent = entryPreview(entry);
        textWrap.appendChild(previewSpan);

        e.appendChild(textWrap);

        var deleteBtn = createIconButton(ICONS.trash, "Delete note");
        deleteBtn.className += " delete-btn";
        deleteBtn.onclick = function(event) {
            event.stopPropagation();
            showModal('Delete \u201c' + entry.title + '\u201d?', 'This can\u2019t be undone.', function() {
                entries.splice(index, 1);
                if (current === index) {
                    current = entries.length ? Math.min(index, entries.length - 1) : -1;
                } else if (current > index) {
                    current -= 1;
                }
                updateEntryList();
                updateEntryContent();
                saveEntries();
            });
        };
        e.appendChild(deleteBtn);

        if (index === current) {
            e.classList.add("active");
        }

        e.onclick = function(event) {
            if (event.detail > 1) return;
            openEntry(index);
        };

        entryListContainer.appendChild(e);
    });
    entryList.innerHTML = '';
    entryList.appendChild(entryListContainer);
}

function isColorLight(color) {
    if (color.startsWith('#')) {
        color = color.substring(1);
    }
    var r = parseInt(color.substr(0, 2), 16);
    var g = parseInt(color.substr(2, 2), 16);
    var b = parseInt(color.substr(4, 2), 16);
    var yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return yiq >= 128;
}

var openPopover = null;

function closePopover(refocus) {
    if (!openPopover) return;
    var p = openPopover;
    openPopover = null;
    p.el.remove();
    document.removeEventListener('mousedown', p.onOutside, true);
    document.removeEventListener('keydown', p.onKey, true);
    if (p.onClose) p.onClose();
    if (refocus && document.body.contains(p.anchor)) p.anchor.focus();
}

function showColorPopover(entry, anchor) {
    var reopen = openPopover && openPopover.anchor === anchor;
    closePopover();
    if (reopen) return;

    var pop = document.createElement('div');
    pop.className = 'popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Colors for ' + entry.title);

    function section(label, key, palette) {
        var wrap = document.createElement('div');
        wrap.className = 'popover-section';
        var heading = document.createElement('span');
        heading.className = 'popover-label';
        heading.textContent = label;
        wrap.appendChild(heading);
        var grid = document.createElement('div');
        grid.className = 'swatches';

        function choose(color) {
            entry[key] = color;
            saveEntries();
            syncEntryColorUI(entry);
            grid.querySelectorAll('.swatch').forEach(function(s) {
                s.setAttribute('aria-pressed', String(s.dataset.color === color.toLowerCase()));
            });
        }

        function addSwatch(name, color, extraClass) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'swatch' + (extraClass ? ' ' + extraClass : '');
            b.title = name;
            b.setAttribute('aria-label', name);
            b.dataset.color = color;
            b.style.setProperty('--swatch', color);
            b.setAttribute('aria-pressed', String((entry[key] || DEFAULT_COLOR).toLowerCase() === color));
            b.onclick = function() { choose(color); };
            grid.appendChild(b);
            return b;
        }

        addSwatch('None', DEFAULT_COLOR, 'swatch-none');
        palette.forEach(function(c) { addSwatch(c[0], c[1]); });

        var custom = document.createElement('label');
        custom.className = 'swatch swatch-custom';
        custom.title = 'Custom color';
        var input = document.createElement('input');
        input.type = 'color';
        input.setAttribute('aria-label', label + ': custom color');
        input.value = isDefaultColor(entry[key]) ? (key === 'titleBarColor' ? '#b4441c' : '#fbf3df') : entry[key];
        input.oninput = function() { choose(input.value); };
        custom.appendChild(input);
        grid.appendChild(custom);

        wrap.appendChild(grid);
        return wrap;
    }

    pop.appendChild(section('Label', 'titleBarColor', LABEL_COLORS));
    pop.appendChild(section('Page', 'contentBackgroundColor', PAGE_COLORS));
    presentPopover(pop, anchor, '.swatch[aria-pressed="true"]');
}

function presentPopover(pop, anchor, focusSelector) {
    document.body.appendChild(pop);

    var r = anchor.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';

    var state = {
        el: pop,
        anchor: anchor,
        onOutside: function(ev) {
            if (!pop.contains(ev.target) && !anchor.contains(ev.target)) closePopover();
        },
        onKey: function(ev) {
            if (ev.key === 'Escape') {
                ev.stopPropagation();
                closePopover(true);
            }
        }
    };
    openPopover = state;
    document.addEventListener('mousedown', state.onOutside, true);
    document.addEventListener('keydown', state.onKey, true);
    var selected = pop.querySelector(focusSelector) || pop.querySelector('button');
    if (selected) selected.focus();
}

function themePalette() {
    var cs = getComputedStyle(document.documentElement);
    function v(name) { return cs.getPropertyValue(name).trim(); }
    var theme = THEMES.find(function(t) { return t.id === currentTheme; }) || THEMES[0];
    if (theme.id === DEFAULT_THEME) return [v('--paper'), v('--line'), v('--faint'), v('--muted')];
    return [v('--paper'), theme.chips[1], theme.chips[2], theme.chips[3]];
}

function showThemePopover(anchor) {
    var reopen = openPopover && openPopover.anchor === anchor;
    closePopover();
    if (reopen) return;

    var pop = document.createElement('div');
    pop.className = 'popover appearance-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Appearance');

    var themeCol = el('div', 'appearance-col');
    themeCol.appendChild(el('span', 'popover-label', 'Theme'));
    THEMES.forEach(function(theme) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'theme-option';
        b.setAttribute('aria-pressed', String(theme.id === currentTheme));
        var chips = document.createElement('span');
        chips.className = 'theme-chips';
        chips.setAttribute('aria-hidden', 'true');
        theme.chips.forEach(function(c) {
            var chip = document.createElement('span');
            chip.style.background = c;
            chips.appendChild(chip);
        });
        b.appendChild(chips);
        b.appendChild(document.createTextNode(theme.name));
        var check = createIcon(ICONS.check);
        check.classList.add('theme-check');
        b.appendChild(check);
        b.onclick = function() {
            applyTheme(theme.id);
            refreshBackdropColors();
            persistEntries();
            themeCol.querySelectorAll('.theme-option').forEach(function(o) {
                o.setAttribute('aria-pressed', String(o === b));
            });
            syncBackdropUI();
        };
        themeCol.appendChild(b);
    });
    themeCol.appendChild(el('p', 'theme-note', 'Blank Page follows your system\u2019s light or dark setting.'));
    pop.appendChild(themeCol);

    var bgCol = el('div', 'appearance-col backdrop-col');
    bgCol.appendChild(el('span', 'popover-label', 'Background'));

    function update(partial) {
        setBackdrop(partial);
        persistEntries();
        syncBackdropUI();
    }

    var styleRow = el('div', 'backdrop-styles');
    styleRow.setAttribute('role', 'group');
    styleRow.setAttribute('aria-label', 'Background style');
    BACKDROP_STYLES.forEach(function(style) {
        var b = el('button', 'backdrop-style', style.name);
        b.type = 'button';
        b.dataset.style = style.id;
        b.onclick = function() { update({ style: style.id }); };
        styleRow.appendChild(b);
    });
    bgCol.appendChild(styleRow);

    var details = el('div', 'backdrop-details');
    details.appendChild(el('span', 'popover-sublabel', 'Colors'));
    var paletteRow = el('div', 'backdrop-palettes');
    BACKDROP_PALETTES.forEach(function(palette) {
        var b = el('button', 'backdrop-palette');
        b.type = 'button';
        b.dataset.palette = palette.id;
        b.title = palette.name;
        b.setAttribute('aria-label', palette.name);
        var chips = el('span', 'theme-chips');
        chips.setAttribute('aria-hidden', 'true');
        for (var i = 0; i < 4; i++) chips.appendChild(document.createElement('span'));
        b.appendChild(chips);
        b.onclick = function() { update({ palette: palette.id }); };
        paletteRow.appendChild(b);
    });
    details.appendChild(paletteRow);

    function slider(label, key, min, max, step, format) {
        var row = el('label', 'backdrop-slider');
        var text = el('span', 'backdrop-slider-label', label);
        var value = el('span', 'backdrop-slider-value');
        var input = document.createElement('input');
        input.type = 'range';
        input.min = min;
        input.max = max;
        input.step = step;
        input.oninput = function() {
            var patch = {};
            patch[key] = parseFloat(input.value);
            update(patch);
        };
        row.appendChild(text);
        row.appendChild(value);
        row.appendChild(input);
        details.appendChild(row);
        return function(settings) {
            input.value = settings[key];
            value.textContent = format(settings[key]);
        };
    }
    var syncSliders = [
        slider('Speed', 'speed', 0, 3, 0.1, function(v) { return v === 0 ? 'Still' : v.toFixed(1) + '\u00d7'; }),
        slider('Strength', 'intensity', 0, 1, 0.05, function(v) { return Math.round(v * 100) + '%'; }),
        slider('Note opacity', 'paper', 0.4, 1, 0.02, function(v) { return Math.round(v * 100) + '%'; })
    ];

    var animateRow = el('label', 'backdrop-toggle');
    var animate = document.createElement('input');
    animate.type = 'checkbox';
    animate.onchange = function() { update({ animate: animate.checked }); };
    animateRow.appendChild(animate);
    animateRow.appendChild(document.createTextNode('Animate'));
    details.appendChild(animateRow);

    var bgNote = el('p', 'theme-note');
    details.appendChild(bgNote);
    bgCol.appendChild(details);
    pop.appendChild(bgCol);

    function syncBackdropUI() {
        var settings = getBackdrop();
        styleRow.querySelectorAll('.backdrop-style').forEach(function(b) {
            b.setAttribute('aria-pressed', String(b.dataset.style === settings.style));
        });
        var themeColors = themePalette();
        paletteRow.querySelectorAll('.backdrop-palette').forEach(function(b) {
            var palette = BACKDROP_PALETTES.find(function(p) { return p.id === b.dataset.palette; });
            var colors = palette.colors || themeColors;
            b.querySelectorAll('.theme-chips span').forEach(function(chip, i) { chip.style.background = colors[i]; });
            b.setAttribute('aria-pressed', String(b.dataset.palette === settings.palette));
        });
        syncSliders.forEach(function(sync) { sync(settings); });
        animate.checked = settings.animate;
        details.classList.toggle('is-disabled', settings.style === 'none');
        details.querySelectorAll('button, input').forEach(function(c) { c.disabled = settings.style === 'none'; });
        var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        bgNote.textContent = !backdropUsesGpu()
            ? 'This browser can\u2019t run WebGPU, so you\u2019ll see a still version of the background.'
            : reduced ? 'Your system asks for reduced motion, so the background stays still.' : '';
        bgNote.hidden = !bgNote.textContent;
    }
    syncBackdropUI();
    window.addEventListener('backdropchange', syncBackdropUI);

    presentPopover(pop, anchor, '.theme-option[aria-pressed="true"]');
    openPopover.onClose = function() {
        window.removeEventListener('backdropchange', syncBackdropUI);
    };
}

function reorderPanes(sourcePaneId, targetPaneId) {
    if (sourcePaneId === targetPaneId) return;
    var sourcePane = entryContent.querySelector(`[data-entry-id='${sourcePaneId}']`);
    var targetPane = entryContent.querySelector(`[data-entry-id='${targetPaneId}']`);
    if (sourcePane && targetPane) {
        var isSourceBeforeTarget = sourcePane.compareDocumentPosition(targetPane) & Node.DOCUMENT_POSITION_FOLLOWING;
        if (isSourceBeforeTarget) {
            targetPane.parentNode.insertBefore(sourcePane, targetPane.nextSibling);
        } else {
            targetPane.parentNode.insertBefore(sourcePane, targetPane);
        }
        adjustPaneSizes();
    }
}

function adjustPaneSizes() {
    var splitContainers = entryContent.querySelectorAll('.split-horizontal');
    splitContainers.forEach(container => {
        var panes = Array.from(container.children);
        panes.forEach(pane => {
            pane.style.flex = '1 1 0';
        });
    });
}

function renderEmptyState() {
    entryContent.innerHTML = '';
    var empty = document.createElement('div');
    empty.className = 'empty-state';
    var reveal = createIconButton(ICONS.panel, 'Show notes list');
    reveal.className += ' reveal-btn';
    reveal.onclick = toggleSidebar;
    empty.appendChild(reveal);
    var msg = document.createElement('p');
    msg.textContent = entries.length ? 'Pick a note from the list, or start a new one.' : 'No notes yet.';
    empty.appendChild(msg);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'solid-btn';
    btn.appendChild(createIcon(ICONS.plus));
    btn.appendChild(document.createTextNode('New note'));
    btn.onclick = createNote;
    var schedBtn = document.createElement('button');
    schedBtn.type = 'button';
    schedBtn.className = 'ghost-btn';
    schedBtn.appendChild(createIcon(ICONS.calendar));
    schedBtn.appendChild(document.createTextNode('New schedule'));
    schedBtn.onclick = createSchedule;
    var btnRow = document.createElement('div');
    btnRow.className = 'empty-actions';
    btnRow.appendChild(btn);
    btnRow.appendChild(schedBtn);
    empty.appendChild(btnRow);
    entryContent.appendChild(empty);
}

function updateEntryContent() {
    if (current >= 0 && entries[current]) {
        clearAndLoadEntry(entries[current]);
    } else {
        renderEmptyState();
    }
}

function trapFocus(container, event) {
    if (event.key !== 'Tab') return;
    var items = container.querySelectorAll('button, a[href], input');
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}

function showModal(title, detail, onConfirm) {
    var returnFocus = document.activeElement;
    var modal = document.createElement("div");
    modal.className = "modal";
    var modalContent = document.createElement("div");
    modalContent.className = "modal-content";
    modalContent.setAttribute('role', 'alertdialog');
    modalContent.setAttribute('aria-modal', 'true');
    modalContent.setAttribute('aria-labelledby', 'modal-title');
    var heading = document.createElement("h2");
    heading.id = 'modal-title';
    heading.textContent = title;
    var modalText = document.createElement("p");
    modalText.textContent = detail;
    var confirmButton = document.createElement("button");
    confirmButton.type = 'button';
    confirmButton.textContent = "Delete";
    confirmButton.className = "solid-btn danger";
    confirmButton.onclick = function() {
        close();
        onConfirm();
    };
    var cancelButton = document.createElement("button");
    cancelButton.type = 'button';
    cancelButton.textContent = "Cancel";
    cancelButton.className = "ghost-btn";
    cancelButton.onclick = close;
    modalContent.appendChild(heading);
    modalContent.appendChild(modalText);
    var modalActions = document.createElement("div");
    modalActions.className = "modal-actions";
    modalActions.appendChild(cancelButton);
    modalActions.appendChild(confirmButton);
    modalContent.appendChild(modalActions);
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    cancelButton.focus();

    function close() {
        modal.remove();
        document.removeEventListener('keydown', onKeyDown);
        if (returnFocus && document.body.contains(returnFocus)) returnFocus.focus();
    }
    function onKeyDown(e) {
        if (e.key === 'Escape') close();
        trapFocus(modalContent, e);
    }
    document.addEventListener('keydown', onKeyDown);
    modal.addEventListener('mousedown', function(event) {
        if (event.target === modal) close();
    });
}

function downloadFile(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
}

function exportEntryAsText(entry) {
    if (isSchedule(entry)) {
        downloadFile((entry.title || 'schedule') + '.txt', scheduleAsText(entry));
        return;
    }
    var tempDiv = document.createElement("div");
    tempDiv.innerHTML = entry.content;
    tempDiv.querySelectorAll('div').forEach(div => {
        var checkbox = div.querySelector('input[type="checkbox"]');
        if (checkbox) {
            div.insertAdjacentText('afterbegin', checkbox.checked ? '[x] ' : '[ ] ');
        }
        div.appendChild(document.createTextNode('\n'));
    });
    var plainText = tempDiv.textContent || tempDiv.innerText || "";
    plainText = plainText.replace(/&nbsp;/g, ' ');
    var title = entry.title || 'note';
    var blob = new Blob([plainText], {type: 'text/plain;charset=utf-8'});
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = title + '.txt';
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
}

function closePane(pane) {
    var split = pane.parentNode;
    pane.remove();
    if (split && split.classList.contains('split-horizontal') && split.children.length === 1) {
        var remaining = split.firstChild;
        split.replaceWith(remaining);
    }
    var firstPane = entryContent.querySelector('.entry-pane');
    if (firstPane) {
        var idx = entries.findIndex(function(en) { return en.id.toString() === firstPane.dataset.entryId; });
        if (idx !== -1) {
            current = idx;
            entryList.querySelectorAll('.entry-item').forEach(function(item) {
                item.classList.toggle('active', item.getAttribute('data-index') === String(idx));
            });
        }
    }
}

function createPane(entry, entryId) {
    var pane = document.createElement('div');
    pane.className = 'entry-pane';
    pane.dataset.entryId = entryId.toString();

    var titleBar = document.createElement('div');
    titleBar.className = 'pane-title';
    titleBar.draggable = true;
    titleBar.ondragstart = function(event) {
        event.dataTransfer.setData("pane-id", entryId.toString());
    };

    var reveal = createIconButton(ICONS.panel, 'Show notes list');
    reveal.className += ' reveal-btn';
    reveal.onclick = toggleSidebar;
    titleBar.appendChild(reveal);

    var titleColorDot = document.createElement('button');
    titleColorDot.type = 'button';
    titleColorDot.className = 'pane-color-dot color-dot';
    titleColorDot.title = 'Note colors';
    titleColorDot.setAttribute('aria-label', 'Note colors');
    applyColorDotStyle(titleColorDot, entry.titleBarColor);
    titleColorDot.onclick = function(event) {
        event.stopPropagation();
        showColorPopover(entry, titleColorDot);
    };
    titleBar.appendChild(titleColorDot);

    var titleTextSpan = document.createElement('span');
    titleTextSpan.className = 'pane-title-text';
    titleTextSpan.title = 'Click to rename';
    titleTextSpan.textContent = entry.title;

    var titleTextInput = document.createElement('input');
    titleTextInput.type = 'text';
    titleTextInput.className = 'pane-title-input';
    titleTextInput.setAttribute('aria-label', 'Note title');
    titleTextInput.style.display = 'none';

    attachInlineRename(entry, titleTextSpan, titleTextInput, titleBar, function() {
        updateEntryList();
    }, 'click');

    titleBar.appendChild(titleTextSpan);
    titleBar.appendChild(titleTextInput);

    var titleActions = document.createElement('div');
    titleActions.className = 'pane-title-actions';
    if (isSchedule(entry)) {
        var icsBtn = createIconButton(ICONS.calendarExport, 'Export to calendar (.ics)');
        icsBtn.onclick = function(event) {
            event.stopPropagation();
            exportScheduleIcs(entry);
        };
        titleActions.appendChild(icsBtn);
    }
    var exportBtn = createIconButton(ICONS.exportTxt, isSchedule(entry) ? 'Save agenda as .txt' : 'Save note as .txt');
    exportBtn.onclick = function(event) {
        event.stopPropagation();
        exportEntryAsText(entry);
    };
    titleActions.appendChild(exportBtn);
    var closeBtn = createIconButton(ICONS.close, 'Close pane');
    closeBtn.className += ' close-pane-btn';
    closeBtn.onclick = function(event) {
        event.stopPropagation();
        closePane(pane);
    };
    titleActions.appendChild(closeBtn);
    titleBar.appendChild(titleActions);

    pane.appendChild(titleBar);

    if (isSchedule(entry)) {
        pane.appendChild(buildSchedule(entry, pane));
        applyPageColor(pane, entry.contentBackgroundColor);
        return pane;
    }

    var contentDiv = document.createElement('div');
    contentDiv.contentEditable = true;
    contentDiv.className = 'content-editable';
    contentDiv.setAttribute('role', 'textbox');
    contentDiv.setAttribute('aria-multiline', 'true');
    contentDiv.setAttribute('aria-label', entry.title);
    contentDiv.innerHTML = entry.content.replace(/\[ \]/g, '<input type="checkbox">').replace(/\[x\]/g, '<input type="checkbox" checked>');
    pane.appendChild(contentDiv);

    applyPageColor(pane, entry.contentBackgroundColor);
    return pane;
}

function clearAndLoadEntry(entry) {
    entryContent.innerHTML = '';
    var pane = createPane(entry, entry.id);
    entryContent.appendChild(pane);
    ensureDivWrapper(pane.querySelector('.content-editable'));
    if (pane._afterMount) pane._afterMount();
    return pane;
}

function splitPane(container, entryToSplit) {
    var entryIndex = entries.findIndex(entry => entry === entryToSplit);
    if (entryIndex === -1) return;

    var newPane = createPane(entryToSplit, entryToSplit.id);
    var firstChild = container.firstElementChild;
    if (!firstChild || firstChild.classList.contains('empty-state')) {
        container.innerHTML = '';
        container.appendChild(newPane);
        current = entryIndex;
        updateEntryList();
    } else {
        var existingSplitContainer = container.querySelector('.split-horizontal');
        if (existingSplitContainer) {
            existingSplitContainer.appendChild(newPane);
        } else {
            var splitContainer = document.createElement('div');
            splitContainer.className = 'split-horizontal';
            splitContainer.appendChild(firstChild);
            splitContainer.appendChild(newPane);

            container.appendChild(splitContainer);
        }
    }
    ensureDivWrapper(newPane.querySelector('.content-editable'));
    adjustPaneSizes();
    if (newPane._afterMount) newPane._afterMount();
}

function closeDrawer() {
    document.body.classList.remove('drawer-open');
}

function toggleSidebar() {
    if (MOBILE_QUERY.matches) {
        document.body.classList.toggle('drawer-open');
        if (document.body.classList.contains('drawer-open')) collapseButton.focus();
        return;
    }
    var collapsed = document.body.classList.toggle('sidebar-collapsed');
    if (!collapsed) collapseButton.focus();
}

var BULLET = '\u2022';
var pendingListKind = null;

function placeCaret(node, offset) {
    var range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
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

function lineIsEmptyItem(line, kind) {
    var text = kind === 'bullet' ? line.textContent.slice(2) : line.textContent;
    return !text.replace(/[\s\u00a0]/g, '');
}

function autoFormatLine(editable) {
    var line = getCaretLine(editable);
    if (!line) return;
    var first = line.firstChild;
    var sel = window.getSelection();
    if (first && lineKind(line) === 'check' && first.nextSibling && first.nextSibling.nodeType === Node.TEXT_NODE) {
        var after = first.nextSibling;
        var mark = after.data.match(/^[ \u00a0]*\[([ \u00a0xX])\][ \u00a0]/);
        if (mark) {
            var offset = sel.anchorNode === after ? sel.anchorOffset : after.data.length;
            first.checked = mark[1] === 'x' || mark[1] === 'X';
            after.data = '\u00a0' + after.data.slice(mark[0].length);
            placeCaret(after, Math.max(1, offset - mark[0].length + 1));
        }
        return;
    }
    if (!first || first.nodeType !== Node.TEXT_NODE) return;
    var caret = sel.anchorNode === first ? sel.anchorOffset : first.data.length;
    var box = first.data.match(/^\[([ \u00a0xX])\][ \u00a0]/);
    if (box) {
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = box[1] === 'x' || box[1] === 'X';
        first.data = '\u00a0' + first.data.slice(4);
        line.insertBefore(checkbox, first);
        placeCaret(first, Math.max(1, caret - 3));
    } else if (/^[*-][ \u00a0]/.test(first.data)) {
        first.data = BULLET + '\u00a0' + first.data.slice(2);
        placeCaret(first, Math.min(caret, first.data.length));
    }
}

function continueList(editable, kind) {
    var line = getCaretLine(editable);
    if (!line || lineKind(line)) return;
    if (line.childNodes.length === 1 && line.firstChild.nodeName === 'BR') {
        line.removeChild(line.firstChild);
    }
    var first = line.firstChild;
    if (kind === 'check') {
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        var space;
        if (first && first.nodeType === Node.TEXT_NODE) {
            first.data = '\u00a0' + first.data;
            space = first;
        } else {
            space = document.createTextNode('\u00a0');
            line.insertBefore(space, first);
        }
        line.insertBefore(checkbox, space);
        placeCaret(space, 1);
    } else {
        var marker;
        if (first && first.nodeType === Node.TEXT_NODE) {
            first.data = BULLET + '\u00a0' + first.data;
            marker = first;
        } else {
            marker = document.createTextNode(BULLET + '\u00a0');
            line.insertBefore(marker, first);
        }
        placeCaret(marker, 2);
    }
}

function moveCheckboxLine(currentDiv, siblingDiv, direction) {
    var movedDiv;
    if (direction === "ArrowUp") {
        currentDiv.parentNode.insertBefore(currentDiv, siblingDiv);
        movedDiv = currentDiv;
    } else {
        var nextSibling = siblingDiv.nextElementSibling;
        currentDiv.parentNode.insertBefore(currentDiv, nextSibling);
        movedDiv = currentDiv;
    }
    return movedDiv;
}

function setCursorToEnd(div) {
    var range = document.createRange();
    var sel = window.getSelection();
    range.selectNodeContents(div);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
}

var SNAP_MIN = 15;
var DEFAULT_EVENT_MIN = 30;
var HOUR_PX = 56;
var DAY_MIN = 1440;
var nextEventSeq = 0;
var lastTickMinute = -1;
var lastTickDate = '';

function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function pad2(n) {
    return (n < 10 ? '0' : '') + n;
}

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function keyToDate(key) {
    var p = String(key || '').split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? new Date() : d;
}

function shiftDateKey(key, days) {
    var d = keyToDate(key);
    d.setDate(d.getDate() + days);
    return dateKey(d);
}

function dayOffset(key) {
    return Math.round((keyToDate(key) - keyToDate(dateKey())) / 86400000);
}

function nowMinutes() {
    var d = new Date();
    return d.getHours() * 60 + d.getMinutes();
}

function toHHMM(min) {
    min = min % DAY_MIN;
    return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60);
}

function fromHHMM(value) {
    var m = /^(\d{1,2}):(\d{2})/.exec(value || '');
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
}

function formatTime(min) {
    var d = new Date(2000, 0, 1, Math.floor(min / 60), min % 60);
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatHour(h) {
    return new Date(2000, 0, 1, h % 24).toLocaleTimeString([], { hour: 'numeric' });
}

function formatRange(ev) {
    return formatTime(ev.start) + ' \u2013 ' + formatTime(ev.end);
}

function formatDuration(min) {
    var h = Math.floor(min / 60), m = min % 60;
    if (!h) return m + 'm';
    return h + 'h' + (m ? ' ' + m + 'm' : '');
}

function longDateLabel(key) {
    return keyToDate(key).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function shortDateLabel(key) {
    return keyToDate(key).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function relativeDayLabel(key) {
    var off = dayOffset(key);
    if (off === 0) return 'Today';
    if (off === 1) return 'Tomorrow';
    if (off === -1) return 'Yesterday';
    return '';
}

function newEventId() {
    nextEventSeq += 1;
    return Date.now().toString(36) + '-' + nextEventSeq.toString(36);
}

function snapMinutes(min) {
    return Math.round(min / SNAP_MIN) * SNAP_MIN;
}

function isSchedule(entry) {
    return !!entry && entry.type === 'schedule';
}

function sortEvents(entry) {
    entry.events.sort(function(a, b) {
        return a.start - b.start || a.end - b.end;
    });
}

function normalizeSchedule(entry) {
    if (!Array.isArray(entry.events)) entry.events = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date || '')) entry.date = dateKey();
    if (entry.view !== 'list') entry.view = 'day';
    entry.events = entry.events.filter(function(ev) { return ev && typeof ev === 'object'; });
    entry.events.forEach(function(ev) {
        if (!ev.id) ev.id = newEventId();
        ev.start = clamp(Math.round(+ev.start || 0), 0, DAY_MIN - 5);
        ev.end = clamp(Math.round(+ev.end || ev.start + DEFAULT_EVENT_MIN), ev.start + 5, DAY_MIN);
        ev.title = String(ev.title || '');
        ev.done = !!ev.done;
    });
    sortEvents(entry);
}

function scheduleState(entry) {
    var state = { now: null, next: null };
    if (dayOffset(entry.date) !== 0) return state;
    var m = nowMinutes();
    entry.events.forEach(function(ev) {
        if (ev.done) return;
        if (!state.now && ev.start <= m && ev.end > m) state.now = ev;
        if (!state.next && ev.start > m) state.next = ev;
    });
    return state;
}

function schedulePreview(entry) {
    var label = relativeDayLabel(entry.date) || shortDateLabel(entry.date);
    var state = scheduleState(entry);
    var total = entry.events.length;
    var open = entry.events.filter(function(ev) { return !ev.done; }).length;
    var detail;
    if (state.now) detail = 'Now: ' + (state.now.title || 'Untitled');
    else if (state.next) detail = 'Next ' + formatTime(state.next.start) + ' ' + (state.next.title || 'Untitled');
    else if (!total) detail = 'No events yet';
    else if (!open) detail = 'All ' + total + ' done';
    else detail = total + (total === 1 ? ' event' : ' events');
    return label + ' \u00b7 ' + detail;
}

function entryPreview(entry) {
    if (isSchedule(entry)) return schedulePreview(entry);
    return getContentPreview(entry.content) || 'Empty note';
}

var CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*([ap])\\.?m\\.?|([ap]))?(?![a-z\\d:])';
var RANGE_RE = new RegExp('(?:^|\\s)((?:from|at|@)\\s*)?' + CLOCK + '\\s*(?:-|\\u2013|to|until|till)\\s*' + CLOCK, 'i');
var LEAD_RE = new RegExp('^((?:at|@)\\s*)?' + CLOCK, 'i');
var AT_RE = new RegExp('(?:^|\\s)((?:at|@)\\s*)' + CLOCK, 'i');
var ANY_CLOCK_RE = new RegExp('(?:^|\\s)()' + CLOCK, 'gi');
var DURATION_RE = /(?:^|\s)(?:for\s+)?(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)(?:\s*(\d+)\s*(m|mins?|minutes?))?(?![a-z])/i;

function clockParts(m, i) {
    if (!m[i]) return null;
    var h = parseInt(m[i], 10);
    var min = m[i + 1] ? parseInt(m[i + 1], 10) : 0;
    var mer = (m[i + 2] || m[i + 3] || '').toLowerCase();
    if (min > 59) return null;
    if (mer) {
        if (h < 1 || h > 12) return null;
        h = h % 12 + (mer === 'p' ? 12 : 0);
    } else if (h > 23) {
        return null;
    }
    return {
        min: h * 60 + min,
        fixed: !!mer || h === 0 || h > 12 || m[i].charAt(0) === '0',
        marked: !!mer || !!m[i + 1]
    };
}

function preferDaytime(c) {
    if (!c.fixed && c.min >= 60 && c.min < 7 * 60) c.min += 720;
    return c;
}

function cutMatch(text, m) {
    return text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
}

function parseEventText(raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    var result = { title: '', start: null, end: null, duration: 0 };
    var m = RANGE_RE.exec(text), a, b;
    if (m) {
        a = clockParts(m, 2);
        b = clockParts(m, 6);
        if (!(a && b && (m.index === 0 || m[1] || a.marked || b.marked))) m = null;
    }
    if (m) {
        if (!a.fixed && b.fixed) {
            if (a.min < 720 && a.min + 720 < b.min) a.min += 720;
        } else if (!a.fixed) {
            preferDaytime(a);
        }
        if (b.fixed && b.min === 0 && a.min > 0) b.min = DAY_MIN;
        while (!b.fixed && b.min <= a.min && b.min + 720 <= DAY_MIN) b.min += 720;
        result.start = a.min;
        result.end = b.min > a.min ? b.min : Math.min(DAY_MIN, a.min + DEFAULT_EVENT_MIN);
        text = cutMatch(text, m);
    } else {
        m = LEAD_RE.exec(text) || AT_RE.exec(text);
        a = m && clockParts(m, 2);
        if (!a) {
            m = null;
            ANY_CLOCK_RE.lastIndex = 0;
            var found;
            while ((found = ANY_CLOCK_RE.exec(text))) {
                var c = clockParts(found, 2);
                if (c && c.marked) {
                    m = found;
                    a = c;
                    break;
                }
            }
        }
        if (m) {
            result.start = preferDaytime(a).min;
            text = cutMatch(text, m);
        }
    }
    var d = DURATION_RE.exec(text);
    if (d) {
        var dur = parseFloat(d[1]) * (d[2].charAt(0).toLowerCase() === 'h' ? 60 : 1) + (d[3] ? parseInt(d[3], 10) : 0);
        if (dur > 0) {
            result.duration = Math.round(dur);
            if (result.start !== null && result.end === null) result.end = Math.min(DAY_MIN, result.start + result.duration);
            text = cutMatch(text, d);
        }
    }
    result.title = text.replace(/\s+/g, ' ')
        .replace(/^(?:[\s,;:\u2013-]|at\b|from\b)+/i, '')
        .replace(/(?:[\s,;:\u2013-]|\bat|\bfrom|\bfor|@)+$/i, '')
        .trim();
    return result;
}

function nextFreeStart(entry) {
    var start = 9 * 60;
    if (entry.events.length) {
        start = entry.events.reduce(function(max, ev) { return Math.max(max, ev.end); }, 0);
    }
    if (dayOffset(entry.date) === 0) {
        start = Math.max(start, Math.ceil(nowMinutes() / SNAP_MIN) * SNAP_MIN);
    }
    return Math.min(start, DAY_MIN - SNAP_MIN);
}

function resolveParsed(entry, p) {
    var start = p.start !== null ? p.start : nextFreeStart(entry);
    var end = p.end !== null ? p.end : start + (p.duration || DEFAULT_EVENT_MIN);
    start = clamp(start, 0, DAY_MIN - 5);
    return { start: start, end: clamp(end, start + 5, DAY_MIN) };
}

function addEventFromText(entry, text) {
    var p = parseEventText(text);
    if (!p.title && p.start === null) return null;
    var times = resolveParsed(entry, p);
    var ev = { id: newEventId(), start: times.start, end: times.end, title: p.title, done: false };
    entry.events.push(ev);
    sortEvents(entry);
    return ev;
}

function commitSchedule(entry) {
    sortEvents(entry);
    saveEntries();
    updateEntryPreview(entry);
    renderSchedulePanes(entry);
}

function renderSchedulePanes(entry) {
    document.querySelectorAll('.entry-pane[data-entry-id="' + entry.id + '"]').forEach(function(pane) {
        if (pane._renderSchedule) pane._renderSchedule();
    });
}

function removeEvent(entry, ev, quiet) {
    var idx = entry.events.indexOf(ev);
    if (idx === -1) return;
    entry.events.splice(idx, 1);
    commitSchedule(entry);
    if (quiet) return;
    showToast({
        text: 'Deleted \u201c' + (ev.title || 'Untitled') + '\u201d',
        actionLabel: 'Undo',
        onAction: function() {
            entry.events.push(ev);
            commitSchedule(entry);
        }
    });
}

function layoutEvents(events) {
    var out = [], cluster = [], columns = [], clusterEnd = -1;
    function flush() {
        cluster.forEach(function(item) { item.cols = columns.length; });
        cluster = [];
        columns = [];
    }
    events.forEach(function(ev) {
        var visualEnd = Math.max(ev.end, ev.start + 20);
        if (ev.start >= clusterEnd) flush();
        var col = 0;
        while (col < columns.length && columns[col] > ev.start) col++;
        columns[col] = visualEnd;
        var item = { ev: ev, col: col, cols: 1 };
        cluster.push(item);
        out.push(item);
        clusterEnd = Math.max(clusterEnd, visualEnd);
    });
    flush();
    return out;
}

function scheduleAsText(entry) {
    var lines = [entry.title];
    var dateLine = longDateLabel(entry.date);
    if (dateLine !== entry.title) lines.push(dateLine);
    lines.push('');
    if (!entry.events.length) lines.push('(no events)');
    entry.events.forEach(function(ev) {
        lines.push((ev.done ? '[x] ' : '[ ] ') + formatRange(ev) + '  ' + (ev.title || 'Untitled'));
    });
    return lines.join('\n');
}

function icsEscape(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function icsStamp(key, min) {
    if (min >= DAY_MIN) {
        key = shiftDateKey(key, 1);
        min -= DAY_MIN;
    }
    return key.replace(/-/g, '') + 'T' + pad2(Math.floor(min / 60)) + pad2(min % 60) + '00';
}

function exportScheduleIcs(entry) {
    if (!entry.events.length) {
        showToast({ text: 'Add an event first, then export it to your calendar.' });
        return;
    }
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-' + '/' + '/Text Bookmarklet' + '/' + '/Schedule' + '/' + '/EN', 'CALSCALE:GREGORIAN'];
    entry.events.forEach(function(ev) {
        lines.push(
            'BEGIN:VEVENT',
            'UID:' + ev.id + '-' + entry.id + '@text-bookmarklet',
            'DTSTAMP:' + stamp,
            'DTSTART:' + icsStamp(entry.date, ev.start),
            'DTEND:' + icsStamp(entry.date, ev.end),
            'SUMMARY:' + icsEscape(ev.title || 'Untitled'),
            'END:VEVENT'
        );
    });
    lines.push('END:VCALENDAR');
    downloadFile((entry.title || 'schedule') + '.ics', lines.join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
}

function copyText(text) {
    function fallback() {
        var ta = el('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (e) {
            ok = false;
        }
        ta.remove();
        return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(fallback);
    }
    return fallback();
}

function showToast(opts) {
    var host = document.querySelector('.toast-host');
    if (!host) {
        host = el('div', 'toast-host');
        host.setAttribute('role', 'status');
        host.setAttribute('aria-live', 'polite');
        document.body.appendChild(host);
    }
    var toast = el('div', 'toast');
    var body = el('div', 'toast-body');
    body.appendChild(el('span', 'toast-text', opts.text));
    if (opts.detail) body.appendChild(el('span', 'toast-detail', opts.detail));
    toast.appendChild(body);
    var timer;
    function dismiss() {
        clearTimeout(timer);
        toast.remove();
    }
    if (opts.actionLabel) {
        var action = el('button', 'toast-action', opts.actionLabel);
        action.type = 'button';
        action.onclick = function() {
            dismiss();
            opts.onAction();
        };
        toast.appendChild(action);
    }
    var close = createIconButton(ICONS.close, 'Dismiss');
    close.onclick = dismiss;
    toast.appendChild(close);
    host.appendChild(toast);
    timer = setTimeout(dismiss, opts.timeout || 8000);
    return toast;
}

function scheduleDateTaken(key, except) {
    return entries.some(function(e) { return e !== except && isSchedule(e) && e.date === key; });
}

function addNewSchedule(key) {
    var entry = {
        id: nextEntryId++,
        type: 'schedule',
        title: shortDateLabel(key),
        autoTitle: true,
        date: key,
        view: 'day',
        events: [],
        content: '',
        titleBarColor: DEFAULT_COLOR,
        contentBackgroundColor: DEFAULT_COLOR
    };
    entries.push(entry);
    saveEntries();
    return entry;
}

function focusScheduleInput(pane) {
    var input = pane && pane.querySelector('.schedule-add-input');
    if (input) input.focus();
}

function openNewSchedule(entry) {
    current = entries.indexOf(entry);
    updateEntryList();
    closeDrawer();
    focusScheduleInput(clearAndLoadEntry(entry));
}

function createSchedule() {
    var key = dateKey();
    while (scheduleDateTaken(key)) key = shiftDateKey(key, 1);
    openNewSchedule(addNewSchedule(key));
}

function planNextDay(entry) {
    var key = shiftDateKey(entry.date, 1);
    var next = addNewSchedule(key);
    next.events = entry.events.filter(function(ev) { return !ev.done; }).map(function(ev) {
        return { id: newEventId(), start: ev.start, end: ev.end, title: ev.title, done: false, color: ev.color };
    });
    next.titleBarColor = entry.titleBarColor;
    next.contentBackgroundColor = entry.contentBackgroundColor;
    entries.splice(entries.indexOf(next), 1);
    entries.splice(entries.indexOf(entry) + 1, 0, next);
    saveEntries();
    openNewSchedule(next);
    var carried = next.events.length;
    showToast({ text: carried ? 'Carried over ' + carried + ' unfinished ' + (carried === 1 ? 'event' : 'events') + '.' : 'Started a plan for ' + longDateLabel(key) + '.' });
}

function setScheduleDate(entry, key) {
    if (!key || key === entry.date) return;
    entry.date = key;
    if (entry.autoTitle) {
        entry.title = shortDateLabel(key);
        document.querySelectorAll('.entry-pane[data-entry-id="' + entry.id + '"] .pane-title-text').forEach(function(span) {
            span.textContent = entry.title;
        });
    }
    commitSchedule(entry);
    updateEntryList();
}

function showEventEditor(entry, ev, anchor) {
    closePopover();
    var pop = el('div', 'popover event-popover');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Edit event');

    var title = el('input', 'event-title-input');
    title.type = 'text';
    title.value = ev.title;
    title.placeholder = 'What\u2019s happening?';
    title.setAttribute('aria-label', 'Event title');
    title.oninput = function() {
        ev.title = title.value;
        commitSchedule(entry);
    };
    title.onkeydown = function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            closePopover(true);
        }
    };
    pop.appendChild(title);

    var times = el('div', 'event-times');
    var startInput = el('input', 'event-time-input');
    startInput.type = 'time';
    startInput.step = 300;
    startInput.setAttribute('aria-label', 'Start time');
    var endInput = el('input', 'event-time-input');
    endInput.type = 'time';
    endInput.step = 300;
    endInput.setAttribute('aria-label', 'End time');
    var lengthLabel = el('span', 'event-length');
    function syncTimes() {
        startInput.value = toHHMM(ev.start);
        endInput.value = toHHMM(ev.end);
        lengthLabel.textContent = formatDuration(ev.end - ev.start);
    }
    startInput.onchange = function() {
        var s = fromHHMM(startInput.value);
        if (s === null) return;
        var len = ev.end - ev.start;
        ev.start = clamp(s, 0, DAY_MIN - 5);
        ev.end = Math.min(DAY_MIN, ev.start + len);
        syncTimes();
        commitSchedule(entry);
    };
    endInput.onchange = function() {
        var e = fromHHMM(endInput.value);
        if (e === null) return;
        if (e === 0) e = DAY_MIN;
        if (e <= ev.start) e = Math.min(DAY_MIN, ev.start + SNAP_MIN);
        ev.end = e;
        syncTimes();
        commitSchedule(entry);
    };
    syncTimes();
    times.appendChild(startInput);
    times.appendChild(el('span', 'event-dash', '\u2013'));
    times.appendChild(endInput);
    times.appendChild(lengthLabel);
    pop.appendChild(times);

    var grid = el('div', 'swatches event-swatches');
    function addSwatch(name, color) {
        var b = el('button', 'swatch' + (color ? '' : ' swatch-none'));
        b.type = 'button';
        b.title = name;
        b.setAttribute('aria-label', 'Color: ' + name);
        if (color) b.style.setProperty('--swatch', color);
        b.setAttribute('aria-pressed', String((ev.color || '') === color));
        b.onclick = function() {
            if (color) ev.color = color;
            else delete ev.color;
            grid.querySelectorAll('.swatch').forEach(function(s) {
                s.setAttribute('aria-pressed', String(s === b));
            });
            commitSchedule(entry);
        };
        grid.appendChild(b);
    }
    addSwatch('Default', '');
    LABEL_COLORS.forEach(function(c) { addSwatch(c[0], c[1]); });
    pop.appendChild(grid);

    var actions = el('div', 'event-actions');
    var doneLabel = el('label', 'event-done');
    var doneBox = el('input');
    doneBox.type = 'checkbox';
    doneBox.checked = ev.done;
    doneBox.onchange = function() {
        ev.done = doneBox.checked;
        commitSchedule(entry);
    };
    doneLabel.appendChild(doneBox);
    doneLabel.appendChild(document.createTextNode('Done'));
    actions.appendChild(doneLabel);
    var del = createTextButton(ICONS.trash, 'Delete');
    del.classList.add('event-delete');
    var deleting = false;
    del.onclick = function() {
        deleting = true;
        closePopover();
        removeEvent(entry, ev);
    };
    actions.appendChild(del);
    pop.appendChild(actions);

    presentPopover(pop, anchor, '.event-title-input');
    title.select();
    openPopover.onClose = function() {
        if (deleting) return;
        if (!ev.title.trim() && entry.events.indexOf(ev) !== -1) {
            removeEvent(entry, ev, true);
        } else if (ev.title !== ev.title.trim()) {
            ev.title = ev.title.trim();
            commitSchedule(entry);
        }
        var block = document.querySelector('.entry-pane[data-entry-id="' + entry.id + '"] .tl-event[data-event-id="' + ev.id + '"], .entry-pane[data-entry-id="' + entry.id + '"] .agenda-row[data-event-id="' + ev.id + '"] .agenda-title');
        if (block && document.activeElement === document.body) block.focus();
    };
}

function buildSchedule(entry, pane) {
    normalizeSchedule(entry);
    pane.classList.add('is-schedule');
    var root = el('div', 'schedule');

    var head = el('div', 'schedule-head');
    var dateWrap = el('div', 'schedule-date-wrap');
    var dateBtn = el('button', 'schedule-date');
    dateBtn.type = 'button';
    dateBtn.title = 'Change the day this plan is for';
    var dateText = el('span', 'schedule-date-text');
    var relBadge = el('span', 'schedule-rel');
    dateBtn.appendChild(dateText);
    dateBtn.appendChild(relBadge);
    var dateInput = el('input', 'schedule-date-input');
    dateInput.type = 'date';
    dateInput.tabIndex = -1;
    dateInput.setAttribute('aria-label', 'Plan date');
    dateBtn.onclick = function() {
        dateInput.value = entry.date;
        if (dateInput.showPicker) {
            try {
                dateInput.showPicker();
                return;
            } catch (e) {
                dateInput.classList.add('visible');
            }
        }
        dateInput.classList.add('visible');
        dateInput.focus();
    };
    dateInput.onchange = function() {
        if (dateInput.value) setScheduleDate(entry, dateInput.value);
    };
    dateInput.onblur = function() {
        dateInput.classList.remove('visible');
    };
    dateWrap.appendChild(dateBtn);
    dateWrap.appendChild(dateInput);
    head.appendChild(dateWrap);

    var views = el('div', 'segmented');
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'View');
    [['day', 'Timeline'], ['list', 'List']].forEach(function(v) {
        var b = el('button', 'segmented-btn', v[1]);
        b.type = 'button';
        b.dataset.view = v[0];
        b.onclick = function() {
            entry.view = v[0];
            saveEntries();
            render();
        };
        views.appendChild(b);
    });
    head.appendChild(views);
    root.appendChild(head);

    var status = el('div', 'schedule-status');
    root.appendChild(status);

    var add = el('div', 'schedule-add');
    add.appendChild(createIcon(ICONS.plus));
    var addInput = el('input', 'schedule-add-input');
    addInput.type = 'text';
    addInput.placeholder = 'Add an event \u2014 9:30 Standup, 2-3pm Gym, Lunch at 12 for 1h';
    addInput.setAttribute('aria-label', 'Add an event');
    addInput.setAttribute('autocomplete', 'off');
    add.appendChild(addInput);
    root.appendChild(add);
    var hint = el('div', 'schedule-add-hint');
    hint.setAttribute('aria-live', 'polite');
    root.appendChild(hint);

    function updateHint() {
        var value = addInput.value.trim();
        hint.textContent = '';
        hint.classList.toggle('active', !!value);
        if (!value) {
            hint.textContent = 'Press Enter to add. Paste a list to add several at once. No time? It goes after your last event.';
            return;
        }
        var p = parseEventText(value);
        var t = resolveParsed(entry, p);
        hint.appendChild(el('strong', '', formatTime(t.start) + ' \u2013 ' + formatTime(t.end)));
        hint.appendChild(document.createTextNode('  ' + (p.title || 'Untitled') + (p.start === null ? '  (next free slot)' : '')));
    }

    function flash(ids) {
        ids.forEach(function(id) {
            var node = root.querySelector('[data-event-id="' + id + '"]');
            if (node) {
                node.classList.add('just-added');
                if (node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function addLines(lines) {
        var ids = [];
        lines.forEach(function(line) {
            var marker = /^\s*(?:(?:[-*\u2022]|\[[ xX]?\])\s*)+/.exec(line);
            var clean = marker ? line.slice(marker[0].length) : line;
            var ev = clean.trim() && addEventFromText(entry, clean);
            if (!ev) return;
            if (marker && /\[[xX]\]/.test(marker[0])) ev.done = true;
            ids.push(ev.id);
        });
        if (!ids.length) return;
        commitSchedule(entry);
        flash(ids);
    }

    addInput.onkeydown = function(e) {
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            if (!addInput.value.trim()) return;
            addLines([addInput.value]);
            addInput.value = '';
            updateHint();
        } else if (e.key === 'Escape' && addInput.value) {
            e.stopPropagation();
            addInput.value = '';
            updateHint();
        }
    };
    addInput.oninput = updateHint;
    addInput.onpaste = function(e) {
        var text = e.clipboardData && e.clipboardData.getData('text/plain');
        if (!text || !/\n/.test(text.trim())) return;
        e.preventDefault();
        addLines(text.split(/\r?\n/));
    };
    updateHint();

    var body = el('div', 'schedule-body');
    root.appendChild(body);

    var foot = el('div', 'schedule-foot');
    var copyBtn = createTextButton(ICONS.copy, 'Copy agenda', 'Copy this plan as text, e.g. for a standup message');
    copyBtn.onclick = function() {
        copyText(scheduleAsText(entry)).then(function() {
            showToast({ text: 'Agenda copied.' });
        }, function() {
            showToast({ text: 'Couldn\u2019t copy. Use the .txt export instead.' });
        });
    };
    var nextBtn = createTextButton(ICONS.arrowRight, 'Plan next day', 'Start a plan for the following day with this plan\u2019s unfinished events');
    nextBtn.onclick = function() { planNextDay(entry); };
    foot.appendChild(copyBtn);
    foot.appendChild(nextBtn);
    root.appendChild(foot);

    var drag = null;

    function renderStatus() {
        status.innerHTML = '';
        var state = scheduleState(entry);
        var chip = null;
        if (state.now) {
            chip = el('span', 'status-chip now');
            chip.appendChild(el('strong', '', 'Now'));
            chip.appendChild(document.createTextNode(' ' + (state.now.title || 'Untitled') + ' \u00b7 until ' + formatTime(state.now.end)));
        } else if (state.next) {
            var mins = state.next.start - nowMinutes();
            chip = el('span', 'status-chip');
            chip.appendChild(el('strong', '', 'Next'));
            chip.appendChild(document.createTextNode(' ' + (state.next.title || 'Untitled') + ' \u00b7 ' + (mins < 60 ? 'in ' + mins + 'm' : formatTime(state.next.start))));
        }
        if (chip) status.appendChild(chip);
        var total = entry.events.length;
        if (!total) {
            status.appendChild(el('span', 'status-summary', 'Nothing planned yet.'));
            return;
        }
        var planned = entry.events.reduce(function(sum, ev) { return sum + (ev.end - ev.start); }, 0);
        var done = entry.events.filter(function(ev) { return ev.done; }).length;
        status.appendChild(el('span', 'status-summary', total + (total === 1 ? ' event' : ' events') + ' \u00b7 ' + formatDuration(planned) + ' planned \u00b7 ' + done + '/' + total + ' done'));
    }

    function eventClasses(node, ev) {
        var today = dayOffset(entry.date) === 0, m = nowMinutes();
        node.classList.toggle('done', ev.done);
        node.classList.toggle('past', today && ev.end <= m);
        node.classList.toggle('current', today && !ev.done && ev.start <= m && ev.end > m);
        if (ev.color) node.style.setProperty('--ev', ev.color);
    }

    function doneToggle(ev) {
        var cb = el('input', 'event-check');
        cb.type = 'checkbox';
        cb.checked = ev.done;
        cb.title = ev.done ? 'Mark as not done' : 'Mark as done';
        cb.setAttribute('aria-label', 'Done: ' + (ev.title || 'Untitled'));
        cb.onchange = function() {
            ev.done = cb.checked;
            commitSchedule(entry);
        };
        return cb;
    }

    function renderTimeline() {
        var startH = 7, endH = 21;
        var today = dayOffset(entry.date) === 0, now = nowMinutes();
        entry.events.forEach(function(ev) {
            startH = Math.min(startH, Math.floor(ev.start / 60));
            endH = Math.max(endH, Math.ceil(ev.end / 60));
        });
        if (today) {
            startH = Math.min(startH, Math.floor(now / 60));
            endH = Math.max(endH, Math.floor(now / 60) + 1);
        }
        endH = Math.min(24, endH);
        var rangeStart = startH * 60, rangeEnd = endH * 60;
        function y(min) {
            return (min - rangeStart) / 60 * HOUR_PX;
        }

        var tl = el('div', 'timeline');
        tl.style.height = y(rangeEnd) + 'px';
        tl.style.setProperty('--hour', HOUR_PX + 'px');
        for (var h = startH; h <= endH; h++) {
            var label = el('span', 'tl-hour', formatHour(h));
            label.style.top = y(h * 60) + 'px';
            tl.appendChild(label);
        }
        var layer = el('div', 'tl-events');
        tl.appendChild(layer);

        function place(node, ev, col, cols) {
            node.style.top = y(ev.start) + 'px';
            node.style.height = Math.max(20, y(ev.end) - y(ev.start) - 2) + 'px';
            if (cols !== undefined) {
                node.style.left = 'calc(' + (col / cols * 100) + '% + 2px)';
                node.style.width = 'calc(' + (100 / cols) + '% - 4px)';
            }
            node.classList.toggle('short', ev.end - ev.start < 45);
            var time = node.querySelector('.tl-time');
            if (time) time.textContent = formatRange(ev);
        }

        layoutEvents(entry.events).forEach(function(item) {
            var ev = item.ev;
            var node = el('div', 'tl-event');
            node.dataset.eventId = ev.id;
            node.tabIndex = 0;
            node.setAttribute('role', 'button');
            node.setAttribute('aria-label', (ev.title || 'Untitled') + ', ' + formatRange(ev) + (ev.done ? ', done' : ''));
            eventClasses(node, ev);
            node.appendChild(doneToggle(ev));
            var text = el('div', 'tl-text');
            text.appendChild(el('span', 'tl-title', ev.title || 'Untitled'));
            text.appendChild(el('span', 'tl-time'));
            node.appendChild(text);
            var grip = el('div', 'tl-resize');
            grip.title = 'Drag to change the end time';
            node.appendChild(grip);
            node.onkeydown = function(e) {
                if (e.target !== node) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    showEventEditor(entry, ev, node);
                } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault();
                    var step = e.key === 'ArrowUp' ? -SNAP_MIN : SNAP_MIN;
                    if (e.shiftKey) {
                        ev.end = clamp(ev.end + step, ev.start + SNAP_MIN, DAY_MIN);
                    } else {
                        var len = ev.end - ev.start;
                        ev.start = clamp(ev.start + step, 0, DAY_MIN - len);
                        ev.end = ev.start + len;
                    }
                    commitSchedule(entry);
                    var again = root.querySelector('.tl-event[data-event-id="' + ev.id + '"]');
                    if (again) again.focus();
                } else if (e.key === 'Delete') {
                    e.preventDefault();
                    removeEvent(entry, ev);
                }
            };
            place(node, ev, item.col, item.cols);
            node._ev = ev;
            layer.appendChild(node);
        });

        if (today) {
            var line = el('div', 'tl-now');
            line.style.top = y(now) + 'px';
            line.setAttribute('aria-hidden', 'true');
            tl.appendChild(line);
        }

        function minuteAt(clientY) {
            return rangeStart + (clientY - layer.getBoundingClientRect().top) / HOUR_PX * 60;
        }

        layer.onpointerdown = function(e) {
            if (e.button !== 0 || e.target.closest('input')) return;
            if (openPopover) {
                closePopover();
                e.preventDefault();
                return;
            }
            var node = e.target.closest('.tl-event');
            drag = { id: e.pointerId, y0: e.clientY, moved: false, node: node };
            if (node) {
                drag.ev = node._ev;
                drag.mode = e.target.closest('.tl-resize') ? 'resize' : 'move';
                drag.start = drag.ev.start;
                drag.end = drag.ev.end;
                if (e.pointerType === 'mouse' || drag.mode === 'resize') e.preventDefault();
            } else {
                drag.mode = 'create';
                drag.anchor = clamp(Math.floor(minuteAt(e.clientY) / SNAP_MIN) * SNAP_MIN, rangeStart, rangeEnd - SNAP_MIN);
                e.preventDefault();
            }
            try {
                layer.setPointerCapture(e.pointerId);
            } catch (err) {
                drag.capture = false;
            }
        };

        layer.onpointermove = function(e) {
            if (!drag || e.pointerId !== drag.id) return;
            var dy = e.clientY - drag.y0;
            if (!drag.moved && Math.abs(dy) < 4) return;
            if (!drag.moved) {
                drag.moved = true;
                pane._dragging = true;
                root.classList.add('dragging');
                if (drag.node) drag.node.classList.add('dragging');
            }
            var delta = snapMinutes(dy / HOUR_PX * 60);
            if (drag.mode === 'move') {
                var len = drag.end - drag.start;
                drag.ev.start = clamp(drag.start + delta, rangeStart, rangeEnd - len);
                drag.ev.end = drag.ev.start + len;
                place(drag.node, drag.ev);
            } else if (drag.mode === 'resize') {
                drag.ev.end = clamp(drag.end + delta, drag.ev.start + SNAP_MIN, rangeEnd);
                place(drag.node, drag.ev);
            } else {
                var cur = clamp(snapMinutes(minuteAt(e.clientY)), rangeStart, rangeEnd);
                var ghostEv = {
                    start: Math.min(drag.anchor, cur),
                    end: Math.max(Math.min(drag.anchor, cur) + SNAP_MIN, Math.max(drag.anchor + SNAP_MIN, cur))
                };
                if (!drag.ghost) {
                    drag.ghost = el('div', 'tl-event tl-ghost');
                    drag.ghost.appendChild(el('span', 'tl-time'));
                    drag.ghost.style.left = '2px';
                    drag.ghost.style.right = '2px';
                    layer.appendChild(drag.ghost);
                }
                drag.ghostEv = ghostEv;
                place(drag.ghost, ghostEv);
            }
        };

        function endDrag(e, cancelled) {
            if (!drag || e.pointerId !== drag.id) return;
            var d = drag;
            drag = null;
            pane._dragging = false;
            root.classList.remove('dragging');
            if (cancelled) {
                if (d.ev) {
                    d.ev.start = d.start;
                    d.ev.end = d.end;
                }
                render();
                return;
            }
            if (d.mode === 'create') {
                var span = d.moved && d.ghostEv ? d.ghostEv : { start: d.anchor, end: Math.min(rangeEnd, d.anchor + DEFAULT_EVENT_MIN) };
                var ev = { id: newEventId(), start: span.start, end: Math.max(span.end, span.start + SNAP_MIN), title: '', done: false };
                entry.events.push(ev);
                commitSchedule(entry);
                var created = root.querySelector('.tl-event[data-event-id="' + ev.id + '"]');
                if (created) showEventEditor(entry, ev, created);
            } else if (d.moved) {
                commitSchedule(entry);
            } else if (d.node) {
                showEventEditor(entry, d.ev, d.node);
            }
        }
        layer.onpointerup = function(e) { endDrag(e, false); };
        layer.onpointercancel = function(e) { endDrag(e, true); };

        body.appendChild(tl);
    }

    function renderList() {
        var list = el('div', 'agenda');
        if (!entry.events.length) {
            list.appendChild(el('p', 'agenda-empty', 'No events yet. Add one above.'));
        }
        var prevEnd = null;
        entry.events.forEach(function(ev) {
            if (prevEnd !== null && ev.start - prevEnd >= SNAP_MIN) {
                list.appendChild(el('div', 'agenda-gap', formatDuration(ev.start - prevEnd) + ' free'));
            }
            prevEnd = prevEnd === null ? ev.end : Math.max(prevEnd, ev.end);
            var row = el('div', 'agenda-row');
            row.dataset.eventId = ev.id;
            eventClasses(row, ev);
            row.appendChild(doneToggle(ev));
            var time = el('span', 'agenda-time');
            time.appendChild(el('span', '', formatTime(ev.start)));
            time.appendChild(el('span', 'agenda-end', formatTime(ev.end)));
            row.appendChild(time);
            var titleBtn = el('button', 'agenda-title', ev.title || 'Untitled');
            titleBtn.type = 'button';
            titleBtn.title = 'Edit event';
            titleBtn.onclick = function() { showEventEditor(entry, ev, titleBtn); };
            row.appendChild(titleBtn);
            row.appendChild(el('span', 'agenda-length', formatDuration(ev.end - ev.start)));
            list.appendChild(row);
        });
        body.appendChild(list);
    }

    function render() {
        dateText.textContent = longDateLabel(entry.date);
        var rel = relativeDayLabel(entry.date);
        relBadge.textContent = rel;
        relBadge.hidden = !rel;
        views.querySelectorAll('.segmented-btn').forEach(function(b) {
            b.setAttribute('aria-pressed', String(b.dataset.view === entry.view));
        });
        renderStatus();
        body.innerHTML = '';
        body.className = 'schedule-body view-' + entry.view;
        if (entry.view === 'list') renderList();
        else renderTimeline();
    }

    pane._renderSchedule = function() {
        if (!pane._dragging) render();
    };
    pane._afterMount = function() {
        var target = root.querySelector('.tl-now') || root.querySelector('.tl-event, .agenda-row');
        if (!target) return;
        var offset = target.getBoundingClientRect().top - root.getBoundingClientRect().top;
        if (offset > root.clientHeight * 0.6) root.scrollTop = offset - root.clientHeight / 3;
    };
    render();
    return root;
}

function scheduleTick() {
    var today = dateKey(), m = nowMinutes();
    if (lastTickDate === today && m !== lastTickMinute) {
        entries.forEach(function(entry) {
            if (!isSchedule(entry) || entry.date !== today) return;
            entry.events.forEach(function(ev) {
                if (ev.done || ev.start <= lastTickMinute || ev.start > m) return;
                showToast({
                    text: 'Starting now: ' + (ev.title || 'Untitled'),
                    detail: formatRange(ev),
                    actionLabel: entries[current] === entry ? '' : 'Open',
                    onAction: function() {
                        var idx = entries.indexOf(entry);
                        if (idx !== -1) openEntry(idx);
                    },
                    timeout: 20000
                });
            });
        });
    }
    var changed = lastTickMinute !== m || lastTickDate !== today;
    lastTickDate = today;
    lastTickMinute = m;
    if (!changed) return;
    entries.forEach(function(entry) {
        if (!isSchedule(entry)) return;
        updateEntryPreview(entry);
        renderSchedulePanes(entry);
    });
}

setInterval(scheduleTick, 15000);

var entryList = document.getElementById("entry-list"),
    entryContent = document.getElementById("entry-content"),
    entryContentStorage = document.getElementById("entry-content-storage"),
    fileInput = document.getElementById("file-input"),
    newEntryButton = document.getElementById("new-entry-button"),
    noteCount = document.getElementById("note-count"),
    entries = [],
    current = -1,
    nextEntryId = 0;

newEntryButton.appendChild(createIcon(ICONS.plus));
newEntryButton.appendChild(document.createTextNode('New note'));
var newScheduleButton = document.getElementById('new-schedule-button');
newScheduleButton.appendChild(createIcon(ICONS.calendar));
newScheduleButton.appendChild(document.createTextNode('Schedule'));
newScheduleButton.addEventListener('click', createSchedule);

var collapseButton = createIconButton(ICONS.panel, 'Hide notes list');
collapseButton.title = 'Hide notes list (Ctrl+\\)';
collapseButton.onclick = toggleSidebar;
document.querySelector('.sidebar-header').appendChild(collapseButton);
document.querySelector('.drawer-scrim').onclick = closeDrawer;

var footer = document.querySelector('.sidebar-footer');
var saveDbButton = createTextButton(ICONS.download, 'Back up', 'Save all notes to a file');
var loadDbButton = createTextButton(ICONS.upload, 'Restore', 'Load notes from a backup file');
var themeButton = createIconButton(ICONS.palette, 'Theme and background');
themeButton.className += ' theme-btn';
themeButton.onclick = function() { showThemePopover(themeButton); };
var helpButton = createIconButton(ICONS.help, 'Help and shortcuts');
footer.appendChild(saveDbButton);
footer.appendChild(loadDbButton);
footer.appendChild(themeButton);
footer.appendChild(helpButton);

function showHelpOverlay() {
    var returnFocus = document.activeElement;
    var overlay = document.createElement('div');
    overlay.className = 'help-overlay';

    var card = document.createElement('div');
    card.className = 'help-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'help-title');

    var heading = document.createElement('h2');
    heading.id = 'help-title';
    heading.textContent = 'How it works';
    card.appendChild(heading);

    var closeBtn = createIconButton(ICONS.close, 'Close');
    closeBtn.className += ' help-close';
    closeBtn.onclick = function() { close(); };
    card.appendChild(closeBtn);

    function kbd(text) {
        var k = document.createElement('kbd');
        k.textContent = text;
        return k;
    }

    var list = document.createElement('dl');
    list.className = 'help-list';
    var tips = [
        ['Saving', ['Notes save in this browser as you type and are still here after you close the tab or restart. They stay on this device; use Back up to move them to another one.']],
        ['Backups', ['Back up saves every note to a file. Restore loads that file again, including backups made with the bookmarklet.']],
        ['Rename', ['Click the title of the open note, or double-click a note in the list.']],
        ['Schedules', ['Click ', kbd('Schedule'), ' to plan a day. Type events like ', kbd('9:30 Standup'), ', ', kbd('2-3pm Gym'), ' or ', kbd('Lunch at 12 for 1h'), ' and press ', kbd('Enter'), '; paste several lines to add them all. Drag an event to move it, drag its bottom edge to resize, and click or drag on empty time to add one. Events starting now pop up a reminder while this tab is open.']],
        ['Lists', ['Start a line with ', kbd('[ ]'), ' or ', kbd('[x]'), ' and a space for a checkbox, or ', kbd('*'), ' or ', kbd('-'), ' and a space for a bullet. ', kbd('Enter'), ' adds the next item; ', kbd('Enter'), ' on an empty item ends the list. ', kbd('Ctrl'), ' ', kbd('\u2191'), ' / ', kbd('\u2193'), ' moves a checkbox line.']],
        ['Arrange', ['Drag notes in the list to reorder them. Drag one onto the editor to open it side by side, and drag a pane\u2019s title to move it.']],
        ['Colors', ['Click the dot beside a title to set the note\u2019s label and page color.']],
        ['Export', ['The page icon beside a title saves that note as a .txt file.']],
        ['Appearance', ['The palette button at the bottom of the list changes the theme and the background. Your choices are saved with your notes.']],
        ['Focus', [kbd('Ctrl'), ' ', kbd('\\'), ' hides or shows the notes list.']]
    ];
    tips.forEach(function(tip) {
        var dt = document.createElement('dt');
        dt.textContent = tip[0];
        var dd = document.createElement('dd');
        tip[1].forEach(function(part) {
            dd.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
        });
        list.appendChild(dt);
        list.appendChild(dd);
    });
    card.appendChild(list);

    var footerP = document.createElement('p');
    footerP.className = 'help-footer';
    var link = document.createElement('a');
    link.href = 'https://github.com/pwillia7/Text_Bookmarklet';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'project page on GitHub';
    footerP.appendChild(document.createTextNode('Source and issues: '));
    footerP.appendChild(link);
    card.appendChild(footerP);

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    closeBtn.focus();

    function close() {
        overlay.remove();
        document.removeEventListener('keydown', onKeyDown);
        if (returnFocus && document.body.contains(returnFocus)) returnFocus.focus();
    }
    function onKeyDown(e) {
        if (e.key === 'Escape') close();
        trapFocus(card, e);
    }
    document.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('mousedown', function(event) {
        if (event.target === overlay) close();
    });
}

helpButton.addEventListener('click', showHelpOverlay);

function createNote() {
    var newEntry = addNewEntry("Untitled");
    current = entries.length - 1;
    updateEntryList();
    closeDrawer();
    var pane = clearAndLoadEntry(newEntry);
    var titleSpan = pane.querySelector('.pane-title-text');
    if (titleSpan && titleSpan._rename) {
        titleSpan._rename();
    }
}

newEntryButton.addEventListener('click', createNote);

loadDbButton.addEventListener('click', function() {
    fileInput.value = '';
    fileInput.click();
    fileInput.onchange = function(e) {
        var file = e.target.files[0];
        if (file) {
            var reader = new FileReader();
            reader.onload = function(event) {
                var parsed;
                try {
                    parsed = JSON.parse(event.target.result);
                } catch (e) {
                    showToast({ text: 'That file isn\u2019t a notes backup', timeout: 6000 });
                    return;
                }
                var list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.entries) ? parsed.entries : null;
                if (!list) {
                    showToast({ text: 'That file isn\u2019t a notes backup', timeout: 6000 });
                    return;
                }
                entryContentStorage.value = JSON.stringify(list);
                loadEntries();
                persistEntries();
                showToast({ text: 'Restored ' + list.length + (list.length === 1 ? ' note' : ' notes'), timeout: 4000 });
            };
            reader.readAsText(file);
        }
    };
});

saveDbButton.addEventListener('click', function() {
    var content = entryContentStorage.value,
        blob = new Blob([content], {type: 'text/plain;charset=utf-8'}),
        a = document.createElement('a'),
        date = new Date(),
        dateString = date.toISOString().split('T')[0];

    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = 'notes_database_' + dateString + '.txt';
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
});

entryContent.addEventListener('dragenter', function(event) {
    if (event.dataTransfer.types.indexOf('entry-index') !== -1) {
        entryContent.classList.add('drop-target');
    }
});

entryContent.addEventListener('dragleave', function(event) {
    if (!event.relatedTarget || !entryContent.contains(event.relatedTarget)) {
        entryContent.classList.remove('drop-target');
    }
});

entryContent.ondragover = function(event) {
    event.preventDefault();
};

entryContent.ondrop = function(event) {
    event.preventDefault();
    var targetPane = event.target.closest('.entry-pane');
    if (!targetPane) return;
    var sourcePaneId = event.dataTransfer.getData("pane-id");
    var targetPaneId = targetPane.dataset.entryId;
    if (sourcePaneId && targetPaneId && sourcePaneId !== targetPaneId) {
        reorderPanes(sourcePaneId, targetPaneId);
    }
};

entryContent.addEventListener('drop', function(event) {
    event.preventDefault();
    entryContent.classList.remove('drop-target');
    var entryIndex = event.dataTransfer.getData("entry-index");
    if (entryIndex !== '') {
        var entryToSplit = entries[parseInt(entryIndex)];
        splitPane(entryContent, entryToSplit);
    }
});

entryContent.addEventListener('input', function(event) {
    var editable = event.target.closest('.content-editable');
    if (editable) {
        ensureDivWrapper(editable);
        if (event.inputType === 'insertParagraph' && pendingListKind) {
            continueList(editable, pendingListKind);
        } else if (event.inputType === 'insertText') {
            autoFormatLine(editable);
        }
        pendingListKind = null;
        savePaneContent();
    }
});

entryList.ondragover = function(event) {
    event.preventDefault();
};

window.addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', function() {
    if (document.hidden) flushSave();
    else reloadIfStale();
});
window.addEventListener('focus', reloadIfStale);

MOBILE_QUERY.addEventListener('change', function() {
    document.body.classList.remove('drawer-open', 'sidebar-collapsed');
});

document.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
    } else if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) {
        closeDrawer();
    }
});

entryContent.addEventListener('keydown', function(e) {
    if (e.target.closest && !e.target.closest('.content-editable')) return;
    if (e.ctrlKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        var selection = window.getSelection();
        if (selection.rangeCount === 0) return;
        var range = selection.getRangeAt(0);
        var currentNode = range.startContainer;
        var currentElement = currentNode.nodeType === Node.ELEMENT_NODE ? currentNode : currentNode.parentElement;
        var isCheckboxLine = currentElement.nodeName === "INPUT" || (currentElement.nodeName === "DIV" && currentElement.querySelector('input[type="checkbox"]'));
        if (!isCheckboxLine) return;
        var currentDiv = currentElement.nodeName === "INPUT" ? currentElement : currentElement.closest('div');
        var siblingDiv = e.key === "ArrowUp" ? currentDiv.previousElementSibling : currentDiv.nextElementSibling;
        if (siblingDiv && (siblingDiv.querySelector('input[type="checkbox"]') || siblingDiv.nodeName === "INPUT")) {
            e.preventDefault();
            var movedDiv = moveCheckboxLine(currentDiv, siblingDiv, e.key);
            setCursorToEnd(movedDiv);
        }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        pendingListKind = null;
        var editable = e.target.closest('.content-editable');
        var line = editable && getCaretLine(editable);
        var kind = line && lineKind(line);
        if (kind) {
            if (lineIsEmptyItem(line, kind)) {
                e.preventDefault();
                line.innerHTML = '<br>';
                placeCaret(line, 0);
                savePaneContent();
            } else {
                pendingListKind = kind;
            }
        }
    }
    if (e.key === 'Tab') {
        e.preventDefault();
        document.execCommand('insertHTML', false, '&nbsp;&nbsp;&nbsp;&nbsp;');
    }
});

document.execCommand('defaultParagraphSeparator', false, 'div');

initBackdrop(document.getElementById('backdrop'), themePalette);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshBackdropColors);

readSnapshot().catch(function(e) {
    console.error('Error reading saved notes:', e);
    return null;
}).then(function(snapshot) {
    if (snapshot) {
        applySnapshot(snapshot);
    } else {
        loadEntries();
    }
    scheduleTick();
    requestPersistence();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('/sw.js').catch(function(e) {
        console.warn('Offline support unavailable:', e);
    });
}
