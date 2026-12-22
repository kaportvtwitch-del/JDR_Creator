const db = require("./mysql");

let ready = null; // table créée au premier accès : aucune migration manuelle
function ensureSchema() {
  if (!ready) {
    ready = db.execute(`CREATE TABLE IF NOT EXISTS jdr_embed (
      guildId VARCHAR(32) PRIMARY KEY,
      token CHAR(48) NOT NULL UNIQUE,
      showDescriptions TINYINT(1) NOT NULL DEFAULT 0
    )`).catch((err) => { ready = null; throw err; });
  }
  return ready;
}

async function query(sql, params) {
  await ensureSchema();
  const [rows] = await db.execute(sql, params);
  return rows;
}

const getEmbed = async (guildId) => (await query("SELECT * FROM jdr_embed WHERE guildId = ?", [guildId]))[0] || null;
const getEmbedByToken = async (token) => (await query("SELECT * FROM jdr_embed WHERE token = ?", [token]))[0] || null;
const saveEmbed = (guildId, token, show) => query(
  "INSERT INTO jdr_embed (guildId, token, showDescriptions) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE token = VALUES(token), showDescriptions = VALUES(showDescriptions)",
  [guildId, token, show ? 1 : 0]);
const deleteEmbed = (guildId) => query("DELETE FROM jdr_embed WHERE guildId = ?", [guildId]);

module.exports = { getEmbed, getEmbedByToken, saveEmbed, deleteEmbed };
