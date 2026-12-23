# Cue Flash

Part of Upstage Systems. Cue Flash sends a message from the booth to a
screen the presenter can see: a confidence monitor, an iPad by the
teleprompter, or any phone or tablet on the network. Pick a quick cue,
type a custom message, or start a countdown, and it appears full screen
in big, high-contrast type. The presenter can tap the screen to confirm
they saw it.

- **Control panel**: any modern browser at the booth.
- **Display**: Safari on iPad or iPhone back to iOS 9, or any browser.
  Add it to the Home Screen for a full-screen kiosk view.
- **Companion**: plain HTTP URLs a Stream Deck button can hit.
- **Live demo**: https://apps.upstage.systems/cue-flash/ runs entirely in
  your browser, with no server, so you can try it anywhere.

## What's new in 2.0

- One-tap quick cues you can edit, reorder by removing and adding, and save
  from any custom message. Keys 1 to 9 send them.
- Countdown timers (10, 5, 2 and 1 minutes, or any length) with a label.
  The last minute turns amber and overtime counts up in red.
- Auto-clear after 10, 30 or 60 seconds.
- Presenter confirmation: the display shows "Tap to confirm" and the booth
  sees "Seen by the presenter".
- Confidence monitor on the control panel, with how many displays are
  connected and a list of recent cues to resend.
- Steadier connections: heartbeat, reconnect with backoff, and a fix for
  displays that kept polling after the WebSocket came back.
- Fonts are bundled, so nothing needs the internet during a show.
- Token can be sent as an `X-CueFlash-Token` header and is checked in
  constant time.

## Install and run

Requires [Node.js](https://nodejs.org) 16 or later.

1. Download the latest zip from https://apps.upstage.systems/cue-flash/
   and unzip it on the booth computer.
2. Double-click **Start Cue Flash.command** (Mac) or
   **Start Cue Flash.bat** (Windows). The first run installs what it needs.
   Or run `npm install` then `npm start` in a terminal.
3. The window prints the addresses to use, for example:

```
Control panel:  http://192.168.1.20:3000/control.html
Display:        http://192.168.1.20:3000/display.html
```

4. Open the display address on the presenter's iPad and tap **Share > Add to
   Home Screen**. Add `?name=Lectern` to label it.

To start it automatically on a Windows booth PC, see
[WINDOWS-STARTUP.md](WINDOWS-STARTUP.md).

## Companion and HTTP API

| Action | URL |
| --- | --- |
| Flash a message | `/api/flash?message=WRAP+UP&mode=urgent&flash=1` |
| Message that clears itself | `/api/flash?message=SLOW+DOWN&clearAfter=30` |
| Countdown | `/api/timer?minutes=5&label=Q%26A` |
| Clear | `/api/clear` |
| Current state (JSON) | `/api/state` |
| Version | `/api/version` |

`mode` is `dark`, `light` or `urgent`. Messages are capped at 80
characters. GET and POST both work.

### Optional token

Start with `CUEFLASH_TOKEN=secret npm start` to require a token on
`/api/flash`, `/api/timer` and `/api/clear`. Send it as the
`X-CueFlash-Token` header or `?token=secret`. Enter the same token in the
control panel's settings.

### Port

The default port is 3000, so existing Companion buttons keep working. Use
`PORT=8430 npm start` to change it.

## Development

```
npm install
npm test          # core and server tests
npm run build:docs  # rebuild the GitHub Pages demo and download zip in docs/
```

`public/js/cueflash-core.js` holds the cue logic and is shared by the
server and the browser demo.
