# Vault Pet Mobile — project document

Read this first when you start a new chat about this repository. It is the shared memory between sessions. Update it at the end of
every work session (see "How to keep this file useful").

## 1. What this is

- **Vault Pet Mobile** is an unofficial fork of [Vault Pet](https://github.com/elliott-json-park/obsidian-vault-pet) (MIT, © Elliott Park),
  a pixel-cat Obsidian plugin. Upstream was `isDesktopOnly: true` when this fork started and added its own mobile support in 3.1.0. The fork is now based on upstream 3.2.0 and adds what the owner's tablet needs.
- Fork repo: <https://github.com/AglavraOwl/vault-pet-mobile> (a real GitHub fork; `origin` = fork, `upstream` = original).
- Local checkout: `D:\ForObsidian\vault-pet-mobile`. Plugin id `vault-pet-mobile` (separate data from the original `vault-pet`).
- **The owner uses it personally** and installs releases on the tablet through **BRAT** ("Add beta plugin" with the fork URL).
  This is a work-in-progress personal version and says so in its UI and README. Nothing here is official or endorsed by upstream.
- The owner's setup (this drives the design): Android tablet, **portrait, screen split top/bottom** (materials in the top pane, writing in the
  bottom pane), **stylus**, Gboard, and a second plugin they wrote, **HandTranscriptMd** (`D:\ForObsidian\HandTranscriptMd`): handwriting
  on a `<canvas class="hwm_canvas">`, converted to text by Gemini/OpenRouter and written into the note with `vault.modify`.
- Long-term idea (not decided): propose the floor setting, pen typing and shuffle upstream (see section 9).

## 2. Working agreements with the owner

- The owner tests on a real device and reports back; this environment **cannot run Obsidian or Android**. Everything on touch/keyboard is
  reasoned from code plus mock tests, so say clearly what is verified (tests) and what is a hypothesis (device behaviour).
- Releases to the fork are expected as part of a fix ("add this in 2.11.4"). Tell the owner what was released.
  **Do not** open issues or pull requests on upstream, post anywhere, or change GitHub repo settings (e.g. enabling issues) without being asked.
- Commit identity: use the GitHub **noreply** address, never the owner's personal email (it would become public):
  `git -c user.name=AglavraOwl -c user.email="<id>+AglavraOwl@users.noreply.github.com" commit ...` where `<id>` = `gh api user --jq .id`.
  End commit messages with the co-author line the harness asks for.
- Do not put personal details (email, real name) in files committed here.
- Replies to the owner: short, plain, say what changed and what they should check. They answer in English.
- Features beyond a request: ask first if it changes behaviour for others; small robustness fixes found on the way are fine (say so).

## 3. Repo layout (what matters)

