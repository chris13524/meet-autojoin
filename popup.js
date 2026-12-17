import { DEFAULT_CLIENT_ID } from "./config.js";
import { parseMeet, describe } from "./manual.js";

const $ = id => document.getElementById(id);
const send = msg => chrome.runtime.sendMessage(msg);
const HOUR = 3600000;

if (location.search.includes("tab")) document.body.classList.add("tab");
$("redirect").textContent = chrome.identity.getRedirectURL();

let showSettings = false;
let showAdd = false;
let forceSetup = false;

// ---------- formatting ----------
const fmtTime = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function fmtDay(ms) {
  const d = new Date(ms), today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === tomorrow.toDateString()) return "Tomorrow";
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
}
function rel(ms) {
  const m = Math.round((ms - Date.now()) / 60000);
  if (m <= 0) return "";
  if (m < 60) return ` · in ${m} min`;
  const h = Math.floor(m / 60);
  return ` · in ${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
}
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ---------- render ----------
async function render() {
  const local = await chrome.storage.local.get(["calendar", "hideCalPrompt", "manual", "clientId", "email", "leadMinutes", "selected", "series"]);
  const sess = await chrome.storage.session.get(["events", "authError", "refreshedAt", "signInError"]);
  const selected = local.selected || {}, series = local.series || {}, manual = local.manual || [];
  const calendar = local.calendar ?? !!local.email;
  const hasDefault = !!DEFAULT_CLIENT_ID;
  const calBroken = calendar && sess.authError === "NEEDS_SIGNIN";

  // Settings
  $("settings").hidden = !showSettings;
  $("lead").value = String(local.leadMinutes ?? 1);
  $("account").textContent = calendar && local.email ? `Calendar: ${local.email}` : "Calendar: not connected";
  $("clientInfo").textContent = local.clientId ? "Using your own OAuth client." : "";
  $("connect2").hidden = calendar && !calBroken;
  $("signout").hidden = !calendar;
  $("revertClient").hidden = !(local.clientId && hasDefault);
  $("changeClient").textContent = local.clientId ? "Change OAuth client…" : "Use my own OAuth client…";

  // Own-OAuth-client setup
  $("setup").hidden = !forceSetup;
  $("clientId").value ||= local.clientId || "";
  $("setupIntro").textContent = hasDefault
    ? "Optional, for advanced users: sign in through your own Google Cloud project instead of the built-in one."
    : "Calendar access needs a Google OAuth Client ID from your own Google Cloud project (free, ~5 minutes):";

  // Add form
  $("addForm").hidden = !showAdd;

  // Calendar prompt
  $("signin").hidden = forceSetup || showAdd || (calendar ? !calBroken : !!local.hideCalPrompt);
  $("notNow").hidden = calendar;
  if (calBroken) $("signinText").textContent = "Your Google Calendar connection expired.";
  if (calBroken) $("connect").textContent = "Reconnect Google Calendar";
  if (sess.signInError) $("signinErr").textContent = `Couldn't connect: ${sess.signInError}`;

  const foot = [];
  if (sess.authError?.startsWith("Calendar API")) foot.push(sess.authError);
  if (calendar && sess.refreshedAt) foot.push(`Updated ${fmtTime(sess.refreshedAt)}`);
  $("foot").textContent = foot.join(" · ");

  renderList(sess.events || [], selected, series, calendar);
  renderLinks(manual);
}

