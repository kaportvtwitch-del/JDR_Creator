const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { listFreeThreads, linkThread, unlinkThread } = require("../../utils/groupRoles");

const base = makeAutocomplete();

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_fil")
    .setDescription("Relier un fil existant à un groupe (ou le détacher), sans toucher à ses messages")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("fil").setDescription("Fil existant du JDR à relier").setAutocomplete(true))
    .addBooleanOption(o => o.setName("detacher").setDescription("Détacher le fil actuel : il reste sur Discord")),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused?.name !== "fil") return base(interaction);

    // noms de fils parfois privés : seulement pour les MJ de ce JDR
    const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr") || "");
    if (!jdr || !(await canRunJdr(interaction, jdr))) return interaction.respond([]);
    const q = String(focused.value || "").toLowerCase();
    const list = (await listFreeThreads(interaction.guild, jdr)).map(t => ({ name: t.label, value: t.id }));
    return interaction.respond(list.filter(c => c.name.toLowerCase().includes(q)).slice(0, 25));
  },

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const { group } = await resolveGroup(jdr.id, interaction.options.getString("groupe"));
      if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");

      const threadId = interaction.options.getString("fil");
      const detach = interaction.options.getBoolean("detacher") === true;
      if (detach && threadId) return interaction.editReply("❌ Choisis un fil à relier, ou « détacher », pas les deux");
      if (!detach && !threadId) return interaction.editReply("❌ Choisis le fil à relier");

      if (detach) {
        if (!group.threadId) return interaction.editReply(`ℹ️ **${group.name}** n’a pas de fil`);
        await unlinkThread(group);
        return interaction.editReply(`✅ Fil détaché de **${group.name}** : il reste sur Discord avec ses messages et ses participants`);
      }

      const r = await linkThread(interaction.guild, jdr, group, threadId);
      if (r.error) return interaction.editReply(`❌ ${r.error}`);

      return interaction.editReply({
        content: `✅ <#${r.thread.id}> est maintenant le fil de **${group.name}** : le bot y ajoute et en retire les joueurs` +
          (r.failed ? `\n⚠️ ${r.failed} personne(s) non ajoutée(s) : le bot a-t-il « Gérer les fils » dans ce salon ?` : "") +
          (r.isPublic ? "\n⚠️ Ce fil est public : tous ceux qui voient le salon peuvent le lire" : ""),
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la liaison du fil");
    }
  }
};
