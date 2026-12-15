# Qoinvo — development status (2026-12-10)

## Run
`npm install`, then `npm run dev`. Checks: `npm run typecheck`, `npm test`, `npm run test:e2e`.

## Completed (Phase 1)
- Electron 45 app, one sandboxed `WebContentsView` per tab.
- Tabs: new, switch, close (button / middle click), `target=_blank` opens a tab.
- Navigation: address bar (URL, localhost port, absolute file path, search), back, forward, reload, stop, home.
- Load error screen with retry. Chromium DevTools for the page (F12).
- Shortcuts: Ctrl+T/W/L/R, Ctrl+Tab, Ctrl+Shift+Tab, Alt+Left/Right, F12.
- Theme system/light/dark (also applied to pages), home page, session restore (SQLite).

## Completed (Phase 2)
- Device workspace (toolbar button): pan/zoom canvas, drag, corner resize, focus, fit all.
- Add from generic presets or saved ones, remove, rename, rotate, custom size and pixel ratio.
- Per device via CDP: viewport, DPR, touch, color scheme, reduced motion, offline/slow network.
- Optional sync of navigation, scroll, clicks and form values. Workspace persists.

## Completed (Phase 3)
- Inspector panel (toolbar button), resizable, on the tab or on the selected device.
- DOM tree with hover highlight; picking in the page selects the node in the tree.
- Highlight shows content, padding, border, margin and size; optional flex and grid overlays.
- Size, position, box sides, display, position, z-index; computed styles with filter.
- Matched and inherited rules with specificity, source file:line, @media, and
  overridden / invalid / disabled declarations.

## Completed (Phases 4–8)
- 4: Inspector "Edit" view: size, box model, colors, background, border, typography, layout,
  flex, grid, position, effects; undo/redo, reset, copy CSS/HTML, export, save to source.
- 5: Open/recent projects, dev server URL, command runner, git status/diff/log/commit,
  source writing for plain CSS and CSS modules with diff approval.
- 6: Console, network with headers and bodies, responsive checks and width sweep,
  axe audit, load timings, unused selectors.
- 7: Anthropic and OpenAI-compatible providers, reviewed payload, proposed edits with approval.
- 8: Command palette, screenshots side by side, Markdown report, README, packaging config.

## In progress
Nothing.

## Pending / not done
- SCSS/Less/CSS-in-JS are not written back to source (plain CSS and CSS modules only); the inspector does show the original file and line when a source map exists. Tailwind classes can be edited live but are not saved.
- Framework adapters; project and device selectors in the main layout.
- Favorite elements and inspection history.
- Signed installers (needs certificates), Windows/macOS CI for the e2e suite, real screenshots for the site.

## Editor, project, debug and AI limits
- Edits are inline `!important` styles on one element; the saved rule may match more elements,
  and a stronger rule can still win after saving.
- Saving to source was tested against a real Vite dev server (plain CSS, `tests/e2e/realworld.spec.ts`).
  Vite CSS module names and `data-vite-dev-id` mapping were not.
- A rule is written only if exactly one rule in the file has that selector and media query.
- Command runner uses pipes, not a PTY: full-screen or prompt-heavy tools will not work.
- Console, network and diagnostics cover the tab, not device viewports.
- The AI assistant is a chat (setup lives in Settings). It was tested against a local fake server and its error paths (401, 500, empty answer, no server); a real model was not exercised in CI. Replies are not streamed; follow-ups resend the last 3 exchanges. The text is sent straight away unless "review before sending" is on in Settings. The saved key is encrypted with the system keyring; where Linux has none it only lives in memory.
- `npm run package` builds the AppImage and tar.gz (0.2.0) on Linux; the AppImage starts and stays up. Windows and macOS installers were never built or run.
- `npm audit`: 0 in production dependencies. 12 remain in electron-builder's tooling (`tar`, `minimatch`, `glob`); the only fix is a downgrade to electron-builder 24. They matter only when packaging untrusted archives.

