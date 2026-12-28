const { sessionName, nextNumber } = require("../utils/sessionNumber");
const { listFreeThreads } = require("../utils/groupRoles");
const { ChannelType } = require("discord.js");
const { getStyles } = require("../utils/styles");
const { isAllowed } = require("../utils/permissions");
const { getJdr } = require("../database/jdrRepository");
const { getProfile } = require("../database/profileRepository");
const { listGroups, MAX_GROUPS } = require("../database/groupRepository");
const { getCoMjs } = require("../database/accessRepository");
const { canOwnJdr } = require("../utils/jdrRights");
const { getSession, getUpcomingSessions, getSettings } = require("../database/sessionRepository");
const {
  canManageJdr, canRunJdr, parseDateInput, parseDuration, fmtDateShort, fmtTime, fmtDuration
} = require("../utils/sessionUtils");
const {
  cid, button, row, embed, stringSelect, userSelect, channelSelect, modal,
  render, say, runCommand, toInputDate, ButtonStyle
} = require("./panelCore");
const { STATUS, RECRUIT, statusText, recruitText } = require("../utils/jdrStatus");
const { pickerScreen } = require("./jdrPicker");

// ==================================================
// GARDES : on recharge le JDR / la session et on revérifie les droits
// (les commandes les revérifient encore une fois)
// ==================================================
const guardJdr = (allowed, denied) => (fn) => async (interaction, args) => {
  const jdr = await getJdr(interaction.guild.id, args[0]);
  if (!jdr) return say(interaction, "❌ JDR introuvable");

  if (!(await allowed(interaction, jdr))) return say(interaction, denied);

  return fn(interaction, jdr, args.slice(1));
};

const withJdr = guardJdr(canRunJdr, "⛔ Tu n’es pas MJ de ce JDR"); // MJ secondaire compris
const withFullJdr = guardJdr(canManageJdr, "⛔ Réservé au MJ principal et aux gestionnaires"); // profil, rappels, annonces
const withOwnerJdr = guardJdr(canOwnJdr, "⛔ Réservé au MJ principal et aux gestionnaires"); // MJ secondaires

const withSession = (fn) => async (interaction, args) => {
  const session = await getSession(interaction.guild.id, Number(args[0]));
  if (!session) return say(interaction, "❌ Session introuvable");

  const jdr = await getJdr(interaction.guild.id, session.jdrId);
  if (!jdr) return say(interaction, "❌ Le JDR de cette session n’existe plus");

  if (!(await canRunJdr(interaction, jdr))) return say(interaction, "⛔ Tu n’es pas MJ de ce JDR");

  return fn(interaction, jdr, session);
};

const backToMenu = (jdr) => row(button(cid("j_menu", jdr.id), "⬅ Retour"));

const sessionOption = (s) => ({
  label: `${fmtDateShort(s.startTs)} ${fmtTime(s.startTs)} — ${sessionName(s)}`,
  value: String(s.id),
  description: `#${s.id} · ${fmtDuration(s.durationMin)}`
});

async function upcomingOf(interaction, jdrId) {
  return (await getUpcomingSessions(interaction.guild.id, Date.now()))
    .filter(s => s.jdrId === jdrId)
    .slice(0, 25);
}

// saisie libre -> entier, null si vide (NaN est refusé par la commande)
const toNumber = (t) => (t.trim() ? Number(t.trim()) : null);
const numberField = (n) => ({ id: "numero", label: "N° de session (vide : numéro suivant)", value: n ?? null, required: false, max: 4 });
const groupOf = (group) => (!group || group === "all" ? null : Number(group));

// Formulaire d'une nouvelle session (le groupe, s'il y en a un, voyage dans l'identifiant)
const sessionModal = async (jdrId, group) =>
  modal(cid("j_sadd_m", group ? `${jdrId}:${group}` : jdrId), "Nouvelle session", [
    { id: "titre", label: "Titre de la session", max: 100 },
    { id: "date", label: "Début (JJ/MM/AAAA HH:mm, Paris)", placeholder: "20/12/2026 20:30", max: 16 },
    { id: "duree", label: "Durée estimée", placeholder: "3h, 2h30 ou 90min", max: 10 },
    numberField(String(await nextNumber(jdrId, groupOf(group)))),
    { id: "description", label: "Description (teaser)", paragraph: true, max: 1500 }
  ]);

