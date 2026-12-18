const db = require("./mysql");

async function getStyleRows(guildId) {
  const [rows] = await db.execute(
    `SELECT styleKey, label, emoji, color FROM jdr_styles WHERE guildId = ? ORDER BY position ASC, styleKey ASC`,
    [guildId]
  );
  return rows.map(r => ({ key: r.styleKey, label: r.label, emoji: r.emoji, color: Number(r.color) }));
}

// true si ajouté, false si la clé existe déjà
async function insertStyle(guildId, s) {
  const [rows] = await db.execute(
    `SELECT COALESCE(MAX(position), 0) + 1 AS p FROM jdr_styles WHERE guildId = ?`,
    [guildId]
  );
  const [res] = await db.execute(
    `INSERT IGNORE INTO jdr_styles (guildId, styleKey, label, emoji, color, position) VALUES (?, ?, ?, ?, ?, ?)`,
    [guildId, s.key, s.label, s.emoji, s.color, Number(rows[0].p)]
  );
  return res.affectedRows === 1;
}

async function deleteStyleRow(guildId, key) {
  await db.execute(`DELETE FROM jdr_styles WHERE guildId = ? AND styleKey = ?`, [guildId, key]);
}

async function jdrsUsingStyle(guildId, key) {
  const [rows] = await db.execute(`SELECT jdrId FROM jdr_profile WHERE guildId = ? AND style = ?`, [guildId, key]);
  return rows.map(r => r.jdrId);
}

// style effacé => les JDR concernés repassent « sans style »
async function clearStyleFromJdrs(guildId, key) {
  await db.execute(`UPDATE jdr_profile SET style = '' WHERE guildId = ? AND style = ?`, [guildId, key]);
}

module.exports = { getStyleRows, insertStyle, deleteStyleRow, jdrsUsingStyle, clearStyleFromJdrs };