## Known limitations
- HTTPS certificate errors are accepted only for `localhost`, `127.0.0.1`, `::1`, `*.localhost` and `*.test`, so a self-signed dev server opens; any other host still shows the error.
- Permissions: geolocation, notifications, camera/microphone, clipboard and fullscreen ask first (optionally remembered per site); everything else is denied.
- Session restore keeps each tab's back/forward list (30 entries), scroll/page state and pinned tabs. Private tabs are not restored.
- Private tabs use an in-memory partition, deny all permissions and are not in history; they share the process of the app and are not a privacy guarantee against the page itself.
- Zoom is remembered per site (origin). Favicons are fetched by the main process and shown as small data URLs.
- Renderer CSP: strict in the built app; the dev server (`npm run dev`) still needs inline scripts and websockets.
- Built since: password vault, profiles, tab groups, reader mode, ad blocker, source viewer with breakpoints, bookmark sync (union only: a bookmark deleted on one device comes back from another; passwords, history and settings are not synced; needs a folder that Syncthing, Dropbox or similar keeps in step).
- Not built: translation, PDF viewer UI, auto-install of updates (the update check only opens the download page; macOS auto-update needs signed builds).
- Keyboard shortcuts work through the application menu; only some are covered by tests. Only tested on Linux.

## Emulation and sync limits
- Chromium only: no Safari/Firefox engines, no user agent override, no hardware or safe areas.
- Sync replays clicks, so a form submit or action runs once per device on your backend.
- The hidden tab view also loads the page in device mode (one extra load).
- F12 in device mode opens DevTools for that hidden tab, not for a device.
- Sync covers document scroll and light DOM only (no iframes, shadow DOM, inner scrollers),
  and only between devices on the same URL.
- Mouse wheel over a device scrolls the page; Ctrl + wheel zooms the simulator; pan over the background.
- One device at a time by default; sync only runs in "Compare all".
- Island and safe-area bands are generic overlays. The `env(safe-area-inset-*)` override is
  experimental in Chromium (top inset checked by screenshot only). Ctrl + wheel zoom on a normal
  tab is not automated.

## Inspector limits
- The tree rereads itself about 300 ms after the page adds, removes or edits nodes (inline `style` changes are ignored, so animations do not cause constant rereads) and keeps the selection; the details of the selected node are not reread until you select it again.
- No iframe or shadow DOM contents. Pseudo-element and pseudo-state rules are not listed.
- Override detection is computed here and does not model @layer, @scope or :host precedence.
- Source references are the served stylesheet name and line, or the original file and line when the stylesheet has a source map.

## Tests
- Unit (`tests/core.test.ts`): address parsing, persistence.
- E2E (`tests/e2e/app.spec.ts`): startup, navigation, tabs, load error, theme/session restart,
  against a local HTTP server and the real app.
- Unit (`tests/workspace.test.ts`): rotate, placement, validation, fit.
- E2E (`tests/e2e/devices.spec.ts`): emulation, device management, sync on/off, persistence.
- Unit (`tests/inspect.test.ts`): cascade resolution, DOM tree.
- E2E (`tests/e2e/inspector.spec.ts`): rules, specificity, sources, overrides, picking, devices.
- Highlight and overlay drawing were checked by screenshot on a device, not asserted.
- One app start in `app.spec.ts` timed out once on 2026-12-08; 48 later runs passed.
- Not automated: inspector resizing, canvas drag, pan, wheel zoom, corner resize, saved presets, slow network.

- Unit (`tests/phases.test.ts`): edit history, CSS rewriting, diffs, proposals.
- Unit (`tests/colors.test.ts`, `tests/extension.test.ts`): palette variables, VS Code extension core and command.
- E2E (`tests/e2e/tabs.spec.ts`, `realworld.spec.ts`): favicons, mute, crash, private tabs, view source, save page, zoom, colours, downloads, real Vite.
- E2E (`tests/e2e/phases.spec.ts`): editor to source, project and git, debug panel, AI, palette.
- E2E (`security.spec.ts`, `ai-errors.spec.ts`, `a11y.spec.ts`, `shortcuts.spec.ts`, `sourcemap.spec.ts`, `layout.spec.ts`, `packaged.spec.ts`) and unit (`sourcemap`, `projects`, `update`).

## Architecture decisions
| Decision | Why |
|---|---|
| Tabs use `WebContentsView` | Supported API, real process isolation |
| Devices use `<webview>` | Only option that CSS can pan, zoom and clip. Electron discourages it: revisit if it is deprecated. Preferences are forced safe in `will-attach-webview` |
| Active tab URL drives all devices | Navigation sync and back/forward need no extra state |
| Main process owns tab state; UI renders snapshots | One source of truth, so no Zustand yet |
| Page views have no preload | Web content gets no bridge into the app |
| IPC accepted only from the app UI | Narrow typed commands, no filesystem exposure |
| `node:sqlite` | Built into Electron's Node, no native module rebuild |
| `nativeTheme` + CSS `light-dark()` | No theme code in the UI |

