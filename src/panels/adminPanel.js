const { cid, button, row, embed, stringSelect, roleSelect, render, runCommand, ButtonStyle } = require("./panelCore");
const { getGuild } = require("../database/guildRepository");
const { getKindRoles } = require("../database/accessRepository");
const { getCmRoles } = require("../database/sessionRepository");
const { getSpecRoles } = require("../database/specRepository");

const TYPES = {
  gestion: { title: "🛡️ Gestionnaires", info: "créent et gèrent tous les JDR", load: async (g) => (await getGuild(g)).allowedRoles },
  staff: { title: "🧰 Staff", info: "accèdent aux salons des JDR", load: (g) => getKindRoles(g, "staff") },
  modo: { title: "🔨 Modérateurs", info: "accèdent aux salons des JDR", load: (g) => getKindRoles(g, "modo") },
  cm: { title: "📣 CM", info: "consultent la vue semaine", load: (g) => getCmRoles(g) },
  spec: { title: "👁️ Spectateurs", info: "lisent les salons et se connectent aux vocaux", load: (g) => getSpecRoles(g) }
};

const mentions = (ids) => ids.map(id => `<@&${id}>`).join(" ").slice(0, 1000) || "*aucun*";

// écran unique : tous les rôles, puis on choisit la catégorie à modifier
async function overview(interaction) {
  const blocks = await Promise.all(Object.values(TYPES).map(async t =>
    `**${t.title}** (${t.info})\n${mentions(await t.load(interaction.guild.id))}`));

  return render(interaction, {
    embeds: [embed("🧩 Gestion des rôles", blocks.join("\n\n").slice(0, 4000), 0xe74c3c)],
    components: [
      stringSelect(cid("adm_type"), "Quels rôles modifier ?",
        Object.entries(TYPES).map(([value, t]) => ({ value, label: t.title, description: t.info }))),
      row(
        button(cid("adm_sync"), "🔄 Synchroniser", ButtonStyle.Primary),
        button(cid("home"), "⬅ Retour")
      )
    ]
  });
}

async function typeScreen(interaction, kind) {
  const t = TYPES[kind];
  return render(interaction, {
    embeds: [embed(t.title, mentions(await t.load(interaction.guild.id)), 0xe74c3c)],
    components: [
      roleSelect(cid("adm_radd", kind), "➕ Ajouter un rôle"),
      roleSelect(cid("adm_rdel", kind), "➖ Retirer un rôle"),
      row(button(cid("adm"), "⬅ Retour"))
    ]
  });
}

const change = (verb) => (interaction, [kind]) =>
  runCommand(interaction, `jdr_${kind}_${verb}`, { role: interaction.roles.first() });

const actions = {
  adm: overview,
  adm_type: (interaction) => typeScreen(interaction, interaction.values[0]),
  adm_radd: change("add"),
  adm_rdel: change("del"),
  adm_sync: (interaction) => runCommand(interaction, "jdr_acces_sync")
};

module.exports = { actions };
