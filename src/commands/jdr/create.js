const {
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits
} = require("discord.js");
const { syncJdrPost, syncNote: forumNote } = require("../../utils/forum");
const { refreshMjRole } = require("../../utils/mjRole");

const { isAllowed } = require("../../utils/permissions");
const { setJdr } = require("../../database/jdrRepository");
const { getSpecOverwrites } = require("../../utils/specRoles");
const { getAccessOverwrites } = require("../../utils/accessRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_create")
    .setDescription("Créer un JDR complet (roles + salons + permissions)")
    .addStringOption(o =>
      o.setName("nom")
        .setDescription("Nom du JDR")
        .setMaxLength(50)
        .setRequired(true)
    )
    .addUserOption(o =>
      o.setName("proprietaire")
        .setDescription("MJ principal")
        .setRequired(true)
    ),

  async execute(interaction) {

      if (!(await isAllowed(interaction))) {
      return interaction.reply({
        content: "⛔ Tu n’as pas la permission",
        ephemeral: true
      });
    }

    const nom = interaction.options.getString("nom").toLowerCase().trim();
    const ownerUser = interaction.options.getUser("proprietaire");
    const guild = interaction.guild;
    if (!nom) return interaction.reply({ content: "❌ Donne un nom au JDR", ephemeral: true });

    // la création prend plus de 3 s : on prévient Discord tout de suite
    await interaction.deferReply({ ephemeral: true });

    const owner = await guild.members.fetch(ownerUser.id).catch(() => null);
    if (!owner) return interaction.editReply("❌ Le MJ choisi n’est pas sur le serveur");

    // rôles et salons déjà créés, à retirer si la création échoue en route
    const created = [];
    const keep = (x) => { created.push(x); return x; };

    try {

      // ======================
      // ROLES
      // ======================
      const playersRole = keep(await guild.roles.create({
        name: `joueurs_${nom}`,
        mentionable: true,
        permissions: []
      }));

      const mjRole = keep(await guild.roles.create({
        name: `mj_${nom}`,
        mentionable: true,
        permissions: []
      }));

      await owner.roles.add(mjRole);

      // rôles spectateurs : lecture + connexion aux vocaux (hérités par les salons)
      // gestionnaires, staff et modos : accès aux salons (prioritaire sur « spectateur »)
      const accessOverwrites = await getAccessOverwrites(guild);
      const withAccess = new Set(accessOverwrites.map(o => o.id));
      const specOverwrites = (await getSpecOverwrites(guild)).filter(o => !withAccess.has(o.id));

      // ======================
      // CATEGORY
      // ======================
      const category = keep(await guild.channels.create({
        name: nom,
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
          },
          {
            id: mjRole.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.ManageRoles, // « Gérer les permissions » : seulement dans la catégorie de ce JDR
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.ManageThreads,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.CreatePrivateThreads,
              PermissionFlagsBits.SendMessagesInThreads,
              PermissionFlagsBits.MuteMembers,
              PermissionFlagsBits.DeafenMembers,
              PermissionFlagsBits.MoveMembers,
              PermissionFlagsBits.UseVAD,
              PermissionFlagsBits.Speak
            ]
          },
          {
            id: playersRole.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.SendMessagesInThreads,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.UseVAD,
              PermissionFlagsBits.Speak
            ]
          },
          ...specOverwrites,
          ...accessOverwrites
        ]
      }));

      // ======================
      // CHANNELS
      // ======================
      keep(await guild.channels.create({
        name: "📢-annonces",
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: category.permissionOverwrites.cache
      }));

      keep(await guild.channels.create({
        name: "💬-general",
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: category.permissionOverwrites.cache
      }));

      keep(await guild.channels.create({
        name: "🔊-vocal",
        type: ChannelType.GuildVoice,
        parent: category.id,
        permissionOverwrites: category.permissionOverwrites.cache
      }));

      // ======================
      // SAVE DB
      // ======================
      await setJdr({
        id: category.id,
        guildId: guild.id,
        name: nom,
        categoryId: category.id,
        playersRoleId: playersRole.id,
        mjRoleId: mjRole.id,
        ownerId: owner.id
      });
      created.length = 0; // enregistré : plus rien à annuler

      // réglage des permissions MJ choisi pour ce serveur
      await require("../../utils/mjPerms").applyTo(guild, category, mjRole.id).catch(e => console.log("[MJ_PERMS]", e.message));

      // rôle MJ automatique : après l'enregistrement, sinon la personne n'est pas encore reconnue MJ
      const mjWarning = await refreshMjRole(guild, owner.id);

      // sujet du JDR dans le forum des JDR (s'il est défini)
      const post = await syncJdrPost(guild, { id: category.id, name: nom, ownerId: owner.id });

      return interaction.editReply(`✅ JDR **${nom}** créé avec succès${forumNote(post)}${mjWarning}`);

    } catch (err) {
      console.log(err);

      const undone = created.length > 0;
      for (const x of created.reverse()) await x.delete().catch(() => {});
      return interaction.editReply(undone
        ? "❌ Erreur lors de la création du JDR (rôles et salons déjà créés retirés)"
        : "❌ Erreur lors de la création du JDR");
    }
  }
};