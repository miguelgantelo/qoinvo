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
- Tailwind class editing, SCSS/Less, CSS-in-JS and source maps: use Copy CSS.
- Framework adapters; project and device selectors in the main layout.
- Favorite elements and inspection history. DevTools for a selected device.
- Resizable side (project, AI) and bottom panels.

## Editor, project, debug and AI limits
- Edits are inline `!important` styles on one element; the saved rule may match more elements,
  and a stronger rule can still win after saving.
- Saving to source was tested against a real Vite dev server (plain CSS, `tests/e2e/realworld.spec.ts`).
  Vite CSS module names and `data-vite-dev-id` mapping were not.
- A rule is written only if exactly one rule in the file has that selector and media query.
- Command runner uses pipes, not a PTY: full-screen or prompt-heavy tools will not work.
- Console, network and diagnostics cover the tab, not device viewports.
- The AI assistant was tested only against a local fake server; no real model was called.
  Replies are not streamed and there is no conversation history.
- `npm run package` builds the AppImage and tar.gz (0.2.0) on Linux; the AppImage starts and stays up. Windows and macOS installers were never built or run.
- `npm audit`: 0 in production dependencies. 12 remain in electron-builder's tooling (`tar`, `minimatch`, `glob`); the only fix is a downgrade to electron-builder 24. They matter only when packaging untrusted archives.

## Known limitations
- Permissions: geolocation, notifications, camera/microphone, clipboard and fullscreen ask first (optionally remembered per site); everything else is denied.
- Session restore keeps tab URLs only, not history or scroll position. Private tabs are not restored.
- Private tabs use an in-memory partition, deny all permissions and are not in history; they share the process of the app and are not a privacy guarantee against the page itself.
- Zoom is remembered per site (origin). Favicons are fetched by the main process and shown as small data URLs.
- Renderer CSP: strict in the built app; the dev server (`npm run dev`) still needs inline scripts and websockets.
- Not built: password manager, sync, tab groups, reading mode, translation, PDF viewer UI, profiles, ad blocking.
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
- The tree is read on open, navigation and Refresh; later DOM mutations need Refresh.
- No iframe or shadow DOM contents. Pseudo-element and pseudo-state rules are not listed.
- Override detection is computed here and does not model @layer, @scope or :host precedence.
- Source references are the served stylesheet name and line; no source maps yet.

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
- Tests now: 45 unit, 29 E2E (one retry allowed for coordinate-click flakes).

## Next tasks
1. Try the assistant with a real provider.
2. Build and test the Windows and macOS installers; sign them.
3. DevTools and console for the selected device.
