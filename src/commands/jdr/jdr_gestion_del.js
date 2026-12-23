const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { revokeAccessRole, syncNote } = require("../../utils/accessRoles");
const { getGuild, updateGuild } = require("../../database/guildRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_gestion_del")
    .setDescription("Retire un rôle autorisé")
    .addRoleOption(o =>
      o.setName("role").setDescription("Rôle").setRequired(true)
    ),

  async execute(interaction) {
    if (!isAdmin(interaction)) {
      return interaction.reply({
        content: "⛔ Admin uniquement",
        ephemeral: true
      });
    }

    const role = interaction.options.getRole("role");

    await interaction.deferReply({ ephemeral: true });

    const guildData = await getGuild(interaction.guild.id);

    guildData.allowedRoles = guildData.allowedRoles.filter(
      id => id !== role.id
    );

    await updateGuild(interaction.guild.id, guildData);

    const r = await revokeAccessRole(interaction.guild, role.id);

    return interaction.editReply(`🗑️ ${role.name} retiré${r.kept ? "" : syncNote(r)}`);
  }
};