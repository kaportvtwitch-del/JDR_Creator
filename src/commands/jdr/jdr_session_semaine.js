const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { getAllJdr } = require("../../database/jdrRepository");
const { findOverlapping } = require("../../database/sessionRepository");
const { parisParts, isoWeekOf, weekRange, canViewWeek } = require("../../utils/sessionUtils");
const { buildWeekChunks, packWeek } = require("../../utils/calendar");
const { attachGroups } = require("../../utils/groups");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_session_semaine")
    .setDescription("Sessions d'une semaine avec descriptifs (gestionnaires et CM)")
    .addIntegerOption(o =>
      o.setName("semaine").setDescription("Numéro de semaine (1-53)").setMinValue(1).setMaxValue(53)
    )
    .addIntegerOption(o =>
      o.setName("annee").setDescription("Année (par défaut : l'année en cours)").setMinValue(2024).setMaxValue(2100)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;

      const now = parisParts(Date.now());
      const current = isoWeekOf(now.y, now.m, now.d);

      const week = interaction.options.getInteger("semaine") ?? current.week;
      const year = interaction.options.getInteger("annee") ?? current.year;

      const range = weekRange(year, week);
      if (!range) {
        return interaction.editReply(`❌ La semaine ${week} n’existe pas en ${year}`);
      }

      if (!(await canViewWeek(interaction))) {
        return interaction.editReply("⛔ Commande réservée aux gestionnaires et aux CM");
      }

      const jdrs = await getAllJdr(guild.id);
      const visible = new Map(jdrs.map(j => [j.id, j]));

      const sessions = (await findOverlapping(guild.id, range.startTs, range.endTs, null))
        .filter(s => s.startTs >= range.startTs && s.startTs < range.endTs)
        .filter(s => visible.has(s.jdrId));

      if (!sessions.length) {
        return interaction.editReply(`❌ Aucune session prévue la semaine ${week} (${range.label})`);
      }

      await attachGroups(sessions);
      const messages = packWeek(buildWeekChunks(sessions, visible));
      const lastMsg = messages.length - 1;

      const makeEmbeds = (descs, msgIndex) =>
        descs.map((d, i) => {
          const e = new EmbedBuilder().setColor(0x00aeff).setDescription(d);
          if (msgIndex === 0 && i === 0) e.setTitle(`📅 Semaine ${week} — ${range.label}`);
          if (msgIndex === lastMsg && i === descs.length - 1) {
            e.setFooter({ text: `${sessions.length} session(s) • heure de Paris` });
          }
          return e;
        });

      await interaction.editReply({ embeds: makeEmbeds(messages[0], 0) });

      for (let i = 1; i < messages.length; i++) {
        await interaction.followUp({ embeds: makeEmbeds(messages[i], i), ephemeral: true });
      }

      return;

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la lecture des sessions de la semaine");
    }
  }
};
