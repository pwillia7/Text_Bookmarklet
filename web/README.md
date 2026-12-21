# Notes (web app)

The [Notes bookmarklet](../README.md) as a normal website you can deploy to Vercel. Your notes are kept in the browser's IndexedDB storage for the site, so they're still there after you close the tab or restart your computer.

## What's different from the bookmarklet

| | Bookmarklet | Web app |
|---|---|---|
| Where notes live | The page address (`#…`) and `window.name`. Lost unless you bookmark the page after every session | IndexedDB on the site's domain. Saved as you type, and the browser is asked to keep it as persistent storage |
| Several tabs | Each tab is a separate copy | Tabs stay in sync: a tab picks up the other tab's changes when you switch to it |
| Last open note | Always opens the first note | Reopens the note you had open |
| Offline | n/a | Works offline after the first visit (service worker) and can be installed as an app |
| Backgrounds | No | Animated WebGPU backgrounds, with a still fallback |
| Build | One `data:` URL with strict rules (ASCII only, no `//` comments, `#` escaped) | Vite, ordinary ES modules |

The bookmarklet's other features carry over unchanged: notes, schedules, split panes, checkboxes and bullets, colors, themes, backups and help.

### Moving notes from the bookmarklet

In the bookmarklet, click **Back up**. In the web app, click **Restore** and choose that file.

Notes stay on one device and in one browser. **Back up** and **Restore** move them between devices. Clearing the site's data in your browser deletes them.

## Backgrounds

Click the palette button at the bottom of the notes list. Next to the themes you can pick a background:

- **Mesh**: soft color fields drifting around the screen
- **Aurora**: rippling curtains of light
- **Marble**: ink folded into water
- **Contours**: a slowly shifting topographic map

You can also set:

- **Colors**: *Match theme* or one of four palettes
- **Speed**: 0 makes the background still
- **Strength**
- **Note opacity**: how much background shows through the notes
- **Animate**

The backgrounds are fragment shaders in `src/backdrop/shaders/`, run with [vgpu](https://vgpu.sh) on WebGPU. They render at 1× pixel density and 30 fps, stop while the tab is hidden, and hold still when your system asks for reduced motion. vgpu only loads once you turn a background on. In browsers without WebGPU, the background is a still CSS gradient in the same colors.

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

- **From this folder:** `cd web && vercel` (preview), then `vercel --prod`.
- **From GitHub:** import the repo in Vercel and set **Root Directory** to `web`. Every push to `main` deploys.
