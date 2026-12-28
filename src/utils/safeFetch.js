// Lecture d'une adresse donnée par un utilisateur : jamais le réseau interne de l'hébergeur,
// ni à l'adresse de départ, ni après une redirection, ni par un nom de domaine qui y renvoie.
const http = require("http"), https = require("https"), net = require("net"), dns = require("dns"), zlib = require("zlib");

const blocked = new net.BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) blocked.addSubnet(ip, bits, "ipv4");
const global6 = new net.BlockList(); // en IPv6, seules les adresses publiques (2000::/3) sont permises…
global6.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) blocked.addSubnet(ip, bits, "ipv6"); // … sauf les tunnels et exemples
const isPublic = (ip) => net.isIPv4(ip) ? !blocked.check(ip, "ipv4") : net.isIPv6(ip) && global6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");

class FetchError extends Error {}
const guard = { isPublic, ports: ["", "80", "443"] }; // modifiable par les tests seulement

// vérifié au moment de la connexion : le nom ne peut pas changer d'adresse entre-temps
function lookup(host, options, cb) {
  dns.lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter(a => guard.isPublic(a.address));
    if (!ok.length) return cb(new FetchError("Adresse interne refusée"));
    if (options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function check(raw, base) {
  let u;
  try { u = new URL(raw, base); } catch { throw new FetchError("Adresse invalide"); }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || !guard.ports.includes(u.port)) throw new FetchError("Adresse refusée : utilise un lien http ou https classique");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !guard.isPublic(host)) throw new FetchError("Adresse interne refusée");
  return u;
}

const once = (u, accept, signal, max) => new Promise((resolve, reject) => {
  const req = (u.protocol === "https:" ? https : http).get(u, { lookup, signal, agent: false, headers: { "User-Agent": "JDR-Creator-RSS/1.0", Accept: accept, "Accept-Encoding": "gzip, deflate, br" } }, (res) => {
    const { statusCode: status, headers } = res;
    if (status >= 300 && status < 400 && headers.location) { res.destroy(); return resolve({ redirect: headers.location }); }
    if (status !== 200) { res.destroy(); return reject(new FetchError(`Le site répond « ${status} »`)); }
    const open = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[headers["content-encoding"]];
    const body = open ? res.pipe(open()) : res;
    const parts = []; let size = 0;
    res.on("error", reject);
    body.on("error", reject);
    body.on("data", (c) => { // taille comptée après décompression
      size += c.length;
      if (size > max) { res.destroy(); return reject(new FetchError("Page trop lourde")); }
      parts.push(c);
    });
    body.on("end", () => resolve({ body: Buffer.concat(parts), type: String(headers["content-type"] || "") }));
  });
  req.on("error", reject);
});

async function safeFetch(raw, { accept = "*/*", max = 2e6, timeout = 10e3 } = {}) {
  const signal = AbortSignal.timeout(timeout); // redirections comprises
  let u = check(raw);
  try {
    for (let i = 0; i < 5; i++) {
      const r = await once(u, accept, signal, max);
      if (!r.redirect) return { url: u.href, type: r.type, text: decode(r.body, r.type) };
      u = check(r.redirect, u);
    }
  } catch (e) {
    if (e instanceof FetchError) throw e;
    if (signal.aborted) throw new FetchError("Le site met trop de temps à répondre");
    throw new FetchError(e.code === "ENOTFOUND" ? "Site introuvable : vérifie l’adresse" : "Connexion au site impossible");
  }
  throw new FetchError("Trop de redirections");
}

function decode(buf, type) {
  const name = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /^[^>]{0,200}encoding=["']([\w-]+)/i.exec(buf.subarray(0, 300).toString("latin1"))?.[1] || "utf-8";
  try { return new TextDecoder(name).decode(buf); } catch { return new TextDecoder().decode(buf); }
}

module.exports = { safeFetch, FetchError, isPublic, guard };
