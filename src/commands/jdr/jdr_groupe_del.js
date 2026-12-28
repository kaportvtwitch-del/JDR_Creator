const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { deleteGroup, countUpcomingSessions } = require("../../database/groupRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { deleteGroupRole, deleteGroupChannels } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_del")
    .setDescription("Supprimer un groupe de joueurs d’un JDR")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe à supprimer").setRequired(true).setAutocomplete(true)),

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

      const upcoming = await countUpcomingSessions(group.id, Date.now());
      if (upcoming) {
        return interaction.editReply(
          `❌ **${group.name}** a encore ${upcoming} session(s) à venir.\n` +
          "Supprime-les, ou donne-les à un autre groupe avec `/jdr_session_edit` (option `groupe`), puis réessaie."
        );
      }

      await deleteGroupChannels(interaction.guild, group);
      await deleteGroupRole(interaction.guild, group);
      await deleteGroup(group.id);
      return interaction.editReply(`🗑️ Groupe **${group.name}** supprimé de **${jdr.name}** (son rôle et ses salons aussi)${group.threadLinked ? `\nℹ️ Son fil <#${group.threadId}> est conservé, avec ses messages` : ""}`);
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la suppression du groupe");
    }
  }
};

// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
