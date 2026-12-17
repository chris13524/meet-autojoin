// Runs on meet.google.com. Only acts when the background worker says this meeting
// was scheduled for auto-join; otherwise it does nothing.
(() => {
  const code = location.pathname.split("/")[1]?.toLowerCase();
  if (!/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code || "")) return;

  const TIMEOUT_MS = 90000;
  let running = false;

  chrome.runtime.sendMessage({ type: "checkPending", code }, res => {
    if (res?.join) autoJoin();
  });
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === "status") return reply({ inCall: inCall() });
    if (msg.type === "join" && msg.code === code) {
      autoJoin();
      reply({ ok: true });
    }
  });

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!el && el.getClientRects().length > 0;
  const buttons = () => [...document.querySelectorAll('button, [role="button"]')].filter(visible);
  const label = el => `${el.getAttribute("aria-label") || ""} ${el.getAttribute("data-tooltip") || ""}`.toLowerCase();

  // Meet marks the mic and camera toggles with data-is-muted="true|false".
  function toggle(kind) {
    const rx = kind === "mic" ? /microphone|mic\b/ : /camera|video/;
    const toggles = buttons().filter(b => b.hasAttribute("data-is-muted"));
    return toggles.find(b => rx.test(label(b))) ||
      // Non-English UI: Meet always lists mic first, then camera.
      (toggles.length === 2 ? toggles[kind === "mic" ? 0 : 1] : null);
  }
  const isOff = b => b?.getAttribute("data-is-muted") === "true";

  const byText = rx => buttons().find(b => rx.test((b.innerText || "").trim()) && !b.disabled && b.getAttribute("aria-disabled") !== "true");
  // "This video call is being recorded / transcribed / Gemini is taking notes" consent dialog.
  // Returns its "Join now" (or similar) button, if that dialog is showing.
  const CONSENT_TEXT = /record|transcri|gemini|taking notes|captur/i;
  function consentButton() {
    for (const b of buttons()) {
      if (!/^(join now|join|continue|got it|ok)$/i.test((b.innerText || "").trim())) continue;
      for (let el = b.parentElement, i = 0; el && i < 8; el = el.parentElement, i++) {
        const t = el.innerText || "";
        if (t.length > 1500) break;
        if (CONSENT_TEXT.test(t) && /leave/i.test(t)) return b;
      }
    }
    return null;
  }
  async function acceptConsent() {
    const b = consentButton();
    if (!b) return false;
    // Make sure we're still muted before agreeing to join.
    if (!(await ensureOff(Date.now() + 15000))) return false;
    status("recording notice: joining…");
    (consentButton() || b).click();
    await sleep(800);
    return true;
  }

  const inCall = () => buttons().some(b => /leave call/.test(label(b)));

  let banner;
  function status(text, ok = true) {
    if (!banner) {
      banner = document.createElement("div");
      banner.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
        "padding:8px 14px;border-radius:8px;font:500 13px system-ui,sans-serif;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.3)";
      document.documentElement.appendChild(banner);
    }
    banner.style.background = ok ? "#1a73e8" : "#d93025";
    banner.textContent = "Auto-Join Muted: " + text;
  }
  const hideBannerSoon = () => setTimeout(() => banner?.remove(), 6000);

  // Click toggles until both mic and camera report off. Returns true when confirmed.
  async function ensureOff(deadline) {
    const lastClick = { mic: 0, cam: 0 };
    while (Date.now() < deadline) {
      const mic = toggle("mic"), cam = toggle("cam");
      if (mic && cam && isOff(mic) && isOff(cam)) return true;
      for (const [k, b] of [["mic", mic], ["cam", cam]]) {
        if (b && !isOff(b) && Date.now() - lastClick[k] > 1500) {
          b.click();
          lastClick[k] = Date.now();
        }
      }
      await sleep(300);
    }
    return false;
  }

  async function autoJoin() {
    if (running) return;
    running = true;
    const deadline = Date.now() + TIMEOUT_MS;
    // Already in this call (joined by you): leave everything alone, including your mic and camera.
    if (inCall()) {
      running = false;
      return;
    }
    try {
      status("turning off mic and camera…");
      while (Date.now() < deadline) {
        // "Do you want people to see and hear you?" dialog: pick the no-devices option.
        byText(/^continue without (microphone|camera|mic)/i)?.click();
        if (await acceptConsent()) continue;

        if (inCall()) {
          const ok = await ensureOff(Date.now() + 15000);
          for (const end = Date.now() + 8000; Date.now() < end; await sleep(400)) await acceptConsent();
          status(ok ? "joined with mic and camera off" : "in the call, but couldn't confirm mute. Check your mic!", ok);
          if (!ok) chrome.runtime.sendMessage({ type: "result", ok: false, reason: "Joined, but couldn't confirm mic/camera are off." });
          return hideBannerSoon();
        }

        const join = byText(/^(join now|ask to join|join anyway)$/i);
        if (join && toggle("mic") && toggle("cam")) {
          if (!(await ensureOff(Math.min(deadline, Date.now() + 20000)))) break;
          await sleep(400); // let Meet settle, then re-verify right before clicking
          if (!isOff(toggle("mic")) || !isOff(toggle("cam"))) continue;
          status("joining…");
          (byText(/^(join now|ask to join|join anyway)$/i) || join).click();
          // Loop again: next pass sees "Leave call" and re-verifies mute in-call.
          await sleep(1500);
          if (!inCall()) status("waiting to be let in…");
          continue;
        }
        await sleep(500);
      }
      status("didn't join: couldn't confirm mic and camera were off", false);
      chrome.runtime.sendMessage({ type: "result", ok: false });
    } finally {
      running = false;
    }
  }
})();
