const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { listGroups, createGroup, MAX_GROUPS } = require("../../database/groupRepository");
const { ensureGroupRole, createGroupSpaces, wantedSpaces } = require("../../utils/groupRoles");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete } = require("../../utils/groups");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_add")
    .setDescription("Créer un groupe de joueurs dans un JDR (ex : deux campagnes en parallèle)")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("nom").setDescription("Nom du groupe").setRequired(true).setMaxLength(50))
    .addBooleanOption(o => o.setName("salon_texte").setDescription("Créer un salon texte (oui par défaut, sauf si un fil est choisi)"))
    .addBooleanOption(o => o.setName("salon_vocal").setDescription("Créer un salon vocal (oui par défaut)"))
    .addBooleanOption(o => o.setName("fil").setDescription("Créer un fil privé dans le salon général du JDR (non par défaut ; remplace le salon texte)")),

  autocomplete: makeAutocomplete(),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const name = interaction.options.getString("nom").trim();
      if (!name) return interaction.editReply("❌ Nom de groupe vide");

      const groups = await listGroups(jdr.id);
      if (groups.length >= MAX_GROUPS) return interaction.editReply(`❌ ${MAX_GROUPS} groupes maximum par JDR`);
      if (groups.some(g => g.name.toLowerCase() === name.toLowerCase())) {
        return interaction.editReply(`❌ Un groupe **${name}** existe déjà dans **${jdr.name}**`);
      }

      const id = await createGroup(interaction.guild.id, jdr.id, name);

      // rôle du groupe (@nomdujdr_nomdugroupe) : sans permission, mentionnable, donné aux joueurs du groupe
      const group = { id, name, roleId: null, textChannelId: null, voiceChannelId: null, threadId: null, members: [] };
      const role = await ensureGroupRole(interaction.guild, group, jdr);

      let salons = "";
      const wanted = wantedSpaces(interaction.options);
      if (wanted.text || wanted.voice || wanted.thread) {
        const r = await createGroupSpaces(interaction.guild, jdr, group, wanted);
        if (r.made.length) salons = `\n🔒 Espace(s) privé(s) du groupe : ${r.made.join(" · ")}`;
        if (r.errors.length) salons += `\n⚠️ ${r.errors.join("\n⚠️ ")}\nℹ️ Tu peux réessayer avec \`/jdr_groupe_salon_add\``;
      }

      return interaction.editReply({
        content:
          `✅ Groupe **${name}** créé dans **${jdr.name}**\n` +
          (role
            ? `🏷️ Rôle <@&${role.id}> créé (visuel, mentionnable) : il sera donné aux joueurs du groupe`
            : "⚠️ Rôle du groupe non créé : le bot a-t-il la permission « Gérer les rôles » ? Il sera recréé automatiquement dès que possible.") +
          salons + "\n" +
          "👥 Ajoute des joueurs avec `/jdr_groupe_joueur_add` (ils doivent déjà être joueurs du JDR)",
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la création du groupe");
    }
  }
};

// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
