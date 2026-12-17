import { DEFAULT_CLIENT_ID } from "./config.js";
import { occurrences, isExpired } from "./manual.js";

// Auto-Join Muted: background service worker.
// - Signs in to Google Calendar (read-only) and lists Meet events from 1h ago to 24h ahead.
// - Keeps track of which events you've checked, and opens + auto-joins them at start time.

const SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const HOUR = 3600000;
const LATE_JOIN_MS = 10 * 60000; // if an alarm fires late (sleeping laptop), still join up to 10 min after start
const MEET_RE = /https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i;

// ---------- storage ----------
// local:   calendar (bool: Google Calendar connected), manual [pasted-link meetings],
//          clientId (optional user-provided override), email, leadMinutes, selected {eventId: {on, end}}, series {recurringEventId: true}, scheduled {eventId: event}
// session: auth {token, exp}, calEvents [..] (from Calendar), events [..] (calendar + pasted links), refreshedAt, pending {code: ts}, authError

async function getLocal() {
  const d = await chrome.storage.local.get(["calendar", "manual", "clientId", "email", "leadMinutes", "selected", "series", "scheduled", "fired"]);
  const st = { leadMinutes: 1, selected: {}, series: {}, scheduled: {}, fired: {}, manual: [], ...d };
  st.calendar ??= !!st.email; // installs from before "calendar" existed
  return st;
}

function isChecked(ev, { selected, series }) {
  const s = selected[ev.id];
  if (s) return s.on;
  if (ev.manual) return true; // pasted links auto-join unless you uncheck an occurrence
  return !!(ev.recurringEventId && series[ev.recurringEventId]);
}

// ---------- auth ----------
async function authUrl(interactive, state) {
  const { clientId: custom, email } = await getLocal();
  const clientId = custom || DEFAULT_CLIENT_ID; // user's own client overrides the built-in one
  if (!clientId) throw new Error("NO_CLIENT_ID");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    response_type: "token",
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: SCOPE,
    include_granted_scopes: "true",
    ...(interactive ? {} : { prompt: "none" }),
    ...(email ? { login_hint: email } : {}),
    ...(state ? { state } : {}),
  });
  return url.href;
}

async function saveToken(redirectUrl, expectState) {
  const p = new URLSearchParams(new URL(redirectUrl).hash.slice(1));
  const token = p.get("access_token");
  if (expectState && p.get("state") !== expectState) throw new Error("Sign-in state mismatch");
  if (!token) throw new Error(p.get("error") || "Sign-in failed");
  const auth = { token, exp: Date.now() + (Number(p.get("expires_in")) || 3600) * 1000 };
  await chrome.storage.session.set({ auth, authError: null });
  return token;
}

// Silent token refresh (no UI); works while you're signed in to Google in this browser.
async function silentSignIn() {
  const redirect = await chrome.identity.launchWebAuthFlow({ url: await authUrl(false), interactive: false });
  return saveToken(redirect);
}

// Interactive sign-in: open Google's page in a normal-sized window right away and watch
// for the redirect ourselves (chrome.identity's own window is slow to appear and tiny).
async function startInteractiveSignIn() {
  const state = crypto.randomUUID();
  const url = await authUrl(true, state);
  const w = 520, h = 700;
  let left, top;
  try {
    const cur = await chrome.windows.getLastFocused();
    left = Math.round(cur.left + (cur.width - w) / 2);
    top = Math.round(cur.top + Math.max(0, (cur.height - h) / 3));
  } catch {}
  const win = await chrome.windows.create({ url, type: "popup", width: w, height: h, left, top, focused: true });
  await chrome.storage.session.set({ authFlow: { tabId: win.tabs[0].id, windowId: win.id, state }, authError: "NEEDS_SIGNIN" });
}

// Registered at top level so it survives the service worker sleeping while you type your password.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  const u = info.url || tab.url;
  if (!u || !u.startsWith(chrome.identity.getRedirectURL())) return;
  const { authFlow } = await chrome.storage.session.get("authFlow");
  if (!authFlow || authFlow.tabId !== tabId) return;
  await chrome.storage.session.remove("authFlow");
  chrome.windows.remove(authFlow.windowId).catch(() => {});
  try {
    await saveToken(u, authFlow.state);
    await chrome.storage.local.set({ calendar: true });
    await refresh();
    chrome.action.openPopup?.().catch(() => {});
  } catch (e) {
    await chrome.storage.session.set({ authError: "NEEDS_SIGNIN", signInError: e.message });
  }
});

async function getToken() {
  const { auth } = await chrome.storage.session.get("auth");
  if (auth && auth.exp - Date.now() > 120000) return auth.token;
  return silentSignIn();
}

// ---------- calendar ----------
function meetLink(ev) {
  const fromConf = ev.conferenceData?.entryPoints?.find(e => e.entryPointType === "video" && MEET_RE.test(e.uri))?.uri;
  const found = ev.hangoutLink || fromConf || `${ev.location || ""} ${ev.description || ""}`.match(MEET_RE)?.[0];
  return found?.match(MEET_RE)?.[0].toLowerCase();
}

