// BCS Target — optional phone + PIN account with progress sync.
// No dependencies: Neon Postgres is queried over its HTTP SQL endpoint
// (POST https://<db-host>/sql with Neon-Connection-String header).
// Required env: DATABASE_URL (Neon connection string).
// Optional env: AUTH_SECRET (token signing; derived from DATABASE_URL if unset).
// PINs and recovery codes are never stored plain: SHA-256(salt + value)
// with a per-user salt. Recovery code (BCS-XXXX-XXXX) is returned once at
// register/reset; resetting rotates it and bumps token_version so old
// login tokens stop working.
"use strict";
const crypto = require("crypto");

const PHONE_RE = /^01[3-9]\d{8}$/;
const PIN_RE = /^\d{4,6}$/;
const MAX_DATA_BYTES = 2 * 1024 * 1024;
const TOKEN_TTL_MS = 180 * 24 * 3600 * 1000;

// ---- basic in-memory rate limit (per warm instance) ----
const hits = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > limit;
}

// ---- Neon HTTP SQL ----
let tableReady = null;
async function sql(query, params) {
  const url = process.env.DATABASE_URL;
  if (!url) { const e = new Error("no-db"); e.code = "NO_DB"; throw e; }
  const host = "api." + new URL(url).host.replace("-pooler.", ".").split(".").slice(1).join(".");
  const r = await fetch(`https://${host}/sql`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Neon-Connection-String": url },
    body: JSON.stringify({ query, params: params || [] }),
  });
  if (!r.ok) { const t = await r.text().catch(() => ""); throw new Error("db http " + r.status + " " + t.slice(0, 300)); }
  const j = await r.json();
  return j.rows || [];
}
function ensureTable() {
  if (!tableReady) {
    tableReady = (async () => {
      await sql(
        `CREATE TABLE IF NOT EXISTS bcs_users (
           phone TEXT PRIMARY KEY,
           pin_hash TEXT NOT NULL,
           salt TEXT NOT NULL,
           name TEXT NOT NULL DEFAULT '',
           data JSONB,
           updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
         )`, []);
      // auto-migrate older tables (recovery code + token invalidation)
      await sql(`ALTER TABLE bcs_users ADD COLUMN IF NOT EXISTS recovery_hash TEXT`, []);
      await sql(`ALTER TABLE bcs_users ADD COLUMN IF NOT EXISTS recovery_salt TEXT`, []);
      await sql(`ALTER TABLE bcs_users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0`, []);
    })().catch(e => { tableReady = null; throw e; });
  }
  return tableReady;
}

