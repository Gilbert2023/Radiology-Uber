/* MRI SafeScreen – UI: camera → save → read → flag → MRSO sign-off → archive */
(function () {
  "use strict";
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const E = window.SafeEngine, S = window.SafeStore;

  const settings = Object.assign({ engine: "ocr", apiKey: "", aiModel: "claude-sonnet-5-5", confTh: 60, scanner: "SIGNA 1.5T" },
    JSON.parse(localStorage.getItem("ss_settings") || "{}"));
  const saveSettings = () => localStorage.setItem("ss_settings", JSON.stringify(settings));

  let user = null, rec = null, stream = null, step = 1, flagFilter = "all";

  /* ---------------- helpers ---------------- */
  function toast(msg, ms = 2600) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms);
  }
  function modal(title, html, actions = [{ label: "OK", primary: true }]) {
    return new Promise(res => {
      $("#mTitle").textContent = title; $("#mBody").innerHTML = html;
      const box = $("#mActions"); box.innerHTML = "";
      actions.forEach(a => {
        const b = document.createElement("button");
        b.className = "btn " + (a.primary ? "btn-primary" : a.danger ? "btn-danger" : "");
        b.textContent = a.label; b.onclick = () => { $("#modal").hidden = true; res(a.value ?? a.label); };
        box.appendChild(b);
      });
      $("#modal").hidden = false;
    });
  }
  const uid = () => "SS-" + new Date().toISOString().slice(2, 10).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  const fmt = iso => iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "–";
  const STATUS = { pending: "Awaiting screening", screened: "Awaiting MRSO", approved: "Approved", conditional: "Conditional", hold: "On hold", rejected: "Do not scan" };

  function newRecord() {
    return { id: uid(), createdAt: new Date().toISOString(), capturedBy: user.name + " (" + user.role + ")",
      patient: {}, pages: [], lines: [], result: null, verified: {}, signoff: null, status: "draft", audit: [] };
  }
  function audit(action) { rec.audit.push({ at: new Date().toISOString(), by: user.name, action }); }

  /* ---------------- MRI Suite connection ---------------- */
  // Served from MRI Suite at /safescreen/ → staff sign in with their MRI Suite account and every form is
  // uploaded to the central database. Served anywhere else → stand-alone, device-only mode with a unit PIN.
  const API = new URL("../api/safescreen/", location.href).href;
  const IN_SUITE = /^\/safescreen\//.test(location.pathname);
  let connected = false;
  const canSign = () => !connected || !!user?.canSign;

  async function api(path, opts = {}) {
    const r = await fetch(API + path, { credentials: "same-origin", cache: "no-store", ...opts });
    const ct = r.headers.get("content-type") || "";
    const body = ct.includes("json") ? await r.json().catch(() => ({})) : {};
    if (!r.ok) { const e = new Error(body.error || `Server error ${r.status}`); e.status = r.status; throw e; }
    return body;
  }

  /** Save on this device first (works offline), then upload to MRI Suite when connected. */
  async function persist(r) {
    r.synced = false; r.syncError = null;
    await S.save(r);
    if (connected) return syncRecord(r);
  }
  const syncing = new Set();
  async function syncRecord(r) {
    if (!connected || syncing.has(r.id) || !navigator.onLine) return false;
    syncing.add(r.id); setSync("busy");
    try {
      const { pages, ...body } = r;
      await api("records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, pageCount: pages.length }) });
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i]; if (p.uploaded) continue;
        const blob = await (await fetch(p.img)).blob();
        const qs = new URLSearchParams({ q: JSON.stringify(p.q || {}), label: p.label || "" });
        await api(`records/${encodeURIComponent(r.id)}/pages/${i + 1}?${qs}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: blob });
        p.uploaded = true;
      }
      r.synced = true; r.syncedAt = new Date().toISOString(); r.syncError = null;
      await S.save(r); setSync("ok"); return true;
    } catch (e) {
      if (e.status === 401) { setSync("auth"); toast("Signed out of MRI Suite – sign in again to upload"); }
      else if (e.status) { r.syncError = e.message; await S.save(r); setSync("err"); toast("Upload refused: " + e.message, 5000); }
      else setSync("offline"); // network – retried automatically
      return false;
    } finally { syncing.delete(r.id); refreshBadge(); }
  }
  async function syncAll() {
    if (!connected || !navigator.onLine) return;
    const all = await S.all();
    for (const r of all.filter(x => !x.synced && x.status !== "draft" && !x.syncError)) await syncRecord(r);
    // Uploaded copies are kept on the phone for 3 days, then removed (MRI Suite keeps the record).
    const cutoff = Date.now() - 3 * 864e5;
    for (const r of all.filter(x => x.synced && new Date(x.syncedAt || x.updatedAt || 0).getTime() < cutoff)) await S.remove(r.id);
  }
  function setSync(state) {
    const p = $("#syncPill"); if (!p) return;
    const map = { ok: ["pill-green", "☁ Saved to MRI Suite"], busy: ["pill-amber", "⟳ Uploading…"], offline: ["pill-red", "Waiting for network"], auth: ["pill-red", "Sign in to upload"], err: ["pill-red", "Upload problem"] };
    const [cls, txt] = map[state] || map.ok; p.className = "pill " + cls; p.textContent = txt; p.hidden = false;
  }
  setInterval(() => { if (user) syncAll(); }, 60000);

  /* ---------------- lock / login ---------------- */
  function initLock() {
    const first = !S.hasPin();
    if (first) {
      $("#lockTitle").textContent = "Set up this device";
      $("#lockHint").textContent = "First use: choose a unit PIN (4–12 digits). It encrypts every record stored on this device – share it only with MRI staff.";
      $("#pinLabel").textContent = "Create unit PIN"; $("#lockBtn").textContent = "Create PIN & start";
    }
    const last = JSON.parse(localStorage.getItem("ss_user") || "null");
    if (last) { $("#staffName").value = last.name; $("#staffRole").value = last.role; }
    $("#lockForm").onsubmit = async e => {
      e.preventDefault();
      const pin = $("#pin").value.trim();
      if (!/^\d{4,12}$/.test(pin)) return showErr("PIN must be 4–12 digits.");
      $("#lockBtn").textContent = "Unlocking…";
      const ok = await S.unlock(pin);
      if (!ok) { $("#lockBtn").textContent = "Unlock"; return showErr("Incorrect PIN."); }
      user = { name: $("#staffName").value.trim(), role: $("#staffRole").value };
      localStorage.setItem("ss_user", JSON.stringify(user));
      $("#pin").value = "";
      enterApp();
    };
    function showErr(m) { const el = $("#lockErr"); el.hidden = false; el.textContent = m; el.style.animation = "none"; el.offsetHeight; el.style.animation = ""; }
  }
  function enterApp() {
    $("#lock").hidden = true; $("#app").hidden = false;
    $("#userName").textContent = user.name + " · " + user.role;
    $("#userInit").textContent = user.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
    if (user.role === "MRSO" || user.role === "Radiologist" || (connected && user.canSign)) $("#mrsoName").value = user.name;
    if (connected) {
      $("#mrsoName").readOnly = true;
      $("#lockBtnTop").textContent = "⌂"; $("#lockBtnTop").title = "Back to MRI Suite";
      $("#suiteLink").hidden = false; $("#wipe").textContent = "Clear this device’s copies";
      if (!user.canCapture) { $('.tab[data-view="new"]').hidden = true; showView("records"); }
      syncAll();
    }
    rec = newRecord(); renderPages(); goStep(1); refreshBadge();
    const first = user.name.replace(/^(dr|mr|mrs|ms|prof|rev)\.?\s+/i, "").split(" ")[0];
    toast(`Welcome, ${first} 👋`);
    resetIdle();
  }
  function lock() {
    if (connected) { location.href = "/"; return; }
    stopCam(); S.lock(); user = null;
    $("#app").hidden = true; $("#lock").hidden = false; $("#lockBtn").textContent = "Unlock"; $("#lockErr").hidden = true;
  }
  let idleT; function resetIdle() { clearTimeout(idleT); if (user && !connected) idleT = setTimeout(() => { lock(); toast("Locked after 10 minutes of inactivity"); }, 600000); }
  ["click", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, resetIdle, { passive: true }));

  /* ---------------- navigation ---------------- */
  $$(".tab").forEach(t => t.onclick = () => showView(t.dataset.view));
  function showView(v) {
    $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === v));
    $$(".view").forEach(x => x.classList.toggle("active", x.id === "view-" + v));
    if (v === "records") renderRecords();
    if (v !== "new") stopCam();
  }
  function goStep(n) {
    step = n;
    $$(".step").forEach(s => s.hidden = +s.dataset.step !== n);
    $$("#stepper li").forEach(li => { const k = +li.dataset.step; li.classList.toggle("active", k === n); li.classList.toggle("done", k < n); });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $$("[data-goto]").forEach(b => b.onclick = () => goStep(+b.dataset.goto));
  $$("#stepper li").forEach(li => li.onclick = () => { const k = +li.dataset.step; if (k < step) goStep(k); });

  /* ---------------- network ---------------- */
  function net() {
    const on = navigator.onLine, p = $("#netPill");
    p.className = "pill " + (on ? "pill-green" : "pill-red"); p.querySelector("span").textContent = on ? "Online" : "Offline";
  }
  addEventListener("online", () => { net(); toast(connected ? "Back online – uploading waiting forms" : "Back online – pending forms can be screened now"); refreshBadge(); syncAll(); });
  addEventListener("offline", () => { net(); toast("Offline – you can still capture and save forms"); });
  net();

  /* ---------------- image processing ---------------- */
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
  function toCanvas(img, maxW = 1800) {
    const w0 = img.videoWidth || img.naturalWidth || img.width, h0 = img.videoHeight || img.naturalHeight || img.height;
    const sc = Math.min(1, maxW / Math.max(w0, h0));
    const c = document.createElement("canvas"); c.width = Math.round(w0 * sc); c.height = Math.round(h0 * sc);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c;
  }
  function gray(c) {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, g = new Float32Array(c.width * c.height);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return g;
  }
  function small(c, w = 400) { const s = document.createElement("canvas"); s.width = w; s.height = Math.round(c.height * w / c.width); s.getContext("2d").drawImage(c, 0, 0, s.width, s.height); return s; }

  /** Quality check: blur (variance of Laplacian), darkness, glare */
  function quality(c) {
    const s = small(c), g = gray(s), W = s.width, H = s.height;
    let sum = 0, glare = 0, lap = [], m = 0;
    for (let i = 0; i < g.length; i++) { sum += g[i]; if (g[i] > 250) glare++; }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W]; lap.push(v); m += v;
    }
    m /= lap.length; let vr = 0; for (const v of lap) vr += (v - m) ** 2; vr /= lap.length;
    const mean = sum / g.length, glareP = glare / g.length * 100;
    const issues = [];
    if (vr < 90) issues.push("blurry");
    if (mean < 70) issues.push("too dark");
    if (glareP > 6) issues.push("glare");
    return { blur: Math.round(vr), mean: Math.round(mean), glare: +glareP.toFixed(1), issues,
      grade: issues.length === 0 ? "good" : issues.length === 1 && !issues.includes("blurry") ? "warn" : "bad" };
  }

  /** Auto-clean: crop to the paper, grayscale, stretch contrast, light sharpen */
  function clean(c) {
    // 1. crop: paper is brighter than background – find rows/cols mostly bright
    const s = small(c, 300), g = gray(s), W = s.width, H = s.height;
    const sorted = Float32Array.from(g).sort(), thr = sorted[Math.floor(g.length * 0.5)] * 0.85;
    const rowOk = y => { let n = 0; for (let x = 0; x < W; x++) if (g[y * W + x] > thr) n++; return n / W > 0.5; };
    const colOk = x => { let n = 0; for (let y = 0; y < H; y++) if (g[y * W + x] > thr) n++; return n / H > 0.5; };
    let t = 0, b = H - 1, l = 0, r = W - 1;
    while (t < H / 3 && !rowOk(t)) t++; while (b > H * 2 / 3 && !rowOk(b)) b--;
    while (l < W / 3 && !colOk(l)) l++; while (r > W * 2 / 3 && !colOk(r)) r--;
    const k = c.width / W, cw = (r - l + 1) * k, ch = (b - t + 1) * k;
    const out = document.createElement("canvas");
    const crop = cw > c.width * 0.5 && ch > c.height * 0.5;
    out.width = Math.round(crop ? cw : c.width); out.height = Math.round(crop ? ch : c.height);
    const ctx = out.getContext("2d");
    ctx.drawImage(c, crop ? l * k : 0, crop ? t * k : 0, out.width, out.height, 0, 0, out.width, out.height);
    // 2. grayscale + percentile contrast stretch
    const id = ctx.getImageData(0, 0, out.width, out.height), d = id.data, gg = new Uint8ClampedArray(d.length / 4);
    const hist = new Uint32Array(256);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; gg[j] = v; hist[v]++; }
    let acc = 0, lo = 0, hi = 255; const n = gg.length;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < n * 0.02) lo = v; if (acc < n * 0.97) hi = v; }
    const span = Math.max(1, hi - lo);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = Math.max(0, Math.min(255, (gg[j] - lo) * 255 / span)); d[i] = d[i + 1] = d[i + 2] = v; }
    ctx.putImageData(id, 0, 0);
    // 3. light unsharp via filter where supported
    const o2 = document.createElement("canvas"); o2.width = out.width; o2.height = out.height;
    const c2 = o2.getContext("2d"); c2.filter = "contrast(1.15)"; c2.drawImage(out, 0, 0);
    return o2;
  }
  function rotate(dataUrl, deg) {
    return loadImg(dataUrl).then(img => {
      const c = document.createElement("canvas"); const swap = deg % 180 !== 0;
      c.width = swap ? img.height : img.width; c.height = swap ? img.width : img.height;
      const x = c.getContext("2d"); x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(img, -img.width / 2, -img.height / 2);
      return c.toDataURL("image/jpeg", 0.85);
    });
  }

  async function addPage(source, label) {
    let c = toCanvas(source);
    const q = quality(c);
    if (q.grade === "bad") {
      const choice = await modal("Retake suggested",
        `<p>This photo looks <b>${q.issues.join(" and ")}</b>. Unclear text may be missed.</p>
         <img src="${c.toDataURL("image/jpeg", .6)}"><p class="small muted">Tips: hold the phone flat above the page, avoid shadows and ceiling-light glare, tap to focus.</p>`,
        [{ label: "Keep anyway", value: "keep" }, { label: "Retake", primary: true, value: "retake" }]);
      if (choice === "retake") return toast("Ready – capture the page again");
    }
    if ($("#autoClean").checked) c = clean(c);
    rec.pages.push({ img: c.toDataURL("image/jpeg", 0.85), q, label: label || "Camera", at: new Date().toISOString() });
    audit(`Page ${rec.pages.length} captured (${label || "camera"})`);
    renderPages();
    toast(`Page ${rec.pages.length} added ${q.grade === "good" ? "✓ good quality" : "– check quality"}`);
  }

  function renderPages() {
    const box = $("#pages"); box.innerHTML = "";
    rec.pages.forEach((p, i) => {
      const el = document.createElement("div"); el.className = "page";
      const qc = p.q.grade === "good" ? "q-good" : p.q.grade === "warn" ? "q-warn" : "q-bad";
      el.innerHTML = `<img src="${p.img}" alt="Page ${i + 1}"><span class="pill q ${qc}">P${i + 1} · ${p.q.grade === "good" ? "Good" : esc(p.q.issues.join(", "))}</span>
        <div class="tools"><button data-a="view" title="View">🔍</button><button data-a="rot" title="Rotate">⟳</button><button data-a="del" title="Remove">🗑</button></div>`;
      el.querySelector('[data-a="view"]').onclick = () => modal(`Page ${i + 1}`, `<img src="${p.img}">`);
      el.querySelector('[data-a="rot"]').onclick = async () => { p.img = await rotate(p.img, 90); renderPages(); };
      el.querySelector('[data-a="del"]').onclick = () => { rec.pages.splice(i, 1); renderPages(); };
      box.appendChild(el);
    });
    const has = rec.pages.length > 0;
    $("#toRead").disabled = !has; $("#saveOffline").disabled = !has;
    $("#s1hint").textContent = has ? `${rec.pages.length} page${rec.pages.length > 1 ? "s" : ""} ready` : "Add at least one page to continue.";
  }

  /* ---------------- camera ---------------- */
  async function startCam() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      const v = $("#video"); v.srcObject = stream; v.hidden = false; await v.play();
      $("#camEmpty").hidden = true; $("#camGuide").hidden = false;
      $("#camStart").hidden = true; $("#camShot").hidden = false; $("#camStop").hidden = false;
    } catch (e) {
      modal("Camera unavailable", `<p>${esc(e.message || e)}</p><p class="small muted">Allow camera access in the browser, use HTTPS, or use <b>Upload photo/scan</b> instead.</p>`);
    }
  }
  function stopCam() {
    if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    $("#video").hidden = true; $("#camEmpty").hidden = false; $("#camGuide").hidden = true;
    $("#camStart").hidden = false; $("#camShot").hidden = true; $("#camStop").hidden = true;
  }
  $("#camStart").onclick = startCam; $("#camStop").onclick = stopCam;
  $("#camShot").onclick = () => {
    const f = $("#camFlash"); f.classList.remove("go"); f.offsetWidth; f.classList.add("go");
    if (navigator.vibrate) navigator.vibrate(40);
    addPage($("#video"), "Camera");
  };
  $("#fileIn").onchange = async e => {
    for (const file of e.target.files) {
      const url = URL.createObjectURL(file); const img = await loadImg(url);
      await addPage(img, file.name); URL.revokeObjectURL(url);
    }
    e.target.value = "";
  };

  /* ---------------- sample form ---------------- */
  $("#sampleBtn").onclick = async () => {
    await document.fonts.load("28px Caveat").catch(() => {});
    const c = document.createElement("canvas"); c.width = 1240; c.height = 1500;
    const x = c.getContext("2d");
    x.fillStyle = "#fbfaf6"; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#2C3135"; x.font = "bold 40px Arial"; x.fillText("MRI SAFETY SCREENING QUESTIONNAIRE", 80, 110);
    x.fillStyle = "#FDA900"; x.fillRect(80, 130, 1080, 8);
    x.fillStyle = "#111"; x.font = "26px Arial";
    x.fillText("Accession No: BH-MR-DEMO-001        Weight: 82 kg", 80, 190);
    const qs = [
      ["Do you have a cardiac pacemaker or defibrillator?", "no"],
      ["Do you have a cochlear (ear) implant?", "no"],
      ["Have you ever had metal in your eyes or worked as a welder?", "yes"],
      ["Do you have a neurostimulator or brain clip?", "no"],
      ["Have you had any surgery in the last 6 weeks?", "no"],
      ["Do you have any implants, joint replacements or stents?", "yes"],
      ["Any shrapnel or bullet injuries?", "no"],
      ["Are you pregnant or could you be pregnant?", "no"],
      ["Do you have tattoos or permanent make-up?", "yes"],
      ["Do you have kidney disease or allergies?", "no"],
      ["Are you claustrophobic?", "yes"],
    ];
    let y = 270;
    qs.forEach(([q, a], i) => {
      x.font = "26px Arial"; x.fillStyle = "#111";
      x.fillText(`${i + 1}. ${q}`, 80, y);
      x.fillText("Yes [" + (a === "yes" ? "X" : " ") + "]   No [" + (a === "no" ? "X" : " ") + "]", 880, y + 44);
      x.strokeStyle = "#ddd"; x.beginPath(); x.moveTo(80, y + 64); x.lineTo(1160, y + 64); x.stroke();
      y += 92;
    });
    x.font = "bold 26px Arial"; x.fillText("If yes, give details:", 80, y + 10);
    x.font = "40px Caveat, cursive"; x.fillStyle = "#1d3c8f";
    x.fillText("Hip replacement 2018. Welding job 10 yrs ago.", 90, y + 70);
    x.fillText("Small tattoo on left arm.", 90, y + 120);
    const img = await loadImg(c.toDataURL("image/png"));
    if (!$("#pid").value) $("#pid").value = "BH-MR-DEMO-001";
    if (!$("#exam").value) $("#exam").value = "MRI Lumbar spine";
    const keep = $("#autoClean").checked; $("#autoClean").checked = false;
    await addPage(img, "Sample form"); $("#autoClean").checked = keep;
  };

  /* ---------------- save for later (offline) ---------------- */
  function collectPatient() {
    rec.patient = { id: $("#pid").value.trim(), age: $("#age").value, sex: $("#sex").value, exam: $("#exam").value.trim(), contrast: $("#contrast").checked, scanner: settings.scanner };
    return rec.patient.id;
  }
  $("#saveOffline").onclick = async () => {
    if (!collectPatient()) return toast("Enter the accession / patient ID first");
    rec.status = "pending"; audit("Saved – awaiting screening"); await persist(rec);
    toast(connected ? "Saved – it will be in MRI Suite for anyone to screen" : "Saved securely – screen it from Records when ready"); resetForm(); refreshBadge();
  };

  /* ---------------- step 2: read ---------------- */
  $("#toRead").onclick = () => {
    if (!collectPatient()) { $("#pid").focus(); return toast("Enter the accession / patient ID first"); }
    stopCam(); goStep(2); readForm();
  };
  $("#reRead").onclick = () => readForm();

  async function readForm() {
    const useAi = settings.engine === "ai" && settings.apiKey;
    $("#engineTag").textContent = useAi ? "AI vision reader" : "On-device OCR";
    $("#scanImg").src = rec.pages[0].img; $("#scanview").classList.add("busy");
    $("#toScreen").disabled = true; $("#lineList").innerHTML = ""; setProg(0, "Starting reader…");
    try {
      const lines = [];
      for (let p = 0; p < rec.pages.length; p++) {
        $("#scanImg").src = rec.pages[p].img;
        const got = useAi ? await readAi(rec.pages[p].img, p) : await readOcr(rec.pages[p].img, p);
        got.forEach(l => lines.push({ ...l, page: p + 1 }));
      }
      rec.lines = lines; audit(`Form read (${useAi ? "AI" : "OCR"}): ${lines.length} lines`);
      setProg(100, `Done – ${lines.length} lines read from ${rec.pages.length} page(s)`);
      renderLines(); $("#toScreen").disabled = false; toast("Form read ✓ – check highlighted lines");
    } catch (e) {
      console.error(e);
      setProg(0, "Could not read the form");
      const offline = !navigator.onLine;
      const ch = await modal("Reader unavailable",
        `<p>${offline ? "You are offline and the reader has not been downloaded yet." : esc(e.message || e)}</p><p class="small">The form is safe – save it now and screen it when the connection returns, or type the answers manually.</p>`,
        [{ label: "Type manually", value: "manual" }, { label: "Save for later", primary: true, value: "save" }]);
      if (ch === "save") $("#saveOffline").click(), goStep(1);
      else { rec.lines = []; renderLines(); $("#toScreen").disabled = false; document.querySelector("details").open = true; }
    } finally { $("#scanview").classList.remove("busy"); }
  }
  function setProg(p, msg) { $("#ocrBar").style.width = p + "%"; $("#ocrPct").textContent = Math.round(p) + "%"; if (msg) $("#ocrStatus").textContent = msg; }

  let worker = null;
  async function readOcr(img, pageIdx) {
    if (!window.Tesseract) throw new Error("The OCR library could not be loaded.");
    const n = rec.pages.length;
    if (!worker) {
      setProg(2, "Starting on-device reader…");
      const base = new URL("vendor/", location.href).href;
      worker = await Tesseract.createWorker("eng", 1, {
        workerPath: base + "worker.min.js", corePath: base + "core", langPath: base + "lang", gzip: true,
        logger: m => { if (m.status === "recognizing text") setProg(((pageIdx + m.progress) / n) * 100, `Reading page ${pageIdx + 1} of ${n}…`); else if (m.progress) setProg(m.progress * 10, m.status); },
      });
    }
    const { data } = await worker.recognize(img);
    return (data.lines || []).map(l => ({ text: l.text.trim(), conf: l.confidence })).filter(l => l.text);
  }

  async function readAi(img, pageIdx) {
    setProg((pageIdx / rec.pages.length) * 100 + 10, `AI reading page ${pageIdx + 1}…`);
    const prompt = "This is a photo of a patient's completed MRI safety screening form. Transcribe it so a rules engine can check it. " +
      "Output ONLY plain text, one line per question in the form: <question text> | YES or NO or UNCLEAR or BLANK, based on what is ticked, circled or written. " +
      "Use UNCLEAR if a tick is ambiguous or handwriting is illegible. Then write every handwritten or free-text note on its own line prefixed 'NOTE: '. " +
      "Do not add commentary. Do not include patient names, dates of birth or addresses.";
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": settings.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model: settings.aiModel, max_tokens: 2000, messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.split(",")[1] } },
        { type: "text", text: prompt }] }] }),
    });
    if (!r.ok) throw new Error("AI reader error " + r.status + ": " + (await r.text()).slice(0, 200));
    const j = await r.json();
    const txt = j.content.filter(c => c.type === "text").map(c => c.text).join("\n");
    return txt.split("\n").map(t => t.replace(/^NOTE:\s*/i, "").trim()).filter(Boolean)
      .map(t => ({ text: t, conf: /\|\s*UNCLEAR/i.test(t) ? 40 : 95 }));
  }

  function renderLines() {
    const th = settings.confTh, box = $("#lineList"); box.innerHTML = "";
    if (!rec.lines.length) box.innerHTML = `<div class="empty">No text yet – type the form answers in “Edit as plain text”.</div>`;
    rec.lines.forEach((l, i) => {
      const d = document.createElement("div");
      if (l.conf < th) d.className = "low";
      d.style.animationDelay = Math.min(i * 25, 800) + "ms";
      d.innerHTML = `<span>${i + 1}</span><span>${esc(l.text)}</span><em>${Math.round(l.conf)}%</em>`;
      box.appendChild(d);
    });
    $("#lineCount").textContent = rec.lines.length + " lines";
    $("#ocrText").value = rec.lines.map(l => l.text).join("\n");
  }
  $("#ocrText").oninput = () => {
    const old = rec.lines; const txt = $("#ocrText").value.split("\n");
    rec.lines = txt.map((t, i) => ({ text: t, conf: old[i] && old[i].text === t ? old[i].conf : 99, page: old[i]?.page || 1, edited: !(old[i] && old[i].text === t) }));
    $("#toScreen").disabled = !rec.lines.some(l => l.text.trim());
  };
  $("#ocrText").onchange = () => { renderLines(); audit("Text corrected by " + user.name); };

  /* ---------------- step 3: screen ---------------- */
  $("#toScreen").onclick = () => runScreen();
  function runScreen() {
    rec.result = E.screen(rec.lines, { contrast: rec.patient.contrast, lowConf: settings.confTh });
    rec.status = "screened"; rec.verified = rec.verified || {};
    audit(`Screened: ${rec.result.overall.toUpperCase()} (${rec.result.flags.length} flags)`);
    persist(rec); refreshBadge();
    renderScreen(); goStep(3);
  }
  const VERDICT = {
    stop: { cls: "v-stop", sym: "mr-unsafe", h: "STOP – do not enter Zone IV", p: "Potential contraindication found. MRSO / radiologist must review before the patient goes any further." },
    review: { cls: "v-review", sym: "mr-conditional", h: "MRSO review required", p: "Implant, device or history found that must be checked against its MR conditions." },
    caution: { cls: "v-caution", sym: "mr-conditional", h: "Proceed with caution", p: "No contraindication found, but some items need attention or were not asked." },
    clear: { cls: "v-clear", sym: "mr-safe", h: "No flags found", p: "Still complete the standard verbal re-check before Zone IV. This tool never clears a patient." },
  };
  function renderScreen() {
    const r = rec.result, v = VERDICT[r.overall];
    $("#verdict").className = "verdict " + v.cls;
    $("#verdict").innerHTML = `<svg><use href="#${v.sym}"/></svg><div><h2>${v.h}</h2><p>${v.p}</p>
      <p class="small">${esc(rec.patient.id)} · ${esc(rec.patient.exam || "MRI")} · ${esc(rec.patient.scanner)}${rec.patient.contrast ? " · contrast planned" : ""} · ${r.linesRead} lines read${r.lowLines ? `, ${r.lowLines} hard to read` : ""}</p></div>`;
    const T = [["stop", "Stop"], ["review", "MRSO review"], ["caution", "Caution"], ["gap", "Form gaps"]];
    $("#tiles").innerHTML = T.map(([k, l]) => `<div class="tile t-${k}"><b data-count="${r.counts[k]}">0</b><span>${l}</span></div>`).join("");
    $$("#tiles b").forEach(b => countUp(b, +b.dataset.count));
    renderFlags();
  }
  function countUp(el, to) { let n = 0; const st = setInterval(() => { el.textContent = n; if (n++ >= to) clearInterval(st); }, 60); }
  $$("#flagFilter button").forEach(b => b.onclick = () => { flagFilter = b.dataset.f; $$("#flagFilter button").forEach(x => x.classList.toggle("on", x === b)); renderFlags(); });

  function renderFlags() {
    const list = rec.result.flags.filter(f => flagFilter === "all" || f.tier === flagFilter), box = $("#flagList");
    box.innerHTML = list.length ? "" : `<div class="empty">No ${flagFilter === "all" ? "" : flagFilter + " "}flags.</div>`;
    const ansTxt = { yes: "Answered YES", mention: "Written on form", unclear: "Unclear / blank", no: "Answered NO (low confidence)", missing: "Not on form" };
    list.forEach((f, i) => {
      const key = f.tier + ":" + f.title, el = document.createElement("div");
      el.className = `flag f-${f.tier}` + (rec.verified[key] ? " verified" : "");
      el.style.animationDelay = i * 60 + "ms";
      const icon = f.tier === "stop" ? `<svg><use href="#mr-unsafe"/></svg>` : f.tier === "gap" ? `<div class="gi">❔</div>` : `<svg><use href="#mr-conditional"/></svg>`;
      el.innerHTML = `${icon}<div><h4>${esc(f.title)}</h4>
        <div class="meta"><span class="tag tag-${f.tier}">${E.TIERS[f.tier].short}</span><span class="tag">${ansTxt[f.answer] || f.answer}</span>${f.note ? `<span class="tag">${esc(f.note)}</span>` : ""}</div>
        ${f.answer !== "missing" ? `<blockquote>“${esc(f.evidence)}”</blockquote>` : ""}${(f.also || []).map(a => `<blockquote>“${esc(a)}”</blockquote>`).join("")}
        <div class="chk"><b>MRSO check:</b> ${esc(f.check)}</div></div>
        <label class="verify"><input type="checkbox" ${rec.verified[key] ? "checked" : ""}> Verified</label>`;
      el.querySelector("input").onchange = e => {
        rec.verified[key] = e.target.checked ? { by: user.name, at: new Date().toISOString() } : undefined;
        if (!e.target.checked) delete rec.verified[key];
        el.classList.toggle("verified", e.target.checked); updateVerifyHint();
        if (e.target.checked) audit(`Verified: ${f.title}`);
      };
      box.appendChild(el);
    });
    updateVerifyHint();
  }
  function updateVerifyHint() {
    const stops = rec.result.flags.filter(f => f.tier === "stop");
    const left = stops.filter(f => !rec.verified[f.tier + ":" + f.title]).length;
    $("#verifyHint").textContent = stops.length ? (left ? `${left} STOP item${left > 1 ? "s" : ""} not yet verified` : "All STOP items verified ✓") : "";
  }

  /* ---------------- step 4: sign-off ---------------- */
  $("#toSign").onclick = async () => {
    if (!canSign()) {
      audit("Sent to MRSO for sign-off"); rec.status = "screened";
      const ok = await persist(rec);
      $("#doneMsg").textContent = `${rec.patient.id} – sent to the MRSO queue in MRI Suite${ok ? "" : " (uploads when the connection returns)"}. Only authorised MR safety personnel can sign it off.`;
      $(".done h2").textContent = "Sent to MRSO"; goStep(5); return;
    }
    $(".done h2").textContent = "Screening archived";
    $("#signTime").value = new Date().toLocaleString(); goStep(4); sizeSig();
  };
  $$('input[name="dec"]').forEach(r => r.onchange = () => { $("#condBox").hidden = r.value !== "conditional" || !r.checked; });
  const sig = $("#sigPad"), sx = sig.getContext("2d"); let drawing = false, signed = false;
  function sizeSig() {
    const r = sig.getBoundingClientRect(); if (!r.width) return;
    const data = signed ? sig.toDataURL() : null;
    sig.width = r.width * devicePixelRatio; sig.height = r.height * devicePixelRatio;
    sx.scale(devicePixelRatio, devicePixelRatio); sx.lineWidth = 2.4; sx.lineCap = "round"; sx.strokeStyle = "#1d2a5c";
    if (data) loadImg(data).then(i => sx.drawImage(i, 0, 0, r.width, r.height));
  }
  const pos = e => { const r = sig.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  sig.onpointerdown = e => { drawing = true; signed = true; sig.setPointerCapture(e.pointerId); sx.beginPath(); sx.moveTo(...pos(e)); };
  sig.onpointermove = e => { if (!drawing) return; sx.lineTo(...pos(e)); sx.stroke(); };
  sig.onpointerup = () => drawing = false;
  $("#sigClear").onclick = () => { sx.clearRect(0, 0, sig.width, sig.height); signed = false; };

  $("#signSave").onclick = async () => {
    const dec = $('input[name="dec"]:checked')?.value, name = $("#mrsoName").value.trim();
    if (!dec) return toast("Choose a decision");
    if (!name) return toast("Enter the MRSO name");
    if (!signed) return toast("Please sign in the box");
    const stopsLeft = rec.result.flags.filter(f => f.tier === "stop" && !rec.verified[f.tier + ":" + f.title]);
    if ((dec === "approved" || dec === "conditional") && stopsLeft.length) {
      const go = await modal("Unverified STOP items", `<p>${stopsLeft.length} STOP item(s) have not been ticked as verified:</p><ul>${stopsLeft.map(f => `<li>${esc(f.title)}</li>`).join("")}</ul><p>Approve anyway?</p>`,
        [{ label: "Go back", primary: true, value: "no" }, { label: "Approve – I have verified", danger: true, value: "yes" }]);
      if (go !== "yes") return;
    }
    if (dec === "approved" && !$("#verbalCheck").checked) return toast("Confirm the verbal re-check first");
    rec.signoff = { decision: dec, mrso: name, at: new Date().toISOString(), notes: $("#mrsoNotes").value.trim(),
      conditions: dec === "conditional" ? { sar: $("#sarMode").value, b1: $("#b1").value, sfg: $("#sfg").value, time: $("#scanTime").value } : null,
      verbalCheck: $("#verbalCheck").checked, signature: sig.toDataURL("image/png") };
    rec.status = dec; audit(`MRSO sign-off: ${STATUS[dec]} by ${name}`);
    $("#doneMsg").textContent = `${rec.patient.id} – ${STATUS[dec]} by ${name} · ${connected ? "uploading to MRI Suite…" : "stored encrypted as " + rec.id}`;
    goStep(5); confetti();
    const ok = await persist(rec); refreshBadge();
    if (connected) $("#doneMsg").textContent = `${rec.patient.id} – ${STATUS[dec]} by ${name} · ${ok ? "saved to MRI Suite ✓" : rec.syncError ? "NOT saved: " + rec.syncError : "saved on this phone – uploads when the connection returns"}`;
  };

  /* ---------------- step 5 / report ---------------- */
  function buildReport(r) {
    const res = r.result || { flags: [], overall: "pending", counts: {} }, so = r.signoff;
    const rows = res.flags.map(f => `<tr><td><b>${E.TIERS[f.tier].short}</b></td><td>${esc(f.title)}</td><td>${esc(f.answer === "missing" ? "Not on form" : [f.evidence, ...(f.also || [])].join(" / "))}</td><td>${esc(f.check)}</td><td>${r.verified?.[f.tier + ":" + f.title] ? "✓ " + esc(r.verified[f.tier + ":" + f.title].by) : ""}</td></tr>`).join("");
    return `<div class="ps-head"><img src="assets/logo.png"><div><h1>The Bank Hospital – MRI Safety Screening Flag Sheet</h1><div>Generated by MRI SafeScreen · Record ${esc(r.id)} · ${fmt(r.createdAt)}</div></div></div>
      <table><tr><th>Accession / ID</th><td>${esc(r.patient.id)}</td><th>Exam</th><td>${esc(r.patient.exam)}</td></tr>
      <tr><th>Age / Sex</th><td>${esc(r.patient.age || "–")} / ${esc(r.patient.sex || "–")}</td><th>Scanner</th><td>${esc(r.patient.scanner)}${r.patient.contrast ? " · contrast" : ""}</td></tr>
      <tr><th>Captured by</th><td>${esc(r.capturedBy)}</td><th>Pages</th><td>${r.pages.length}</td></tr></table>
      <div class="ps-verdict">Screening result: ${res.overall.toUpperCase()} – Stop ${res.counts.stop || 0} · Review ${res.counts.review || 0} · Caution ${res.counts.caution || 0} · Form gaps ${res.counts.gap || 0}</div>
      <table><tr><th>Tier</th><th>Item</th><th>Text found on form</th><th>MRSO check</th><th>Verified</th></tr>${rows || '<tr><td colspan="5">No flags</td></tr>'}</table>
      <h3>MRSO sign-off</h3>
      ${so ? `<table><tr><th>Decision</th><td><b>${STATUS[so.decision]}</b></td><th>MRSO</th><td>${esc(so.mrso)} · ${fmt(so.at)}</td></tr>
      ${so.conditions ? `<tr><th>Conditions</th><td colspan="3">${esc(so.conditions.sar)}; B1+rms ≤ ${esc(so.conditions.b1 || "–")} µT; SFG ${esc(so.conditions.sfg || "–")} T/m; max ${esc(so.conditions.time || "–")} min</td></tr>` : ""}
      <tr><th>Notes</th><td colspan="3">${esc(so.notes || "–")}</td></tr><tr><th>Verbal re-check</th><td>${so.verbalCheck ? "Done" : "Not recorded"}</td><th>Signature</th><td><img class="ps-sig" src="${so.signature}"></td></tr></table>` : "<p>Not yet signed.</p>"}
      <p style="font-size:8pt">Decision support only – flags never clear a patient. Implant status must be checked against MRIsafety.com or the manufacturer’s IFU.</p>
      <div class="ps-pages">${r.pages.map(p => `<img src="${p.img}">`).join("")}</div>
      <h3>Audit trail</h3><table>${r.audit.map(a => `<tr><td>${fmt(a.at)}</td><td>${esc(a.by)}</td><td>${esc(a.action)}</td></tr>`).join("")}</table>`;
  }
  function printRec(r) { $("#printSheet").innerHTML = buildReport(r); setTimeout(() => print(), 200); }
  function download(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }
  $("#printReport").onclick = () => printRec(rec);
  $("#dlJson").onclick = () => download(rec.id + ".json", JSON.stringify(rec, null, 2), "application/json");
  $("#newScreen").onclick = resetForm;

  function resetForm() {
    rec = newRecord(); ["#pid", "#age", "#exam", "#mrsoNotes", "#b1", "#sfg", "#scanTime"].forEach(s => $(s).value = "");
    $("#sex").value = ""; $("#contrast").checked = false; $("#verbalCheck").checked = false;
    $$('input[name="dec"]').forEach(r => r.checked = false); $("#condBox").hidden = true;
    sx.clearRect(0, 0, sig.width, sig.height); signed = false; flagFilter = "all";
    if (user && (user.role === "MRSO" || user.role === "Radiologist")) $("#mrsoName").value = user.name; else $("#mrsoName").value = "";
    renderPages(); goStep(1);
  }

  function confetti() {
    const cols = ["#FDA900", "#2C3135", "#ED0000", "#16a34a", "#ffc94a"];
    for (let i = 0; i < 70; i++) {
      const p = document.createElement("i");
      p.style.cssText = `position:fixed;z-index:70;top:-10px;left:${Math.random() * 100}vw;width:8px;height:12px;background:${cols[i % 5]};border-radius:2px;pointer-events:none`;
      document.body.appendChild(p);
      p.animate([{ transform: `translateY(0) rotate(0)` }, { transform: `translateY(${innerHeight + 40}px) translateX(${(Math.random() - .5) * 200}px) rotate(${Math.random() * 720}deg)` }],
        { duration: 1600 + Math.random() * 1400, easing: "cubic-bezier(.2,.6,.4,1)" }).onfinish = () => p.remove();
    }
  }

  /* ---------------- records ---------------- */
  async function refreshBadge() {
    if (!user) return;
    const all = await S.all();
    const n = connected ? all.filter(r => !r.synced && r.status !== "draft").length : all.filter(r => r.status === "pending" || r.status === "screened").length;
    const b = $("#pendingBadge"); b.hidden = !n; b.textContent = n; b.title = connected ? "Waiting to upload" : "Awaiting screening / MRSO";
  }
  /** Server row → the shape the app uses locally. */
  function fromServer(x) {
    return { id: x.id, server: true, synced: true, createdAt: x.captured_at, status: x.status,
      patient: { id: x.accession_no, exam: x.exam, age: x.patient_age, sex: x.patient_sex, contrast: x.contrast },
      capturedBy: `${x.captured_by_name} (${x.captured_by_role})`,
      result: x.overall ? { overall: x.overall, counts: x.counts || {}, flags: [] } : null,
      signoff: x.signed_by_name ? { mrso: x.signed_by_name, decision: x.decision, at: x.signed_at } : null,
      pages: x.first_page_id ? [{ img: API + "pages/" + x.first_page_id }] : [] };
  }
  async function loadRecords() {
    const local = (await S.all()).filter(r => r.status !== "draft");
    if (!connected) return local;
    let remote = [];
    try { remote = (await api("records?limit=500")).records.map(fromServer); $("#recSource").textContent = "All staff · from MRI Suite"; }
    catch (e) { $("#recSource").textContent = "Offline – showing this phone only"; }
    const ids = new Set(remote.map(r => r.id));
    const waiting = local.filter(r => !r.synced || !ids.has(r.id));
    return [...waiting, ...remote].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  async function renderRecords() {
    const all = await loadRecords(), q = $("#recSearch").value.toLowerCase(), st = $("#recFilter").value;
    const c = k => all.filter(r => r.status === k).length;
    $("#stats").innerHTML = [["Total", all.length], ["Awaiting screening", c("pending")], ["Awaiting MRSO", c("screened")], ["Approved", c("approved") + c("conditional")], ["Do not scan / hold", c("rejected") + c("hold")]]
      .map(([l, n]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join("");
    const list = all.filter(r => (!st || r.status === st) && (!q || JSON.stringify([r.id, r.patient, r.capturedBy, r.signoff?.mrso]).toLowerCase().includes(q)));
    const box = $("#recList"); box.innerHTML = list.length ? "" : `<div class="card empty">No records yet. Captured and signed forms appear here.</div>`;
    list.forEach((r, i) => {
      const el = document.createElement("div"); el.className = "rec"; el.style.animationDelay = i * 30 + "ms";
      const res = r.result;
      el.innerHTML = `<img src="${r.pages[0]?.img || "assets/logo.png"}" alt=""><div><b>${esc(r.patient.id)}</b><small>${esc(r.patient.exam || "MRI")} · ${fmt(r.createdAt)}</small></div>
        <div class="hide-m"><small>Flags</small><b>${res ? `${res.counts.stop}S · ${res.counts.review}R · ${res.counts.caution}C` : "–"}</b></div>
        <div class="hide-m"><small>${r.signoff ? "MRSO" : "Captured by"}</small><b>${esc(r.signoff?.mrso || r.capturedBy)}</b></div>
        <span class="st st-${r.status}">${STATUS[r.status] || r.status}${connected && !r.synced ? `<br><small>${r.syncError ? "⚠ upload refused" : "⏳ not uploaded"}</small>` : ""}</span>`;
      el.onclick = () => openRecord(r);
      box.appendChild(el);
    });
  }
  $("#recSearch").oninput = renderRecords; $("#recFilter").onchange = renderRecords;

  async function openRecord(r) {
    if (r.server) {
      try { r = (await api("records/" + encodeURIComponent(r.id))).record; } catch (e) { return toast(e.message); }
    }
    const canResume = (r.status === "pending" || r.status === "screened" || (r.status === "hold" && canSign())) && (!connected || user.canCapture);
    const act = [{ label: "Close", value: "close" }, { label: "🖨 Print", value: "print" }];
    if (canResume) act.push({ label: r.status === "pending" ? "Screen now →" : "Open for sign-off →", primary: true, value: "resume" });
    if (!connected && (user.role === "MRSO" || user.role === "Radiologist")) act.splice(1, 0, { label: "Delete", danger: true, value: "del" });
    if (connected && r.syncError) act.splice(1, 0, { label: "Retry upload", value: "retry" });
    const res = r.result;
    const a = await modal(`${r.patient.id} · ${STATUS[r.status]}`,
      `<div class="pages">${r.pages.map(p => `<div class="page"><img src="${p.img}"></div>`).join("")}</div>
       <p class="small"><b>Exam:</b> ${esc(r.patient.exam || "–")} · <b>Captured:</b> ${esc(r.capturedBy)}, ${fmt(r.createdAt)}</p>
       ${res ? `<p class="small"><b>Result:</b> ${res.overall.toUpperCase()} – ${res.flags.map(f => esc(f.title)).slice(0, 6).join("; ")}${res.flags.length > 6 ? "…" : ""}</p>` : ""}
       ${r.signoff ? `<p class="small"><b>MRSO:</b> ${esc(r.signoff.mrso)} – ${STATUS[r.signoff.decision]} · ${esc(r.signoff.notes || "")}</p>` : ""}`, act);
    if (a === "print") printRec(r);
    if (a === "retry") { r.syncError = null; await persist(r); renderRecords(); }
    if (a === "del") {
      const sure = await modal("Delete record?", "<p>This permanently removes the record from this device.</p>", [{ label: "Cancel", value: "no" }, { label: "Delete", danger: true, value: "yes" }]);
      if (sure === "yes") { await S.remove(r.id); toast("Record deleted"); renderRecords(); refreshBadge(); }
    }
    if (a === "resume") {
      rec = r; rec.audit = rec.audit || []; rec.verified = rec.verified || {}; showView("new");
      $("#pid").value = r.patient.id; $("#age").value = r.patient.age || ""; $("#sex").value = r.patient.sex || "";
      $("#exam").value = r.patient.exam || ""; $("#contrast").checked = !!r.patient.contrast; renderPages();
      if (r.status === "pending") { goStep(2); readForm(); } else { renderScreen(); goStep(3); }
    }
  }
  $("#exportCsv").onclick = async () => {
    const all = await loadRecords(); const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["Record", "Created", "Accession", "Exam", "Captured by", "Result", "Stop", "Review", "Caution", "Gaps", "Decision", "MRSO", "Signed at", "Notes"]];
    all.forEach(r => rows.push([r.id, r.createdAt, r.patient.id, r.patient.exam, r.capturedBy, r.result?.overall, r.result?.counts.stop, r.result?.counts.review, r.result?.counts.caution, r.result?.counts.gap, r.signoff ? STATUS[r.signoff.decision] : STATUS[r.status], r.signoff?.mrso, r.signoff?.at, r.signoff?.notes]));
    download(`safescreen-audit-${new Date().toISOString().slice(0, 10)}.csv`, rows.map(r => r.map(q).join(",")).join("\n"), "text/csv");
  };

  /* ---------------- settings ---------------- */
  function initSettings() {
    $(`input[name="engine"][value="${settings.engine}"]`).checked = true;
    $("#aiBox").hidden = settings.engine !== "ai";
    $("#apiKey").value = settings.apiKey; $("#aiModel").value = settings.aiModel;
    $("#confTh").value = settings.confTh; $("#confVal").textContent = settings.confTh;
    $("#scannerIn").value = settings.scanner; $("#scannerLabel").textContent = settings.scanner;
    $$('input[name="engine"]').forEach(r => r.onchange = () => { settings.engine = r.value; $("#aiBox").hidden = r.value !== "ai"; saveSettings(); toast(r.value === "ai" ? "AI reader selected – add your API key" : "On-device OCR selected"); });
    $("#apiKey").onchange = () => { settings.apiKey = $("#apiKey").value.trim(); saveSettings(); toast("API key saved on this device"); };
    $("#aiModel").onchange = () => { settings.aiModel = $("#aiModel").value.trim(); saveSettings(); };
    $("#confTh").oninput = () => { settings.confTh = +$("#confTh").value; $("#confVal").textContent = settings.confTh; saveSettings(); };
    $("#scannerIn").onchange = () => { settings.scanner = $("#scannerIn").value.trim() || "1.5T"; $("#scannerLabel").textContent = settings.scanner; saveSettings(); };
    $("#wipe").onclick = async () => {
      const local = await S.all(), waiting = local.filter(r => !r.synced && r.status !== "draft");
      const msg = connected
        ? `<p>Removes the copies kept on this phone. Records already uploaded stay in MRI Suite.</p>${waiting.length ? `<p class="err">${waiting.length} form(s) have NOT been uploaded yet and would be lost.</p>` : ""}`
        : "<p>All screening records on this device will be permanently deleted. Make sure they are archived to RIS/PACS first.</p>";
      const a = await modal(connected ? "Clear this device?" : "Erase all records?", msg, [{ label: "Cancel", value: "no" }, { label: connected ? "Clear copies" : "Erase everything", danger: true, value: "yes" }]);
      if (a !== "yes") return;
      for (const r of local) await S.remove(r.id);
      toast(connected ? "Device copies cleared" : "All records erased"); refreshBadge();
    };
  }
  $("#lockBtnTop").onclick = lock;
  window.addEventListener("resize", () => step === 4 && sizeSig());

  async function boot() {
    initSettings();
    if (!IN_SUITE) return initLock(); // stand-alone deployment
    $("#lock").hidden = true;
    let profile = null;
    try {
      const r = await fetch(API + "me", { credentials: "same-origin", cache: "no-store" });
      if (r.status === 401) { location.href = "/login"; return; }
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return modal("No access", `<p>${esc(body.error || "SafeScreen is not available for your account.")}</p>`, [{ label: "Back to MRI Suite", primary: true }]).then(() => location.href = "/");
      profile = body; sessionStorage.setItem("ss_me", JSON.stringify(profile));
    } catch {
      profile = JSON.parse(sessionStorage.getItem("ss_me") || "null"); // offline: reuse this tab's sign-in
      if (!profile) return modal("Connect to sign in", "<p>Open SafeScreen once while connected to sign in with your MRI Suite account. After that, forms can be captured offline in this tab and upload automatically.</p>", [{ label: "Retry", primary: true }]).then(() => location.reload());
    }
    connected = true;
    if (profile.key) await S.useKey(profile.key);
    user = { name: profile.name, role: profile.role, id: profile.userId, canSign: profile.canSign, canCapture: profile.canCapture };
    enterApp();
  }
  boot();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
