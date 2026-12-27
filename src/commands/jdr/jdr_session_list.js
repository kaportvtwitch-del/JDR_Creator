const { sessionName } = require("../../utils/sessionNumber");
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { getAllJdr } = require("../../database/jdrRepository");
const { getUpcomingSessions } = require("../../database/sessionRepository");
const { isAllowed } = require("../../utils/permissions");
const { fmtDateShort, fmtTime, fmtDuration } = require("../../utils/sessionUtils");
const { attachGroups } = require("../../utils/groups");
const { getCoMjJdrIds } = require("../../database/accessRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_session_list")
    .setDescription("Liste des sessions à venir (celles de tes JDR, ou toutes pour un gestionnaire)")
    .addStringOption(o =>
      o.setName("jdr").setDescription("Filtrer sur un JDR").setAutocomplete(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const filter = interaction.options.getString("jdr");
      const gestionnaire = await isAllowed(interaction);

      const jdrs = await getAllJdr(guild.id);
      const co = await getCoMjJdrIds(guild.id, interaction.user.id);
      const visible = new Map(
        jdrs
          .filter(j =>
            gestionnaire ||
            co.has(j.id) ||
            j.ownerId === interaction.user.id ||
            interaction.member.roles.cache.has(j.mjRoleId)
          )
          .filter(j => !filter || j.id === filter)
          .map(j => [j.id, j])
      );

      const sessions = (await getUpcomingSessions(guild.id, Date.now()))
        .filter(s => visible.has(s.jdrId));

      if (!sessions.length) {
        return interaction.editReply("❌ Aucune session à venir");
      }

      await attachGroups(sessions);

      const lines = sessions.map(s =>
        `\`#${s.id}\` **${fmtDateShort(s.startTs)}** ${fmtTime(s.startTs)} · ${fmtDuration(s.durationMin)}\n` +
        `↳ ${sessionName(s)} — *${visible.get(s.jdrId).name}*${s.groupName ? ` · 👥 ${s.groupName}` : ""}`
      );

      let text = "";
      let shown = 0;
      for (const l of lines) {
        if (text.length + l.length > 3800) break;
        text += l + "\n";
        shown++;
      }
      if (shown < lines.length) text += `… et ${lines.length - shown} autre(s)`;

      const embed = new EmbedBuilder()
        .setTitle("📜 Sessions à venir")
        .setColor(0x00aeff)
        .setDescription(text.trimEnd())
        .setFooter({ text: "Utilise le numéro #id avec /jdr_session_edit ou /jdr_session_del" });

      return interaction.editReply({ embeds: [embed] });

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la lecture des sessions");
    }
  }
};