- `src/plugin/` Obsidian side. Only in the fork: `pen.js` (stylus typing animation). Upstream files with fork additions: `stage.js` (floor modes, keyboard hold, diagnostics), `main.js`, `host.js`, `store.js`, `lp.js` (shuffle), `touch.js` (upstream's bridge plus a long-press vibration). `mobile.js` is upstream's, unchanged.
- `src/kit/` the cat/house renderer loaded in iframes. Edited: `pet.js` (hooks `__kcHit`, `__kcState`, reset, air-drag), `house.js` (notice), i18n files.
- `src/core/` logic with no Obsidian dependency (usage counting, growth, goals). Untouched.
- `main.js`, `styles.css` in the root are **build output but committed**; the release ships the committed files. Rebuild before every commit.
- `tests/run.js` one file, fake `obsidian` module. `scripts/build.js` bundles `src/` into `main.js` (plugin modules are auto-included).

Commands (Node only, no npm install):

```powershell
node scripts/build.js
node tests/run.js
```

**Known test failures that are not bugs** (also fail on untouched upstream):
1. `house.css: ...` fails on Windows because git checks files out as CRLF and the test regex expects LF. The check itself passes with LF endings.
2. `growth · coins: ...` fails only between 03:00 and 03:59 local time (the `dawn_3` achievement pays 1050 coins). To check, run with a shifted clock:
   a small preload that makes `new Date()` six hours later (`node --require clockshift.js tests/run.js`); see section 11.

**CRLF gotcha:** working-tree files are CRLF (`core.autocrlf=true`). Scripted edits must normalise (`\r\n` → `\n`, edit, write back with the original ending),
otherwise string anchors silently fail. Prefer small Node patch scripts with exact-anchor `must()` helpers; they fail loudly.

## 4. Release procedure

1. Bump `manifest.json` version and add the same version to `versions.json` (`"x.y.z": "1.5.0"`).
2. Add a `{ v: 'x.y.z', rows: [[id, icon, null]] }` entry at the **top** of `NEWS` in `src/kit/i18n-news.js` plus `wn.<id>.t` / `wn.<id>.d` strings in ko/en/zh/ru.
   A test requires top entry = manifest version. New UI strings go in `src/kit/i18n-obsidian.js` in all four languages (anchor: insert after a key per language, order ko, en, zh, ru).
3. `node scripts/build.js`, `node tests/run.js` (expect only the known failures).
4. `main.js` should be built from LF sources (a CRLF tree leaves `\r\n` inside bundled strings): export the index with `git -c core.autocrlf=false -c core.eol=lf checkout-index -a --prefix=<tmp>/`, test and build there, copy its `main.js` back.
   Then commit with the noreply identity, `git push origin main`.
5. Export the committed files (LF) and publish: `git show HEAD:main.js > $REL/main.js` (same for `manifest.json`, `styles.css`), then
   `gh release create x.y.z <3 files> --repo AglavraOwl/vault-pet-mobile --target main --title x.y.z --notes "..."`.
6. Verify the three assets download (`curl -sL -o /dev/null -w "%{http_code}"`) and `manifest.json` shows the new version.

The upstream GitHub Action does not run on the fork; releases are created by hand. Version: one patch above the upstream version the fork is based on (or the next patch of the fork's own).

## 5. Version history of the fork

| Version | What |
|---|---|
| 2.11.1 | Fork: `isDesktopOnly:false`, id `vault-pet-mobile`. Setting **Floor position** (window bottom / bottom of top pane / custom height) and **keyboard hold** (stage frozen while Gboard is open). |
| 2.11.2 | **Touch bridge** (`touch.js`): finger/stylus drag, double-tap = house, long-press = menu. Work-in-progress notice in UI/README. |
| 2.11.3 | **Pen typing animation** (`pen.js`): cat types while a stylus draws on a `<canvas>`/`<svg>`. Idle timer also counts pointer/touch. |
| 2.11.4 | Pen stop time separate from keyboard: `penStopSec` (default 5 s, 2–20), keyboard stays 20 s (`TYPE_STOP`). |
| 2.11.5 | Bridge attached to the **house iframe**; lost-`touchend` recovery; stage hit-tests use the *applied* overlay rect; keyboard detection reworked; stage refits on focus/viewport/1 s watchdog; touch devices keep cats/cards below tab bar and note header; commands **Unstick the cat** and **Show cat layout diagnostics**; a cat that hangs in the air >1.2 s can be grabbed. |
| 2.11.6 | LP player: **shuffle** button (random order inside a record, `lp.js` `bag`); starting focus now resumes music that was paused by hand (music already playing is still left alone); a refused `play()` shows the player error line. |
| 3.2.1 | **Merged upstream 3.2.0.** Touch bridge, house-frame listening and per-device settings are now upstream's; the fork's floor modes, keyboard hold, pen typing, shuffle, diagnostics and air-grab sit on top. The touch-bridge on/off setting was removed. |

## 6. How it works (read before debugging)

**Stage.** The cat lives in a transparent iframe (`stage.js`, `.kitcommit-stage`, `position:fixed`, `pointer-events:none`) laid over `.workspace`.
Its bottom edge is the floor (`pet.js` uses `window.innerHeight` of that iframe). `computeRect()` decides the box: workspace/root split,
then `floorBottom()` applies the floor mode, then `dragInset` keeps the top clear. `fit()` applies it; `lastRect` is the applied box and
`rect()` returns it (all hit tests must use this, not a fresh layout read). On desktop the iframe becomes interactive on hover; on mobile (`is-mobile`)
it is **always click-through** when the touch bridge is on (`touchOnly()`), and touches are handled by the bridge.

**Touch bridge (`touch.js`, upstream's since 3.2.1).** `listenTouch` is attached to the Obsidian window and to the house iframe (**an iframe never bubbles touches to its parent**; any new iframe that can sit under the cat needs it too). `__kcHit` (`pet.js`) returns the nearest hittable point within 14 px. Touches starting on menus, drawers, modals or the mobile toolbar/navbar are ignored. 10 px slop, 500 ms long-press, two taps within 320 ms open the house; a lost `touchend` is reset by the next single touch. On mobile the pet iframe is always click-through, and `lowPower`, `showPet`, `position`, `houseInSidebar` are kept per device in local storage (`mobile.js`).

**Keyboard hold (`stage.js keyboardHold`).** Mobile only, setting `floorKeyboard` (off = upstream behaviour: the cat stands above the keyboard and editing toolbar, `mobileRect`). The floor mode is applied on top of `mobileRect`'s bottom. Holds the overlay rect when a text field has focus and the visible bottom
(min of window height, visualViewport height, workspace bottom) is more than `KBD_MIN_PX` (48) below the baseline. Baseline only rises while a field is focused;
a width change (rotation) resets it. **Unverified on the real device**: whether Obsidian Android resizes the window or only the workspace on keyboard open.
Use the diagnostics command (below) while the keyboard is open to see which numbers change.

**Floor modes (`floorMode`).** `window` (upstream behaviour), `topPane` (bottom edge of the top row of `.workspace-tabs`), `custom` (`floorPct` of workspace height).

**Pen typing (`pen.js`).** `pointerType` `pen` or `''` (some Android builds) pressed on a `<canvas>`/`<svg>` and moved >8 px calls `plugin.onPen()` (throttled 400 ms), which reuses the
typing state machine (`onType(stopMs)`; later deadline wins). Ignored: finger, mouse, graph view, icons, buttons, ribbon, Obsidian Canvas boards, the cat itself (`stage.catAt`).

**Counting (`core/usage.js`).** Only growth above a note's all-time max counts (per note high-water mark). Paste/drop is excluded (`skip`). Text added by another plugin via `vault.modify`
counts after a 30 s hold (`FOREIGN_WAIT`) unless the note was typed in the last 2 min; per-note cap 3000 chars per scan (XP base), 6000 per flush; words (daily goal) are not capped the same way.
Verified by a test: handwriting converted to text counts like typed text (248 of 250 words; the embed link was already counted) and text typed afterwards is not swallowed.

**Menus.** The cat's right-click/long-press menu is an Obsidian `Menu` (host `buildMenu`; `host.lastMenu` is tracked so `closeMenu()` can dismiss it). The visitor ("friend") card is a DOM panel
inside the pet iframe (`fcard` in `pet.js`), closed by its × button or by tapping the visitor again.

## 7. Diagnostics

Command palette → **Show cat layout diagnostics**: shows and copies JSON with window/visualViewport/workspace sizes, overlay applied vs element vs "if refit",
floor mode, top-pane bottom, `keyboardHold`, baseline, whether a field is focused, whether a touch is active, and the cat's state (`catLift`, `airMs`, `dragging`, `lifted`, frame size).
Ask the owner to run it while the problem is showing (e.g. keyboard open, or the cat stuck) and paste the output.
Command **Unstick the cat** closes menus and the friend card, releases a held touch, refits the stage and puts the cats on the floor.

## 8. Open items

- **0. Verify 3.2.1 on the tablet** (not yet run on a device): floor setting with the editing toolbar shown, keyboard open/close, house open, visitor card, the new tap card, shuffle, pen typing with low power on (on by default on mobile since upstream 3.1.0, so animation is slower).
- **A. Earlier reports (2.11.4).** The owner reported (2.11.4): (1) after Gboard opens the cat floor shifted up; after it closes the cat hung in the air, did not respond to dragging, and snapped to the floor only after another resize.
  (2) With the house tab open, cats ignored touches; a visitor's card covered the tab bar and the house tab's close button, leaving them stuck (they closed other tabs to get out).
  Root causes found and fixed in 2.11.5: the house iframe swallowed touches; the stage rect used for hit tests could differ from the drawn overlay until the next resize; the keyboard baseline ratcheted down on stepwise resizes;
  a lost `touchend` could leave the bridge dead; cards could cover the tab bar. **Not yet confirmed on device.** If it persists, get the diagnostics output first.
- **B. Toys on a tablet (owner's request, not started).** Since 3.2.1 upstream's `CURSOR_TOYS` (16 toys) are hidden on mobile; to adapt one, remove it from that set. The owner wants every toy to work by touch so the fork is more than a personal build. Toys (from `TOY_DEFS` in `pet.js`):
  throw: ball, jingle, yarn, catnip, windup; rod: wand; bubbles; laser; place: box, bag, scratcher (more in `src/kit/toyplay*.js`).
  Reported so far (yarn ball): it can be dragged, cannot be aimed, and leaves a coloured line under its projection on the floor. Cursor-following toys (wand, laser, bubbles) rely on mouse movement (`wantsMouse`, `cursorDown`, `__kcHit` returns true everywhere while a cursor toy is active) and need a real touch design.
- **C. Phone check.** The owner will try it on a phone (rarely writes there). Split panes are rare on phones, so the keyboard hold matters more than floor modes.
- **D. In-plugin Feedback/Costume/Star buttons** still open the upstream author's pages; issues are disabled on the fork. Decide later (repoint or leave).
- **E. Possible later work**: animation while the AI converts handwriting (owner said not needed now); pen-aware cat avoidance over drawing areas; low-power mode tie-in if the 4.3 MB bundle feels heavy.

## 9. Upstream: sync and proposal plan

**Pulling in upstream releases.** `git fetch upstream`; `git merge upstream/main`. Expect conflicts in: `main.js` (generated: take either side and rebuild), `manifest.json` (keep id/name/`isDesktopOnly:false`, version one patch above upstream's),
`versions.json`, top of `NEWS` in `i18n-news.js` (keep ours above upstream's new entry; top must equal the manifest version), possibly the end of `tests/run.js` and `stage.js`/`main.js` where both sides edited. New costumes/toys are in
files we do not touch and should merge cleanly. After merging: build, run tests, release one patch above upstream's version and say "based on upstream x.y.z". As of 2.11.5 upstream was still at 2.11.0.

**Proposing it upstream (only if the owner decides to, after about a month of use).** Their CONTRIBUTING says mobile is out of scope, so: open an **issue first**, never a cold pull request. Say what the owner wants to do, show evidence (fork link, short video, devices tested),
offer separate small PRs and ask which they would take: (1) floor position setting (also useful on desktop split panes; raise it as its own issue, related to their closed "move the cat freely" request), (2) touch bridge, off by default or mobile-only, (3) `isDesktopOnly:false` last.
PR rules from their guide: tests pass, rebuild and commit `main.js`/`styles.css`, strings for every language; releases/version bumps/`NEWS` are maintainer-only, so exclude them from PR branches (base branches on `upstream/main` with only source + tests + rebuilt `main.js`).
Be open that the code was written with AI assistance. The owner posts; Claude drafts.

### State after merging 3.2.0 (2026-12-29)

Upstream has mobile support (beta) since 3.1.0 and credits this fork for touch handling; what is left to propose is floor position, pen typing and shuffle, each as its own issue.
Fork releases are numbered one patch above the upstream version they are based on. Upstream may later use the same number: fork tags then clash with `git fetch upstream --tags` (fetch upstream with `--no-tags`).

## 10. Testing notes from the owner (append here)

- 2.11.1: loads on Android tablet; stylus tap reacts.
- 2.11.2: double-tap with stylus opens the house; long-press opens the right-click menu; dragging did not work (fixed by the bridge).
- 2.11.3–2.11.4: pen typing animation works; it kept typing 20 s after lifting the pen (fixed: 5 s default).
- 2.11.4: basics work. Problems A (keyboard/floor/drag) and house-open stuck state described in section 8.
- Toy tried: yarn ball (see section 8B).
- 2.11.5: LP player unlocked; adding files and playback work, music keeps playing. Focus start did not start the music (likely because it had been paused by hand; fixed in 2.11.6, unconfirmed). Uses 10-minute Tabletop Audio tracks in random order as a time cue.

## 11. Handy snippets

Daytime clock shim for the 3 AM test (save as `clockshift.js` somewhere outside the repo):

```js
const RealDate = Date, OFF = 6 * 3600 * 1000;
class Shifted extends RealDate {
  constructor(...a) { if (a.length === 0) super(RealDate.now() + OFF); else super(...a); }
  static now() { return RealDate.now() + OFF; }
}
globalThis.Date = Shifted;
```

Load-check the built bundle without Obsidian: require `main.js` with a stub `obsidian` module (`Plugin`, `ItemView`, `Modal`, `PluginSettingTab`, `Setting`, `Notice`, `TFile`, `TFolder`, `Menu`, `addIcon`, `setIcon`); the default export should be a function.

## 12. How to keep this file useful

At the end of a session: add the version to section 5, move solved items out of section 8, append the owner's test results to section 10, and record any new gotcha in section 3 or 6.
Keep it factual; mark device behaviour as "unverified" until the owner confirms it.
