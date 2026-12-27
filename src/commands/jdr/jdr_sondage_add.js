const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { parseDateInput, parseDuration, canRunJdr, resolveAnnounceChannel } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup, mentionFor } = require("../../utils/groups");
const { isValid, INVALID, nextNumber } = require("../../utils/sessionNumber");
const sondage = require("../../utils/sondage");

module.exports = {
  data: new SlashCommandBuilder().setName("jdr_sondage_add").setDescription("Sonder les joueurs sur la date d'une session")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("titre").setDescription("Titre de la session").setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName("description").setDescription("Description").setRequired(true).setMaxLength(1500))
    .addStringOption(o => o.setName("duree").setDescription("Durée : 3h, 2h30, 90min").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("dates").setDescription("2 à 10 dates JJ/MM/AAAA HH:mm séparées par ;").setRequired(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe (si le JDR en a)").setAutocomplete(true))
    .addIntegerOption(o => o.setName("numero").setDescription("N° de session (vide : numéro suivant)").setMinValue(0).setMaxValue(9999))
    .addBooleanOption(o => o.setName("presence").setDescription("Boutons de présence sur la session validée")),
  autocomplete: makeAutocomplete({ withAll: true }),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const opt = n => interaction.options.getString(n);
    const guild = interaction.guild;
    const jdr = await getJdr(guild.id, opt("jdr"));
    if (!jdr) return interaction.editReply("❌ JDR introuvable");
    if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

    const durationMin = parseDuration(opt("duree"));
    if (durationMin === null) return interaction.editReply("❌ Durée invalide (ex : `3h`, `2h30`)");
    const dates = opt("dates").split(";").map(d => d.trim()).filter(Boolean).map(parseDateInput);
    if (dates.length < 2 || dates.length > 10 || dates.some(ts => ts === null || ts < Date.now())) {
      return interaction.editReply("❌ Donne 2 à 10 dates futures au format `JJ/MM/AAAA HH:mm`, séparées par `;`");
    }
    const { groups, group } = await resolveGroup(jdr.id, opt("groupe"));
    if (groups.length && !group && opt("groupe") !== "all") return interaction.editReply("❌ Précise le groupe (ou « Tous les joueurs »)");

    const optNum = interaction.options.getInteger("numero");
    if (optNum !== null && !isValid(optNum)) return interaction.editReply(INVALID);
    const num = optNum ?? await nextNumber(jdr.id, group ? group.id : null);

    const channel = await resolveAnnounceChannel(guild, jdr);
    if (!channel) return interaction.editReply("❌ Salon « annonces » introuvable");
    const id = await sondage.create({ guildId: guild.id, jdrId: jdr.id, groupId: group ? group.id : null, num, title: opt("titre"),
      description: opt("description").replace(/\\n/g, "\n"), durationMin, presence: interaction.options.getBoolean("presence") !== false, dates });
    try {
      const poll = await sondage.get(guild.id, id);
      const message = await channel.send({ ...(await mentionFor(poll, jdr, guild)), ...(await sondage.view(poll)) });
      await sondage.setMessage(id, channel.id, message.id);
    } catch (err) {
      console.log("[SONDAGE]", err.message);
      await sondage.remove(id);
      return interaction.editReply("❌ Sondage non publié (vérifie les droits du bot dans le salon)");
    }
    return interaction.editReply(`✅ Sondage #${id} publié dans <#${channel.id}>`);
  }
};