async function showGroups(interaction, jdr) {
  const groups = await listGroups(jdr.id);

  const lines = groups.length
    ? groups.map(g => `👥 **${g.name}** (${g.members.length}) : ${g.members.map(u => `<@${u}>`).join(" ") || "*aucun joueur*"}`).join("\n")
    : "*Aucun groupe : les sessions concernent tous les joueurs du JDR.*";

  return render(interaction, {
    embeds: [embed("👥 Groupes", `JDR **${jdr.name}**\n\n${lines}`.slice(0, 4000), 0x57f287)],
    components: [
      row(
        ...(groups.length < MAX_GROUPS ? [button(cid("j_gadd", jdr.id), "➕ Groupe", ButtonStyle.Success)] : []),
        ...(groups.length ? [button(cid("j_gdel", jdr.id), "➖ Groupe", ButtonStyle.Danger), button(cid("j_gmem", jdr.id), "🧑‍🤝‍🧑 Joueurs d’un groupe", ButtonStyle.Primary)] : [])
      ),
      backToMenu(jdr)
    ].filter(c => c.components.length)
  });
}

// choix d'un groupe parmi ceux du JDR
async function pickGroup(interaction, jdr, nextAction, title, placeholder) {
  const groups = await listGroups(jdr.id);

  if (!groups.length) {
    return render(interaction, {
      embeds: [embed(title, "❌ Ce JDR n’a pas encore de groupe.", 0x57f287)],
      components: [row(button(cid("j_grp", jdr.id), "⬅ Retour"))]
    });
  }

  return render(interaction, {
    embeds: [embed(title, `JDR **${jdr.name}** : choisis le groupe 👇`, 0x57f287)],
    components: [
      stringSelect(cid(nextAction, jdr.id), placeholder, groups.map(g => ({ label: g.name.slice(0, 100), value: String(g.id), description: `${g.members.length} joueur(s)` }))),
      row(button(cid("j_grp", jdr.id), "⬅ Retour"))
    ]
  });
}

async function showGroupMembers(interaction, jdr, gid) {
  const group = (await listGroups(jdr.id)).find(g => String(g.id) === String(gid));
  if (!group) return say(interaction, "❌ Groupe introuvable");

  return render(interaction, {
    embeds: [embed(`👥 ${group.name}`, `JDR **${jdr.name}**\n\n${group.members.map(u => `<@${u}>`).join(" ") || "*aucun joueur*"}`, 0x57f287)],
    components: [
      row(
        button(cid("j_gpadd", `${jdr.id}:${group.id}`), "➕ Joueur", ButtonStyle.Success),
        button(cid("j_gpdel", `${jdr.id}:${group.id}`), "➖ Joueur", ButtonStyle.Danger),
        button(cid("j_gsalon", `${jdr.id}:${group.id}`), "🔒 Salons", ButtonStyle.Secondary)
      ),
      row(button(cid("j_grp", jdr.id), "⬅ Groupes"))
    ]
  });
}

// cases à cocher avant de créer un groupe (les formulaires Discord n'en proposent pas ici)
function groupOptions(interaction, jdr, flags) {
  const on = [...flags.padEnd(3, "0")].map(x => x === "1"); // salon texte, vocal, fil
  const toggle = (k, label) => button(cid("j_gadd_t", `${jdr.id}:${on.map((x, i) => ((i === k ? !x : x) ? 1 : 0)).join("")}`), `${on[k] ? "☑" : "☐"} ${label}`, on[k] ? ButtonStyle.Success : ButtonStyle.Secondary);

  return render(interaction, {
    embeds: [embed("➕ Nouveau groupe", `JDR **${jdr.name}** : coche ce qu’il faut créer, puis continue 👇`, 0x57f287)],
    components: [
      row(
        toggle(0, "Salon texte"),
        toggle(1, "Salon vocal"),
        toggle(2, "Fil dans le général")
      ),
      row(
        button(cid("j_gadd_n", `${jdr.id}:${flags}`), "Continuer ➡", ButtonStyle.Primary),
        button(cid("j_grp", jdr.id), "⬅ Retour")
      )
    ]
  });
}