Layout: `src/main` (window, tabs, storage), `src/preload` (bridge), `src/renderer` (UI),
`src/shared` (IPC types, URL parsing).

## Completed (2026-12-10): friendliness pass
- Interface in Spanish (renderer, menu). Main-process errors and diagnostics are Spanish too (the command runner's "exited with code" line is still English).
- Address bar: history autocomplete (`<datalist>`, last 1000 http/https/file URLs) and "Borrar historial" in settings. Not checked visually that the native suggestion popup draws over the page view.
- Downloads bar (native save dialog; the renderer only sees ids) and Ctrl+F find in page.
- "Foto con marco" in the device simulator: framed PNG with island/notch and rounded bezel. Limits: visible area only and 1x resolution (CDP screenshots tile the page under pixel-ratio emulation, so `capturePage` is used). Full-page capture exists only for tabs (debug panel > Capturas) and is cut at 16000px.
- Logo (`build/icon.svg`, `build/icon.png`) used for the window and the packaged app.
- Tests at that point: 20 E2E, 28 unit.
- Not verified: find bar typing with a real site, history popup, real Chrome extensions.

## Completed (2026-12-10): browser pass
- Tabs: favicons, mute (context menu, speaker button while audible), scrolling strip, crashed-page error with reload, private tabs (Ctrl+Shift+N).
- View source (Ctrl+U), save page (Ctrl+S), zoom remembered per site.
- Colours: presets and free pickers for the main and highlight colours; they tint the whole interface and persist.
- Simulator "overflow" investigated: layout, viewport and scale were all correct (390 px, DPR 3); the clipped right edge in screenshots was a capture artifact, not a layout bug.
- VS Code extension: dev-server port detection (`qoinvo.detectPort`), logic split into `lib.js` with unit tests.
- Tests now: 55 unit, 47 E2E (one retry allowed for coordinate-click flakes).

## Completed (2026-12-10): product and audit pass
- Manual update check (Settings > Datos) against the GitHub releases; no auto-install.
- Session keeps history, page state and pinned tabs. Resizable project, assistant, extensions and debug panels. F12 opens DevTools for the device on screen.
- Inspector: CSS source maps, live class editor.
- Assistant rebuilt as a chat; provider/key in Settings; optional review before sending.
- Security fixes: popups from private tabs stay private; permission *checks* denied by default; only previews produced by the main process can be written to source; undecryptable key counts as no key; AI requests time out.
- New tests: security regressions (page has no bridge/Node, `call` allowlist, no project reads), AI error paths, packaged-app smoke test (skipped when `release/linux-unpacked` is missing), axe scan of the interface (all colour presets), keyboard shortcuts, source maps, resizing, project access.

## Next tasks
1. Try the assistant with a real provider (from the installed app: the dev build cannot read keys saved by it).
2. Build, test and sign the Windows and macOS installers.
3. Run the e2e suite in CI on Windows and macOS.
4. Real screenshots for the site (needs OS-level capture).

## Completed (2026-12-13): fixes from real use
- Simulator: the page now sits between the island/notch and the home indicator (iPhone portrait 751 px usable, tablet 980 px); landscape loses the island inset on each side. "Isla y zonas seguras" off = full-bleed page.
- Address bar: one click selects the whole address and keeps it selected; right-click menu (Cortar/Copiar/Pegar/Seleccionar todo) for the interface's own text fields. The root cause of "cannot copy the link" was never reproduced; the e2e test for it passes even without the fix.
- User agent: `qoinvo/x` and `Electron/x` tokens removed (`app.userAgentFallback`). Hypothesis for pages that reloaded every ~5 s: search engines served a bot challenge. Not confirmed.
- CI runs typecheck, unit and E2E on Linux (xvfb), Windows and macOS.
- Tests: 55 unit, 47 E2E.

## Completed (2026-12-13): developer tools pass

- Console: one-line JavaScript REPL (Runtime.evaluate in the active page, history with arrows).
- Storage tab: cookies, localStorage, sessionStorage — edit, add, delete, clear site data.
- Emulate tab: User-Agent presets/custom, vision deficiencies, colour scheme, reduced motion, print media, JS off, cache off, network throttling (per tab).
- Network: type/error filter, copy as cURL / fetch, export HAR 1.2.
- Browser: save page as PDF, copy page address, jump-to-tab commands in the palette, optional ad/tracker blocker (third-party only, short host list — not a full filter-list engine; off by default).
- Cross-OS fixes: project path check ran realpath before containment (wrong error on Windows/macOS); debug-panel warning contrast; Electron security warning silenced; e2e made portable (macOS Cmd, OS reduced-motion).
- Tests: 65 unit + 54 e2e pass on Linux locally; Windows/macOS verified through CI.

## Completed (2026-12-13, later): reader mode, bigger blocker list, site screenshots

- Reader mode (Ctrl+Alt+R / palette): clean view built from the largest article/main; heuristic, no Readability library — complex pages may need the normal view.
- Blocker list expanded (~90 ad/analytics hosts), still third-party only.
- Site: real screenshots of Storage, Network and Emulate tabs (generated with capturePage from the real app against a local demo page).
- Not built (need design work): JS breakpoints, CPU profile, response mocking, tab groups, password manager, sync, profiles.
- VS Code extension packaged as .vsix and uploaded by the user to the Marketplace (status: verifying at time of writing).

## Completed (2026-12-13, third pass): response mocking and CPU profile

- "Simular" tab: rules (URL text with `*`) that answer a request with a fixed status/body/type, or cancel it. Per tab, through CDP Fetch; applies to that tab only and only while the app runs (rules are not saved).
- "CPU" tab: Profiler start/stop, slowest functions by self time, save `.cpuprofile` (opens in Chrome DevTools).
- Tests: 69 unit, 57 e2e.
- Still not built: JS breakpoints (needs a source viewer), tab groups, password manager and sync (need an encryption/threat design first), profiles.

## Completed (2026-12-13, fourth pass): groups, debugger, profiles, passwords

- Tab groups: six colour groups from the tab menu, shown as a coloured edge, saved with the session.
- Debugger tab: pause on `debugger;`, on uncaught/all errors or at file+line; call stack, local variables, continue/over/into/out. No source viewer: breakpoints are set by file-name fragment and line. While paused the page (and tools that run script in it) do not respond.
- Profiles: `--profile=name` (or Settings → Perfiles) opens another window with its own data folder under `profiles/`. Names are validated to `[a-z0-9_-]{1,32}`.
- Passwords: stored encrypted with Electron safeStorage (OS keychain); the interface sees only site and user; copy puts the password on the clipboard and empties it after 30 s. No autofill (deliberate: avoids phishing-style injection). If the system has no keychain nothing is stored. The keychain path is covered by unit tests with a fake cipher; the real safeStorage flow was not exercised here (this Linux machine has no keyring).
- Not built: sync between devices (would need a server or user-provided storage and an end-to-end encryption design).
- Tests: 76 unit, 62 e2e.

## Completed (2026-12-13, fifth pass): eleven interface languages

- Español, English, Galego, Português, Français, Deutsch, Italiano, हिन्दी, Русский, العربية, 中文 (Simplified Chinese). All bundled in the one app; chosen in Settings → Idioma. First run follows the OS language (English if unsupported); the choice is stored.
- Mechanism: the Spanish text is the key, `tr('texto', {slots})` in `src/shared/i18n.ts`; rows `[es, en, gl, pt, fr, de, it, hi, ru, ar]` in `src/shared/locales/`. Chinese is a separate Spanish→Chinese map in `src/shared/locales/zh*.ts` (a test requires every row to have it). A missing translation falls back to Spanish. The main process translates menus, dialogs and errors; the interface remounts on change; Arabic sets `dir="rtl"`.
- Unit test scans the source for every `tr()` key and checks each row has all ten non-empty texts and a Chinese entry with matching `{slots}`.
- Limits: machine-quality translations written without a native review (Galician, Hindi, Arabic and Chinese most worth a native check); RTL is `dir` only, Tailwind left/right classes are not mirrored so Arabic layout is approximate; page contents and the devtools' own technical terms (cURL, localStorage…) stay as they are; the Spanish diagnostics produced by axe-core itself are in English.
- Tests: 83 unit, 63 e2e.

- Website (separate private repo `qoinvo-web`): home page generated in the same eleven languages; blog posts remain Spanish only. `/dl/<os>` redirects to the latest published release asset and `/stats` reports GitHub's per-asset download counts.
