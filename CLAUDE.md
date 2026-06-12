# Stamp — CLAUDE.md

A Brave/Chromium (Manifest V3) browser extension that turns any region of a web
page into an aesthetic **postage stamp** screenshot — perforated edges, a postmark
cancellation, vines & flowers, a random denomination, and randomized colour
pairings. Output is a transparent PNG saved to `Downloads/stamps/`.

## Current state

Working, single-author local project. **Not yet built/bundled** — it's plain
MV3 with no build step, no npm dependencies, no framework. Load it unpacked.

## Folder structure

```
stamp-extension/
├── manifest.json     # MV3 manifest: permissions, action, hotkey, options page
├── background.js     # Service worker: captureVisibleTab + downloads.download
├── content.js        # Region select, the stamp RENDERER, the live preview UI
├── options.html      # Settings page markup
├── options.js        # Settings page logic (chrome.storage.local)
├── icons/            # Toolbar icons (16/48/128 PNG, generated via .NET)
├── README.md         # User-facing install + usage docs
└── CLAUDE.md         # This file
```

All rendering logic lives in `content.js` (~777 lines). It runs in a Shadow DOM
overlay so the host page's CSS can't interfere. There is **no** offscreen
document — capture happens in the background worker, all cropping/rendering
happens in the content script's own canvases.

## How to run (no build step)

1. Open `brave://extensions` (or `chrome://extensions`).
2. Enable **Developer mode** (top-right).
3. **Load unpacked** → select this folder
   (`C:\Users\vedan\OneDrive\Desktop\stamp-extension`).
4. After any code change, click **Reload** (⟳) on the Stamp card.

Use: click the toolbar icon or press **Alt+Shift+S** → drag a region → tweak in
the preview (style tabs, price toggle, 🎲 shuffle) → **Save** to `Downloads/stamps/`.

## Testing / verification

No automated test suite. Verification was done by:
- `node --check content.js background.js options.js` for syntax.
- A throwaway headless-Chrome harness that extracts the render functions from
  `content.js` (everything between `function makeRng` and `// ---------- UI / flow`),
  renders sample stamps to PNG, and screenshots them for visual review. The
  harness files (`_mkharness.js`, `_test_*.html/png`) are **not** committed —
  regenerate them if needed. Chrome path used:
  `C:\Program Files\Google\Chrome\Application\chrome.exe` with
  `--headless=new --screenshot=... --virtual-time-budget=3000`.

## Manifest / permissions

- `manifest_version: 3`, `version: 1.0.0`
- Permissions: `activeTab`, `scripting`, `downloads`, `storage`
- No host permissions (capture works on the active tab after the action click via
  `activeTab`).
- `action` has **no** `default_popup` → clicking the icon fires
  `chrome.action.onClicked`, which injects `content.js` and starts capture.
- Command: `_execute_action` bound to **Alt+Shift+S**.
- `options_ui` → `options.html` (open_in_tab).

## Architecture / flow

1. `background.js` `chrome.action.onClicked` (or hotkey) → `scripting.executeScript`
   injects `content.js` (idempotent via `window.__stampLoaded`), then sends
   `STAMP_START`.
2. `content.js` shows a Shadow-DOM drag-select overlay. On mouseup it hides the
   overlay, waits 2 rAFs, and asks the worker for pixels.
3. Worker `captureVisibleTab({format:"png"})` → returns a data URL
   (`STAMP_CAPTURE`).
4. Content script crops the region (accounting for `devicePixelRatio`) and renders
   the stamp on canvas (`renderStamp`).
5. Live preview modal: Vintage / Clean-modern tabs, "Show denomination" checkbox,
   🎲 Shuffle (re-rolls the seed), Save.
6. Save → `STAMP_SAVE` → `chrome.downloads.download({filename:"<subfolder>/stamp-...png", conflictAction:"uniquify"})`.

## Renderer specifics (content.js)

- Seeded RNG (`makeRng`, mulberry32) → a seed fully determines a stamp; Shuffle
  bumps the seed.
- **Colour palettes** (curated to pair well): `PAPERS` (cream, rose, sage, mist)
  × `INKS` (sepia, navy, oxblood, forest) = 16 base combos. Ink drives postmark,
  text, borders, vines, stains.
- **Postmark circle** holds it all: website domain on the top arc, full date on
  the bottom arc, **time to the second** in the center, plus wavy "killer" lines.
  Arc text drawn char-by-char around the circle (`drawArcText`).
- **Vines & flowers** along the bottom frame (`drawVine`): waving stem, veined
  teardrop leaves, 5-petal flowers, end-curl tendrils.
- **Denomination** (random price like `15¢`, `₹42`, `$1.20`) placed in the corner
  **opposite** the postmark (they no longer collide).
- Perforations punched with `destination-out`; soft silhouette-accurate drop
  shadow composited last; output PNG is transparent.
- Vintage adds: sepia photo wash, paper grain (procedural noise tile), corner ✦
  ornaments, coffee-ring + ink-speck stains, edge vignette. Clean-modern is the
  same palette but crisp (no grain/stains, lighter vine).

## Settings (options page → chrome.storage.local)

- `subfolder` (default `"stamps"`) — download subfolder under Downloads; supports
  nesting like `personal/stamps`. Sanitized by `cleanFolder()`.
- `showPrice` (default `true`) — default denomination visibility (also toggleable
  per-capture).
- `defaultStyle` (default `"vintage"`) — `"vintage"` | `"modern"`.

## Known constraints

- Extensions can only write through the download system → files land under
  **Downloads**, not an arbitrary Desktop path. To target `Desktop\personal\stamps`,
  change Brave's download location at `brave://settings/downloads`.
- Cannot run on `brave://`/`chrome://` internal pages, the Web Store, or the new
  tab page. `file://` pages need file access granted.
- Captures only the **visible** viewport — scroll the target into view first.

## Dependencies / versions

None. Pure JS + Canvas 2D. Icons were generated with PowerShell `System.Drawing`.
Node is only used ad-hoc for `--check` syntax validation.
