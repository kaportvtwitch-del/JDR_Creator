const db = require("./mysql");

// Groupes de joueurs d'un JDR. Les tables (et la colonne jdr_sessions.groupId) se créent
// toutes seules au premier usage ; voir aussi sql/jdr_groupes.sql.
let ready = null;

function ensureGroupSchema() {
  if (!ready) {
    ready = (async () => {
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_groups (
           id INT AUTO_INCREMENT PRIMARY KEY,
           guildId VARCHAR(32) NOT NULL,
           jdrId VARCHAR(32) NOT NULL,
           name VARCHAR(50) NOT NULL,
           roleId VARCHAR(32) NULL,
           textChannelId VARCHAR(32) NULL,
           voiceChannelId VARCHAR(32) NULL,
           threadId VARCHAR(32) NULL,
           threadLinked TINYINT(1) NOT NULL DEFAULT 0,
           INDEX idx_groups_jdr (jdrId)
         ) DEFAULT CHARSET=utf8mb4`
      );
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_group_members (
           groupId INT NOT NULL,
           userId VARCHAR(32) NOT NULL,
           PRIMARY KEY (groupId, userId)
         ) DEFAULT CHARSET=utf8mb4`
      );
      const [roleCols] = await db.query(`SHOW COLUMNS FROM jdr_groups LIKE 'roleId'`);
      if (!roleCols.length) await db.query(`ALTER TABLE jdr_groups ADD COLUMN roleId VARCHAR(32) NULL`);

      const [chanCols] = await db.query(`SHOW COLUMNS FROM jdr_groups LIKE 'textChannelId'`);
      if (!chanCols.length) {
        await db.query(`ALTER TABLE jdr_groups ADD COLUMN textChannelId VARCHAR(32) NULL, ADD COLUMN voiceChannelId VARCHAR(32) NULL`);
      }

      // fil du groupe dans le salon général du JDR
      const [threadCols] = await db.query(`SHOW COLUMNS FROM jdr_groups LIKE 'threadId'`);
      if (!threadCols.length) await db.query(`ALTER TABLE jdr_groups ADD COLUMN threadId VARCHAR(32) NULL`);

      // fil créé par une personne puis relié : jamais supprimé avec le groupe
      const [linkedCols] = await db.query(`SHOW COLUMNS FROM jdr_groups LIKE 'threadLinked'`);
      if (!linkedCols.length) await db.query(`ALTER TABLE jdr_groups ADD COLUMN threadLinked TINYINT(1) NOT NULL DEFAULT 0`);

      const [cols] = await db.query(`SHOW COLUMNS FROM jdr_sessions LIKE 'groupId'`);
      if (!cols.length) await db.query(`ALTER TABLE jdr_sessions ADD COLUMN groupId INT NULL`);

      // numéro de session choisi par le MJ (voir utils/sessionNumber.js)
      const [numCols] = await db.query(`SHOW COLUMNS FROM jdr_sessions LIKE 'num'`);
      if (!numCols.length) await db.query(`ALTER TABLE jdr_sessions ADD COLUMN num INT NULL`);
    })().catch((err) => {
      ready = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return ready;
}

const MAX_GROUPS = 20;

// Groupes d'un JDR avec leurs joueurs : [{ id, name, members: [userId] }]
async function listGroups(jdrId) {
  await ensureGroupSchema();
  const [groups] = await db.execute(`SELECT id, name, roleId, textChannelId, voiceChannelId, threadId, threadLinked FROM jdr_groups WHERE jdrId = ? ORDER BY id`, [jdrId]);
  if (!groups.length) return [];

  const [rows] = await db.query(
    `SELECT groupId, userId FROM jdr_group_members WHERE groupId IN (?)`,
    [groups.map(g => g.id)]
  );

  return groups.map(g => ({
    id: Number(g.id),
    name: g.name,
    roleId: g.roleId || null,
    textChannelId: g.textChannelId || null,
    voiceChannelId: g.voiceChannelId || null,
    threadId: g.threadId || null,
    threadLinked: !!g.threadLinked,
    members: rows.filter(r => Number(r.groupId) === Number(g.id)).map(r => r.userId)
  }));
}

// Groupes de tous les JDR d'un serveur, avec leurs joueurs : Map jdrId -> [{ id, name, members }]
async function getGroupsByJdr(guildId) {
  await ensureGroupSchema();
  const [groups] = await db.execute(`SELECT id, jdrId, name FROM jdr_groups WHERE guildId = ? ORDER BY id`, [guildId]);
  const members = await getMembersByGroups(groups.map(g => g.id));
  const map = new Map();
  for (const g of groups) {
    if (!map.has(g.jdrId)) map.set(g.jdrId, []);
    map.get(g.jdrId).push({ id: Number(g.id), name: g.name, members: members.get(Number(g.id)) || [] });
  }
  return map;
}

async function createGroup(guildId, jdrId, name) {
  await ensureGroupSchema();
  const [res] = await db.execute(`INSERT INTO jdr_groups (guildId, jdrId, name) VALUES (?, ?, ?)`, [guildId, jdrId, name]);
  return Number(res.insertId);
}

async function getGroup(groupId) {
  await ensureGroupSchema();
  const [rows] = await db.execute(`SELECT id, guildId, jdrId, name, roleId, textChannelId, voiceChannelId, threadId, threadLinked FROM jdr_groups WHERE id = ?`, [groupId]);
  return rows[0] ? { ...rows[0], id: Number(rows[0].id) } : null;
}

// Map groupId -> { id, name, jdrId }
async function getGroupsByIds(ids) {
  const map = new Map();
  const list = [...new Set(ids.filter(id => id !== null && id !== undefined).map(Number))];
  if (!list.length) return map;

  await ensureGroupSchema();
  const [rows] = await db.query(`SELECT id, jdrId, name, roleId FROM jdr_groups WHERE id IN (?)`, [list]);
  for (const r of rows) map.set(Number(r.id), { id: Number(r.id), jdrId: r.jdrId, name: r.name, roleId: r.roleId || null });
  return map;
}

async function setGroupRole(groupId, roleId) {
  await ensureGroupSchema();
  await db.execute(`UPDATE jdr_groups SET roleId = ? WHERE id = ?`, [roleId, groupId]);
}

async function setGroupChannels(groupId, textChannelId, voiceChannelId) {
  await ensureGroupSchema();
  await db.execute(`UPDATE jdr_groups SET textChannelId = ?, voiceChannelId = ? WHERE id = ?`, [textChannelId, voiceChannelId, groupId]);
}

async function setGroupThread(groupId, threadId, linked = false) {
  await ensureGroupSchema();
  await db.execute(`UPDATE jdr_groups SET threadId = ?, threadLinked = ? WHERE id = ?`, [threadId, linked ? 1 : 0, groupId]);
}

async function getMembers(groupId) {
  await ensureGroupSchema();
  const [rows] = await db.execute(`SELECT userId FROM jdr_group_members WHERE groupId = ?`, [groupId]);
  return rows.map(r => r.userId);
}

// Map groupId -> [userId]
async function getMembersByGroups(ids) {
  const map = new Map();
  const list = [...new Set(ids.filter(id => id !== null && id !== undefined).map(Number))];
  if (!list.length) return map;

  await ensureGroupSchema();
  const [rows] = await db.query(`SELECT groupId, userId FROM jdr_group_members WHERE groupId IN (?)`, [list]);
  for (const r of rows) {
    const k = Number(r.groupId);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r.userId);
  }
  return map;
}

async function addMember(groupId, userId) {
  await ensureGroupSchema();
  await db.execute(`INSERT IGNORE INTO jdr_group_members (groupId, userId) VALUES (?, ?)`, [groupId, userId]);
}

async function removeMember(groupId, userId) {
  await ensureGroupSchema();
  await db.execute(`DELETE FROM jdr_group_members WHERE groupId = ? AND userId = ?`, [groupId, userId]);
}

// Un joueur retiré du JDR sort aussi de tous ses groupes
async function removeUserFromJdrGroups(jdrId, userId) {
  await ensureGroupSchema();
  await db.execute(
    `DELETE FROM jdr_group_members
     WHERE userId = ? AND groupId IN (SELECT id FROM jdr_groups WHERE jdrId = ?)`,
    [userId, jdrId]
  );
}

// Nombre de sessions à venir (ou en cours) d'un groupe
async function countUpcomingSessions(groupId, nowTs) {
  await ensureGroupSchema();
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS n FROM jdr_sessions WHERE groupId = ? AND (startTs + durationMin * 60000) > ?`,
    [groupId, nowTs]
  );
  return Number(rows[0].n);
}

// Les sessions passées du groupe repassent « tous les joueurs »
async function deleteGroup(groupId) {
  await ensureGroupSchema();
  await db.execute(`UPDATE jdr_sessions SET groupId = NULL WHERE groupId = ?`, [groupId]);
  await db.execute(`DELETE FROM jdr_group_members WHERE groupId = ?`, [groupId]);
  await db.execute(`DELETE FROM jdr_groups WHERE id = ?`, [groupId]);
}

// Suppression d'un JDR : ses groupes partent avec lui
async function purgeJdrGroups(jdrId) {
  await ensureGroupSchema();
  await db.execute(
    `DELETE FROM jdr_group_members WHERE groupId IN (SELECT id FROM jdr_groups WHERE jdrId = ?)`,
    [jdrId]
  );
  await db.execute(`DELETE FROM jdr_groups WHERE jdrId = ?`, [jdrId]);
}

module.exports = {
  MAX_GROUPS,
  ensureGroupSchema,
  listGroups,
  getGroupsByJdr,
  createGroup,
  getGroup,
  setGroupRole,
  setGroupChannels,
  setGroupThread,
  getGroupsByIds,
  getMembers,
  getMembersByGroups,
  addMember,
  removeMember,
  removeUserFromJdrGroups,
  countUpcomingSessions,
  deleteGroup,
  purgeJdrGroups
};
