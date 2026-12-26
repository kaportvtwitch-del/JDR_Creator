const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { setRole } = require("../../utils/recrutement");

module.exports = {
  data: new SlashCommandBuilder().setName("jdr_notification_recrutement").setDescription("Rôle mentionné à l'ouverture d'un recrutement (admin)")
    .addRoleOption(o => o.setName("role").setDescription("Rôle (vide : aucun)")),
  async execute(interaction) {
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    const role = interaction.options.getRole("role");
    await setRole(interaction.guild.id, role ? role.id : null);
    return interaction.reply({ content: role ? `✅ Rôle notifié aux recrutements : <@&${role.id}>` : "✅ Plus de rôle notifié aux recrutements", ephemeral: true, allowedMentions: { parse: [] } });
  }
};
