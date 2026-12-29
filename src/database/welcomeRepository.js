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
const getBackground = async (guildId) => (await sql("SELECT image FROM jdr_welcome_bg WHERE guildId = ?", [guildId]))[0]?.image || null;
const saveBackground = (guildId, image) => sql("REPLACE INTO jdr_welcome_bg (guildId, image) VALUES (?, ?)", [guildId, image]);
const deleteBackground = (guildId) => sql("DELETE FROM jdr_welcome_bg WHERE guildId = ?", [guildId]);

module.exports = { get, save, getBackground, saveBackground, deleteBackground };