async function showCoMjs(interaction, jdr) {
  const ids = await getCoMjs(jdr.id);
  return render(interaction, {
    embeds: [embed("🎙️ MJ secondaires",
      `JDR **${jdr.name}**\nMJ principal : <@${jdr.ownerId}>\nSecondaire(s) : ${ids.map(u => `<@${u}>`).join(" ") || "*aucun*"}\n\n` +
      "Un MJ secondaire gère les joueurs, les groupes et les sessions.", 0x57f287)],
    components: [
      userSelect(cid("j_mj2_add", jdr.id), "➕ Ajouter un MJ secondaire"),
      ...(ids.length ? [userSelect(cid("j_mj2_del", jdr.id), "➖ Retirer un MJ secondaire")] : []),
      backToMenu(jdr)
    ]
  });
}

// ==================================================
// MENU D'UN JDR
// ==================================================
async function showJdrMenu(interaction, jdr) {
  const [profile, settings, styles] = await Promise.all([getProfile(jdr.id), getSettings(jdr.id), getStyles(interaction.guild.id)]);
  const style = styles.find(s => s.key === profile?.style);
  const remindersOn = !settings || Number(settings.reminderEnabled) !== 0;

  const lines = [
    `**Style** : ${style ? `${style.emoji} ${style.label}` : "*non défini*"}`,
    `**Description** : ${profile?.description ? profile.description : "*aucune*"}`,
    `**Rappels** : ${remindersOn ? "🔔 activés" : "🔕 désactivés"}`,
    `**Salon d’annonces** : ${settings?.announceChannelId ? `<#${settings.announceChannelId}>` : "*automatique*"}`
  ];

  const id = jdr.id;
  const [full, owner] = await Promise.all([canManageJdr(interaction, jdr), canOwnJdr(interaction, jdr)]);
  return render(interaction, {
    embeds: [embed(`🎲 ${jdr.name}`, lines.join("\n"), 0x57f287)],
    components: [
      row(
        button(cid("j_padd", id), "➕ Joueur", ButtonStyle.Success),
        button(cid("j_pdel", id), "➖ Joueur", ButtonStyle.Danger),
        button(cid("j_plist", id), "👥 Joueurs", ButtonStyle.Primary)
      ),
      row(
        button(cid("j_sadd", id), "➕ Session", ButtonStyle.Success),
        button(cid("j_sedit", id), "✏️ Modifier"),
        button(cid("j_sdel", id), "🗑 Supprimer", ButtonStyle.Danger),
        button(cid("j_slist", id), "📋 Sessions", ButtonStyle.Primary)
      ),
      row(
        ...(full ? [
          button(cid("j_prof", id), "🎨 Profil"),
          button(cid("j_rapp", id), "🔔 Rappels"),
          button(cid("j_ann", id), "📢 Annonces")
        ] : []),
        button(cid("j_grp", id), "👥 Groupes"),
        ...(owner ? [button(cid("j_mj2", id), "🎙️ MJ secondaires")] : [])
      ),
      row(
        button(cid("j_poll", id), "🗳️ Sondages"),
        button(cid("j_rec", id), "✋ Recrutement")
      ),
      row(
        button(cid("mj"), "⬅ Autre JDR"),
        button(cid("home"), "🏠 Accueil")
      )
    ]
  });
}

