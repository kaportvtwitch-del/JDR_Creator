// Où chaque MJ reçoit ses messages (journal, candidatures), par JDR : MP (défaut) ou salon
const db = require("../database/mysql");

let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_mj_notify (jdrId VARCHAR(32), userId VARCHAR(32), channelId VARCHAR(32), PRIMARY KEY (jdrId, userId))")
  .catch(e => { ready = null; throw e; }));
async function getChannel(jdrId, userId) {
  await ensure();
  const [r] = await db.execute("SELECT channelId FROM jdr_mj_notify WHERE jdrId = ? AND userId = ?", [jdrId, userId]);
  return r[0]?.channelId || null;
}
async function setChannel(jdrId, userId, channelId) {
  await ensure();
  await db.execute("REPLACE INTO jdr_mj_notify VALUES (?, ?, ?)", [jdrId, userId, channelId || null]);
}

// renvoie true si le message est parti ; salon supprimé ou refusé : repli en MP
async function send(client, jdrId, userId, payload, forumId = null) {
  let channelId = await getChannel(jdrId, userId);
  if (channelId === "forum") channelId = forumId;
  if (channelId) {
    try {
      const channel = await client.channels.fetch(channelId);
      await channel.send({ ...payload, content: `<@${userId}> ${payload.content}`.slice(0, 2000), allowedMentions: { users: [userId] } });
      return true;
    } catch (e) { console.log(`[NOTIFY] salon impossible pour ${userId}, essai en MP :`, e.message); }
  }
  try {
    const user = await client.users.fetch(userId);
    await user.send({ ...payload, allowedMentions: { parse: [] } });
    console.log(`[NOTIFY] MP envoyé à ${userId}`);
    return true;
  } catch (e) {
    console.log(`[NOTIFY] MP impossible vers ${userId} :`, e.message);
    return false;
  }
}

module.exports = { getChannel, setChannel, send };
