// Panel Gestion › Événements (admins et gestionnaires, contrôlé par panelRouter : actions « ges_ »)
const events = require("../utils/events");
const { escapeMarkdown } = require("discord.js");
const { cid, button, row, embed, stringSelect, modal, stash, unstash, render, say, toInputDate, ButtonStyle } = require("./panelCore");

const COLOR = 0xe67e22;
const line = (e) => `**${escapeMarkdown(e.title)}**\n📅 ${events.when(e)}${e.place ? `\n📍 ${escapeMarkdown(e.place)}` : ""}`;

const form = (action, arg, title, v = {}) => modal(cid(action, arg), title, [
  { id: "title", label: "Titre", placeholder: "ex : Salon du jeu de Lyon", max: 100, value: v.title },
  { id: "place", label: "Lieu (facultatif)", placeholder: "ex : Lyon, Eurexpo", max: 150, required: false, value: v.place },
  { id: "start", label: "Début (heure de Paris)", placeholder: "JJ/MM/AAAA HH:mm", max: 16, value: v.start },
  { id: "end", label: "Fin : une heure, ou une date et une heure", placeholder: "18:00 ou JJ/MM/AAAA HH:mm", max: 16, value: v.end },
  { id: "description", label: "Description (facultatif)", paragraph: true, max: 1500, required: false, value: v.description }
]);
const read = (interaction) => Object.fromEntries(["title", "place", "start", "end", "description"].map(k => [k, interaction.fields.getTextInputValue(k) || ""]));

async function list(interaction, note = "") {
  const all = await events.listEvents(interaction.guild.id);
  let text = "";
  for (const e of all) {
    if (text.length + line(e).length > 3500) { text += "…"; break; }
    text += line(e) + "\n\n";
  }
  return render(interaction, {
    content: note,
    embeds: [embed("🎪 Événements", (text.trim() || "Aucun événement à venir.") + "\n\nSalons, conventions, soirées : ils s’affichent dans le calendrier avec les sessions.", COLOR)],
    components: [
      ...(all.length ? [stringSelect(cid("ges_ev_pick"), "Modifier ou supprimer un événement", all.slice(0, 25).map(e => ({ label: e.title, description: events.when(e).slice(0, 100), value: String(e.id) })))] : []),
      row(button(cid("ges_ev_add"), "➕ Ajouter un événement", ButtonStyle.Success), button(cid("ges"), "⬅ Retour"))
    ]
  });
}

// enregistre ; en cas d'erreur, la saisie est gardée derrière le bouton « Corriger »
async function save(interaction, id, values) {
  try {
    const { message } = await events.act(interaction.client, interaction.guild, interaction.user.id, { ...values, action: id ? "save" : "add", id }, false);
    return list(interaction, message);
  } catch (err) {
    if (!(err instanceof events.Refus)) throw err;
    return render(interaction, {
      content: `❌ ${err.message}`, embeds: [],
      components: [row(button(cid("ges_ev_fix", stash(interaction.user.id, { id, values })), "✏️ Corriger", ButtonStyle.Primary), button(cid("ges_ev"), "⬅ Retour"))]
    });
  }
}

const find = (interaction, id) => events.getEvent(interaction.guild.id, Number(id) || 0);
const gone = (interaction) => list(interaction, "❌ Événement introuvable, il a peut-être été supprimé");

const actions = {
  async ges_ev(interaction) { return list(interaction); },
  async ges_ev_add(interaction) { return interaction.showModal(form("ges_ev_add_m", undefined, "Ajouter un événement")); },
  async ges_ev_add_m(interaction) { return save(interaction, null, read(interaction)); },

  async ges_ev_pick(interaction) {
    const e = await find(interaction, interaction.values[0]);
    if (!e) return gone(interaction);
    return render(interaction, {
      embeds: [embed("🎪 Événement", `${line(e)}${e.description ? `\n\n${e.description}` : ""}`, COLOR)],
      components: [row(button(cid("ges_ev_edit", e.id), "✏️ Modifier", ButtonStyle.Primary), button(cid("ges_ev_del", e.id), "🗑 Supprimer", ButtonStyle.Danger), button(cid("ges_ev"), "⬅ Retour"))]
    });
  },
  async ges_ev_edit(interaction, args) {
    const e = await find(interaction, args[0]);
    if (!e) return gone(interaction);
    return interaction.showModal(form("ges_ev_edit_m", e.id, "Modifier l’événement", { ...e, start: toInputDate(e.startTs), end: toInputDate(events.endOf(e)) }));
  },
  async ges_ev_edit_m(interaction, args) { return save(interaction, Number(args[0]), read(interaction)); },
  async ges_ev_fix(interaction, args) {
    const data = unstash(args[0], interaction.user.id);
    if (!data) return say(interaction, "⌛ Formulaire expiré, recommence depuis le panel");
    return interaction.showModal(form(data.id ? "ges_ev_edit_m" : "ges_ev_add_m", data.id || undefined, data.id ? "Modifier l’événement" : "Ajouter un événement", data.values));
  },

  async ges_ev_del(interaction, args) {
    const e = await find(interaction, args[0]);
    if (!e) return gone(interaction);
    return render(interaction, {
      content: `Supprimer l’événement **${escapeMarkdown(e.title)}** ?`, embeds: [],
      components: [row(button(cid("ges_ev_del_ok", e.id), "✔ Oui", ButtonStyle.Danger), button(cid("ges_ev"), "❌ Non"))]
    });
  },
  async ges_ev_del_ok(interaction, args) {
    try { return await list(interaction, (await events.act(interaction.client, interaction.guild, interaction.user.id, { action: "delete", id: args[0] }, false)).message); }
    catch (err) { if (err instanceof events.Refus) return gone(interaction); throw err; }
  }
};

module.exports = { actions };
