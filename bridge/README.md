# Navigator bridge

The Side quests page cannot send UDP by itself. This small program runs on the kiosk computer and passes
messages between the page and TAIT Navigator as OSC over UDP. It needs Node.js (LTS) and nothing else.

## Setup

1. Install Node.js (LTS) from https://nodejs.org on the kiosk computer.
2. Put this folder on the kiosk computer. `index.html` (the page) goes in the same folder.
3. Open `start-bridge.bat` (Windows) or `start-bridge.command` (Mac) in a text editor and set:
   - `NAV_HOST`: the IP address of the Navigator computer
   - `NAV_PORT`: the UDP port Navigator listens on
   - `LISTEN_PORT`: the UDP port this program listens on. Point Navigator's replies at this port on the kiosk computer.
4. Double click the same file to start the bridge. Leave its window open.
5. In Chrome or Edge on the kiosk computer open http://localhost:8787
   For a full screen kiosk: `chrome.exe --kiosk http://localhost:8787`
6. The keypad screen says "Navigator connected" when everything is talking.
   If the bridge is not running, the page still works and checks codes against its saved code list.

## Messages the page sends to Navigator (OSC over UDP)

| Address | Arguments | When |
|---|---|---|
| /kiosk/code | i code | The checkmark is touched |
| /kiosk/start | i code, i players, i seconds | Navigator said the code is valid |
| /kiosk/status | i busy (1), i players, i seconds left | At the start and every 2 seconds during a game |
| /kiosk/complete | i score, i team code | The game ends |
| /kiosk/status | i 0, i 0, i 0 | The game ends |
| /kiosk/ready | i 1 | The game ends, and when the bridge connects |

The game ends when the time runs out, every quiz is won, the player touches Save progress, the page resets
after 90 seconds without a touch, or a code is locked out. The score is the number of correct answers
tapped during the game.

Codes are sent as whole numbers. A code that starts with zero loses it, so 0738 arrives as 738.
To send codes as text instead, set `CODE_AS_NUMBER` to `false` near the top of the Navigator section in `index.html`.

## What the page expects back from Navigator

Send this to UDP port `LISTEN_PORT` on the kiosk computer, as OSC:

    /navigator/codeResult  i valid (1 or 0)  [i players]  [i seconds]

Players and seconds are optional. Without them the page uses 1 player and 600 seconds.
If no reply arrives within 4 seconds the page shows "No answer from Navigator".

## Changing addresses, time and so on

The addresses and defaults are at the top of the "Navigator" section in `index.html`
(`OSC`, `DEFAULT_PLAYERS`, `GAME_SECONDS`, `STATUS_EVERY`). The bridge only forwards addresses that start
with `/kiosk/`. To use a different prefix, change `allowedPrefix` in `navigator-bridge.js` too.

## Safety

Only this page can use the bridge: requests from other websites are refused, and only `/kiosk/` addresses
are forwarded. Keep any safety interlocks inside Navigator's own rules. The page should only ever request an
action, and Navigator should decide whether it is safe to run.
