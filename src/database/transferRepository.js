const db = require("./mysql");

// Transfert d'un serveur existant vers les rôles et JDR du bot (Admin › Transfert du serveur).
//   jdr_transfers     : un transfert par ligne, avec sa configuration et son avancement
//   jdr_transfer_log  : tout ce qui a été changé, pour pouvoir reprendre et annuler
// Les tables se créent toutes seules au premier usage.
let ready = null;

function ensure() {
  if (!ready) {
    ready = (async () => {
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_transfers (
           id INT AUTO_INCREMENT PRIMARY KEY,
           guildId VARCHAR(32) NOT NULL,
           userId VARCHAR(32) NOT NULL,
           status VARCHAR(12) NOT NULL,
           plan MEDIUMTEXT NOT NULL,
           created TEXT NOT NULL,
           progress MEDIUMTEXT NULL,
           createdTs BIGINT NOT NULL,
           INDEX idx_transfers_guild (guildId)
         ) DEFAULT CHARSET=utf8mb4`
      );
      await db.query(
        `CREATE TABLE IF NOT EXISTS jdr_transfer_log (
           id INT AUTO_INCREMENT PRIMARY KEY,
           transferId INT NOT NULL,
           kind VARCHAR(12) NOT NULL,
           a VARCHAR(40) NOT NULL,
           b VARCHAR(40) NOT NULL,
           data MEDIUMTEXT NULL,
           UNIQUE KEY uniq_transfer_log (transferId, kind, a, b)
         ) DEFAULT CHARSET=utf8mb4`
      );
    })().catch((err) => {
      ready = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return ready;
}

async function sql(q, p = []) {
  await ensure();
  const [r] = await db.execute(q, p);
  return r;
}

const shape = (r) => r && {
  id: Number(r.id), guildId: r.guildId, userId: r.userId, status: r.status, createdTs: Number(r.createdTs),
  plan: JSON.parse(r.plan), created: JSON.parse(r.created), progress: r.progress ? JSON.parse(r.progress) : null
};

const createTransfer = async (guildId, userId, plan) => Number((await sql(
  `INSERT INTO jdr_transfers (guildId, userId, status, plan, created, createdTs) VALUES (?, ?, 'running', ?, '{}', ?)`,
  [guildId, userId, JSON.stringify(plan), Date.now()]
)).insertId);

const getTransfer = async (id) => shape((await sql(`SELECT * FROM jdr_transfers WHERE id = ?`, [id]))[0]);
const lastTransfer = async (guildId) => shape((await sql(`SELECT * FROM jdr_transfers WHERE guildId = ? ORDER BY id DESC LIMIT 1`, [guildId]))[0]);
// transferts coupés par un redémarrage du bot
const activeTransfers = async () => (await sql(`SELECT * FROM jdr_transfers WHERE status IN ('running', 'undoing')`)).map(shape);

const setStatus = (id, status) => sql(`UPDATE jdr_transfers SET status = ? WHERE id = ?`, [status, id]);
const setCreated = (id, created) => sql(`UPDATE jdr_transfers SET created = ? WHERE id = ?`, [JSON.stringify(created), id]);
const setProgress = (id, progress) => sql(`UPDATE jdr_transfers SET progress = ? WHERE id = ?`, [JSON.stringify(progress), id]);

// true si la ligne est nouvelle : l'état d'origine déjà noté n'est jamais écrasé par une reprise
const addLog = async (id, kind, a, b = "", data = null) => (await sql(
  `INSERT IGNORE INTO jdr_transfer_log (transferId, kind, a, b, data) VALUES (?, ?, ?, ?, ?)`,
  [id, kind, a, b, data === null ? null : JSON.stringify(data)]
)).affectedRows === 1;

const removeLog = (id, kind, a, b = "") => sql(`DELETE FROM jdr_transfer_log WHERE transferId = ? AND kind = ? AND a = ? AND b = ?`, [id, kind, a, b]);
const readLog = async (id) => (await sql(`SELECT kind, a, b, data FROM jdr_transfer_log WHERE transferId = ? ORDER BY id DESC`, [id]))
  .map(r => ({ ...r, data: r.data ? JSON.parse(r.data) : null }));
const countLog = async (id) => Object.fromEntries((await sql(`SELECT kind, COUNT(*) AS n FROM jdr_transfer_log WHERE transferId = ? GROUP BY kind`, [id])).map(r => [r.kind, Number(r.n)]));

module.exports = {
  createTransfer, getTransfer, lastTransfer, activeTransfers, setStatus, setCreated, setProgress,
  addLog, removeLog, readLog, countLog
};
