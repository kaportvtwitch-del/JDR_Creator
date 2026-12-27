const crypto = require("crypto");
const CFG = require("./config");

// Cookie signé (HMAC-SHA256) : aucune base de sessions, aucun jeton Discord conservé
const sign = (payload) =>
  crypto.createHmac("sha256", CFG.SESSION_SECRET).update(payload).digest("base64url");

function encode(obj) {
  const p = Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${p}.${sign(p)}`;
}

function decode(value) {
  if (!value || typeof value !== "string") return null;
  const [p, s] = value.split(".");
  if (!p || !s) return null;

  const expected = sign(p);
  if (s.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;

  try {
    const obj = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    if (obj.exp && obj.exp < Date.now()) return null;
    return obj;
  } catch {
    return null;
  }
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    // cookie mal encodé (« x=% ») : ignoré, sinon toute la requête échouerait
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}
  }
  return out;
}

function setCookie(res, name, value, maxAgeSec) {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSec}`];
  if (CFG.SECURE) flags.push("Secure");
  res.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; ${flags.join("; ")}`);
}

const clearCookie = (res, name) => setCookie(res, name, "", 0);

const SESSION_COOKIE = "jdr_session";

function readSession(req) {
  return decode(cookies(req)[SESSION_COOKIE]);
}

function startSession(res, user) {
  const maxAge = CFG.SESSION_DAYS * 24 * 3600;
  const value = encode({ uid: user.id, name: user.name, avatar: user.avatar, exp: Date.now() + maxAge * 1000 });
  setCookie(res, SESSION_COOKIE, value, maxAge);
}

module.exports = { cookies, setCookie, clearCookie, readSession, startSession, SESSION_COOKIE, encode, decode };
