const { SlashCommandBuilder } = require("discord.js");
const db = require("../../database/mysql");
const { getJdr } = require("../../database/jdrRepository");
const { removeUserFromJdrGroupsWithRoles } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_joueur_del")
    .setDescription("Retirer un joueur d’un JDR")

    .addStringOption(o =>
      o.setName("jdr")
        .setDescription("JDR")
        .setRequired(true)
        .setAutocomplete(true)
    )

    .addUserOption(o =>
      o.setName("joueur")
        .setDescription("Joueur à retirer")
        .setRequired(true)
    ),

  async execute(interaction) {
    const jdrId = interaction.options.getString("jdr");
    const user = interaction.options.getUser("joueur");

    const jdr = await getJdr(interaction.guild.id, jdrId);

    if (!jdr) {
      return interaction.reply({ content: "❌ JDR introuvable", ephemeral: true });
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    // 🔒 SEULEMENT MJ OU OWNER
    const isOwner = jdr.ownerId === interaction.user.id;
    const isMJ = member.roles.cache.has(jdr.mjRoleId);

    if (!isOwner && !isMJ) {
      return interaction.reply({
        content: "⛔ Tu n’es pas MJ de ce JDR",
        ephemeral: true
      });
    }

    const target = await interaction.guild.members.fetch(user.id);

    // ======================
    // DB DELETE
    // ======================
    await db.execute(
      `DELETE FROM jdr_players WHERE jdrId = ? AND userId = ?`,
      [jdrId, user.id]
    );

    // il sort aussi de ses groupes
    await removeUserFromJdrGroupsWithRoles(interaction.guild, jdrId, user.id);

    // ======================
    // REMOVE ROLE JOUEUR
    // ======================
    await target.roles.remove(jdr.playersRoleId).catch(() => null);

    return interaction.reply({
      content: `🗑️ ${user.tag} retiré du JDR **${jdr.name}**`,
      ephemeral: true
    });
  }
};