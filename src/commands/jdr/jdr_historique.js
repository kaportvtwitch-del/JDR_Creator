const { sessionName } = require("../../utils/sessionNumber");
const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { getSessionsBetween } = require("../../database/jdrExtraRepository");
const { isAllowed } = require("../../utils/permissions");
const {
  MONTHS, parisParts, parisToTs, fmtDateShort, fmtTime, fmtDuration
} = require("../../utils/sessionUtils");
const { packWeek, replyPacked } = require("../../utils/calendar");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_historique")
    .setDescription("Historique des sessions d'un JDR sur une année")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addIntegerOption(o =>
      o.setName("annee").setDescription("Année (par défaut : l'année en cours)").setMinValue(2020).setMaxValue(2100)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const jdr = await getJdr(guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      const year = interaction.options.getInteger("annee") ?? parisParts(Date.now()).y;
      const sessions = await getSessionsBetween(
        guild.id,
        jdr.id,
        parisToTs(year, 1, 1, 0, 0),
        parisToTs(year + 1, 1, 1, 0, 0)
      );

      if (!sessions.length) {
        return interaction.editReply(`❌ Aucune session en ${year} pour **${jdr.name}**`);
      }

      const now = Date.now();
      const totalMin = sessions.reduce((a, s) => a + s.durationMin, 0);
      const upcoming = sessions.filter(s => s.startTs + s.durationMin * 60000 > now).length;

      const chunks = [
        `**${sessions.length} session(s)** · ${fmtDuration(totalMin)} au total` +
        (upcoming ? ` · dont ${upcoming} à venir` : "")
      ];

      let lastMonth = 0;
      for (const s of sessions) {
        const p = parisParts(s.startTs);
        const header = p.m !== lastMonth ? `**${MONTHS[p.m - 1]} ${p.y}**\n` : "";
        lastMonth = p.m;

        const isUpcoming = s.startTs + s.durationMin * 60000 > now;
        chunks.push(
          `${header}${fmtDateShort(s.startTs)} · ${fmtTime(s.startTs)} · ${fmtDuration(s.durationMin)} — ` +
          `${sessionName(s)} \`#${s.id}\`${isUpcoming ? " ⏳" : ""}`
        );
      }

      const messages = packWeek(chunks, "\n");

      return replyPacked(interaction, messages, {
        title: `📜 Historique ${year} — ${jdr.name}`,
        footer: `${sessions.length} session(s) • heure de Paris`
      });

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la lecture de l’historique");
    }
  }
};
