const { sessionName } = require("../../utils/sessionNumber");
const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { getSession, deleteSession } = require("../../database/sessionRepository");
const { canRunJdr, sendAnnouncement } = require("../../utils/sessionUtils");
const { updateCalendar } = require("../../utils/calendar");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_session_del")
    .setDescription("Supprimer une session")
    .addIntegerOption(o =>
      o.setName("id").setDescription("Référence # de la session (voir /jdr_session_list)").setRequired(true).setMinValue(1)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const session = await getSession(guild.id, interaction.options.getInteger("id"));

      if (!session) return interaction.editReply("❌ Session introuvable");

      const jdr = await getJdr(guild.id, session.jdrId);

      // JDR supprimé entre-temps : seuls les gestionnaires/admins peuvent nettoyer
      if (jdr) {
        if (!(await canRunJdr(interaction, jdr))) {
          return interaction.editReply("⛔ Tu n’es pas MJ du JDR de cette session");
        }
      } else {
        const { isAllowed } = require("../../utils/permissions");
        if (!(await isAllowed(interaction))) {
          return interaction.editReply("⛔ Tu n’as pas la permission");
        }
      }

      await deleteSession(guild.id, session.id);

      let announced = true;
      if (jdr) announced = await sendAnnouncement(guild, jdr, session, "cancelled");

      await updateCalendar(interaction.client, guild.id);
      if (jdr) await require("../../utils/forum").syncJdrPost(guild, jdr); // sessions jouées affichées sur la fiche

      let reply = `🗑️ **${sessionName(session)}** (#${session.id}) supprimée`;
      if (!announced) reply += "\n⚠️ Annonce d’annulation non envoyée (salon « annonces » introuvable ou accès refusé)";

      return interaction.editReply(reply);

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la suppression de la session");
    }
  }
};
