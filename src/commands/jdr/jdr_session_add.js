const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { createSession, getSession, skipPastReminders } = require("../../database/sessionRepository");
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
    .setName("jdr_session_add")
    .setDescription("Ajouter une session à un JDR")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("titre").setDescription("Titre de la session").setRequired(true).setMaxLength(100)
    )
    .addStringOption(o =>
      o.setName("date")
        .setDescription("Début : JJ/MM/AAAA HH:mm (heure de Paris), ex 20/12/2026 20:30")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("duree").setDescription("Durée estimée : 3h, 2h30, 90min").setRequired(true).setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("description").setDescription("Description de la session").setRequired(true).setMaxLength(1500)
    )
    .addStringOption(o =>
      o.setName("groupe").setDescription("Groupe concerné (obligatoire si le JDR a des groupes)").setAutocomplete(true)
    )
    .addIntegerOption(o =>
      o.setName("numero").setDescription("N° de session (vide : numéro suivant)").setMinValue(0).setMaxValue(9999)
    )
    .addBooleanOption(o =>
      o.setName("forcer").setDescription("Valider malgré un conflit de créneau")
    )
    .addBooleanOption(o =>
      o.setName("presence").setDescription("Boutons Présent / Absent / Peut-être (oui par défaut)")
    ),

  autocomplete: makeAutocomplete({ withAll: true }),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const jdr = await getJdr(guild.id, interaction.options.getString("jdr"));

      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) {
        return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");
      }

      const startTs = parseDateInput(interaction.options.getString("date"));
      if (startTs === null) {
        return interaction.editReply("❌ Date invalide. Format attendu : `JJ/MM/AAAA HH:mm` (ex : `20/12/2026 20:30`)");
      }
      if (startTs < Date.now()) {
        return interaction.editReply("❌ Cette date est déjà passée");
      }

      const durationMin = parseDuration(interaction.options.getString("duree"));
      if (durationMin === null) {
        return interaction.editReply("❌ Durée invalide. Exemples : `3h`, `2h30`, `90min` (entre 15 min et 24 h)");
      }

      // groupes : si le JDR en a, il faut choisir lequel (ou « tous les joueurs »)
      const optGroupe = interaction.options.getString("groupe");
      const { groups, group } = await resolveGroup(jdr.id, optGroupe);
      let groupId = null;

      if (groups.length) {
        if (!optGroupe) {
          return interaction.editReply(
            `❌ **${jdr.name}** a des groupes : précise le \`groupe\` (${groups.map(g => g.name).join(", ")}) ou « Tous les joueurs ».`
          );
        }
        if (optGroupe !== "all") {
          if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");
          groupId = group.id;
        }
      } else if (optGroupe && optGroupe !== "all") {
        return interaction.editReply("❌ Ce JDR n’a pas de groupe");
      }

      const optNum = interaction.options.getInteger("numero");
      if (optNum !== null && !isValid(optNum)) return interaction.editReply(INVALID);

      const forcer = interaction.options.getBoolean("forcer") === true;
      const conflicts = await findConflicts(guild.id, jdr, startTs, startTs + durationMin * 60000, null, groupId, interaction.user.id);

      if (conflicts.length && !forcer) {
        return interaction.editReply(
          `⚠️ **Conflit de créneau** — session NON créée :\n${formatConflicts(conflicts)}\n\n` +
          "Relance la commande avec `forcer: True` pour valider quand même."
        );
      }

      const title = interaction.options.getString("titre").trim();
      const description = interaction.options.getString("description").replace(/\\n/g, "\n").trim();

      const num = optNum ?? await nextNumber(jdr.id, groupId);

      const id = await createSession({
        guildId: guild.id,
        jdrId: jdr.id,
        title,
        description,
        startTs,
        durationMin,
        createdBy: interaction.user.id,
        groupId,
        num
      });

      await skipPastReminders(id, startTs);
      if (interaction.options.getBoolean("presence") === false) {
        await require("../../utils/presence").disable(id);
      }

      const session = await getSession(guild.id, id);
      const announced = await sendAnnouncement(guild, jdr, session, "created");
      await updateCalendar(interaction.client, guild.id);
      await syncJdrPost(guild, jdr); // sessions jouées affichées sur la fiche

      let reply =
        `✅ **${sessionName({ num, title })}** ajoutée (#${id}) pour **${jdr.name}**\n` +
        `📅 ${fmtDateTime(startTs)} · ⏱ ${fmtDuration(durationMin)}`;

      if (groupId !== null) reply += `\n👥 Groupe : **${group.name}**`;

      if (!announced) reply += "\n⚠️ Annonce non envoyée (salon « annonces » introuvable ou accès refusé)";
      if (conflicts.length) reply += `\n⚠️ Créée malgré des conflits :\n${formatConflicts(conflicts)}`;

      return interaction.editReply(reply);

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout de la session");
    }
  }
};
