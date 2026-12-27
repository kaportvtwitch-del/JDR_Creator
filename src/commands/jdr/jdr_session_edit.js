const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const {
  getSession,
  updateSession,
  resetReminders,
  skipPastReminders
} = require("../../database/sessionRepository");
const {
  parseDateInput,
  parseDuration,
  fmtDateTime,
  fmtDuration,
  canRunJdr,
  findConflicts,
  formatConflicts,
  sendAnnouncement
} = require("../../utils/sessionUtils");
const { updateCalendar } = require("../../utils/calendar");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { isValid, INVALID, nextNumber, sessionName } = require("../../utils/sessionNumber");
const { syncJdrPost } = require("../../utils/forum");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_session_edit")
    .setDescription("Modifier une session (laisse vide ce que tu ne changes pas)")
    .addIntegerOption(o =>
      o.setName("id").setDescription("Référence # de la session (voir /jdr_session_list)").setRequired(true).setMinValue(1)
    )
    .addStringOption(o =>
      o.setName("titre").setDescription("Nouveau titre").setMaxLength(100)
    )
    .addStringOption(o =>
      o.setName("date").setDescription("Nouveau début : JJ/MM/AAAA HH:mm (heure de Paris)")
    )
    .addStringOption(o =>
      o.setName("duree").setDescription("Nouvelle durée : 3h, 2h30, 90min").setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("description").setDescription("Nouvelle description").setMaxLength(1500)
    )
    .addStringOption(o =>
      o.setName("groupe").setDescription("Nouveau groupe (ou « Tous les joueurs »)").setAutocomplete(true)
    )
    .addIntegerOption(o =>
      o.setName("numero").setDescription("N° de session corrigé").setMinValue(0).setMaxValue(9999)
    )
    .addBooleanOption(o =>
      o.setName("forcer").setDescription("Valider malgré un conflit de créneau")
    ),

  autocomplete: makeAutocomplete({ withAll: true }),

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
      if (!jdr) return interaction.editReply("❌ Le JDR de cette session n’existe plus");

      if (!(await canRunJdr(interaction, jdr))) {
        return interaction.editReply("⛔ Tu n’es pas MJ du JDR de cette session");
      }

      const optTitre = interaction.options.getString("titre");
      const optDate = interaction.options.getString("date");
      const optDuree = interaction.options.getString("duree");
      const optDesc = interaction.options.getString("description");
      const optGroupe = interaction.options.getString("groupe");

      const optNum = interaction.options.getInteger("numero");
      if (optNum !== null && !isValid(optNum)) return interaction.editReply(INVALID);

      if (!optTitre && !optDate && !optDuree && !optDesc && !optGroupe && optNum === null) {
        return interaction.editReply("ℹ️ Rien à modifier : renseigne au moins une option (titre, date, duree, description, groupe, numero)");
      }

      let groupId = session.groupId ?? null;
      let groupName = null;

      if (optGroupe) {
        if (optGroupe === "all") {
          groupId = null;
        } else {
          const { group } = await resolveGroup(jdr.id, optGroupe);
          if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");
          groupId = group.id;
          groupName = group.name;
        }
      }

      let { startTs, durationMin } = session;

      if (optDate) {
        const ts = parseDateInput(optDate);
        if (ts === null) {
          return interaction.editReply("❌ Date invalide. Format attendu : `JJ/MM/AAAA HH:mm` (ex : `20/12/2026 20:30`)");
        }
        if (ts < Date.now()) return interaction.editReply("❌ Cette date est déjà passée");
        startTs = ts;
      }

      if (optDuree) {
        const d = parseDuration(optDuree);
        if (d === null) {
          return interaction.editReply("❌ Durée invalide. Exemples : `3h`, `2h30`, `90min` (entre 15 min et 24 h)");
        }
        durationMin = d;
      }

      const forcer = interaction.options.getBoolean("forcer") === true;
      let conflicts = [];

      if (startTs !== session.startTs || durationMin !== session.durationMin || groupId !== (session.groupId ?? null)) {
        conflicts = await findConflicts(guild.id, jdr, startTs, startTs + durationMin * 60000, session.id, groupId, session.createdBy);

        if (conflicts.length && !forcer) {
          return interaction.editReply(
            `⚠️ **Conflit de créneau** — session NON modifiée :\n${formatConflicts(conflicts)}\n\n` +
            "Relance la commande avec `forcer: True` pour valider quand même."
          );
        }
      }

      // autre groupe sans numéro précisé : la session prend la suite de ce groupe
      const moved = groupId !== (session.groupId ?? null);
      const num = optNum ?? (moved ? await nextNumber(jdr.id, groupId) : session.num ?? null);

      const updated = {
        num,
        title: optTitre ? optTitre.trim() : session.title,
        description: optDesc ? optDesc.replace(/\\n/g, "\n").trim() : session.description,
        startTs,
        durationMin,
        groupId
      };

      await updateSession(guild.id, session.id, updated);

      // nouvelle date => les rappels repartent de zéro
      if (startTs !== session.startTs) {
        await resetReminders(session.id);
        await skipPastReminders(session.id, startTs);
      }

      const announced = await sendAnnouncement(guild, jdr, { ...session, ...updated, groupName }, "updated");
      await updateCalendar(interaction.client, guild.id);
      await syncJdrPost(guild, jdr); // sessions jouées affichées sur la fiche

      let reply =
        `✅ **${sessionName(updated)}** modifiée (#${session.id})\n` +
        `📅 ${fmtDateTime(startTs)} · ⏱ ${fmtDuration(durationMin)}`;

      if (optGroupe) reply += groupId === null ? "\n👥 Groupe : tous les joueurs" : `\n👥 Groupe : **${groupName}**`;

      if (!announced) reply += "\n⚠️ Annonce non envoyée (salon « annonces » introuvable ou accès refusé)";
      if (conflicts.length) reply += `\n⚠️ Modifiée malgré des conflits :\n${formatConflicts(conflicts)}`;

      return interaction.editReply(reply);

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la modification de la session");
    }
  }
};
