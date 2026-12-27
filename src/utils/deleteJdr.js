// Suppression complète d'un JDR (salons, rôles, sujet du forum, données) : commune à /jdr_delete et aux boutons
const { deleteJdr } = require("../database/jdrRepository");
const { deleteJdrPost } = require("./forum");
const { deleteJdrGroupRoles } = require("./groupRoles");
const { refreshMjRole, jdrMjIds } = require("./mjRole");

// renvoie un avertissement à afficher (sinon "")
async function removeJdr(guild, jdr) {
  // MJ concernés, relevés avant la suppression du rôle « mj_… »
  const concerned = await jdrMjIds(guild, jdr);

  const category = guild.channels.cache.get(jdr.categoryId);
  if (category) {
    for (const ch of category.children.cache.values()) await ch.delete().catch(() => {});
    await category.delete().catch(() => {});
  }

  for (const id of [jdr.playersRoleId, jdr.mjRoleId]) await guild.roles.cache.get(id)?.delete().catch(() => {});

  // rôles des groupes et sujet du forum : avant la purge en base, qui en efface les identifiants
  await deleteJdrGroupRoles(guild, jdr.id);
  await deleteJdrPost(guild, jdr.id);
  await deleteJdr(guild.id, jdr.id);

  // rôle MJ automatique : retiré seulement à ceux qui ne sont plus MJ d'aucun autre JDR
  let warning = "";
  for (const uid of concerned) warning = (await refreshMjRole(guild, uid)) || warning;
  return warning;
}

module.exports = { removeJdr };
