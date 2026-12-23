const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { syncAccessRoles, syncNote } = require("../../utils/accessRoles");
const { getGuild, updateGuild } = require("../../database/guildRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_gestion_add")
    .setDescription("Autorise un rôle à créer des JDR")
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
    if (role.id === interaction.guild.id) {
      return interaction.reply({ content: "❌ @everyone ne peut pas être gestionnaire", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const guildData = await getGuild(interaction.guild.id);

    if (!guildData.allowedRoles.includes(role.id)) {
      guildData.allowedRoles.push(role.id);
      await updateGuild(interaction.guild.id, guildData);
    }

    const r = await syncAccessRoles(interaction.guild, [role.id]);

    return interaction.editReply(`✅ ${role.name} autorisé${syncNote(r)}`);
  }
};