function renderList(all, selected, series, calendar) {
  const now = Date.now();
  const events = all.filter(e => e.end > now - HOUR && e.start < now + 24 * HOUR);
  const list = $("list");
  list.replaceChildren();
  if (!events.length) {
    list.append(el("div", "empty", calendar
      ? "No Google Meet meetings in the past hour or next 24 hours."
      : "No meetings yet. Paste a Meet link with ＋ to schedule one."));
    return;
  }
  let lastGroup = "";
  for (const ev of events) {
    const ended = ev.end <= now, live = ev.start <= now && !ended;
    const group = ended || live ? "Earlier / now" : fmtDay(ev.start);
    if (group !== lastGroup) {
      list.append(el("div", "group", group));
      lastGroup = group;
    }
    const s = selected[ev.id];
    const checked = s ? s.on : ev.manual ? true : !!(ev.recurringEventId && series[ev.recurringEventId]);

    const row = el("label", "ev" + (ended ? " ended" : ""));
    row.title = ended ? "This meeting has ended" : live ? "In progress: checking this joins now" : "Auto-join this meeting muted with camera off";

    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = checked && !ended;
    cb.disabled = ended;
    cb.addEventListener("change", () => send({ type: "toggle", event: ev, on: cb.checked }));

    const title = el("div", "title", ev.title);
    if (ev.manual) title.append(el("span", "tag", "LINK"));
    if (live) title.append(el("span", "badge", "In progress"));

    row.append(cb, title);
    if (!ended) {
      const join = el("button", "join", "Join muted");
      join.title = "Open and join now, muted with camera off";
      join.addEventListener("click", e => {
        e.preventDefault();
        send({ type: "joinNow", event: ev });
        window.close();
      });
      row.append(join);
    }
    row.append(el("div", "when", `${fmtTime(ev.start)} – ${fmtTime(ev.end)}${rel(ev.start)}`));

    if (ev.recurringEventId && !ended) {
      const sr = el("div", "series");
      const scb = el("input");
      scb.type = "checkbox";
      scb.checked = !!series[ev.recurringEventId];
      scb.addEventListener("click", e => e.stopPropagation());
      scb.addEventListener("change", () => send({ type: "toggle", event: ev, on: scb.checked, series: scb.checked }));
      const span = el("span", null, "Every time (recurring)");
      span.addEventListener("click", e => { e.preventDefault(); scb.click(); });
      sr.append(scb, span);
      sr.addEventListener("click", e => e.preventDefault()); // don't toggle the row's main checkbox
      row.append(sr);
    }
    list.append(row);
  }
}

function renderLinks(manual) {
  $("links").hidden = !manual.length;
  const box = $("linkList");
  box.replaceChildren();
  for (const m of manual) {
    const row = el("div", "link");
    const info = el("div");
    info.append(el("div", "name", m.title || m.code), el("div", "sched", `${describe(m)} · ${m.duration || 60} min`));
    const del = el("button", null, "✕");
    del.title = "Remove this link";
    del.addEventListener("click", async () => {
      const { manual: cur = [] } = await chrome.storage.local.get("manual");
      await chrome.storage.local.set({ manual: cur.filter(x => x.id !== m.id) });
    });
    row.append(info, del);
    box.append(row);
  }
}

