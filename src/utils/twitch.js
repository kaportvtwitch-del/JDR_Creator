const https = require("https");
const { EmbedBuilder } = require("discord.js");
const CFG = require("../config/twitch");
const { listAllStreamers, claimStream } = require("../database/twitchRepository");
const { getGuildSettings } = require("../database/guildSettingsRepository");

// ==================================================
// Transport HTTP (remplaçable pour les tests)
// ==================================================
function defaultTransport({ method = "GET", url, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      { method, hostname: u.hostname, path: u.pathname + u.search, headers },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(data); } catch {}
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(10000, () => req.destroy(new Error("délai dépassé")));
    if (body) req.write(body);
    req.end();
  });
}

let transport = defaultTransport;
const setTransport = (fn) => { transport = fn || defaultTransport; };

const isConfigured = () => !!(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET);

const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// « https://www.twitch.tv/pseudo », « twitch.tv/pseudo », « @pseudo » ou « pseudo »
function parseStreamer(input) {
  let s = String(input || "").trim();
  const m = /(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})(?:[/?#].*)?$/i.exec(s);
  if (m) s = m[1];
  s = s.replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{3,25}$/.test(s) ? s : null;
}

// ==================================================
// API Twitch (jeton d'application, aucune connexion utilisateur)
// ==================================================
let tokenCache = { token: null, exp: 0 };

async function getToken(force = false) {
  if (!force && tokenCache.token && tokenCache.exp > Date.now() + 60000) return tokenCache.token;

  const body = new URLSearchParams({
    client_id: process.env.TWITCH_CLIENT_ID,
    client_secret: process.env.TWITCH_CLIENT_SECRET,
    grant_type: "client_credentials"
  }).toString();

  const res = await transport({
    method: "POST",
    url: "https://id.twitch.tv/oauth2/token",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body) },
    body
  });

  if (res.status !== 200 || !res.json?.access_token) throw new Error(`jeton Twitch refusé (HTTP ${res.status})`);

  tokenCache = { token: res.json.access_token, exp: Date.now() + (res.json.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

async function helix(path, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const x of [].concat(v)) qs.append(k, x);

  const call = (token) =>
    transport({
      method: "GET",
      url: `https://api.twitch.tv/helix/${path}?${qs}`,
      headers: { Authorization: `Bearer ${token}`, "Client-Id": process.env.TWITCH_CLIENT_ID }
    });

  let res = await call(await getToken());
  if (res.status === 401) res = await call(await getToken(true));
  if (res.status !== 200) throw new Error(`Twitch ${path} : HTTP ${res.status}`);

  return res.json?.data || [];
}

async function lookupUser(login) {
  return (await helix("users", { login }))[0] || null;
}

// Identifiants des catégories « JDR sur table » (mis en cache 24 h ; le nom de catégorie reste un filet de sécurité)
let categoryCache = { ids: new Set(), exp: 0 };

async function resolveCategoryIds() {
  if (categoryCache.exp > Date.now()) return categoryCache.ids;

  try {
    const games = await helix("games", { name: CFG.CATEGORY_NAMES });
    categoryCache = { ids: new Set(games.map((g) => String(g.id))), exp: Date.now() + 24 * 3600 * 1000 };
  } catch (err) {
    console.log("[TWITCH] catégories non résolues (repli sur le nom) :", err.message);
    categoryCache = { ids: categoryCache.ids, exp: Date.now() + 10 * 60 * 1000 };
  }

  return categoryCache.ids;
}

// Map login -> live en cours (100 pseudos par requête)
async function fetchLiveStreams(logins) {
  const out = new Map();

  for (let i = 0; i < logins.length; i += 100) {
    const data = await helix("streams", { user_login: logins.slice(i, i + 100), first: 100 });
    for (const st of data) if (st.type === "live") out.set(String(st.user_login).toLowerCase(), st);
  }

  return out;
}

// Catégorie JDR sur table ET terme présent dans le titre ou dans les tags
function matches(stream, term, categoryIds) {
  const t = norm(term);
  if (!t) return false;

  const categoryOk =
    (stream.game_id && categoryIds.has(String(stream.game_id))) ||
    CFG.CATEGORY_NAMES.some((n) => norm(n) === norm(stream.game_name));

  const termOk =
    norm(stream.title).includes(t) || (stream.tags || []).some((tag) => norm(tag).includes(t));

  return !!(categoryOk && termOk);
}

// ==================================================
// État montré sur les sites (liste publique des streamers) : lives retenus et photos de profil
// ==================================================
const LIVE_TTL = 5 * 60 * 1000; // sans vérification réussie depuis 5 min, plus personne n'est affiché en live
let live = { at: 0, byGuild: new Map() };
const avatars = new Map(); // login -> { url, exp }
let avatarsRetry = 0;

async function refreshAvatars(logins) {
  const now = Date.now();
  if (now < avatarsRetry) return;
  const todo = logins.filter((l) => !(avatars.get(l)?.exp > now));
  try {
    for (let i = 0; i < todo.length; i += 100) {
      const part = todo.slice(i, i + 100);
      const found = new Map((await helix("users", { login: part })).map((u) => [String(u.login).toLowerCase(), u.profile_image_url]));
      for (const l of part) {
        const url = found.get(l);
        avatars.set(l, { url: /^https:\/\/static-cdn\.jtvnw\.net\/[^\s"'<>]+$/.test(url || "") ? url : null, exp: now + 24 * 3600 * 1000 });
      }
    }
  } catch (err) {
    avatarsRetry = now + 10 * 60 * 1000;
    console.log("[TWITCH] photos de profil non lues :", err.message);
  }
}

// { avatar, live: { title, until } | null } ; « until » (secondes) : au-delà, le site ne doit plus afficher ce live
function publicState(guildId, login) {
  const title = live.at + LIVE_TTL > Date.now() ? live.byGuild.get(guildId)?.get(login) : undefined;
  return {
    avatar: avatars.get(login)?.url || null,
    live: title === undefined ? null : { title, until: Math.floor((live.at + LIVE_TTL) / 1000) }
  };
}

// ==================================================
// Notification + boucle de vérification
// ==================================================
async function sendNotification(client, guildId, channelId, row, stream, roleId = null) {
  const guild = client.guilds.cache.get(guildId);
  const channel = guild && (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) return false;

  const embed = new EmbedBuilder()
    .setColor(0x9146ff)
    .setTitle(`🔴 ${stream.user_name || row.displayName} est en live !`)
    .setURL(`https://twitch.tv/${stream.user_login}`)
    .setDescription(stream.title || "")
    .addFields({ name: "🎲 Catégorie", value: stream.game_name || "—", inline: true });

  if (stream.tags?.length) {
    embed.addFields({ name: "🏷️ Tags", value: stream.tags.slice(0, 6).join(", ").slice(0, 200), inline: true });
  }
  if (stream.thumbnail_url) {
    embed.setImage(stream.thumbnail_url.replace("{width}", "640").replace("{height}", "360") + `?t=${Date.now()}`);
  }
  if (stream.started_at) embed.setTimestamp(new Date(stream.started_at));

  // mention du rôle configuré (/jdr_notification_twitch) ; ignorée si le rôle n'existe plus
  const role = roleId ? guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null)) : null;

  await channel.send({
    content: role ? `<@&${role.id}>` : undefined,
    embeds: [embed],
    allowedMentions: role ? { roles: [role.id] } : { parse: [] }
  });
  return true;
}

async function checkTwitch(client) {
  if (!isConfigured()) return;

  const rows = await listAllStreamers();
  if (!rows.length) { live = { at: Date.now(), byGuild: new Map() }; return; }

  // seuls les serveurs avec un terme défini sont concernés ; l'annonce demande en plus un salon général
  const settings = new Map();
  const active = [];

  for (const r of rows) {
    if (!settings.has(r.guildId)) settings.set(r.guildId, await getGuildSettings(r.guildId));
    const s = settings.get(r.guildId);
    if (s.twitchTerm) active.push(r);
  }
  await refreshAvatars([...new Set(rows.map((r) => r.login))]);

  const streams = await fetchLiveStreams([...new Set(active.map((r) => r.login))]);
  const categoryIds = streams.size ? await resolveCategoryIds() : new Set();
  const byGuild = new Map();
  const kept = active.filter((r) => streams.has(r.login) && matches(streams.get(r.login), settings.get(r.guildId).twitchTerm, categoryIds));
  for (const r of kept) {
    if (!byGuild.has(r.guildId)) byGuild.set(r.guildId, new Map());
    byGuild.get(r.guildId).set(r.login, String(streams.get(r.login).title || ""));
  }
  live = { at: Date.now(), byGuild };

  for (const row of kept) {
    const stream = streams.get(row.login);
    const s = settings.get(row.guildId);
    if (!s.generalChannelId) continue;

    // un seul envoi par live
    if (!(await claimStream(row.guildId, row.login, stream.id))) continue;

    try {
      await sendNotification(client, row.guildId, s.generalChannelId, row, stream, s.twitchRoleId);
    } catch (err) {
      console.log(`[TWITCH] notification impossible (${row.login}) :`, err.message);
    }
  }
}

// (tests) remet les caches à zéro
function resetCaches() {
  tokenCache = { token: null, exp: 0 };
  categoryCache = { ids: new Set(), exp: 0 };
  live = { at: 0, byGuild: new Map() };
  avatars.clear();
  avatarsRetry = 0;
}

module.exports = {
  resetCaches,
  isConfigured,
  parseStreamer,
  lookupUser,
  matches,
  fetchLiveStreams,
  resolveCategoryIds,
  checkTwitch,
  publicState,
  setTransport
};
