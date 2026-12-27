const { sessionName } = require("../../utils/sessionNumber");
const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { canRunJdr, fmtDateTime } = require("../../utils/sessionUtils");
const { makeAutocomplete } = require("../../utils/groups");
const sondage = require("../../utils/sondage");
const sessionAdd = require("./jdr_session_add");

module.exports = {
  data: new SlashCommandBuilder().setName("jdr_sondage_valider").setDescription("Voir les votes d'un sondage et créer la session")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addIntegerOption(o => o.setName("sondage").setDescription("Numéro du sondage (vide : liste)"))
    .addIntegerOption(o => o.setName("choix").setDescription("Numéro de la date retenue (vide : voir les votes)").setMinValue(1).setMaxValue(10))
    .addStringOption(o => o.setName("autre_date").setDescription("Ou une autre date : JJ/MM/AAAA HH:mm"))
    .addBooleanOption(o => o.setName("annuler").setDescription("Annuler ce sondage"))
    .addBooleanOption(o => o.setName("forcer").setDescription("Valider malgré un conflit de créneau")),
  autocomplete: makeAutocomplete({ withAll: true }),

  async execute(interaction) {
    const o = interaction.options;
    const guild = interaction.guild;
    const say = content => interaction.reply({ content, ephemeral: true });
    const jdr = await getJdr(guild.id, o.getString("jdr"));
    if (!jdr) return say("❌ JDR introuvable");
    if (!(await canRunJdr(interaction, jdr))) return say("⛔ Tu n’es pas MJ de ce JDR");

    const id = o.getInteger("sondage");
    if (!id) {
      const list = await sondage.openPolls(guild.id, jdr.id);
      return say(list.map(p => `#${p.id} — ${sessionName(p)}`).join("\n") || "Aucun sondage en cours");
    }
    const poll = await sondage.get(guild.id, id);
    if (!poll || poll.closed || String(poll.jdrId) !== String(jdr.id)) return say("❌ Sondage introuvable ou terminé");

    if (o.getBoolean("annuler")) {
      await sondage.close(guild, poll);
      return say("✅ Sondage annulé");
    }
    const choix = o.getInteger("choix");
    const autre = o.getString("autre_date");
    if (!choix && !autre) return interaction.reply({ embeds: (await sondage.view(poll)).embeds, ephemeral: true });
    if (!autre && !poll.dates[choix - 1]) return say("❌ Ce choix n’existe pas");

    const values = {
      jdr: String(jdr.id), titre: poll.title, numero: poll.num ?? null, description: poll.description,
      date: autre || fmtParis(poll.dates[choix - 1]), duree: `${poll.durationMin}min`,
      groupe: poll.groupId ? String(poll.groupId) : "all",
      presence: !!poll.presence, forcer: o.getBoolean("forcer") === true
    };
    // on passe par la vraie commande de création : mêmes contrôles et même annonce
    let created = false;
    const get = n => values[n] ?? null;
    const proxy = Object.create(interaction, {
      options: { value: { getString: get, getInteger: get, getBoolean: get } },
      editReply: { value: payload => {
        const text = typeof payload === "string" ? payload : payload.content || "";
        if (text.startsWith("✅")) created = true;
        return interaction.editReply(payload);
      } },
      deferReply: { value: opts => interaction.deferReply(opts) }
    });
    await sessionAdd.execute(proxy);
    if (created) await sondage.close(guild, poll);
  }
};

// format attendu par jdr_session_add (heure de Paris)
function fmtParis(ts) {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    .format(new Date(ts)).replace(",", "").replace(/\u202f|\u00a0/g, " ");
}
