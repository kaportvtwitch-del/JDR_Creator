// Accès aux salons d'un MJ secondaire : droits posés sur la personne, dans la catégorie de ce JDR uniquement.
// (Il ne reçoit pas le rôle MJ, qui donnerait aussi le profil, les rappels et la gestion des salons.)
const { OverwriteType } = require("discord.js");
const { jdrChannels } = require("./specRoles");

const RIGHTS = Object.fromEntries([
  "ViewChannel", "SendMessages", "ReadMessageHistory", "SendMessagesInThreads", "CreatePublicThreads",
  "ManageMessages", "ManageThreads", "Connect", "Speak", "UseVAD", "MuteMembers", "DeafenMembers", "MoveMembers"
].map(n => [n, true]));

async function setCoMjAccess(guild, jdr, userId, enabled) {
  let failed = 0;
  for (const ch of jdrChannels(guild, jdr)) {
    try {
      if (enabled) await ch.permissionOverwrites.edit(userId, RIGHTS, { type: OverwriteType.Member, reason: "MJ secondaire" });
      else if (ch.permissionOverwrites.cache.has(userId)) await ch.permissionOverwrites.delete(userId);
    } catch (err) {
      console.log("[MJ2] salon non modifié :", err.message);
      failed++;
    }
  }
  return failed;
}

module.exports = { setCoMjAccess };