async function fetchEvents(retry = true) {
  const token = await getToken();
  const now = Date.now();
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.search = new URLSearchParams({
    timeMin: new Date(now - HOUR).toISOString(),
    timeMax: new Date(now + 24 * HOUR).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 && retry) {
    await chrome.storage.session.remove("auth");
    return fetchEvents(false);
  }
  if (!res.ok) throw new Error(`Calendar API error ${res.status}`);
  const data = await res.json();
  const email = data.summary; // primary calendar's summary is the account email
  if (email) await chrome.storage.local.set({ email });

  return (data.items || [])
    .filter(ev => ev.status !== "cancelled" && ev.start?.dateTime)
    .filter(ev => ev.attendees?.find(a => a.self)?.responseStatus !== "declined")
    .map(ev => {
      const link = meetLink(ev);
      if (!link) return null;
      const code = link.split("/").pop();
      return {
        id: ev.id,
        recurringEventId: ev.recurringEventId || null,
        title: ev.summary || "(No title)",
        start: Date.parse(ev.start.dateTime),
        end: Date.parse(ev.end?.dateTime || ev.start.dateTime) || Date.parse(ev.start.dateTime) + HOUR,
        code,
        url: `https://meet.google.com/${code}` + (email ? `?authuser=${encodeURIComponent(email)}` : ""),
      };
    })
    .filter(Boolean);
}

async function refresh() {
  const st = await getLocal();
  let res = { ok: true };
  let calFailed = false;
  if (st.calendar) {
    try {
      const calEvents = await fetchEvents();
      await chrome.storage.session.set({ calEvents, refreshedAt: Date.now(), authError: null });
    } catch (e) {
      const err = /Calendar API error/.test(e.message) ? e.message : e.message === "NO_CLIENT_ID" ? "NO_CLIENT_ID" : "NEEDS_SIGNIN";
      await chrome.storage.session.set({ authError: err });
      res = { ok: false, error: err };
      calFailed = true;
    }
  } else {
    await chrome.storage.session.set({ calEvents: [], authError: null, refreshedAt: Date.now() });
  }
  await rebuild(calFailed);
  return res;
}

// Merge (cached) calendar events with pasted-link meetings, then reschedule.
async function rebuild(calFailed = false) {
  const st = await getLocal();
  const now = Date.now();
  const manual = st.manual.filter(m => !isExpired(m, now));
  if (manual.length !== st.manual.length) await chrome.storage.local.set({ manual });
  const { calEvents = [] } = await chrome.storage.session.get("calEvents");
  const events = [...calEvents, ...manual.flatMap(m => occurrences(m, now - HOUR, now + 24 * HOUR))].sort((a, b) => a.start - b.start);
  await chrome.storage.session.set({ events });
  await reschedule(events, calFailed);
}

// ---------- scheduling ----------
async function reschedule(events, keepCalendar = false) {
  const st = await getLocal();
  const now = Date.now();
  const lead = st.leadMinutes * 60000;

  // Rebuild the scheduled set from fresh events (if we have them), else keep the old one.
  // Schedule every checked meeting that hasn't been joined yet and isn't too late to join
  // (including ones whose "join early" time has already passed: they join right away).
  let scheduled = {};
  for (const ev of events) if (isChecked(ev, st) && !st.fired[ev.id] && now < ev.start + LATE_JOIN_MS) scheduled[ev.id] = ev;
  // If the calendar couldn't be read (e.g. offline), keep calendar joins scheduled earlier.
  if (keepCalendar) for (const [id, ev] of Object.entries(st.scheduled)) if (!ev.manual && !scheduled[id]) scheduled[id] = ev;
  for (const [id, ev] of Object.entries(scheduled)) if (ev.start + LATE_JOIN_MS < now) delete scheduled[id];

  // Prune old checkbox state.
  for (const [id, s] of Object.entries(st.selected)) if (s.end < now - 24 * HOUR) delete st.selected[id];
  for (const [id, end] of Object.entries(st.fired)) if (end < now - 24 * HOUR) delete st.fired[id];

  await chrome.storage.local.set({ scheduled, selected: st.selected, fired: st.fired });

  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter(a => a.name.startsWith("ev:")).map(a => chrome.alarms.clear(a.name)));
  for (const ev of Object.values(scheduled)) {
    chrome.alarms.create("ev:" + ev.id, { when: Math.max(now + 1000, ev.start - lead) });
  }
}

async function markFired(ev) {
  const { fired = {} } = await chrome.storage.local.get("fired");
  fired[ev.id] = ev.end;
  await chrome.storage.local.set({ fired });
}

// Asks a Meet tab whether it's in the call. Returns true, false, or null if the tab didn't answer.
async function tabInCall(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: "status" });
    return !!r?.inCall;
  } catch {
    return null; // no content script (e.g. tab opened before the extension was installed/updated)
  }
}

