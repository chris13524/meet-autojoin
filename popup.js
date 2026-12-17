const $ = id => document.getElementById(id);
const send = msg => chrome.runtime.sendMessage(msg);
const HOUR = 3600000;

if (location.search.includes("tab")) document.body.classList.add("tab");
$("redirect").textContent = chrome.identity.getRedirectURL();

let showSettings = false;
let forceSetup = false;

function fmtTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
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

async function render() {
  const local = await chrome.storage.local.get(["clientId", "email", "leadMinutes", "selected", "series"]);
  const sess = await chrome.storage.session.get(["events", "authError", "refreshedAt", "signInError"]);
  if (sess.signInError) $("signinErr").textContent = `Couldn't connect: ${sess.signInError}`;
  const selected = local.selected || {}, series = local.series || {};
  const needsClient = !local.clientId || forceSetup;
  const needsSignin = !needsClient && (sess.authError === "NEEDS_SIGNIN" || (!sess.events && !sess.authError));

  $("setup").hidden = !needsClient;
  $("signin").hidden = needsClient || !needsSignin;
  $("settings").hidden = !showSettings || needsClient;
  $("list").hidden = needsClient || needsSignin;
  $("refresh").hidden = needsClient || needsSignin;
  $("clientId").value ||= local.clientId || "";
  $("lead").value = String(local.leadMinutes ?? 1);
  $("account").textContent = local.email ? `Connected as ${local.email}` : "";

  const foot = [];
  if (sess.authError && sess.authError.startsWith("Calendar API")) foot.push(sess.authError);
  if (sess.refreshedAt) foot.push(`Updated ${fmtTime(sess.refreshedAt)}`);
  $("foot").textContent = needsClient || needsSignin ? "" : foot.join(" · ");

  if ($("list").hidden) return;
  const now = Date.now();
  const events = (sess.events || []).filter(e => e.end > now - HOUR && e.start < now + 24 * HOUR);
  const list = $("list");
  list.replaceChildren();
  if (!events.length) {
    list.innerHTML = `<div class="empty">No Google Meet meetings in the past hour or next 24 hours.</div>`;
    return;
  }

  let lastGroup = "";
  for (const ev of events) {
    const ended = ev.end <= now, live = ev.start <= now && !ended;
    const group = ended || live ? "Earlier / now" : fmtDay(ev.start);
    if (group !== lastGroup) {
      const g = document.createElement("div");
      g.className = "group";
      g.textContent = group;
      list.append(g);
      lastGroup = group;
    }
    const s = selected[ev.id];
    const checked = s ? s.on : !!(ev.recurringEventId && series[ev.recurringEventId]);

    const row = document.createElement("label");
    row.className = "ev" + (ended ? " ended" : "");
    row.title = ended ? "This meeting has ended" : live ? "In progress: checking this joins now" : "Auto-join this meeting muted with camera off";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = checked && !ended;
    cb.disabled = ended;
    cb.addEventListener("change", () => send({ type: "toggle", event: ev, on: cb.checked }));

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = ev.title;
    if (live) title.insertAdjacentHTML("beforeend", `<span class="badge">In progress</span>`);

    const when = document.createElement("div");
    when.className = "when";
    when.textContent = `${fmtTime(ev.start)} – ${fmtTime(ev.end)}${rel(ev.start)}`;

    row.append(cb, title);
    if (!ended) {
      const join = document.createElement("button");
      join.className = "join";
      join.textContent = "Join muted";
      join.title = "Open and join now, muted with camera off";
      join.addEventListener("click", e => {
        e.preventDefault();
        send({ type: "joinNow", event: ev });
        window.close();
      });
      row.append(join);
    }
    row.append(when);

    if (ev.recurringEventId && !ended) {
      const sr = document.createElement("div");
      sr.className = "series";
      const scb = document.createElement("input");
      scb.type = "checkbox";
      scb.checked = !!series[ev.recurringEventId];
      scb.addEventListener("click", e => e.stopPropagation());
      scb.addEventListener("change", () => send({ type: "toggle", event: ev, on: scb.checked, series: scb.checked }));
      const span = document.createElement("span");
      span.textContent = "Every time (recurring)";
      span.addEventListener("click", e => { e.preventDefault(); scb.click(); });
      sr.append(scb, span);
      // Keep clicks here from toggling the row's main checkbox.
      sr.addEventListener("click", e => e.preventDefault());
      row.append(sr);
    }
    list.append(row);
  }
}

$("saveClient").addEventListener("click", async () => {
  const v = $("clientId").value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(v)) {
    $("clientId").focus();
    $("clientId").style.borderColor = "#d93025";
    return;
  }
  forceSetup = false;
  await chrome.storage.session.remove(["auth", "events"]);
  await chrome.storage.session.set({ authError: "NEEDS_SIGNIN" });
  await chrome.storage.local.set({ clientId: v });
  render();
});
$("copyRedirect").addEventListener("click", () => {
  navigator.clipboard.writeText($("redirect").textContent);
  $("copyRedirect").textContent = "Copied";
});
$("connect").addEventListener("click", async () => {
  $("connect").disabled = true;
  $("connect").textContent = "Opening Google sign-in…";
  $("signinErr").textContent = "";
  const r = await send({ type: "signIn" });
  if (!r?.ok) {
    $("signinErr").textContent = `Couldn't connect: ${r?.error || "unknown error"}`;
    $("connect").disabled = false;
    $("connect").textContent = "Connect Google Calendar";
  }
});
$("refresh").addEventListener("click", async () => {
  $("refresh").textContent = "…";
  await send({ type: "refresh" });
  $("refresh").textContent = "↻";
  render();
});
$("gear").addEventListener("click", () => { showSettings = !showSettings; render(); });
$("lead").addEventListener("change", () => chrome.storage.local.set({ leadMinutes: Number($("lead").value) }));
$("changeClient").addEventListener("click", () => { forceSetup = true; showSettings = false; render(); });
$("signout").addEventListener("click", async () => { await send({ type: "signOut" }); showSettings = false; render(); });

chrome.storage.onChanged.addListener(() => render());
render();
send({ type: "refresh" }).then(render);
