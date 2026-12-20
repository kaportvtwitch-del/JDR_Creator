const db = require("./mysql");

// Rôles « spectateurs » : lisent les salons des JDR et se connectent à leurs vocaux (sans écrire ni parler).
// La table se crée toute seule au premier usage (voir aussi sql/jdr_sessions.sql).
let ready = null;

function ensureTable() {
  if (!ready) {
    ready = db.query(
      `CREATE TABLE IF NOT EXISTS jdr_spec_roles (
         guildId VARCHAR(32) NOT NULL,
         roleId VARCHAR(32) NOT NULL,
         PRIMARY KEY (guildId, roleId)
       ) DEFAULT CHARSET=utf8mb4`
    ).catch((err) => {
      ready = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return ready;
}

async function getSpecRoles(guildId) {
  await ensureTable();
  const [rows] = await db.execute(`SELECT roleId FROM jdr_spec_roles WHERE guildId = ?`, [guildId]);
  return rows.map(r => r.roleId);
}

async function addSpecRole(guildId, roleId) {
  await ensureTable();
  await db.execute(`INSERT IGNORE INTO jdr_spec_roles (guildId, roleId) VALUES (?, ?)`, [guildId, roleId]);
}

async function delSpecRole(guildId, roleId) {
  await ensureTable();
  await db.execute(`DELETE FROM jdr_spec_roles WHERE guildId = ? AND roleId = ?`, [guildId, roleId]);
}

module.exports = { getSpecRoles, addSpecRole, delSpecRole };
