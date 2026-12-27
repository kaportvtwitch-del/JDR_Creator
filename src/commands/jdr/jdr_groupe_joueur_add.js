const { SlashCommandBuilder } = require("discord.js");
const db = require("../../database/mysql");
const { getJdr } = require("../../database/jdrRepository");
const { addMember } = require("../../database/groupRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { giveGroupRole } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_joueur_add")
    .setDescription("Ajouter un joueur à un groupe")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe").setRequired(true).setAutocomplete(true))
    .addUserOption(o => o.setName("joueur").setDescription("Joueur").setRequired(true)),

  autocomplete: makeAutocomplete(),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const { group } = await resolveGroup(jdr.id, interaction.options.getString("groupe"));
      if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");

      const user = interaction.options.getUser("joueur");

      const [rows] = await db.execute(`SELECT 1 FROM jdr_players WHERE jdrId = ? AND userId = ?`, [jdr.id, user.id]);
      // pas encore joueur du JDR : on l’y ajoute d’abord (rôle joueur + base)
      let joined = "";
      if (!rows.length) {
        const target = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!target) return interaction.editReply("❌ Cette personne n’est pas sur le serveur");
        const ok = await target.roles.add(jdr.playersRoleId).then(() => true, () => false);
        if (!ok) return interaction.editReply("❌ Rôle joueur non donné : vérifie la permission « Gérer les rôles » du bot");
        await db.execute(`INSERT INTO jdr_players (jdrId, userId) VALUES (?, ?) ON DUPLICATE KEY UPDATE userId = userId`, [jdr.id, user.id]);
        joined = `\n🎲 Ajouté aussi aux joueurs de **${jdr.name}**`;
      }

      if (group.members.includes(user.id)) return interaction.editReply(`ℹ️ <@${user.id}> est déjà dans **${group.name}**`);

      await addMember(group.id, user.id);

      // il reçoit aussi le rôle (visuel) du groupe
      const given = await giveGroupRole(interaction.guild, group, user.id, jdr);

      return interaction.editReply({
        content:
          `✅ <@${user.id}> ajouté au groupe **${group.name}** (${jdr.name})` + joined +
          (given ? "\n🏷️ Rôle du groupe donné" : "\n⚠️ Rôle du groupe non donné (permission « Gérer les rôles » du bot ? joueur absent du serveur ?)"),
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout au groupe");
    }
  }
};

// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
