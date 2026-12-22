const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { syncAccessRoles } = require("../../utils/accessRoles");
const { delSpecRole } = require("../../database/specRepository");
const { removeSpecRole } = require("../../utils/specRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_spec_del")
    .setDescription("Retire un rôle spectateur des JDR (admin)")
    .addRoleOption(o =>
      o.setName("role").setDescription("Rôle spectateur à retirer").setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const role = interaction.options.getRole("role");

      await delSpecRole(guild.id, role.id);
      const r = await removeSpecRole(guild, role.id);
      await syncAccessRoles(guild, [role.id]); // si ce rôle est aussi staff / modo / gestionnaire

      let text = `🗑️ **${role.name}** retiré des rôles spectateurs`;
      if (r.jdrs) text += `\n🔄 Accès retiré sur ${r.jdrs} JDR existant(s)`;
      if (r.failed) text += `\n⚠️ ${r.failed} salon(s) non modifié(s) : vérifie les permissions du bot`;

      return interaction.editReply(text);
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors du retrait du rôle spectateur");
    }
  }
};
