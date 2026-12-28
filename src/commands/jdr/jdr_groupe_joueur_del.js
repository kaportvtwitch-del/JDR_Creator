const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { removeMember } = require("../../database/groupRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { takeGroupRole } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_joueur_del")
    .setDescription("Retirer un joueur d’un groupe")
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

      if (!group.members.includes(user.id)) return interaction.editReply(`ℹ️ <@${user.id}> n’est pas dans **${group.name}**`);

      await removeMember(group.id, user.id);
      await takeGroupRole(interaction.guild, group, user.id, jdr);
      return interaction.editReply({ content: `🗑️ <@${user.id}> retiré du groupe **${group.name}** (${jdr.name})`, allowedMentions: { parse: [] } });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors du retrait du groupe");
    }
  }
};

// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
