# Publishing Meet Auto-Join

Pasting Meet links works for everyone with no setup. The steps below are for the **Google Calendar**
feature (your built-in OAuth client) and the **Chrome Web Store** listing.

Order matters: the Web Store assigns the extension's ID, and the OAuth client needs that ID in its
redirect URI. So: **pages → store draft (get ID) → OAuth project → finish & submit.**

> **Name check.** Google's OAuth branding rules and the Web Store's trademark rules don't allow names that
> look like they come from Google. "Meet Auto-Join" could be flagged during review. Safer:
> **"Auto-Join for Google Meet"** ("for Google Meet" is the accepted pattern). Rename in `manifest.json`
> (`name`), `popup.html`, `docs/` and the OAuth consent screen before you submit.

## 1. Host the homepage and privacy policy (GitHub Pages)

Google's OAuth verification and the Web Store both need a public homepage and privacy policy. They're in `docs/`.

1. Repo **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, branch `main`, folder `/docs`.
   (Free Pages needs a public repo, or GitHub Pro.)
2. After a minute they're live at:
   - Homepage: `https://chris13524.github.io/meet-autojoin/`
   - Privacy policy: `https://chris13524.github.io/meet-autojoin/privacy.html`
   - Terms of service: `https://chris13524.github.io/meet-autojoin/terms.html`

## 2. Create the Web Store draft (to get the extension ID)

1. Register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
   ($5 one-time fee). It also asks for your trader/non-trader status (EU Digital Services Act).
2. Build the upload zip (this strips the `key` field, which the store rejects):
   ```bash
   ./scripts/package.sh
   ```
3. Dashboard → **New item** → upload `dist/meet-autojoin-<version>.zip`. **Don't submit yet.**
4. Copy the 32-letter **item ID** shown for the draft. This extension's is `jeohcpejpbfegkidcgnialdhmillfhko`, so the redirect URI is `https://jeohcpejpbfegkidcgnialdhmillfhko.chromiumapp.org/`.
5. Recommended: **Package → View public key**, and paste that value as `"key"` in `manifest.json`.
   Your local *Load unpacked* copy then has the same ID as the store version, so one redirect URI covers both.

## 3. Set up the Google Cloud OAuth project

At [console.cloud.google.com](https://console.cloud.google.com):

1. Create or select a project. **APIs & Services → Library → Google Calendar API → Enable.**
2. **Google Auth Platform → Branding**
   - App name (see the name check above), user support email
   - App logo: `store/oauth-logo-120.png` (120×120)
   - Home page, privacy policy and terms of service: the three GitHub Pages URLs
   - Authorized domains: `chris13524.github.io`. Verify ownership in
     [Google Search Console](https://search.google.com/search-console) with the HTML-tag method:
     add the `<meta>` tag to `docs/index.html`.
   - Developer contact email
3. **Audience**: User type **External** → **Publish app** (status *In production*).
4. **Data Access → Add or remove scopes**: add `https://www.googleapis.com/auth/calendar.events.readonly`.
5. **Clients → Create client → Web application.** Authorized redirect URIs:
   - `https://jeohcpejpbfegkidcgnialdhmillfhko.chromiumapp.org/` (Web Store item `jeohcpejpbfegkidcgnialdhmillfhko`)
   - `https://hlaekpfkbfiojnafojlapalgaodamfci.chromiumapp.org/` (current dev ID; not needed if you did 2.5)
6. Put the Client ID in `config.js`:
   ```js
   export const DEFAULT_CLIENT_ID = "1234-abc.apps.googleusercontent.com";
   ```
   Client IDs are public identifiers, so committing it is fine. No client secret is used.
7. **Verification.** `calendar.events.readonly` is a *sensitive* scope (not *restricted*: no paid security audit).
   On **Verification Center**, submit for verification. You'll need:
   - **Scope justification:** "The extension lists the user's Google Meet meetings from the past hour and
     next 24 hours so the user can choose which ones to auto-join. Event data is read only in the user's
     browser and is never sent to any server."
   - **Demo video** (unlisted YouTube): install → Connect Google Calendar (show the consent screen, with the
     client ID visible in the address bar) → meeting list → check a meeting → it auto-joins muted.
   - Review usually takes a few days to a few weeks. Until then, up to 100 users can sign in after an
     "unverified app" warning. Pasting Meet links still works for everyone.

## 4. Finish the store listing and submit

Re-run `./scripts/package.sh` (now with your client ID) and upload the new zip to the draft.

**Store listing**
- Description (example):
  > Auto-joins the Google Meet meetings you choose, with your microphone and camera turned off.
  > Paste a Meet link and set a one-time or weekly time, or connect Google Calendar and check meetings from
  > the past hour and next 24 hours. At start time the extension opens the meeting, turns off your mic and
  > camera, confirms they're off, then clicks Join. It also gets past the "this call is being recorded"
  > notice. Meetings you didn't choose are never joined. No servers, no tracking.
- Category: *Productivity / Workflow & Planning*
- Icon: `store/store-icon-128.png` (128×128, 96×96 artwork with transparent padding). Screenshots: `store/screenshot-1280x800.png`, `store/screenshot-2-1280x800.png`.
  Small promo tile: `store/promo-440x280.png`
- Homepage URL and support URL (GitHub issues)

**Privacy practices**
- Single purpose: "Automatically join Google Meet meetings the user selected, with microphone and camera off."
- Permission justifications:
  | Permission | Justification |
  |---|---|
  | `identity` | Optional Google sign-in to read the user's calendar (read-only) and list their Meet meetings. |
  | `storage` | Saves the meetings the user chose, pasted Meet links, and settings locally. |
  | `alarms` | Opens each chosen meeting at its scheduled start time. |
  | `notifications` | Tells the user if a meeting wasn't joined because mute couldn't be confirmed. |
  | `meet.google.com` | Content script turns off mic and camera and clicks Join, only on meetings the user chose. |
  | `www.googleapis.com` | Google Calendar API requests (read-only). |
  | `*.chromiumapp.org` | Detects the Google sign-in redirect to finish connecting the calendar. |
- Remote code: **No**.
- Data usage: check **Personally identifiable information** (account email) and **Authentication
  information** (OAuth token). For calendar event titles and times, also check **Personal communications**:
  when unsure, disclose more. Then check all three certifications (no selling, no unrelated use, no creditworthiness).
- Privacy policy URL: the GitHub Pages `privacy.html`.

**Distribution**: Public, all regions → **Submit for review.** Extensions with host permissions often get
an in-depth review, which takes a few days.

## Updating later

Bump `version` in `manifest.json` → `./scripts/package.sh` → dashboard → **Package → Upload new package** → submit.

## Regenerating assets

```bash
python3 scripts/make_icons.py          # icons/ and store/oauth-logo-120.png
node scripts/make_store_assets.js      # store screenshots + promo tile (needs Playwright)
```
