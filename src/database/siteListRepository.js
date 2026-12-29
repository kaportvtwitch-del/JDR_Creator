const db = require("./mysql");

// Listes affichables sur un site : « jdr » (tous les JDR), « recrut » (ceux qui recrutent), « streamers » et « roles », réglées séparément.
// Désactiver garde le jeton : réactiver rend le même lien, sans retoucher au site.
let ready = null; // table créée au premier accès
function ensureSchema() {
  if (!ready) {
    ready = db.execute(`CREATE TABLE IF NOT EXISTS jdr_site_lists (
      guildId VARCHAR(32) NOT NULL,
      kind VARCHAR(10) NOT NULL,
      token CHAR(48) NOT NULL UNIQUE,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      showMj TINYINT(1) NOT NULL DEFAULT 1,
      invite VARCHAR(100) NULL,
      PRIMARY KEY (guildId, kind)
    )`).catch((err) => { ready = null; throw err; });
  }
  return ready;
}

async function query(sql, params) {
  await ensureSchema();
  const [rows] = await db.execute(sql, params);
  return rows;
}

const getList = async (guildId, kind) => (await query("SELECT * FROM jdr_site_lists WHERE guildId = ? AND kind = ?", [guildId, kind]))[0] || null;
const getListByToken = async (token) => (await query("SELECT * FROM jdr_site_lists WHERE token = ? AND enabled = 1", [token]))[0] || null;
const saveList = (guildId, kind, { token, enabled, showMj, invite }) => query(
  `INSERT INTO jdr_site_lists (guildId, kind, token, enabled, showMj, invite) VALUES (?, ?, ?, ?, ?, ?)
   ON DUPLICATE KEY UPDATE token = VALUES(token), enabled = VALUES(enabled), showMj = VALUES(showMj), invite = VALUES(invite)`,
  [guildId, kind, token, enabled ? 1 : 0, showMj ? 1 : 0, invite || null]);

module.exports = { getList, getListByToken, saveList };
