const { SlashCommandBuilder } = require("discord.js");
const db = require("../../database/mysql");
const { getJdr } = require("../../database/jdrRepository");
const { canRunJdr } = require("../../utils/jdrRights");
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

    // 🔒 MJ principal / secondaire, ou gestionnaire
    if (!(await canRunJdr(interaction, jdr))) {
      return interaction.reply({
        content: "⛔ Tu n’es pas MJ de ce JDR",
        ephemeral: true
      });
    }

    // l'opération peut dépasser les 3 s accordées par Discord
    await interaction.deferReply({ ephemeral: true });

    const target = await interaction.guild.members.fetch(user.id).catch(() => null);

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
    // déjà parti du serveur : il n'a plus de rôle à retirer
    const roleOk = !target || await target.roles.remove(jdr.playersRoleId).then(() => true, () => false);

    return interaction.editReply(`🗑️ ${user.tag} retiré du JDR **${jdr.name}**` +
      (roleOk ? "" : "\n⚠️ Rôle joueur non retiré : vérifie que le rôle du bot est au-dessus"));
  }
};
// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
