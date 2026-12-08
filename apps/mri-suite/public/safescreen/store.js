/* MRI SafeScreen – encrypted local storage (IndexedDB + AES-GCM, key derived from staff PIN). */
(function () {
  "use strict";
  const DB = "safescreen", STORE = "records", VER = 1;
  const enc = new TextEncoder(), dec = new TextDecoder();
  let key = null;

  const b64 = buf => {
    const u = new Uint8Array(buf); let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  function openDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function tx(mode, fn) {
    const db = await openDb();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }

  async function deriveKey(pin) {
    let salt = localStorage.getItem("ss_salt");
    if (!salt) { salt = b64(crypto.getRandomValues(new Uint8Array(16))); localStorage.setItem("ss_salt", salt); }
    const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: unb64(salt), iterations: 210000, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function open(box) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  }

  const Store = {
    hasPin: () => !!localStorage.getItem("ss_verifier"),
    /** Unlock (or set up on first use). Returns true when the PIN is correct. */
    async unlock(pin) {
      key = await deriveKey(pin);
      const v = localStorage.getItem("ss_verifier");
      if (!v) { localStorage.setItem("ss_verifier", JSON.stringify(await seal({ ok: true }))); return true; }
      try { return (await open(JSON.parse(v))).ok === true; } catch { key = null; return false; }
    },
    lock() { key = null; },
    /** Connected mode: use the per-user key issued by MRI Suite instead of a unit PIN. */
    async useKey(b64key) {
      key = await crypto.subtle.importKey("raw", unb64(b64key), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    },
    async save(rec) {
      rec.updatedAt = new Date().toISOString();
      const box = await seal(rec);
      await tx("readwrite", s => s.put({ id: rec.id, ...box }));
      return rec;
    },
    async all() {
      const rows = await tx("readonly", s => s.getAll());
      const out = [];
      for (const r of rows) { try { out.push(await open(r)); } catch { /* other PIN */ } }
      return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async get(id) { const r = await tx("readonly", s => s.get(id)); return r ? open(r) : null; },
    async remove(id) { await tx("readwrite", s => s.delete(id)); },
  };
  window.SafeStore = Store;
})();
