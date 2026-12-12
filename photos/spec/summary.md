# Honeymoon Gallery — Implementation Summary

Built 2026-12-05 from `implementation.md`, with Opus 5.5 coordinating five subagents. Per-task timing and tokens are in `progress.md`. Total time was about 12 minutes; the subagents used 296k tokens.

## What was built

| Area | Files |
|---|---|
| Media pipeline | `scripts/build_media.py`, `scripts/media-overrides.json` → `photos/img/` (75 MB), `photos/thumbnails/` (4 MB), `photos/photo-data.json` (62 entries) |
| Worker + API | `wrangler.jsonc`, `.assetsignore`, `.dev.vars` (gitignored), `.gitignore`, `worker/index.js`, `worker/categories.js` |
| Edit page | `photos/edit/index.html`, `edit.js`, `edit.css` |
| Gallery | `photos/honeymoon/index.html`, `gallery.js`, `css/gallery.css` |
| Removed | `photos/index.html` |

## Validation results
- **Media:**
  - All 58 regular web JPGs are 216–998 KB.
  - Panoramas are 3.0 MB and 1.2 MB.
  - Videos are now H.264 720p: 89.7 → 17.4 MB and 87.4 → 9.6 MB.
  - No GPS data in any output, orientation is correct, and re-running the script gives byte-identical output.
- **API:** 56 out of 56 curl checks passed against `wrangler dev --local`.
  - Auth, validation, 404/405, the 409 conflict check and caching all behave as specified.
  - Specs, worker code, scripts, raw photos and config files are not served.
- **Edit page:** every check in §6.3 passes in headless Chrome:
  - the PIN gate
  - forms load locked
  - Edit and Cancel
  - Save persists
  - a refresh after saving skips forms that are open
  - the 409 message
  - the caption limit
  - the filters
  - no console errors
- **Gallery smoke test:** passed:
  - sections appear in category order and items in date order
  - badges and classes are on the right items
  - the lightbox shows captions
  - videos play
  - addresses without a trailing slash redirect correctly

## Bugs found and fixed
1. **The gallery inserted captions as HTML.** GLightbox treats `data-description` as HTML, so a caption containing `<b>` rendered as markup, and could inject script. Fixed with an `escapeHtml()` helper in `photos/honeymoon/gallery.js`.
2. **Eight photos were still over 1 MB at the lowest quality allowed.** The media script now shrinks those in 10% steps until they fit. They ended up 1555–2304px on the long side.

## Changes from the plan
- The 1 MB limit is read as 1,000,000 bytes.
- The API also rejects an edit if it would be larger than the 1,024 bytes a KV entry can hold alongside its key. This only matters for captions full of special characters.
- `/api/categories` is cached for 5 minutes.
- Clearing the cached photo list after a save only takes effect at the Cloudflare location that handled the save. Elsewhere, visitors may see the old list for up to 60s.

## Before deploying
1. Set the `EDIT_PIN` secret under Worker → Settings → Variables and Secrets.
2. Check that the Worker build's deploy command is `npx wrangler deploy`.
3. Recommended: add a WAF rate-limiting rule on non-GET `/api/*` requests.
4. Commit and push. The KV ID is already in `wrangler.jsonc`.

## Open items
- **Digital camera date (resolved):** the CampSnap CS-V201's clock was on local time but its date was 193 days behind. `build_media.py` now supports `cameraShift` in `scripts/media-overrides.json`, set to `{"CS-V201": "+193d"}`, and the build has been re-run.
- **`PXL_20261004_043719848.MP(1)` duplicate:** both copies are currently kept.
- **When more photos are uploaded:** run `python scripts/build_media.py --ffmpeg-dir "<ffmpeg bin>"`, or no flag once ffmpeg is on PATH. Captions in KV are not affected.
- **Browser test script:** kept outside the repo at `C:\Users\thund\AppData\Local\Temp\claude\s\933301832724\scratchpad\e2e\test.js`. It can be lost on reboot.
