const crypto = require("crypto");
const db = require("./mysql");

// Fiches des MJ, leurs réglages sur Discord, et images (photos des MJ, images des JDR).
// Les images sont dans la base : un déploiement efface les fichiers du bot.
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query(`CREATE TABLE IF NOT EXISTS jdr_mj_cards (guildId VARCHAR(32) NOT NULL, userId VARCHAR(32) NOT NULL,
    text TEXT NOT NULL, site TINYINT(1) NOT NULL DEFAULT 1, PRIMARY KEY (guildId, userId)) DEFAULT CHARSET=utf8mb4`);
  await db.query("CREATE TABLE IF NOT EXISTS jdr_mj_settings (guildId VARCHAR(32) PRIMARY KEY, data TEXT NULL, posted TEXT NULL) DEFAULT CHARSET=utf8mb4");
  // owner : « mj:serveur:membre » ou « jdr:identifiant » ; token : adresse publique, nouvelle à chaque image
  await db.query(`CREATE TABLE IF NOT EXISTS jdr_images (owner VARCHAR(80) PRIMARY KEY, guildId VARCHAR(32) NOT NULL, token CHAR(32) NOT NULL UNIQUE,
    type VARCHAR(4) NOT NULL, w INT NOT NULL, h INT NOT NULL, image MEDIUMBLOB NOT NULL, KEY (guildId))`);
})().catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

// ---------- fiches ----------
const getCard = async (guildId, userId) => (await sql("SELECT text, site FROM jdr_mj_cards WHERE guildId = ? AND userId = ?", [guildId, userId]))[0] || null;
const getCards = async (guildId) => new Map((await sql("SELECT userId, text, site FROM jdr_mj_cards WHERE guildId = ?", [guildId])).map(r => [r.userId, r]));
const saveCard = (guildId, userId, text, site) => sql("INSERT INTO jdr_mj_cards (guildId, userId, text, site) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE text = VALUES(text), site = VALUES(site)", [guildId, userId, text, site ? 1 : 0]);
const deleteCard = (guildId, userId) => sql("DELETE FROM jdr_mj_cards WHERE guildId = ? AND userId = ?", [guildId, userId]);

// ---------- réglages (data) et messages publiés (posted), écrits séparément ----------
async function getSettings(guildId) {
  const r = (await sql("SELECT data, posted FROM jdr_mj_settings WHERE guildId = ?", [guildId]))[0];
  return { data: JSON.parse(r?.data || "null"), posted: JSON.parse(r?.posted || "null") };
}
const put = (col) => (guildId, v) => sql(`INSERT INTO jdr_mj_settings (guildId, ${col}) VALUES (?, ?) ON DUPLICATE KEY UPDATE ${col} = VALUES(${col})`, [guildId, v && JSON.stringify(v)]);
const activeGuilds = async () => (await sql("SELECT guildId FROM jdr_mj_settings WHERE posted IS NOT NULL", [])).map(r => r.guildId);

// ---------- images ----------
const mjKey = (guildId, userId) => `mj:${guildId}:${userId}`, jdrKey = (jdrId) => `jdr:${jdrId}`;
const info = (r) => r && { path: `/image/${r.token}.${r.type}`, w: r.w, h: r.h };
const getImage = async (owner) => info((await sql("SELECT token, type, w, h FROM jdr_images WHERE owner = ?", [owner]))[0]) || null;
const getImages = async (guildId) => new Map((await sql("SELECT owner, token, type, w, h FROM jdr_images WHERE guildId = ?", [guildId])).map(r => [r.owner, info(r)]));
const getFile = async (token) => (await sql("SELECT type, image FROM jdr_images WHERE token = ?", [token]))[0] || null;
const saveImage = (guildId, owner, { type, w, h, image }) => sql("REPLACE INTO jdr_images (owner, guildId, token, type, w, h, image) VALUES (?, ?, ?, ?, ?, ?, ?)", [owner, guildId, crypto.randomBytes(16).toString("hex"), type, w, h, image]);
const deleteImage = (owner) => sql("DELETE FROM jdr_images WHERE owner = ?", [owner]);

module.exports = { getCard, getCards, saveCard, deleteCard, getSettings, saveData: put("data"), savePosted: put("posted"), activeGuilds, mjKey, jdrKey, getImage, getImages, getFile, saveImage, deleteImage };
