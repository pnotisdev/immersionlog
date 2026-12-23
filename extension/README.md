# immersionlog browser extension (v2.3)

Track Japanese immersion from the browser toolbar or automatically while you watch and read on curated Japanese immersion sites:

- **Toolbar tracker:** start, pause, and stop timers, log past time, or resolve the active tab into its real media entry.
- **Auto-tracking (v2.0):** detects active playback/reading with idle gating, Yomitan popup lookup counting, chapter character counts (Syosetu / Kakuyomu / Ttsu), and page flips (MangaDex / Mokuro) on:
  - YouTube, Netflix, Crunchyroll, asbplayer
  - Ttsu Reader (`reader.ttsu.app`), Syosetu, Kakuyomu, MangaDex
  - Local Mokuro pages (opt-in via active tab)
- **YouTube caption difficulty analysis (v2.1):** while watching Japanese YouTube videos, reads Japanese subtitle tracks directly in your browser and computes vocabulary JLPT breakdown, kanji density, and speech speed (`mora/min`) on your Immersionlog video page.

- **Japanese-only YouTube tracking (v2.2):** a video is logged only when it's in Japanese, going by the language YouTube's auto-generated captions say is spoken. Without those, Japanese-only uploaded captions or a Japanese title or channel name count (`language.js`). Anything else is listed in the popup for a day as "Not logged: doesn't look Japanese", with a **Log anyway** button.

- **Japanese-only Netflix tracking (v2.3):** Netflix time is logged only when the audio track playing is Japanese. `netflix-audio.js` runs in Netflix's page, where its player is, and only reads the audio language; when it can't be read, the time waits in the popup with **Log anyway**, like YouTube.

- **Listening reports (v2.3)** use visible playback intervals, speed, video length, available subtitle status and Japanese YouTube cue timing. A seek leaves a gap. Replaying a section adds time and word encounters while completion counts that section once. Immersionlog automatically marks individual YouTube videos finished at 90% unique coverage. This works across sessions.
- Sessions with available timed captions contribute to the private vocabulary history. The server stores counts and matched grammar, and can use aggregate Japanese caption vocabulary for shared recommendations. Offline or skipped sessions may have caption data in browser storage until sent or removed.

Works in Firefox (128+; the Firefox Add-ons package needs 140+, or 142+ on Android) and Chromium browsers (Chrome, Edge, Brave, Vivaldi). Manifest V3, no build step, no dependencies.

## Install

**Chrome / Edge / Brave**

1. Download `immersionlog-extension.zip` from Settings → Browser extension on immersionlog.com (or use this folder) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.
3. Pin it to the toolbar.

**Firefox**

Release Firefox only installs signed add-ons. Either:

- **Try it now:** open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick `manifest.json`. It stays until Firefox restarts.
- **Install for good:** sign it once as an unlisted add-on with your AMO account (free, automatic review):
  ```bash
  npx web-ext sign --channel=unlisted --api-key=$AMO_JWT_ISSUER --api-secret=$AMO_JWT_SECRET
  ```
  then open the `.xpi` it produces in Firefox. Keys: <https://addons.mozilla.org/developers/addon/api/key/>.

## Connect

On immersionlog.com go to **Settings → Browser extension**, click **Create a connection key**, copy it, and paste it into the extension. Disconnect from the extension's footer, or revoke every key at once from the same Settings section.

## Security

- **One origin.** The extension talks only to `https://immersionlog.com`: it's the only host permission and the only `connect-src` in its content security policy. Content scripts run only on the sites listed in `manifest.json`. No `<all_urls>`, no remote code, no `eval`.
- **Minimal permissions.** `storage` (settings & key), `idle` / `alarms` (pause when AFK and flush checkpoints), `activeTab` / `scripting` (read or attach the tracker to the active tab only on click), and scoped `content_scripts` strictly limited to 9 immersion sites. No `<all_urls>`, no remote code, no analytics.
- **Pages can't ask for it.** The scripts that run inside web pages can only report what's playing. They can't read the extension's storage (in Chrome; Firefox has no such setting) or send the popup's commands.
- **A narrow key.** The connection key is not your password or your site session. It only works on the extension API (`/api/ext/*`) — start/stop/log time and read what the popup shows — and is refused everywhere else, including data export and settings. It's sent only in an `Authorization` header with cookies omitted, so websites can't make use of it. The server stores only a SHA-256 hash of it. Keys expire after 180 days without use and can be revoked any time.
- **No HTML from outside.** Everything from the server or the tab reaches the popup as text (`textContent` / form values), never parsed as HTML.
- **Server-side checks.** Every action goes through the same validation and rate limits as the website.

## Development

The API base is the `API_BASE` constant in `popup.js`. To point the extension at a local server, change it, the `host_permissions` entry and the `connect-src` in `manifest.json` together (all three must name the same origin).

Package it with:

```bash
cd extension && zip -r ../public/downloads/immersionlog-extension.zip . -x README.md "dist/*"
```

## Store publishing

Pre-built store packages live in `extension/dist/`:

- **Chrome Web Store** (`extension/dist/chrome-web-store.zip`): identical to the extension without `browser_specific_settings` in `manifest.json`. Upload at <https://chrome.google.com/webstore/devconsole> (\$5 one-time developer registration). Permissions justification: `storage` stores the user's connection key locally; `activeTab` reads the current tab URL/title only when the user clicks "Use this tab".
- **Firefox Add-ons (AMO)** (`extension/dist/firefox-amo.zip`): upload at <https://addons.mozilla.org/developers/> (free). No remote code, no analytics. Its `manifest.json` differs from the one here: no `service_worker` (Firefox uses `scripts`), Firefox 140+ / Android 142+ (the first versions with data collection consent). Both it and the extension here declare the data sent to immersionlog.com:
  - `authenticationInfo`: the connection key.
  - `browsingActivity`: links of the pages tracked.
  - `websiteContent`: titles, channel names and Japanese YouTube captions.
  - `websiteActivity`: active time, video duration, played intervals, speed, subtitle status, characters or pages read, and dictionary lookup counts.

  Rebuild it with:

  ```bash
  cd extension && rm -rf /tmp/immersionlog-firefox && mkdir /tmp/immersionlog-firefox && cp -r *.js *.css popup.html icons /tmp/immersionlog-firefox/
  jq 'del(.background.service_worker)
    | .browser_specific_settings.gecko.strict_min_version = "140.0"
    | .browser_specific_settings.gecko.data_collection_permissions.required = ["authenticationInfo", "browsingActivity", "websiteContent", "websiteActivity"]
    | .browser_specific_settings.gecko_android.strict_min_version = "142.0"' manifest.json > /tmp/immersionlog-firefox/manifest.json
  rm -f dist/firefox-amo.zip && (cd /tmp/immersionlog-firefox && zip -r - .) > dist/firefox-amo.zip
  ```
