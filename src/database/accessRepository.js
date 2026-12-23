const db = require("./mysql");

// Rôles staff / modérateurs (accès aux salons des JDR) et MJ secondaires.
// Les tables se créent toutes seules au premier usage (voir aussi sql/jdr_acces.sql).
let ready = null;

function ensureTables() {
  if (!ready) {
    ready = (async () => {
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_access_roles (
           guildId VARCHAR(32) NOT NULL,
           roleId VARCHAR(32) NOT NULL,
           kind VARCHAR(8) NOT NULL,
           PRIMARY KEY (guildId, roleId, kind)
         ) DEFAULT CHARSET=utf8mb4`
      );
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_co_mj (
           guildId VARCHAR(32) NOT NULL,
           jdrId VARCHAR(32) NOT NULL,
           userId VARCHAR(32) NOT NULL,
           PRIMARY KEY (jdrId, userId)
         ) DEFAULT CHARSET=utf8mb4`
      );
    })().catch((err) => {
      ready = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return ready;
}

// ---------- rôles staff / modo (kind : "staff" | "modo") ----------
async function getKindRoles(guildId, kind) {
  await ensureTables();
  const [rows] = await db.execute(`SELECT roleId FROM jdr_access_roles WHERE guildId = ? AND kind = ?`, [guildId, kind]);
  return rows.map(r => r.roleId);
}

async function addKindRole(guildId, roleId, kind) {
  await ensureTables();
  await db.execute(`INSERT IGNORE INTO jdr_access_roles (guildId, roleId, kind) VALUES (?, ?, ?)`, [guildId, roleId, kind]);
}

async function delKindRole(guildId, roleId, kind) {
  await ensureTables();
  await db.execute(`DELETE FROM jdr_access_roles WHERE guildId = ? AND roleId = ? AND kind = ?`, [guildId, roleId, kind]);
}

// ---------- MJ secondaires ----------
async function getCoMjs(jdrId) {
  await ensureTables();
  const [rows] = await db.execute(`SELECT userId FROM jdr_co_mj WHERE jdrId = ?`, [jdrId]);
  return rows.map(r => r.userId);
}

async function isCoMj(jdrId, userId) {
  return (await getCoMjs(jdrId)).includes(userId);
}

// identifiants des JDR où la personne est MJ secondaire
async function getCoMjJdrIds(guildId, userId) {
  await ensureTables();
  const [rows] = await db.execute(`SELECT jdrId FROM jdr_co_mj WHERE guildId = ? AND userId = ?`, [guildId, userId]);
  return new Set(rows.map(r => r.jdrId));
}

async function addCoMj(guildId, jdrId, userId) {
  await ensureTables();
  await db.execute(`INSERT IGNORE INTO jdr_co_mj (guildId, jdrId, userId) VALUES (?, ?, ?)`, [guildId, jdrId, userId]);
}

// tous les MJ secondaires d'un serveur (une personne par ligne)
async function getGuildCoMjs(guildId) {
  await ensureTables();
  const [rows] = await db.execute(`SELECT DISTINCT userId FROM jdr_co_mj WHERE guildId = ?`, [guildId]);
  return rows.map(r => r.userId);
}

// MJ secondaires de chaque JDR d'un serveur : Map jdrId -> [userId]
async function getCoMjsByJdr(guildId) {
  await ensureTables();
  const [rows] = await db.execute(`SELECT jdrId, userId FROM jdr_co_mj WHERE guildId = ?`, [guildId]);
  const map = new Map();
  for (const r of rows) map.set(r.jdrId, [...(map.get(r.jdrId) || []), r.userId]);
  return map;
}

async function delCoMj(jdrId, userId) {
  await ensureTables();
  await db.execute(`DELETE FROM jdr_co_mj WHERE jdrId = ? AND userId = ?`, [jdrId, userId]);
}

async function purgeCoMjs(jdrId) {
  await ensureTables();
  await db.execute(`DELETE FROM jdr_co_mj WHERE jdrId = ?`, [jdrId]);
}

module.exports = {
  getKindRoles, addKindRole, delKindRole,
  getCoMjs, getGuildCoMjs, getCoMjsByJdr, isCoMj, getCoMjJdrIds, addCoMj, delCoMj, purgeCoMjs
};