// ---------- add a Meet link ----------
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
DAY_LETTERS.forEach((d, i) => {
  const l = el("label");
  l.title = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i];
  const c = el("input");
  c.type = "checkbox";
  c.value = i;
  l.append(c, d);
  $("mDays").append(l);
});
const pad = n => String(n).padStart(2, "0");
function resetAddForm() {
  // Default: the next half hour.
  const d = new Date(Date.now() + 30 * 60000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  $("mLink").value = "";
  $("mTitle").value = "";
  $("mAt").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $("mTime").value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  document.querySelectorAll("#mDays input").forEach(c => (c.checked = Number(c.value) === d.getDay()));
  document.querySelector('input[name=mType][value=once]').checked = true;
  $("mDur").value = "60";
  $("mErr").textContent = "";
  syncType();
}
function syncType() {
  const weekly = document.querySelector("input[name=mType]:checked").value === "weekly";
  $("onceFields").hidden = weekly;
  $("weeklyFields").hidden = !weekly;
}
document.querySelectorAll("input[name=mType]").forEach(r => r.addEventListener("change", syncType));

$("add").addEventListener("click", () => {
  showAdd = !showAdd;
  forceSetup = false;
  if (showAdd) resetAddForm();
  render().then(() => showAdd && $("mLink").focus());
});
$("mCancel").addEventListener("click", () => { showAdd = false; render(); });
$("mSave").addEventListener("click", async () => {
  const meet = parseMeet($("mLink").value);
  if (!meet) return ($("mErr").textContent = "Paste a Google Meet link like https://meet.google.com/abc-defg-hij");
  const type = document.querySelector("input[name=mType]:checked").value;
  const m = {
    id: crypto.randomUUID().slice(0, 8),
    title: $("mTitle").value.trim(),
    ...meet,
    type,
    duration: Number($("mDur").value),
  };
  if (type === "once") {
    if (!$("mAt").value) return ($("mErr").textContent = "Pick a date and time.");
    m.at = $("mAt").value;
    if (new Date(m.at).getTime() + m.duration * 60000 < Date.now()) return ($("mErr").textContent = "That time has already passed.");
  } else {
    m.days = [...document.querySelectorAll("#mDays input:checked")].map(c => Number(c.value));
    m.time = $("mTime").value;
    if (!m.days.length) return ($("mErr").textContent = "Pick at least one day.");
    if (!m.time) return ($("mErr").textContent = "Pick a time.");
  }
  const { manual = [] } = await chrome.storage.local.get("manual");
  await chrome.storage.local.set({ manual: [...manual, m] }); // background reschedules
  showAdd = false;
  render();
});

// ---------- calendar / OAuth ----------
async function connect() {
  const { clientId } = await chrome.storage.local.get("clientId");
  if (!clientId && !DEFAULT_CLIENT_ID) {
    forceSetup = true; // no built-in client: user must bring their own
    showSettings = false;
    return render();
  }
  $("signinErr").textContent = "";
  for (const b of [$("connect"), $("connect2")]) { b.disabled = true; b.textContent = "Opening Google sign-in…"; }
  const r = await send({ type: "signIn" });
  if (!r?.ok) {
    $("signinErr").textContent = `Couldn't connect: ${r?.error || "unknown error"}`;
    for (const b of [$("connect"), $("connect2")]) { b.disabled = false; b.textContent = "Connect Google Calendar"; }
  }
}
$("connect").addEventListener("click", connect);
$("connect2").addEventListener("click", connect);
$("notNow").addEventListener("click", () => chrome.storage.local.set({ hideCalPrompt: true }));

async function resetAuth() {
  await chrome.storage.session.remove(["auth", "calEvents", "signInError"]);
  await chrome.storage.session.set({ authError: "NEEDS_SIGNIN" });
}
$("saveClient").addEventListener("click", async () => {
  const v = $("clientId").value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(v)) {
    $("clientId").focus();
    $("clientId").style.borderColor = "#d93025";
    return;
  }
  forceSetup = false;
  await resetAuth();
  await chrome.storage.local.set({ clientId: v, hideCalPrompt: false });
  render();
});
$("copyRedirect").addEventListener("click", () => {
  navigator.clipboard.writeText($("redirect").textContent);
  $("copyRedirect").textContent = "Copied";
});
$("cancelSetup").addEventListener("click", () => { forceSetup = false; render(); });
async function useBuiltIn() {
  forceSetup = false;
  showSettings = false;
  const { clientId } = await chrome.storage.local.get("clientId");
  if (clientId) {
    await resetAuth();
    await chrome.storage.local.remove("clientId");
  }
  render();
}
$("revertClient").addEventListener("click", useBuiltIn);
$("changeClient").addEventListener("click", () => { forceSetup = true; showSettings = false; showAdd = false; render(); });
$("signout").addEventListener("click", async () => { await send({ type: "signOut" }); showSettings = false; render(); });

// ---------- misc ----------
$("refresh").addEventListener("click", async () => {
  $("refresh").textContent = "…";
  await send({ type: "refresh" });
  $("refresh").textContent = "↻";
  render();
});
$("gear").addEventListener("click", () => { showSettings = !showSettings; render(); });
$("lead").addEventListener("change", () => chrome.storage.local.set({ leadMinutes: Number($("lead").value) }));

chrome.storage.onChanged.addListener(() => render());
render();
send({ type: "refresh" }).then(render);
