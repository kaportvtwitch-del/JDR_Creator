const { SlashCommandBuilder } = require("discord.js");
const { syncMjThreads } = require("../../utils/groupRoles");
const { refreshMjRole } = require("../../utils/mjRole");
const { getJdr } = require("../../database/jdrRepository");
const { delCoMj, isCoMj } = require("../../database/accessRepository");
const { canOwnJdr } = require("../../utils/jdrRights");
const { setCoMjAccess } = require("../../utils/coMj");
const { syncJdrPost } = require("../../utils/forum");
const { updateJdrList } = require("../../utils/jdrList");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_mj2_del")
    .setDescription("Retirer un MJ secondaire (MJ principal ou gestionnaire)")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addUserOption(o => o.setName("mj").setDescription("MJ secondaire à retirer").setRequired(true)),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");
      if (!(await canOwnJdr(interaction, jdr))) return interaction.editReply("⛔ Réservé au MJ principal et aux gestionnaires");

      const user = interaction.options.getUser("mj");
      if (!(await isCoMj(jdr.id, user.id))) return interaction.editReply("ℹ️ Cette personne n’est pas MJ secondaire de ce JDR");

      await delCoMj(jdr.id, user.id);
      const failed = await setCoMjAccess(interaction.guild, jdr, user.id, false);
      await syncMjThreads(interaction.guild, jdr, user.id);
      await refreshMjRole(interaction.guild, user.id); // retiré s'il n'est plus MJ nulle part
      await syncJdrPost(interaction.guild, jdr);
      await updateJdrList(interaction.client, interaction.guild.id);

      return interaction.editReply({
        content: `✅ <@${user.id}> n’est plus MJ secondaire de **${jdr.name}**` +
          (failed ? `\n⚠️ Accès non retiré sur ${failed} salon(s) : vérifie les permissions du bot` : ""),
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors du retrait du MJ secondaire");
    }
  }
};
