const db = require("./mysql");

// Accueil et départs : réglages, et image de fond à part (dans la base : un déploiement efface les fichiers du bot)
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query("CREATE TABLE IF NOT EXISTS jdr_welcome (guildId VARCHAR(32) PRIMARY KEY, data TEXT NOT NULL) DEFAULT CHARSET=utf8mb4");
  await db.query("CREATE TABLE IF NOT EXISTS jdr_welcome_bg (guildId VARCHAR(32) PRIMARY KEY, image MEDIUMBLOB NOT NULL)");
})().catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

async function get(guildId) {
  const row = (await sql("SELECT data FROM jdr_welcome WHERE guildId = ?", [guildId]))[0];
  return row ? JSON.parse(row.data) : null;
}
const save = (guildId, data) => sql("INSERT INTO jdr_welcome (guildId, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)", [guildId, JSON.stringify(data)]);
// deux fonds par serveur : arrivée (« hi ») et départ (« bye »), distingués par la clé
const key = (guildId, kind) => (kind === "bye" ? `bye:${guildId}` : guildId);
const getBackground = async (guildId, kind) => (await sql("SELECT image FROM jdr_welcome_bg WHERE guildId = ?", [key(guildId, kind)]))[0]?.image || null;
const saveBackground = (guildId, image, kind) => sql("REPLACE INTO jdr_welcome_bg (guildId, image) VALUES (?, ?)", [key(guildId, kind), image]);
const deleteBackground = (guildId, kind) => sql("DELETE FROM jdr_welcome_bg WHERE guildId = ?", [key(guildId, kind)]);

module.exports = { get, save, getBackground, saveBackground, deleteBackground };
