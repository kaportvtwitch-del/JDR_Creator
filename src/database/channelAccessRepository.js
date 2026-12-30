const db = require("./mysql");

// Accès des spectateurs choisis par les MJ, salon par salon : relus par la synchronisation des rôles, qui remettrait sinon la lecture seule
let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_spec_access (channelId VARCHAR(32) PRIMARY KEY, jdrId VARCHAR(32) NOT NULL, perms TEXT NOT NULL, INDEX idx_spec_jdr (jdrId))")
  .catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

const specAccess = async (jdrIds) => new Map((jdrIds.length ? await sql("SELECT channelId, perms FROM jdr_spec_access WHERE jdrId IN (?)", [jdrIds]) : []).map(r => [r.channelId, JSON.parse(r.perms)]));
const saveSpecAccess = (jdrId, channelId, perms) => sql("REPLACE INTO jdr_spec_access (channelId, jdrId, perms) VALUES (?, ?, ?)", [channelId, jdrId, JSON.stringify(perms)]);
const removeSpecAccess = (jdrId) => sql("DELETE FROM jdr_spec_access WHERE jdrId = ?", [jdrId]);

module.exports = { specAccess, saveSpecAccess, removeSpecAccess };