const actions = {
  // ---------- Choix du JDR ----------
  async mj(interaction) {
    return pickerScreen(interaction, "mj", "", (i, jdr) => showJdrMenu(i, jdr));
  },

  async mj_pick(interaction) {
    return withJdr((i, jdr) => showJdrMenu(i, jdr))(interaction, [interaction.values[0]]);
  },

  async mj_find(interaction) {
    return interaction.showModal(
      modal(cid("mj_find_m"), "Rechercher un JDR", [{ id: "q", label: "Nom (ou début du nom)", max: 50 }])
    );
  },

  async mj_find_m(interaction) {
    return pickerScreen(interaction, "mj", interaction.fields.getTextInputValue("q"));
  },

  j_menu: withJdr((interaction, jdr) => showJdrMenu(interaction, jdr)),

  // ---------- Joueurs ----------
  j_padd: withJdr((interaction, jdr) => render(interaction, {
    embeds: [embed("➕ Ajouter un joueur", `JDR **${jdr.name}** : choisis le joueur 👇`, 0x57f287)],
    components: [userSelect(cid("j_padd_ok", jdr.id), "Joueur à ajouter"), backToMenu(jdr)]
  })),

  j_padd_ok: withJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_joueur_add", { jdr: jdr.id, joueur: interaction.users.first() })),

  j_pdel: withJdr((interaction, jdr) => render(interaction, {
    embeds: [embed("➖ Retirer un joueur", `JDR **${jdr.name}** : choisis le joueur 👇`, 0x57f287)],
    components: [userSelect(cid("j_pdel_ok", jdr.id), "Joueur à retirer"), backToMenu(jdr)]
  })),

  j_pdel_ok: withJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_joueur_del", { jdr: jdr.id, joueur: interaction.users.first() })),

  j_plist: withJdr((interaction, jdr) => runCommand(interaction, "jdr_joueur_list", { jdr: jdr.id })),

  // ---------- Groupes ----------
  j_grp: withJdr((interaction, jdr) => showGroups(interaction, jdr)),

  j_gadd: withJdr((interaction, jdr) => groupOptions(interaction, jdr, "110")),
  j_gadd_t: withJdr((interaction, jdr, [flags]) => groupOptions(interaction, jdr, flags)),

  j_gadd_n: withJdr((interaction, jdr, [flags]) =>
    interaction.showModal(modal(cid("j_gadd_m", `${jdr.id}:${flags}`), "Nouveau groupe", [{ id: "nom", label: "Nom du groupe", max: 50 }]))),

  j_gadd_m: withJdr((interaction, jdr, [flags = "110"]) =>
    runCommand(interaction, "jdr_groupe_add", {
      jdr: jdr.id,
      nom: interaction.fields.getTextInputValue("nom"),
      salon_texte: flags[0] === "1",
      salon_vocal: flags[1] === "1",
      fil: flags[2] === "1"
    })),

  // ---------- MJ secondaires ----------
  j_mj2: withOwnerJdr((interaction, jdr) => showCoMjs(interaction, jdr)),
  j_mj2_add: withOwnerJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_mj2_add", { jdr: jdr.id, mj: interaction.users.first() })),
  j_mj2_del: withOwnerJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_mj2_del", { jdr: jdr.id, mj: interaction.users.first() })),

  j_gdel: withJdr((interaction, jdr) => pickGroup(interaction, jdr, "j_gdel_ok", "➖ Supprimer un groupe", "Groupe à supprimer")),

  j_gdel_ok: withJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_groupe_del", { jdr: jdr.id, groupe: interaction.values[0] })),

  j_gmem: withJdr((interaction, jdr) => pickGroup(interaction, jdr, "j_gmem_sel", "🧑‍🤝‍🧑 Joueurs d’un groupe", "Choisis le groupe")),

  j_gmem_sel: withJdr(async (interaction, jdr) => showGroupMembers(interaction, jdr, interaction.values[0])),

  j_gmem_back: withJdr(async (interaction, jdr, [gid]) => showGroupMembers(interaction, jdr, gid)),

  j_gpadd: withJdr((interaction, jdr, [gid]) => render(interaction, {
    embeds: [embed("➕ Joueur dans le groupe", `JDR **${jdr.name}** : choisis le joueur (ajouté aussi au JDR s’il n’y est pas) 👇`, 0x57f287)],
    components: [userSelect(cid("j_gpadd_ok", `${jdr.id}:${gid}`), "Joueur à ajouter"), row(button(cid("j_gmem_back", `${jdr.id}:${gid}`), "⬅ Retour"))]
  })),

  j_gpadd_ok: withJdr((interaction, jdr, [gid]) =>
    runCommand(interaction, "jdr_groupe_joueur_add", { jdr: jdr.id, groupe: gid, joueur: interaction.users.first() })),

  j_gpdel: withJdr((interaction, jdr, [gid]) => render(interaction, {
    embeds: [embed("➖ Joueur du groupe", `JDR **${jdr.name}** : choisis le joueur à retirer du groupe 👇`, 0x57f287)],
    components: [userSelect(cid("j_gpdel_ok", `${jdr.id}:${gid}`), "Joueur à retirer"), row(button(cid("j_gmem_back", `${jdr.id}:${gid}`), "⬅ Retour"))]
  })),

  j_gsalon: withJdr((interaction, jdr, [gid]) => render(interaction, {
    embeds: [embed("🔒 Salons du groupe", `JDR **${jdr.name}** : que veux-tu créer ? 👇`, 0x57f287)],
    components: [row(
      button(cid("j_gsalon_ok", `${jdr.id}:${gid}:100`), "💬 Texte"),
      button(cid("j_gsalon_ok", `${jdr.id}:${gid}:010`), "🔊 Vocal"),
      button(cid("j_gsalon_ok", `${jdr.id}:${gid}:001`), "🧵 Fil dans le général"),
      button(cid("j_gfil", `${jdr.id}:${gid}`), "🔗 Relier un fil existant"),
      button(cid("j_gmem_back", `${jdr.id}:${gid}`), "⬅ Retour")
    )]
  })),

  // fil déjà créé à la main : choix dans la liste, ou détacher celui du groupe
  j_gfil: withJdr(async (interaction, jdr, [gid]) => {
    await interaction.deferUpdate(); // lire les fils archivés peut dépasser 3 s
    const group = (await listGroups(jdr.id)).find(g => String(g.id) === String(gid));
    const back = button(cid("j_gmem_back", `${jdr.id}:${gid}`), "⬅ Retour");
    const show = (text, ...components) => interaction.editReply({ embeds: [embed("🔗 Relier un fil existant", text, 0x57f287)], components });
    if (!group) return show("❌ Groupe introuvable", row(back));
    if (group.threadId) return show(`**${group.name}** a déjà un fil : <#${group.threadId}>`, row(button(cid("j_gfil_off", `${jdr.id}:${gid}`), "Détacher ce fil"), back));
    const threads = await listFreeThreads(interaction.guild, jdr);
    if (!threads.length) return show(`Aucun fil libre dans les salons de **${jdr.name}**`, row(back));
    return show(`Quel fil relier à **${group.name}** ? 👇` + (threads.length > 25 ? "\n*25 premiers fils : pour un autre, utilise `/jdr_groupe_fil`.*" : ""),
      stringSelect(cid("j_gfil_ok", `${jdr.id}:${gid}`), "Fil à relier", threads.map(t => ({ label: t.label, value: t.id }))), row(back));
  }),
  j_gfil_ok: withJdr((interaction, jdr, [gid]) =>
    runCommand(interaction, "jdr_groupe_fil", { jdr: jdr.id, groupe: gid, fil: interaction.values[0] })),
  j_gfil_off: withJdr((interaction, jdr, [gid]) =>
    runCommand(interaction, "jdr_groupe_fil", { jdr: jdr.id, groupe: gid, detacher: true })),

  j_gsalon_ok: withJdr((interaction, jdr, [gid, flags]) =>
    runCommand(interaction, "jdr_groupe_salon_add", { jdr: jdr.id, groupe: gid, salon_texte: flags[0] === "1", salon_vocal: flags[1] === "1", fil: flags[2] === "1" })),

  j_gpdel_ok: withJdr((interaction, jdr, [gid]) =>
    runCommand(interaction, "jdr_groupe_joueur_del", { jdr: jdr.id, groupe: gid, joueur: interaction.users.first() })),

  // ---------- Sessions : ajouter ----------
  // si le JDR a des groupes, on demande d'abord pour quel groupe
  j_sadd: withJdr(async (interaction, jdr) => {
    const groups = await listGroups(jdr.id);
    if (!groups.length) return interaction.showModal(await sessionModal(jdr.id));

    return render(interaction, {
      embeds: [embed("➕ Nouvelle session", `JDR **${jdr.name}** : pour quel groupe ? 👇`, 0x57f287)],
      components: [
        stringSelect(cid("j_sadd_g", jdr.id), "Groupe concerné", [
          { label: "Tous les joueurs", value: "all", description: "Mentionne tous les joueurs du JDR" },
          ...groups.map(g => ({ label: g.name.slice(0, 100), value: String(g.id), description: `${g.members.length} joueur(s)` }))
        ]),
        backToMenu(jdr)
      ]
    });
  }),

  j_sadd_g: withJdr(async (interaction, jdr) => interaction.showModal(await sessionModal(jdr.id, interaction.values[0]))),

  j_sadd_m: withJdr((interaction, jdr, [group]) =>
    runCommand(interaction, "jdr_session_add", {
      jdr: jdr.id,
      groupe: group || null,
      titre: interaction.fields.getTextInputValue("titre"),
      date: interaction.fields.getTextInputValue("date"),
      duree: interaction.fields.getTextInputValue("duree"),
      numero: toNumber(interaction.fields.getTextInputValue("numero")),
      description: interaction.fields.getTextInputValue("description")
    }, { forcable: true })),

  // ---------- Sessions : modifier ----------
  j_sedit: withJdr(async (interaction, jdr) => {
    const sessions = await upcomingOf(interaction, jdr.id);

    if (!sessions.length) {
      return render(interaction, {
        embeds: [embed("✏️ Modifier une session", "❌ Aucune session à venir pour ce JDR.", 0x57f287)],
        components: [backToMenu(jdr)]
      });
    }

    return render(interaction, {
      embeds: [embed("✏️ Modifier une session", `JDR **${jdr.name}** : choisis la session 👇`, 0x57f287)],
      components: [stringSelect(cid("j_sedit_sel", jdr.id), "Session à modifier", sessions.map(sessionOption)), backToMenu(jdr)]
    });
  }),

  j_sedit_sel: withJdr(async (interaction, jdr) => {
    const session = await getSession(interaction.guild.id, Number(interaction.values[0]));
    if (!session || session.jdrId !== jdr.id) return say(interaction, "❌ Session introuvable");

    return interaction.showModal(
      modal(cid("j_sedit_m", session.id), `Modifier la session #${session.id}`, [
        { id: "titre", label: "Titre de la session", value: session.title, max: 100 },
        { id: "date", label: "Début (JJ/MM/AAAA HH:mm, Paris)", value: toInputDate(session.startTs), max: 16 },
        { id: "duree", label: "Durée estimée", value: fmtDuration(session.durationMin), max: 10 },
        { ...numberField(session.num == null ? null : String(session.num)), label: "N° de session" },
        { id: "description", label: "Description (teaser)", paragraph: true, value: session.description, max: 1500 }
      ])
    );
  }),

  j_sedit_m: withSession(async (interaction, jdr, session) => {
    const f = (n) => interaction.fields.getTextInputValue(n);
    const changes = { id: session.id };
    let changed = false;

    if (f("titre").trim() !== session.title) { changes.titre = f("titre").trim(); changed = true; }
    if (parseDateInput(f("date")) !== session.startTs) { changes.date = f("date"); changed = true; }
    if (parseDuration(f("duree")) !== session.durationMin) { changes.duree = f("duree"); changed = true; }
    const num = toNumber(f("numero"));
    if (num !== null && num !== session.num) { changes.numero = num; changed = true; }
    if (f("description").trim() !== (session.description || "").trim()) { changes.description = f("description"); changed = true; }

    if (!changed) return say(interaction, "ℹ️ Aucune modification");

    return runCommand(interaction, "jdr_session_edit", changes, { forcable: true });
  }),

  // ---------- Sessions : supprimer ----------
  j_sdel: withJdr(async (interaction, jdr) => {
    const sessions = await upcomingOf(interaction, jdr.id);

    if (!sessions.length) {
      return render(interaction, {
        embeds: [embed("🗑️ Supprimer une session", "❌ Aucune session à venir pour ce JDR.", 0x57f287)],
        components: [backToMenu(jdr)]
      });
    }

    return render(interaction, {
      embeds: [embed("🗑️ Supprimer une session", `JDR **${jdr.name}** : choisis la session 👇`, 0x57f287)],
      components: [stringSelect(cid("j_sdel_sel", jdr.id), "Session à supprimer", sessions.map(sessionOption)), backToMenu(jdr)]
    });
  }),

  j_sdel_sel: withJdr(async (interaction, jdr) => {
    const session = await getSession(interaction.guild.id, Number(interaction.values[0]));
    if (!session || session.jdrId !== jdr.id) return say(interaction, "❌ Session introuvable");

    return render(interaction, {
      embeds: [embed(
        "🗑️ Confirmer la suppression",
        `**${sessionName(session)}** (#${session.id})\n${fmtDateShort(session.startTs)} ${fmtTime(session.startTs)}\n\nLes joueurs seront prévenus de l’annulation.`,
        0xed4245
      )],
      components: [
        row(
          button(cid("j_sdel_ok", session.id), "✔ Supprimer", ButtonStyle.Danger),
          button(cid("j_menu", jdr.id), "❌ Annuler")
        )
      ]
    });
  }),

  j_sdel_ok: withSession((interaction, jdr, session) =>
    runCommand(interaction, "jdr_session_del", { id: session.id })),

  j_slist: withJdr((interaction, jdr) => runCommand(interaction, "jdr_session_list", { jdr: jdr.id })),

  // ---------- Profil (style + description) ----------
  j_prof: withFullJdr(async (interaction, jdr) => {
    const [profile, styles] = await Promise.all([getProfile(jdr.id), getStyles(interaction.guild.id)]);

    return render(interaction, {
      embeds: [embed(
        "🎨 Profil du JDR",
        `**${jdr.name}**\nChoisis le style et les statuts, ou modifie la description 👇\n\n` +
        `**Statut** : ${statusText(profile) || "*non défini*"}\n**Recrutement** : ${recruitText(profile) || "*non défini*"}\n` +
        `**Description actuelle** : ${profile?.description || "*aucune*"}`,
        0x57f287
      )],
      components: [
        stringSelect(cid("j_prof_style", jdr.id), "Style du JDR",
          [
            { label: "❌ Aucun style", value: "none", default: !profile?.style },
            ...styles.map(s => ({ label: `${s.emoji} ${s.label}`, value: s.key, default: s.key === profile?.style }))
          ]),
        stringSelect(cid("j_prof_status", jdr.id), "Statut du JDR",
          [
            { label: "❌ Aucun statut", value: "none", default: !profile?.status },
            ...Object.entries(STATUS).map(([key, d]) => ({ label: `${d.emoji} ${d.label}`, value: key, default: key === profile?.status }))
          ]),
        stringSelect(cid("j_prof_recr", jdr.id), "Recrutement",
          [
            { label: "❌ Aucun", value: "none", default: !profile?.recruitment },
            ...Object.entries(RECRUIT).map(([key, d]) => ({ label: `${d.emoji} ${d.label}`, value: key, default: key === profile?.recruitment }))
          ]),
        row(
          button(cid("j_prof_desc", jdr.id), "📝 Description", ButtonStyle.Primary),
          button(cid("j_menu", jdr.id), "⬅ Retour")
        )
      ]
    });
  }),

  j_prof_style: withFullJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_profil", { jdr: jdr.id, style: interaction.values[0] })),

  j_prof_status: withFullJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_profil", { jdr: jdr.id, statut: interaction.values[0] })),

  j_prof_recr: withFullJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_profil", { jdr: jdr.id, recrutement: interaction.values[0] })),

  j_prof_desc: withFullJdr(async (interaction, jdr) => {
    const profile = await getProfile(jdr.id);

    return interaction.showModal(
      modal(cid("j_prof_m", jdr.id), "Description du JDR", [
        { id: "description", label: "Description (vide = effacer)", paragraph: true, required: false, value: profile?.description || "", max: 400 }
      ])
    );
  }),

  j_prof_m: withFullJdr((interaction, jdr) => {
    const desc = interaction.fields.getTextInputValue("description").trim();
    return runCommand(interaction, "jdr_profil", { jdr: jdr.id, description: desc || "-" });
  }),

  // ---------- Rappels ----------
  j_rapp: withFullJdr(async (interaction, jdr) => {
    const settings = await getSettings(jdr.id);
    const on = !settings || Number(settings.reminderEnabled) !== 0;

    return render(interaction, {
      embeds: [embed(
        "🔔 Rappels de session",
        `**${jdr.name}** : rappels actuellement **${on ? "activés 🔔" : "désactivés 🔕"}**\n\nUn message avec mention des joueurs est envoyé 24h puis 1h avant chaque session.`,
        0x57f287
      )],
      components: [
        row(
          button(cid("j_rapp_on", jdr.id), "🔔 Activer", ButtonStyle.Success),
          button(cid("j_rapp_off", jdr.id), "🔕 Désactiver", ButtonStyle.Danger),
          button(cid("j_menu", jdr.id), "⬅ Retour")
        )
      ]
    });
  }),

  j_rapp_on: withFullJdr((interaction, jdr) => runCommand(interaction, "jdr_rappel", { jdr: jdr.id, etat: "on" })),
  j_rapp_off: withFullJdr((interaction, jdr) => runCommand(interaction, "jdr_rappel", { jdr: jdr.id, etat: "off" })),

  // ---------- Salon d'annonces ----------
  // gestionnaires / admins : n'importe quel salon ; MJ : uniquement les salons de la catégorie de son JDR
  j_ann: withFullJdr(async (interaction, jdr) => {
    if (await isAllowed(interaction)) {
      return render(interaction, {
        embeds: [embed("📢 Salon d’annonces", `**${jdr.name}** : choisis le salon des annonces et rappels 👇`, 0x57f287)],
        components: [channelSelect(cid("j_ann_ok", jdr.id), "Salon d’annonces"), backToMenu(jdr)]
      });
    }

    const channels = [...interaction.guild.channels.cache.values()]
      .filter(c => c.parentId === jdr.categoryId &&
        (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement))
      .slice(0, 25);

    if (!channels.length) {
      return render(interaction, {
        embeds: [embed("📢 Salon d’annonces", "❌ Aucun salon textuel dans la catégorie de ce JDR.", 0x57f287)],
        components: [backToMenu(jdr)]
      });
    }

    return render(interaction, {
      embeds: [embed("📢 Salon d’annonces", `**${jdr.name}** : choisis un salon de la catégorie de ton JDR 👇`, 0x57f287)],
      components: [
        stringSelect(cid("j_ann_pick", jdr.id), "Salon d’annonces",
          channels.map(c => ({ label: `#${c.name}`, value: c.id }))),
        backToMenu(jdr)
      ]
    });
  }),

  j_ann_pick: withFullJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_annonce_salon", { jdr: jdr.id, salon: interaction.guild.channels.cache.get(interaction.values[0]) })),

  j_ann_ok: withFullJdr((interaction, jdr) =>
    runCommand(interaction, "jdr_annonce_salon", { jdr: jdr.id, salon: interaction.channels.first() }))
};

Object.assign(actions, require("./mjExtra")(withJdr, withFullJdr));

module.exports = { actions };
