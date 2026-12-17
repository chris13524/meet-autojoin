# Meet Auto-Join (Muted)

A Chromium extension (Chrome, Edge, Brave, Arc…). Click the toolbar icon to see your Google Meet
meetings from the **past hour through the next 24 hours** and check the ones to auto-join.
At start time it opens the meeting, turns the **mic and camera off**, and clicks **Join now** (or
**Ask to join**). It only clicks Join after both toggles show as off. If it can't confirm that, it
doesn't join and shows a notification.

- **Checkbox**: auto-join that one occurrence.
- **Every time (recurring)**: auto-join every future occurrence of a recurring meeting.
- **Checking an in-progress meeting** joins it right away.
- **Join muted**: join now, muted, without checking.
- ⚙ **Settings**: join at start time or 1/2/5 minutes early (default: 1 min early).

Meet links you open yourself are never auto-joined. Only meetings you checked are.

## Install

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder. The extension ID will be `hlaekpfkbfiojnafojlapalgaodamfci`
   (fixed by the `key` in `manifest.json`).

## One-time Google setup (~5 min)

The extension reads your calendar (read-only) with your own OAuth client:

1. In Google Cloud Console, enable the **Google Calendar API** for a project.
2. **Google Auth Platform → Branding/Audience**: set up the consent screen. Choose *Internal* if you use
   Google Workspace and that's allowed. Otherwise choose *External* and add yourself as a **test user**.
3. **Clients → Create client → Web application**, with this Authorized redirect URI:
   `https://hlaekpfkbfiojnafojlapalgaodamfci.chromiumapp.org/`
4. Paste the Client ID into the extension popup, then click **Connect Google Calendar**.

The access token is refreshed silently while you're signed in to Google in this browser.

## Notes / limits

- The browser must be running at meeting time (the extension wakes itself up; the computer can't be asleep).
  If an alarm fires late, it still joins up to 10 minutes after the start time.
- Only your **primary** calendar is read; declined events are hidden.
- Mute detection uses Meet's `data-is-muted` toggles. Labels are matched in English, and other languages
  fall back to toggle order. The Join button is matched by English text ("Join now", "Ask to join").
  If Google changes Meet's UI, auto-join fails safe: it won't join.
