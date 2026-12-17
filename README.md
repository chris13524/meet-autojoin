# Auto-Join Muted & Camera Off for Google Meet

A Chromium extension (Chrome, Edge, Brave, Arc…) that automatically joins the Google Meet meetings you
pick, with your **microphone and camera off**. It only clicks Join after both toggles show as off. If it
can't confirm that, it doesn't join and shows a notification. It also gets past the "this call is being
recorded / transcribed" notice.

Two ways to pick meetings:

- **Paste a Meet link (no sign-in):** click **＋**, paste the link, and choose a one-time date and time
  or a weekly schedule.
- **Google Calendar (optional):** connect your calendar and check meetings from the past hour through the
  next 24 hours. **Every time** covers all occurrences of a recurring meeting. Checking an in-progress
  meeting joins it right away.

Every row has a **Join muted** button for joining immediately. ⚙ sets how early to join (default 1 min).
Meet links you open yourself are never auto-joined.

## Install (development)

1. Open `chrome://extensions` (or `edge://`, `brave://`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder (ID `jeohcpejpbfegkidcgnialdhmillfhko`, the same as the Web Store version, fixed by `key` in `manifest.json`). Don't load `dist/` zips unpacked: they have no `key`, so they get a random ID and Google sign-in fails with `redirect_uri_mismatch`.

## Google Calendar sign-in

The extension signs in with the built-in OAuth client set in `config.js`. Users can use their own Google
Cloud OAuth client under ⚙ → **Use my own OAuth client…**, which walks them through it. If `config.js` has
no client ID, connecting Calendar requires your own client; pasting links always works.

Publishing to the Chrome Web Store and setting up the OAuth project: see [PUBLISHING.md](PUBLISHING.md).

## Notes / limits

- The browser must be running at meeting time, with the computer awake. If an alarm fires late, it still
  joins up to 10 minutes after the start.
- Calendar: only your **primary** calendar is read, and declined events are hidden.
- Mute detection uses Meet's `data-is-muted` toggles. Labels are matched in English (other languages fall
  back to toggle order), and the Join button is matched by English text. If Google changes Meet's page
  layout, auto-join fails safe: it doesn't join.