// ---- PIN hashing + token ----
function hashPin(salt, pin) {
  return crypto.createHash("sha256").update(salt + ":" + pin).digest("hex");
}
function secret() {
  return process.env.AUTH_SECRET ||
    crypto.createHash("sha256").update("bcs-target:" + (process.env.DATABASE_URL || "")).digest("hex");
}
const b64u = buf => Buffer.from(buf).toString("base64url");
function makeToken(phone, tokenVersion) {
  const payload = b64u(JSON.stringify({ p: phone, v: tokenVersion || 0,
    exp: Date.now() + TOKEN_TTL_MS }));
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest();
  return payload + "." + b64u(sig);
}
function verifyToken(token, phone) {
  try {
    const [payload, sig] = String(token || "").split(".");
    if (!payload || !sig) return false;
    const expect = crypto.createHmac("sha256", secret()).update(payload).digest();
    const got = Buffer.from(sig, "base64url");
    if (got.length !== expect.length || !crypto.timingSafeEqual(got, expect)) return false;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.p !== phone || !(data.exp > Date.now())) return false;
    return data; // caller checks data.v against row token_version
  } catch (e) { return false; }
}
// ---- recovery code: BCS-XXXX-XXXX, unambiguous chars (no 0/O, 1/I/L) ----
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function genRecoveryCode() {
  let raw = "";
  for (let i = 0; i < 8; i++)
    raw += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
  return "BCS-" + raw.slice(0, 4) + "-" + raw.slice(4);
}
function normalizeRecoveryCode(v) {
  const t = String(v || "").toUpperCase().replace(/[\s-]/g, "");
  const m = t.match(/^BCS([A-Z2-9]{8})$/);
  return m ? "BCS-" + m[1].slice(0, 4) + "-" + m[1].slice(4) : "";
}
function hashRecovery(salt, code) {
  return crypto.createHash("sha256").update(salt + ":recovery:" + code).digest("hex");
}
function recoveryMatches(row, code) {
  if (!row.recovery_hash || !row.recovery_salt || !code) return false;
  const a = Buffer.from(hashRecovery(row.recovery_salt, code), "hex");
  const b = Buffer.from(String(row.recovery_hash), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newRecovery() {
  const code = genRecoveryCode();
  const salt = crypto.randomBytes(16).toString("hex");
  return { code, salt, hash: hashRecovery(salt, code) };
}
function pinMatches(row, pin) {
  const a = Buffer.from(hashPin(row.salt, pin), "hex");
  const b = Buffer.from(String(row.pin_hash || ""), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
const ERR = {
  badPhone: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে শুরু, ১১ সংখ্যা)",
  badPin: "PIN হবে ৪–৬ সংখ্যার",
  badName: "আপনার নাম লিখুন",
  exists: "এই নম্বরে আগেই অ্যাকাউন্ট আছে — লগইন করুন",
  wrong: "নম্বর বা PIN মিলছে না — আবার চেষ্টা করুন",
  wrongRecovery: "নম্বর বা রিকভারি কোড মিলছে না — কোডটি ঠিকমতো লিখে আবার চেষ্টা করুন",
  badRecovery: "রিকভারি কোড লিখুন (যেমন BCS-XXXX-XXXX)",
  auth: "লগইন মেয়াদ শেষ — আবার লগইন করুন",
  rate: "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন",
  setup: "অ্যাকাউন্ট সার্ভার এখনো চালু হয়নি — পরে আবার চেষ্টা করুন",
  big: "ডেটা অনেক বড় — সিঙ্ক করা যায়নি",
  server: "সার্ভারে সমস্যা হয়েছে — পরে আবার চেষ্টা করুন",
};

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method !== "POST") return send(res, 405, { ok: false, error: ERR.server });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const action = String(body.action || "");
  const phone = String(body.phone || "").replace(/[\s-]/g, "").replace(/^\+?880/, "0");
  const pin = String(body.pin || "");
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";

  try {
    if (!process.env.DATABASE_URL) return send(res, 503, { ok: false, error: ERR.setup });
    if (!PHONE_RE.test(phone)) return send(res, 400, { ok: false, error: ERR.badPhone });

    if (action === "register" || action === "login") {
      if (rateLimited(ip + "|" + phone, 10, 10 * 60 * 1000))
        return send(res, 429, { ok: false, error: ERR.rate });
      if (!PIN_RE.test(pin)) return send(res, 400, { ok: false, error: ERR.badPin });
      await ensureTable();

      if (action === "register") {
        const name = String(body.name || "").trim().slice(0, 60);
        if (!name) return send(res, 400, { ok: false, error: ERR.badName });
        const salt = crypto.randomBytes(16).toString("hex");
        const rec = newRecovery();
        const rows = await sql(
          `INSERT INTO bcs_users (phone, pin_hash, salt, name, recovery_hash, recovery_salt)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (phone) DO NOTHING RETURNING phone`,
          [phone, hashPin(salt, pin), salt, name, rec.hash, rec.salt]);
        if (!rows.length) return send(res, 409, { ok: false, error: ERR.exists });
        return send(res, 200, { ok: true, phone, name, token: makeToken(phone, 0),
          data: null, updated_at: null, recovery_code: rec.code });
      }
      const rows = await sql(
        `SELECT phone, pin_hash, salt, name, data, updated_at, token_version
         FROM bcs_users WHERE phone=$1`, [phone]);
      if (!rows.length || !pinMatches(rows[0], pin))
        return send(res, 401, { ok: false, error: ERR.wrong });
      const u = rows[0];
      return send(res, 200, { ok: true, phone, name: u.name,
        token: makeToken(phone, u.token_version || 0),
        data: u.data || null, updated_at: u.updated_at || null });
    }

    if (action === "reset") {
      // PIN reset with recovery code; same rate limit bucket as login
      if (rateLimited(ip + "|" + phone, 10, 10 * 60 * 1000))
        return send(res, 429, { ok: false, error: ERR.rate });
      const newPin = String(body.newPin || body.pin || "");
      if (!PIN_RE.test(newPin)) return send(res, 400, { ok: false, error: ERR.badPin });
      const code = normalizeRecoveryCode(body.recoveryCode || body.recovery_code);
      if (!code) return send(res, 400, { ok: false, error: ERR.badRecovery });
      await ensureTable();
      const rows = await sql(
        `SELECT name, data, updated_at, recovery_hash, recovery_salt, token_version
         FROM bcs_users WHERE phone=$1`, [phone]);
      if (!rows.length || !recoveryMatches(rows[0], code))
        return send(res, 401, { ok: false, error: ERR.wrongRecovery });
      const u = rows[0];
      const salt = crypto.randomBytes(16).toString("hex");
      const rec = newRecovery(); // rotate: old code dies here
      const upd = await sql(
        `UPDATE bcs_users SET pin_hash=$2, salt=$3, recovery_hash=$4, recovery_salt=$5,
           token_version=token_version+1, updated_at=now()
         WHERE phone=$1 RETURNING token_version, updated_at`,
        [phone, hashPin(salt, newPin), salt, rec.hash, rec.salt]);
      const v = upd.length ? upd[0].token_version : (u.token_version || 0) + 1;
      return send(res, 200, { ok: true, phone, name: u.name, token: makeToken(phone, v),
        data: u.data || null, updated_at: upd.length ? upd[0].updated_at : u.updated_at,
        recovery_code: rec.code });
    }

    if (action === "pull" || action === "sync" || action === "delete" || action === "newRecovery") {
      const tok = verifyToken(body.token, phone);
      if (!tok) return send(res, 401, { ok: false, error: ERR.auth });
      await ensureTable();
      const vrows = await sql(`SELECT token_version FROM bcs_users WHERE phone=$1`, [phone]);
      if (!vrows.length || (tok.v || 0) !== (vrows[0].token_version || 0))
        return send(res, 401, { ok: false, error: ERR.auth });

      if (action === "newRecovery") {
        if (rateLimited(ip + "|" + phone, 10, 10 * 60 * 1000))
          return send(res, 429, { ok: false, error: ERR.rate });
        if (!PIN_RE.test(pin)) return send(res, 400, { ok: false, error: ERR.badPin });
        const rows = await sql(`SELECT pin_hash, salt FROM bcs_users WHERE phone=$1`, [phone]);
        if (!rows.length || !pinMatches(rows[0], pin))
          return send(res, 401, { ok: false, error: ERR.wrong });
        const rec = newRecovery();
        const upd = await sql(
          `UPDATE bcs_users SET recovery_hash=$2, recovery_salt=$3,
             token_version=token_version+1, updated_at=now()
           WHERE phone=$1 RETURNING token_version`,
          [phone, rec.hash, rec.salt]);
        const v = upd.length ? upd[0].token_version : (tok.v || 0) + 1;
        return send(res, 200, { ok: true, phone, token: makeToken(phone, v),
          recovery_code: rec.code });
      }
      if (action === "pull") {
        const rows = await sql(
          `SELECT name, data, updated_at FROM bcs_users WHERE phone=$1`, [phone]);
        if (!rows.length) return send(res, 404, { ok: false, error: ERR.auth });
        return send(res, 200, { ok: true, phone, name: rows[0].name,
          data: rows[0].data || null, updated_at: rows[0].updated_at || null });
      }
      if (action === "sync") {
        const data = body.data;
        if (!data || typeof data !== "object" || Array.isArray(data))
          return send(res, 400, { ok: false, error: ERR.server });
        const json = JSON.stringify(data);
        if (json.length > MAX_DATA_BYTES) return send(res, 413, { ok: false, error: ERR.big });
        const name = String(body.name || "").trim().slice(0, 60);
        const rows = await sql(
          `UPDATE bcs_users SET data=$2::jsonb,
             name=CASE WHEN $3<>'' THEN $3 ELSE name END, updated_at=now()
           WHERE phone=$1 RETURNING updated_at`,
          [phone, json, name]);
        if (!rows.length) return send(res, 404, { ok: false, error: ERR.auth });
        return send(res, 200, { ok: true, updated_at: rows[0].updated_at });
      }
      // delete: PIN re-verified
      if (!PIN_RE.test(pin)) return send(res, 400, { ok: false, error: ERR.badPin });
      const rows = await sql(`SELECT pin_hash, salt FROM bcs_users WHERE phone=$1`, [phone]);
      if (!rows.length || !pinMatches(rows[0], pin))
        return send(res, 401, { ok: false, error: ERR.wrong });
      await sql(`DELETE FROM bcs_users WHERE phone=$1`, [phone]);
      return send(res, 200, { ok: true, deleted: true });
    }

    return send(res, 400, { ok: false, error: ERR.server });
  } catch (e) {
    if (e && e.code === "NO_DB") return send(res, 503, { ok: false, error: ERR.setup });
    console.error("account api error:", e && e.message);
    return send(res, 500, { ok: false, error: ERR.server });
  }
};
