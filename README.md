# Stamp 📮

A Brave/Chromium extension that turns any region of a web page into a beautiful
**postage stamp** — perforated edges, an aged paper grain, a circular postmark
cancellation with the website's name curving around it, the date + time, and a
little random denomination in the corner. Saves a transparent PNG (with a soft
drop‑shadow) to `Downloads/stamps/`.

## Install (load unpacked)

1. Open Brave and go to `brave://extensions`.
2. Turn on **Developer mode** (top‑right toggle).
3. Click **Load unpacked** and select this folder:
   `C:\Users\vedan\OneDrive\Desktop\stamp-extension`
4. (Optional) Pin the **Stamp** icon to the toolbar.

## Use

1. Open any normal web page (not `brave://` internal pages).
2. Click the **Stamp** toolbar icon, or press **Alt+Shift+S**.
3. **Drag** a box over the area you want to stamp. Press **Esc** to cancel.
4. In the preview:
   - Switch between **Vintage postage** and **Clean modern**.
   - Toggle **Show denomination (price)** on/off.
   - Hit **🎲 Shuffle** to re-roll the price, postmark angle, and stains.
   - Click **⬇ Save** — the PNG lands in `Downloads/stamps/`.

## Settings

Right-click the toolbar icon → **Options** (or `brave://extensions` → Stamp →
**Details** → **Extension options**) to set:

- **Save folder** — the subfolder inside Downloads (default `stamps`). Nest with
  a slash, e.g. `personal/stamps`.
- **Denomination** — whether the random price shows by default (still toggleable
  per capture).
- **Default style** — Vintage or Clean modern.

## What's on the stamp

- **Postmark circle** — holds it all: the **website name** curves around the top,
  the **full date** curves around the bottom, and the **time down to the second**
  sits in the center, with the classic wavy "killer" cancellation lines.
- **Vines & flowers** — a hand-drawn botanical motif runs along the bottom frame.
- **Denomination** — a random face value (e.g. `37¢`, `₹42`, `$1.20`) in a corner.
- **Random colour pairing** — every stamp draws one of **4 paper colours**
  (cream, rose, sage, mist) and one of **4 ink colours** (sepia, navy, oxblood,
  forest), all chosen to sit well together → 16 base combos before the random
  postmark placement, denomination and stains. Hit **🎲 Shuffle** to re-roll.
- **Vintage extras** — paper grain, corner ornaments, coffee rings and ink specks.
  The **Clean modern** style is the same palette, crisp and clean.

## Where do files go?

Browser extensions can only write through the download system, so stamps save to
a `stamps` subfolder inside your **Downloads** folder. If you'd rather they land
in `Desktop\personal\stamps`, point Brave's download location there:
`brave://settings/downloads` → change **Location** (or move the `stamps` folder
and set it as your download dir).

## Files

| File | Role |
|------|------|
| `manifest.json` | MV3 manifest, permissions, hotkey |
| `background.js` | Captures the visible tab, writes the download |
| `content.js`    | Region select, the stamp renderer, the preview UI |
| `options.html` / `options.js` | Settings page (save folder, price, default style) |
| `icons/`        | Toolbar icons |

## Notes / limits

- Works on regular web pages. It can't run on `brave://`, the Web Store, the new
  tab page, or local `file://` pages unless you grant file access.
- The capture is of the **visible** part of the tab (whatever's on screen), so
  scroll the area you want into view first.
