# Custom New Tab (Blank Tab)

> **Language · 语言：** [中文](README.md) · **English**

> A Microsoft Edge / Chromium browser extension (Manifest V3). It puts your frequently-visited shortcuts and your self-hosted [Blinko](https://github.com/blinkospace/blinko) "flashes" (notes/memos) on the same new tab page — local-first, no server, no analytics, no ads.

- **Current version**: v2.1.0
---

## Table of Contents

- [What is this](#what-is-this)
- [Key features](#key-features)
- [Installation](#installation)
- [Usage](#usage)
- [Connect Blinko (optional)](#connect-blinko-optional)
- [Permissions & privacy](#permissions--privacy)
- [Project structure](#project-structure)
- [Development & testing](#development--testing)
- [Documentation](#documentation)

---

## What is this

Once installed, your browser's "New Tab" page is replaced by this extension: a centered layout with a date/clock bar on top, shortcut cards in the middle, and a "Flashes" area below.

- **Shortcuts** are fully local and depend on no network service — they work out of the box.
- **Flashes** is optional: after connecting a Blinko service you build and run yourself, you can view, record, archive, and delete notes and to-dos from the new tab. This extension provides no accounts, cloud storage, or any server-side capability.

> The extension has no developer server, uploads no user data, and contains no analytics, ads, or telemetry components.

---

## Key features

- **Replaces the new tab**: implemented via `chrome_url_overrides.newtab`. It does not change your homepage, default search engine, or startup page, and never injects into or modifies the sites you visit.
- **Frequently-visited shortcuts**: ships with Bilibili, GitHub, and V2EX by default; supports adding, deleting, and drag-to-reorder. A one-click lock next to the title prevents accidental deletion or dragging.
- **Card icons**: defaults to a Morandi-toned initial letter generated from the domain (no network requests). Optionally switch to automatic favicon fetching (the site's own `/favicon.ico` → DuckDuckGo → Google multi-level fallback, with results cached).
- **Flashes area (optional)**: connect your own Blinko to show titles, content, relative time, tags, comments, images, and Markdown to-dos.
- **Quick capture**: click "+ Add a note", type, and press Enter to publish; `Ctrl+Enter` also submits.
- **Card actions**: hover to archive or delete; tick to-dos to sync changes back to Blinko.
- **Type distinction & filtering**: Flash⚡(yellow) / Note📘(blue) / To-do📁(green); supports multi-select type filtering (keep at least one), tag filtering, pinned-only, manual refresh, and 5/30-minute auto-refresh.
- **Three themes**: follow system / light / dark; page width, corner radius, blur, and the number of Flash columns (2/3/4) are all adjustable.
- **Backup & restore**: one-click JSON export/import covering shortcuts, appearance settings, Blinko config, and filter preferences (passwords are never written to the backup).
- **Local data storage**: shortcuts, settings, tokens, and image cache are all stored locally in the browser (localStorage / IndexedDB).

---

## Installation

### Load from source (developer mode)

1. Clone or download this repository to a local directory.
2. Open Edge and go to `edge://extensions/`.
3. Turn on the "Developer mode" toggle in the lower-right corner.
4. Click "Load unpacked" and select the repository root (the folder containing `manifest.json`).
5. Open any new tab to see it in action.

> Chrome works the same way via `chrome://extensions/`.

### Install from the Edge Add-ons store

[View in Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/edifhdhhlamikihbgjmmiabofdgdlnbj)

---

## Usage

1. Open any new tab to see the shortcut cards, date/clock, and the "Flashes" area.
2. Click "+" to add a shortcut (protocol is auto-completed); hover a card and click × to delete, or drag the handle in the top-left corner to reorder.
3. Click the ⚙️ icon in the top-right to open settings, organized into four tabs: **Appearance & Layout / Shortcuts / Blinko / System** (the "System" tab handles export/import backup).
4. Adding, removing, and reordering shortcuts is done on the home page; the settings panel no longer duplicates that list.

---

## Connect Blinko (optional)

On the "Blinko" settings tab, fill in:

- **Service address**: the URL of your self-hosted Blinko site.
- **API Token (recommended)**, or enter a username and password (used only to exchange for an access token; the password is never written to disk and is dropped from memory afterward).
- Click "Test connection" to verify, then save. If a host-permission prompt appears, choose "Allow"; if you decline, the Flashes feature is unavailable but shortcuts are unaffected.

Once configured, you can read Flashes from the new tab and perform write operations such as publish / archive / delete / tick-to-do (writes only happen on your explicit clicks and never run in the background).


---

## Permissions & privacy

- **Extension API permissions**: requests no privileged APIs (no storage, tabs, cookies, webRequest, etc.). It relies solely on standard Web APIs (localStorage, IndexedDB, fetch).
- **Optional host permission** `optional_host_permissions: ["<all_urls>"]`: not granted on install. Only when you save the Blinko config does the extension use `chrome.permissions.request` to authorize that single origin you entered; you may decline.
- **Outbound requests**: occur only for ① fetching a public favicon (only the domain is sent) and ② reading/writing the Blinko service you yourself configured. No data is ever sent to third-party analytics, ad, or telemetry services.
- **Passwords never stored**: locally only the token and username are saved.

See [docs/privacy-policy.md](docs/privacy-policy.md) for details.

---

## Project structure

```
blank-tab/
├── manifest.json          # MV3 manifest (name, version, newtab override, icons)
├── index.html             # New-tab page structure + inline styles
├── script.js              # Core logic: shortcuts, Blinko read/write, filtering, settings, backup
├── manifest.fixed.json    # Review-patch manifest (kept for comparison with manifest.json)
├── script.fixed.js        # Review-patch script (not yet merged into the main script.js)
├── package.json           # Dev-only test/tooling deps, not included in the release package
├── icons/                 # 16 / 48 / 128 icons
├── tools/
│   ├── pack.js            # Whitelist packaging + reverse unzip verification (pure Node, no deps)
│   ├── generate-icons.js  # Generate icons
│   └── gen-promo-tiles.js # Generate Edge store promo tiles
├── tests/                 # Node-native tests (--test) + Playwright real-browser tests
├── docs/
│   ├── edge-store-listing-zh.md  # Edge store listing document (Chinese)
│   ├── privacy-policy.md         # Privacy policy
│   ├── blinko-api-reference.md   # Blinko API reference
│   └── legacy/                   # v1.3 historical manifest & script
├── artifacts/             # Store screenshots, promo tiles, automation results (not in release)
└── dist/                  # Packaged .zip release outputs
```

**The release package contains only runtime files**: `manifest.json`, `index.html`, `script.js`, and `icons/icon{16,48,128}.png`.

---

## Development & testing

```bash
# Install dev dependencies (jsdom + playwright-core)
npm install

# Run unit tests (Node-native test runner, no browser required)
npm test

# Individual suites
npm run test:logic      # core logic
npm run test:features   # features
npm run test:type-filter
npm run test:favicon

# Real-browser testing (Playwright + system Edge, loaded as an unpacked extension)
npm run test:browser
```

- `*.test.js` files under `tests/` run with `node --test`; `live-*.js` / `diagnose-*.js` are end-to-end scripts against a real Blinko container.
- When verifying features, prefer testing against a real Blinko service or real websites rather than static checks alone.

---


## Documentation

- [Edge store listing (Chinese)](docs/edge-store-listing-zh.md)
- [Privacy policy](docs/privacy-policy.md)
- [Blinko API reference](docs/blinko-api-reference.md)
- [Store screenshot assets guide](artifacts/screenshots/README.md)

---

