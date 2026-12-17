// Renders Chrome Web Store images into store/ using sample (fake) calendar data.
// Usage: node scripts/make_store_assets.js   (needs Playwright + Chromium)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const EXT = path.resolve(__dirname, "..");
const OUT = path.join(EXT, "store");
const b64 = f => "data:image/png;base64," + fs.readFileSync(f).toString("base64");

(async () => {
  const ctx = await chromium.launchPersistentContext("", {
    headless: true, channel: "chromium", deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const id = sw.url().split("/")[2];
  await sw.evaluate(async () => {
    const at = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
    const now = at(9, 40), H = 3600000, realNow = Date.now();
    Date.now = () => now; // freeze time for a stable picture
    const mk = (id, summary, s, e, extra = {}) => ({ id, summary, start: { dateTime: new Date(s).toISOString() }, end: { dateTime: new Date(e).toISOString() }, hangoutLink: "https://meet.google.com/abc-defg-hij", ...extra });
    const items = [
      mk("a", "Daily standup", at(9, 30), at(9, 45), { recurringEventId: "s" }),
      mk("b", "Design review", at(11), at(12)),
      mk("c", "1:1 with Alex", at(13, 30), at(14)),
      mk("d", "Weekly planning", at(15), at(16), { recurringEventId: "w" }),
      mk("e", "Customer call", at(16, 30), at(17)),
    ];
    globalThis.fetch = async () => new Response(JSON.stringify({ summary: "you@example.com", items }));
    await chrome.storage.local.set({ calendar: true, clientId: "sample.apps.googleusercontent.com", series: { w: true }, selected: { b: { on: true, end: at(12) }, e: { on: true, end: at(17) } } });
    await chrome.storage.session.set({ auth: { token: "x", exp: realNow + 10 * H } });
  });
  const pop = await ctx.newPage();
  await pop.addInitScript(() => { const d = new Date(); d.setHours(9, 40, 0, 0); const t = d.getTime(); Date.now = () => t; });
  await pop.setViewportSize({ width: 380, height: 560 });
  await pop.goto(`chrome-extension://${id}/popup.html`);
  await pop.waitForTimeout(1500);
  await pop.waitForSelector(".ev");
  await pop.evaluate(() => (document.getElementById("foot").textContent = "Updated 9:40 AM"));
  const h = await pop.evaluate(() => document.body.scrollHeight);
  await pop.setViewportSize({ width: 380, height: h });
  const shot = path.join(OUT, "_popup.png");
  await pop.screenshot({ path: shot });
  // Second shot: the "paste a Meet link" form.
  await pop.click("#add");
  await pop.fill("#mLink", "https://meet.google.com/abc-defg-hij");
  await pop.fill("#mTitle", "Weekly team sync");
  await pop.check("input[name=mType][value=weekly]");
  for (let i = 0; i < 7; i++) {
    const want = i === 1 || i === 3;
    if ((await pop.locator(`#mDays input[value="${i}"]`).isChecked()) !== want) await pop.locator("#mDays label").nth(i).click();
  }
  await pop.fill("#mTime", "10:00");
  await pop.evaluate(() => document.activeElement.blur());
  const formBottom = await pop.evaluate(() => Math.ceil(document.getElementById("addForm").getBoundingClientRect().bottom));
  await pop.setViewportSize({ width: 380, height: formBottom });
  const shot2 = path.join(OUT, "_popup2.png");
  await pop.screenshot({ path: shot2 });

  const page = await ctx.newPage();
  const icon = b64(path.join(OUT, "icon-512.png")), popup = b64(shot), popup2 = b64(shot2);
  const font = `font-family: Inter, system-ui, sans-serif;`;
  // 1280x800 screenshot
  await page.setViewportSize({ width: 1280, height: 800 });
  page.setDefaultTimeout(10000);
  await page.setContent(`<body style="margin:0;width:1280px;height:800px;${font}background:linear-gradient(135deg,#e8f0fe,#f8f9fa);display:flex;align-items:center;gap:72px;padding:0 96px;box-sizing:border-box">
    <div style="flex:1"><img src="${icon}" width="96" style="border-radius:20px">
      <h1 style="font-size:52px;line-height:1.1;margin:28px 0 18px;color:#202124">Auto-join the meetings<br>you pick, muted.</h1>
      <p style="font-size:24px;color:#5f6368;line-height:1.45;margin:0">Check meetings from your Google Calendar. At start time the extension opens them and joins with your microphone and camera off.</p></div>
    <img src="${popup}" style="width:420px;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.18)"></body>`);
  await page.screenshot({ path: path.join(OUT, "screenshot-1280x800.png"), scale: "css" });
  await page.setContent(`<body style="margin:0;width:1280px;height:800px;${font}background:linear-gradient(135deg,#e6f4ea,#f8f9fa);display:flex;align-items:center;gap:72px;padding:0 96px;box-sizing:border-box">
    <div style="flex:1"><img src="${icon}" width="96" style="border-radius:20px">
      <h1 style="font-size:52px;line-height:1.1;margin:28px 0 18px;color:#202124">No sign-in needed:<br>just paste a Meet link.</h1>
      <p style="font-size:24px;color:#5f6368;line-height:1.45;margin:0">Set a one-time or weekly schedule and it joins on time, muted with camera off. Connecting Google Calendar is optional.</p></div>
    <img src="${popup2}" style="width:420px;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.18)"></body>`);
  await page.screenshot({ path: path.join(OUT, "screenshot-2-1280x800.png"), scale: "css" });
  // 440x280 small promo tile
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<body style="margin:0;width:440px;height:280px;${font}background:#1a73e8;color:#fff;display:flex;align-items:center;gap:22px;padding:0 34px;box-sizing:border-box">
    <img src="${icon}" width="104" style="border-radius:22px;box-shadow:0 0 0 3px rgba(255,255,255,.35)">
    <div><div style="font-size:30px;font-weight:700;line-height:1.1">Meet Auto-Join</div>
    <div style="font-size:17px;opacity:.9;margin-top:10px;line-height:1.35">Auto-join meetings you pick, mic and camera off</div></div></body>`);
  await page.screenshot({ path: path.join(OUT, "promo-440x280.png"), scale: "css" });
  fs.unlinkSync(shot);
  fs.unlinkSync(shot2);
  await ctx.close();
  console.log("store assets written");
})().catch(e => { console.error(e); process.exit(1); });
