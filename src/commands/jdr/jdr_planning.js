const { SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getPlanning, setPlanning, deletePlanning } = require("../../database/planningRepository");
const { parisNow, toMinutes, publishPlanning } = require("../../utils/weekPlanning");

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const WEEKS = ["Semaine en cours (S)", "Semaine suivante (S+1)"];

const summary = (c) =>
  `📅 Planning envoyé chaque ${DAYS[c.dayOfWeek - 1].toLowerCase()} à ${c.sendTime.replace(":", "h")} ` +
  `dans <#${c.channelId}> — ${WEEKS[c.weekOffset]} (heure de Paris)`;

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_planning")
    .setDescription("Envoi automatique du planning de la semaine (admin)")
    .addIntegerOption(o =>
      o.setName("jour").setDescription("Jour d'envoi")
        .addChoices(...DAYS.map((name, i) => ({ name, value: i + 1 }))))
    .addStringOption(o =>
      o.setName("heure").setDescription("Heure de Paris, ex : 18:00").setMaxLength(5))
    .addChannelOption(o =>
      o.setName("salon").setDescription("Salon qui reçoit le planning")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addIntegerOption(o =>
      o.setName("semaine").setDescription("Semaine publiée")
        .addChoices(...WEEKS.map((name, value) => ({ name, value }))))
    .addBooleanOption(o =>
      o.setName("publier").setDescription("Publier tout de suite avec le réglage enregistré"))
    .addBooleanOption(o =>
      o.setName("desactiver").setDescription("Arrêter l'envoi automatique")),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Commande réservée aux administrateurs", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const { options } = interaction;
      const current = await getPlanning(guild.id);

      if (options.getBoolean("desactiver")) {
        await deletePlanning(guild.id);
        return interaction.editReply("✅ Envoi automatique du planning désactivé");
      }

      // le bot doit pouvoir écrire des embeds dans le salon
      const canPost = (channel) => !!channel && channel.permissionsFor(guild.members.me)?.has([
        PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks
      ]);

      if (options.getBoolean("publier")) {
        if (!current) return interaction.editReply("❌ Enregistre d’abord le jour, l’heure et le salon");
        const channel = await guild.channels.fetch(current.channelId).catch(() => null);
        if (!canPost(channel)) return interaction.editReply("❌ Salon introuvable, ou le bot n’a pas le droit d’y écrire");
        await publishPlanning(channel, guild.id, Number(current.weekOffset));
        return interaction.editReply(`✅ Planning publié dans <#${channel.id}>`);
      }

      const day = options.getInteger("jour");
      const time = options.getString("heure");
      const chosen = options.getChannel("salon");
      const offset = options.getInteger("semaine");

      if (day === null && time === null && chosen === null && offset === null) {
        return interaction.editReply(current ? summary(current) : "📅 Aucun envoi automatique du planning");
      }

      // les champs non fournis gardent leur valeur enregistrée
      const next = {
        dayOfWeek: day ?? current?.dayOfWeek,
        sendTime: current?.sendTime,
        channelId: chosen?.id ?? current?.channelId,
        weekOffset: offset ?? current?.weekOffset ?? 0
      };

      if (time !== null) {
        const m = /^\s*([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\s*$/.exec(time);
        if (!m) return interaction.editReply("❌ Heure invalide (exemple : 18:00)");
        next.sendTime = `${m[1].padStart(2, "0")}:${m[2]}`;
      }

      if (!next.dayOfWeek || !next.sendTime || !next.channelId) {
        return interaction.editReply("❌ Il faut choisir le jour, l’heure et le salon");
      }

      if (chosen && !canPost(chosen)) {
        return interaction.editReply("❌ Le bot n’a pas le droit d’écrire dans ce salon (voir, envoyer, intégrer des liens)");
      }

      // heure déjà passée aujourd'hui : on attend la semaine prochaine
      const now = parisNow();
      const passed = Number(next.dayOfWeek) === now.day && toMinutes(next.sendTime) <= now.minutes;

      await setPlanning(guild.id, { ...next, lastSent: passed ? now.date : null });
      return interaction.editReply(`✅ ${summary(next)}`);

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la configuration du planning");
    }
  }
};
