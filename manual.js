// Meetings added by pasting a Meet link (no Google sign-in needed).
// Shape: { id, title, url, code, type: "once" | "weekly", at: "YYYY-MM-DDTHH:MM" (once),
//          days: [0-6] (weekly, 0 = Sunday), time: "HH:MM" (weekly), duration: minutes }

export const CODE_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/** Accepts a Meet link or bare meeting code. Returns { code, url } or null. */
export function parseMeet(input) {
  const s = (input || "").trim();
  if (CODE_RE.test(s.toLowerCase())) return { code: s.toLowerCase(), url: `https://meet.google.com/${s.toLowerCase()}` };
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.hostname !== "meet.google.com") return null;
    const code = (u.pathname.split("/")[1] || "").toLowerCase();
    if (!CODE_RE.test(code)) return null;
    const authuser = u.searchParams.get("authuser");
    return { code, url: `https://meet.google.com/${code}` + (authuser ? `?authuser=${encodeURIComponent(authuser)}` : "") };
  } catch {
    return null;
  }
}

/** Occurrences of a manual meeting that overlap [from, to], as event objects like calendar events. */
export function occurrences(m, from, to) {
  const dur = (m.duration || 60) * 60000;
  const starts = [];
  if (m.type === "once") {
    starts.push(new Date(m.at).getTime()); // local time
  } else if (m.type === "weekly" && m.days?.length && m.time) {
    const [h, min] = m.time.split(":").map(Number);
    const base = new Date(from);
    for (let i = -1; i <= Math.ceil((to - from) / 86400000) + 1; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, h, min);
      if (m.days.includes(d.getDay())) starts.push(d.getTime());
    }
  }
  return starts
    .filter(s => s + dur > from && s < to)
    .map(start => ({
      id: `m:${m.id}:${start}`,
      manualId: m.id,
      manual: true,
      recurringEventId: null,
      title: m.title || m.code,
      start,
      end: start + dur,
      code: m.code,
      url: m.url,
    }));
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Human description of the schedule, e.g. "Weekly on Mon, Wed at 9:30 AM". */
export function describe(m) {
  const t = (hhmm, date = new Date()) => {
    const [h, min] = hhmm.split(":").map(Number);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, min).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };
  if (m.type === "once") {
    const d = new Date(m.at);
    return d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  const days = [...m.days].sort();
  const label = days.join() === "1,2,3,4,5" ? "Weekdays" : days.length === 7 ? "Every day" : days.map(d => DAY_NAMES[d]).join(", ");
  return `${label} at ${t(m.time)}`;
}

/** A one-time meeting that ended more than a day ago can be cleaned up. */
export function isExpired(m, now = Date.now()) {
  return m.type === "once" && new Date(m.at).getTime() + (m.duration || 60) * 60000 < now - 86400000;
}