async function triggerJoin(ev, { manual = false } = {}) {
  const tabs = await chrome.tabs.query({ url: `https://meet.google.com/${ev.code}*` });
  const states = await Promise.all(tabs.map(t => tabInCall(t.id)));

  // Already in this meeting in another tab: don't join again (just show it, if you clicked Join).
  const live = tabs[states.indexOf(true)];
  if (live) {
    if (manual) {
      await chrome.tabs.update(live.id, { active: true });
      await chrome.windows.update(live.windowId, { focused: true });
    }
    return;
  }

  // A Meet tab for this meeting we can't check might be a live call. Never reload or duplicate it.
  if (states.includes(null)) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/128.png",
      title: `Didn't auto-join "${ev.title}"`,
      message: "This meeting is already open in a tab the extension can't check. Switch to that tab to join.",
    });
    return;
  }

  const { pending = {} } = await chrome.storage.session.get("pending");
  pending[ev.code] = Date.now();
  await chrome.storage.session.set({ pending });

  // Open but not joined yet (e.g. on the pre-join screen): join in that tab.
  if (tabs.length) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.sendMessage(tab.id, { type: "join", code: ev.code }).catch(() => {});
    return;
  }
  const wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
  if (wins.length) {
    const tab = await chrome.tabs.create({ url: ev.url, active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    await chrome.windows.create({ url: ev.url, focused: true });
  }
}

// ---------- events ----------
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === "refresh") return refresh();
  if (!alarm.name.startsWith("ev:")) return;
  const id = alarm.name.slice(3);
  const st = await getLocal();
  const ev = st.scheduled[id];
  if (!ev) return;
  delete st.scheduled[id];
  st.fired[id] = ev.end;
  await chrome.storage.local.set({ scheduled: st.scheduled, fired: st.fired });
  if (isChecked(ev, st) && Date.now() < ev.start + LATE_JOIN_MS) await triggerJoin(ev);
});

async function setChecked(ev, on, wholeSeries) {
  const st = await getLocal();
  if (wholeSeries !== undefined && ev.recurringEventId) {
    if (wholeSeries) st.series[ev.recurringEventId] = true;
    else delete st.series[ev.recurringEventId];
    // Clear per-occurrence overrides for this series so the series setting applies.
    const { events = [] } = await chrome.storage.session.get("events");
    for (const e of events) if (e.recurringEventId === ev.recurringEventId) delete st.selected[e.id];
  } else {
    st.selected[ev.id] = { on, end: ev.end };
  }
  await chrome.storage.local.set({ selected: st.selected, series: st.series });

  // Checking a meeting that's already in progress joins it right away.
  const now = Date.now();
  const joinNow = on && ev.start - st.leadMinutes * 60000 <= now && now < ev.end;
  if (joinNow) await markFired(ev);
  await rebuild();
  if (joinNow) await triggerJoin(ev);
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const handlers = {
    // From the Meet content script: was this tab opened for an auto-join?
    checkPending: async () => {
      const { pending = {} } = await chrome.storage.session.get("pending");
      const t = pending[msg.code];
      if (t) {
        delete pending[msg.code];
        await chrome.storage.session.set({ pending });
      }
      return { join: !!t && Date.now() - t < LATE_JOIN_MS };
    },
    signIn: async () => {
      try {
        await chrome.storage.session.remove("signInError");
        await startInteractiveSignIn();
        return { ok: true, started: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
    signOut: async () => {
      const { auth } = await chrome.storage.session.get("auth");
      if (auth?.token) fetch(`https://oauth2.googleapis.com/revoke?token=${auth.token}`, { method: "POST" }).catch(() => {});
      await chrome.storage.session.remove(["auth", "calEvents"]);
      await chrome.storage.local.remove("email");
      await chrome.storage.local.set({ calendar: false });
      await chrome.storage.session.set({ authError: null });
      await rebuild();
      return { ok: true };
    },
    refresh,
    toggle: () => setChecked(msg.event, msg.on, msg.series),
    joinNow: async () => {
      await markFired(msg.event);
      await rebuild();
      await triggerJoin(msg.event, { manual: true });
    },
    result: async () => {
      if (!msg.ok)
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/128.png",
          title: "Auto-Join Muted",
          message: msg.reason || "Didn't join: couldn't confirm mic and camera were off.",
        });
    },
  };
  const h = handlers[msg.type];
  if (!h) return;
  Promise.resolve(h()).then(r => reply(r ?? { ok: true }), e => reply({ ok: false, error: String(e) }));
  return true;
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if (changes.leadMinutes || changes.manual) rebuild();
  if (changes.clientId) refresh();
});

function setup() {
  chrome.alarms.create("refresh", { periodInMinutes: 15, delayInMinutes: 0.1 });
}
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(() => {
  setup();
  refresh();
});

globalThis.__test = { refresh, reschedule, triggerJoin };
