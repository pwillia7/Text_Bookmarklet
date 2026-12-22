# Notes (web app)

**Live: [notes-web-five-blush.vercel.app](https://notes-web-five-blush.vercel.app)**

The [Notes bookmarklet](../README.md) as a normal website you can deploy to Vercel. Your notes are kept in the browser's IndexedDB storage for the site, so they're still there after you close the tab or restart your computer.

## What's different from the bookmarklet

| | Bookmarklet | Web app |
|---|---|---|
| Where notes live | The page address (`#…`) and `window.name`. Lost unless you bookmark the page after every session | IndexedDB on the site's domain. Saved as you type, and the browser is asked to keep it as persistent storage |
| Several tabs | Each tab is a separate copy | Tabs stay in sync: a tab picks up the other tab's changes when you switch to it |
| Last open note | Always opens the first note | Reopens the note you had open |
| Offline | n/a | Works offline after the first visit (service worker) and can be installed as an app |
| Formatting | Checkboxes and bullets | Also headings, quotes, bold, italic, strikethrough, links and nested lists (see below) |
| Undo | The browser's, which can skip over list shortcuts | Its own history: every shortcut, paste and indent undoes in one step |
| Pasting | Keeps the source page's fonts and colors | Keeps bold, links, headings and lists; drops fonts and colors |
| Backgrounds | No | Animated WebGPU backgrounds, with a still fallback |
| Build | One `data:` URL with strict rules (ASCII only, no `//` comments, `#` escaped) | Vite, ordinary ES modules |

The bookmarklet's other features carry over unchanged: notes, schedules, split panes, colors, themes, backups and help.

### Moving notes from the bookmarklet

In the bookmarklet, click **Back up**. In the web app, click **Restore** and choose that file.

Notes stay on one device and in one browser. **Back up** and **Restore** move them between devices. Clearing the site's data in your browser deletes them.

## Formatting

Type these at the start of a line, followed by a space:

| Type | For |
|---|---|
| `[ ]` or `[]` | Checkbox (`[x]` for a ticked one) |
| `*` or `-` | Bullet |
| `#`, `##`, `###` | Heading |
| `>` | Quote |

- **Bold, italic, strikethrough:** type `**bold**`, `*italic*` or `~~strikethrough~~`, or select text and press Ctrl+B, Ctrl+I or Ctrl+Shift+X.
- **Undoing a shortcut:** press Backspace straight after it fires. Backspace at the start of a line removes its formatting a layer at a time before joining it to the line above.
- **Lists:** Tab and Shift+Tab move an item, or every selected line, in and out. Enter on an empty item moves it out a level, then ends the list.
- **Links:** an http or https address becomes a link when you type a space after it or paste it. Pasting a link over selected text links that text. Ctrl+click (⌘-click on a Mac) opens a link.
- **Export:** the .txt export writes headings, quotes, bold, italic, strikethrough and links in markdown.

The editor code is in `src/editor/`: `markup.js` cleans and converts note HTML (loading, saving, export, paste), `history.js` is the undo history and `index.js` handles typing. Saved notes keep checkboxes as `[ ]`/`[x]` text, so backups still load in the bookmarklet; it shows headings, quotes and indents as plain lines.

## Backgrounds

Click the palette button at the bottom of the notes list. Next to the themes you can pick a background:

- **Mesh**: soft color fields drifting around the screen
- **Aurora**: rippling curtains of light
- **Marble**: ink folded into water
- **Bokeh**: soft out-of-focus discs of light drifting upward

You can also set:

- **Colors**: *Match theme* or one of four palettes
- **Speed**: 0 makes the background still
- **Strength**
- **Note opacity**: how much background shows through the notes
- **Animate**
- **Cursor**: how strongly the background reacts to the cursor, from Off to 200%. Mesh bulges around the cursor, Aurora bends toward it, Marble swirls, and Bokeh discs grow and drift aside. Faster movement makes it stronger

The backgrounds are fragment shaders in `src/backdrop/shaders/`, run with [vgpu](https://vgpu.sh) on WebGPU. They render at 1× pixel density and 30 fps, stop while the tab is hidden, and hold still (ignoring the cursor) when your system asks for reduced motion or animation is off. vgpu only loads once you turn a background on. In browsers without WebGPU, the background is a still CSS gradient in the same colors.

## Materials

In the same Appearance popover, **Material** turns the interface into a lit desk. The notes list, panes, toolbars, buttons and the boundaries between panes become physical surfaces under one lamp:

- **Paper**: warm stationery sheets with fibres, a second leaf underneath, curled corners and soft shadows
- **Glass**: frosted panes with no visible edge, softly showing what lies behind them; raised buttons catch the light; neighbouring panes pull toward each other where you hold their boundary
- **Metal**: graphite plates in a brushed-metal instrument, recessed controls, engraved lines and an indicator lamp on the note you are in. Always dark
- **Plastic**: warm beige moulded plastic, raised keycaps with real travel, notes as recessed label inserts
- **Classic**: the app as it was

**Font** (under the themes) sets the typeface. *Match material* uses Literata on Paper, Inter on Glass, IBM Plex (with monospaced titles) on Metal, Rubik on Plastic and the system fonts on Classic. You can also choose any of them, or Plex Mono, directly. The fonts are bundled with the app, so they work offline.

A new install starts with the Spring theme, Paper and the Bokeh background in the Ocean colours, at speed 1×, strength 70%, note opacity 40%, animated, with the cursor at 100%. Saved settings are kept.

**Light** picks a warm desk lamp or a cooler studio light. In focus mode (Ctrl+\\) the light gathers into a pool on the note you are in and the rest of the room dims. **In focus, light follows your writing** lets the pool follow the paragraph you're writing. It moves only after you pause, and only when you move a few lines.

Panes can now be resized by dragging the boundary between them. The boundary also works from the keyboard: arrow keys move it, Shift+arrows move it further, Home and End go to the limits, and Enter or a double-click makes the panes equal. A note dragged from the list lifts off it, and a gap opens where it will land. Panes spring into place when they open, close or change places.

Text is always real HTML on top of the rendering, so editing, selection, spellcheck and screen readers work as before.

- Turn it off: choose **Classic**, or add `?material=off` to the address.
- Try a material for one visit: `?material=glass` (or `paper`, `metal`, `plastic`). The earlier names `analog` and `retro` still work.
- Force the CSS versions, without WebGPU: `?gpu=0`. Browsers without WebGPU get these automatically.
- Force a quality tier: `?quality=low` or `?quality=high`.

How it is built, and why, is in [docs/material-workspace.md](docs/material-workspace.md).

## Development

```bash
cd web
npm install
npm run dev       # http://localhost:5173
npm run build     # writes dist/
npm run preview   # serves dist/
```

`shader-preview.html` (dev server only, not deployed) renders every shader in every palette to offscreen targets. Use it when tuning shaders: `npm run dev`, then open `/shader-preview.html`.

## Deploying to Vercel

The app is a static site (Vite preset), so there are no servers, environment variables or storage to set up.

The live site is the Vercel project `notes-web`. It isn't connected to GitHub yet, so pushes don't deploy. Deploy from this folder instead:

```bash
cd web
vercel          # preview deployment
vercel --prod   # production (notes-web-five-blush.vercel.app)
```

To deploy on every push, add a GitHub login connection to your Vercel account, then run `vercel git connect` here. In the project settings, keep **Root Directory** set to `web`.

To deploy your own copy, use the button, or run `vercel` in `web/` and accept the defaults.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fpwillia7%2FText_Bookmarklet%2Ftree%2Fmain%2Fweb&project-name=notes)
