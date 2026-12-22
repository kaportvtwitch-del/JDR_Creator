const { cid, button, row, embed, roleSelect, render, runCommand, ButtonStyle } = require("./panelCore");

const back = (to = "adm") => row(button(cid(to), "⬅ Retour"));

const actions = {
  async adm(interaction) {
    return render(interaction, {
      embeds: [embed(
        "👑 Panel Admin",
        "🛡️ **Gestionnaires** : créent et gèrent tous les JDR\n" +
        "🧰 **Staff** et 🔨 **Modos** : accèdent aux salons des JDR\n" +
        "📣 **Rôles CM** : consultent la vue semaine\n" +
        "👁️ **Spectateurs** : lisent les salons JDR et se connectent aux vocaux",
        0xe74c3c
      )],
      components: [
        row(
          button(cid("adm_add"), "➕ Gestionnaire", ButtonStyle.Success),
          button(cid("adm_del"), "➖ Gestionnaire", ButtonStyle.Danger),
          button(cid("adm_list"), "📋 Gestionnaires", ButtonStyle.Primary)
        ),
        row(
          button(cid("adm_staff"), "🧰 Staff"),
          button(cid("adm_modo"), "🔨 Modos"),
          button(cid("adm_cm"), "📣 Rôles CM"),
          button(cid("adm_spec"), "👁️ Spectateurs"),
          button(cid("adm_sync"), "🔄 Sync accès")
        ),
        back("home")
      ]
    });
  },

  async adm_add(interaction) {
    return render(interaction, {
      embeds: [embed("➕ Ajouter un gestionnaire", "Choisis le rôle à autoriser 👇", 0xe74c3c)],
      components: [roleSelect(cid("adm_add_ok"), "Rôle gestionnaire"), back()]
    });
  },

  async adm_add_ok(interaction) {
    return runCommand(interaction, "jdr_gestion_add", { role: interaction.roles.first() });
  },

  async adm_del(interaction) {
    return render(interaction, {
      embeds: [embed("➖ Retirer un gestionnaire", "Choisis le rôle à retirer 👇", 0xe74c3c)],
      components: [roleSelect(cid("adm_del_ok"), "Rôle à retirer"), back()]
    });
  },

  async adm_del_ok(interaction) {
    return runCommand(interaction, "jdr_gestion_del", { role: interaction.roles.first() });
  },

  async adm_sync(interaction) {
    return runCommand(interaction, "jdr_acces_sync");
  },

  async adm_list(interaction) {
    return runCommand(interaction, "jdr_gestion_list");
  }
};

// Écrans « ajouter / retirer / liste » des rôles CM et des rôles spectateurs
function roleManager(key, { title, intro, color, noun, add, del, list }) {
  const home = `adm_${key}`;

  return {
    [home]: (interaction) => render(interaction, {
      embeds: [embed(title, intro, color)],
      components: [
        row(
          button(cid(`${home}_add`), "➕ Ajouter", ButtonStyle.Success),
          button(cid(`${home}_del`), "➖ Retirer", ButtonStyle.Danger),
          button(cid(`${home}_list`), "📋 Liste", ButtonStyle.Primary)
        ),
        back()
      ]
    }),

    [`${home}_add`]: (interaction) => render(interaction, {
      embeds: [embed(`➕ Ajouter ${noun}`, "Choisis le rôle 👇", color)],
      components: [roleSelect(cid(`${home}_add_ok`), "Rôle à ajouter"), back(home)]
    }),

    [`${home}_add_ok`]: (interaction) => runCommand(interaction, add, { role: interaction.roles.first() }),

    [`${home}_del`]: (interaction) => render(interaction, {
      embeds: [embed(`➖ Retirer ${noun}`, "Choisis le rôle 👇", color)],
      components: [roleSelect(cid(`${home}_del_ok`), "Rôle à retirer"), back(home)]
    }),

    [`${home}_del_ok`]: (interaction) => runCommand(interaction, del, { role: interaction.roles.first() }),

    [`${home}_list`]: (interaction) => runCommand(interaction, list)
  };
}

const accessManager = (kind, title, noun) => roleManager(kind, {
  title,
  intro: "Ces rôles voient les salons de tous les JDR, avec les droits de leur rôle.\nAppliqué aux nouveaux JDR et aux JDR existants.",
  color: 0x3498db,
  noun,
  add: `jdr_${kind}_add`, del: `jdr_${kind}_del`, list: `jdr_${kind}_list`
});

Object.assign(
  actions,
  accessManager("staff", "🧰 Rôles staff", "un rôle staff"),
  accessManager("modo", "🔨 Rôles modérateurs", "un rôle modérateur"),
  roleManager("cm", {
    title: "📣 Rôles CM",
    intro: "Les CM ont un accès en lecture seule à la vue semaine.",
    color: 0xe67e22,
    noun: "un rôle CM",
    add: "jdr_cm_add", del: "jdr_cm_del", list: "jdr_cm_list"
  }),
  roleManager("spec", {
    title: "👁️ Rôles spectateurs",
    intro:
      "Ces rôles peuvent **lire** les salons des JDR et **se connecter** aux vocaux (sans écrire ni parler).\n" +
      "Appliqué aux nouveaux JDR et aux JDR existants.",
    color: 0x9b59b6,
    noun: "un rôle spectateur",
    add: "jdr_spec_add", del: "jdr_spec_del", list: "jdr_spec_list"
  })
);

module.exports = { actions };
