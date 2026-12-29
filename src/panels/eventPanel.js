// Panel Gestion › Événements (admins et gestionnaires, contrôlé par panelRouter : actions « ges_ »)
const events = require("../utils/events");
const polls = require("../utils/eventPoll");
const { escapeMarkdown } = require("discord.js");
const { fmtDuration, fmtDateTime } = require("../utils/sessionUtils");
const { cid, button, row, embed, channelSelect, roleSelect, stringSelect, modal, stash, unstash, render, say, toInputDate, ButtonStyle } = require("./panelCore");

const COLOR = 0xe67e22;
const line = (e) => `${e.private ? "🔒 " : ""}**${escapeMarkdown(e.title)}**${e.dates ? `\n🗳️ ${e.dates.length} dates proposées · ⏱ ${fmtDuration(e.durationMin)}` : `\n📅 ${events.when(e)}`}${e.placeText ? `\n📍 ${escapeMarkdown(e.placeText)}` : ""}${e.discord ? `\n🎟️ Événement Discord${e.voiceId ? ` · <#${e.voiceId}>` : ""}` : ""}${e.announce ? "\n📣 Annoncé" : ""}${e.remind ? "\n⏰ Rappels 24 h et 1 h avant" : ""}`;

const form = (action, arg, title, v = {}) => modal(cid(action, arg), title, [
  { id: "title", label: "Titre", placeholder: "ex : Salon du jeu de Lyon", max: 100, value: v.title },
  { id: "place", label: "Lieu (facultatif)", placeholder: "ex : Lyon, Eurexpo", max: 150, required: false, value: v.placeText ?? v.place },
  { id: "start", label: "Début (heure de Paris)", placeholder: "JJ/MM/AAAA HH:mm", max: 16, value: v.start },
  { id: "end", label: "Fin : une heure, ou une date et une heure", placeholder: "18:00 ou JJ/MM/AAAA HH:mm", max: 16, value: v.end },
  { id: "description", label: "Description (facultatif)", paragraph: true, max: 1500, required: false, value: v.description }
]);
const pollForm = (v = {}, kept) => modal(cid("ges_ev_poll_m", kept), "Sondage de date", [
  { id: "title", label: "Titre de l’événement", placeholder: "ex : Réunion des MJ", max: 100, value: v.title },
  { id: "place", label: "Lieu (facultatif)", placeholder: "ex : Lyon, Eurexpo", max: 150, required: false, value: v.place },
  { id: "duration", label: "Durée", placeholder: "2h, 2h30, 90min", max: 10, value: v.duration },
  { id: "dates", label: "2 à 10 dates, une par ligne (Paris)", placeholder: "JJ/MM/AAAA HH:mm", paragraph: true, max: 200, value: v.dates },
  { id: "description", label: "Description (facultatif)", paragraph: true, max: 1500, required: false, value: v.description }
]);
const read = (interaction, keys = ["title", "place", "start", "end", "description"]) => Object.fromEntries(keys.map(k => [k, interaction.fields.getTextInputValue(k) || ""]));

async function list(interaction, note = "") {
  const [all, open] = [await events.listEvents(interaction.guild.id), await polls.listOpen(interaction.guild.id)];
  let text = "";
  for (const e of all) {
    if (text.length + line(e).length > 3500) { text += "…"; break; }
    text += line(e) + "\n\n";
  }
  return render(interaction, {
    content: note,
    embeds: [embed("🎪 Événements", (text.trim() || "Aucun événement à venir.") + "\n\nSalons, conventions, soirées : ils s’affichent dans le calendrier avec les sessions. Un événement privé 🔒 n’est visible que par le rôle choisi.", COLOR)],
    components: [
      ...(all.length ? [stringSelect(cid("ges_ev_pick"), "Modifier ou supprimer un événement", all.slice(0, 25).map(e => ({ label: e.title, description: events.when(e).slice(0, 100), value: String(e.id) })))] : []),
      ...(open.length ? [stringSelect(cid("ges_ev_poll_pick"), "Sondages en cours : votes et validation", open.map(p => ({ label: `${p.private ? "🔒 " : ""}${p.title}`, description: `${p.dates.length} dates · ${new Set(p.votes.flatMap(v => v.users)).size} votant(s)`, value: String(p.id) })))] : []),
      row(button(cid("ges_ev_add"), "➕ Ajouter un événement", ButtonStyle.Success), button(cid("ges_ev_poll"), "🗳️ Sondage de date"), button(cid("ges"), "⬅ Retour"))
    ]
  });
}

// un refus garde la saisie derrière le bouton « Corriger »
async function orFix(interaction, id, values, fn, poll = false, options = null) {
  try { return await fn(); }
  catch (err) {
    if (!(err instanceof events.Refus)) throw err;
    return render(interaction, {
      content: `❌ ${err.message}`, embeds: [],
      components: [row(button(cid("ges_ev_fix", stash(interaction.user.id, { id, values, poll, options })), "✏️ Corriger", ButtonStyle.Primary), button(cid("ges_ev"), "⬅ Retour"))]
    });
  }
}
const act = (interaction, body) => (String(body.action).startsWith("poll") ? polls : events).act(interaction.client, interaction.guild, interaction.user.id, body, false);

// Rien n'est créé ni envoyé avant le dernier bouton : l'événement ou le sondage reste un brouillon le temps de choisir ses options.
// ref : numéro de l'événement, ou « d » suivi du jeton du brouillon
const OPTIONS = { private: false, channelId: null, mention: "", discord: false, voiceId: null, remind: false, announce: false };
function draftOf(interaction, ref) {
  const d = String(ref).startsWith("d") ? unstash(ref.slice(1), interaction.user.id) : null;
  return d?.draft ? d : null;
}
const draftEvent = (d) => ({ ...(d.poll ? { ...polls.readPoll(d.values).data, dates: polls.readPoll(d.values).dates } : events.check(d.values)), ...d.options });

const find = (interaction, id) => events.getEvent(interaction.guild.id, Number(id) || 0);
const gone = (interaction) => list(interaction, "❌ Événement introuvable, il a peut-être été supprimé");

// un événement ou un brouillon, avec ses options ; ref est gardé dans chaque bouton
async function detail(interaction, e, note = "", draft = null) {
  const info = await events.info(interaction.guild);
  const ref = draft ? `d${stash(interaction.user.id, draft)}` : e.id; // nouveau jeton : le délai repart à chaque choix
  const roles = e.mention === "spec" ? info.spec : info.roles.filter(r => r.id === e.mention), silent = roles.filter(r => !r.canPing);
  const channel = e.channelId ? info.texts.find(c => c.id === e.channelId) : null;
  const open = e.private && channel && (channel.everyone || (channel.spec && e.mention !== "spec"));
  const names = roles.map(r => `<@&${r.id}>`).join(" ");
  const text = `${line(e)}${e.dates ? `\n${e.dates.map(fmtDateTime).join("\n")}` : ""}${e.description ? `\n\n${e.description}` : ""}\n\n`
    + (e.private ? `🔒 **Privé** : visible seulement par ${names || "un rôle à choisir ci-dessous"}\n` : "🌍 **Public** : visible par tous, sur Discord et sur le site\n")
    + `💬 **Messages** (${draft?.poll ? "sondage, " : ""}annonce, rappels, annulation) : ${e.channelId ? `<#${e.channelId}>` : e.private ? "salon à choisir ci-dessous" : info.problem ? `⚠️ ${info.problem}` : `#${info.channel}`}\n`
    + `🔔 **Mention** : ${names || (e.mention === "spec" ? "aucune, pas de rôle spectateur défini" : "aucune")}`
    + (silent.length ? `\n⚠️ Le bot ne peut pas mentionner ${silent.map(r => `@${r.name}`).join(", ")} : rends ce rôle mentionnable.` : "")
    + (open ? "\n⚠️ Ce salon est visible par d’autres membres : ils liront les messages." : "")
    + (!draft && !e.announce ? "\n*Choisis le rôle et le salon avant d’annoncer : le message part aussitôt.*" : "");
  const flip = (key, on, yes, no) => button(cid("ges_ev_set", `${ref}:${key}:${on ? 0 : 1}`), on ? no : yes, on ? ButtonStyle.Success : ButtonStyle.Secondary);
  return render(interaction, {
    content: note, embeds: [embed(draft ? (draft.poll ? "🗳️ Nouveau sondage : options" : "🎪 Nouvel événement : options") : "🎪 Événement", text.slice(0, 4000), COLOR)],
    components: [
      draft ? row(button(cid("ges_ev_ok", ref), draft.poll ? "✅ Publier le sondage" : "✅ Créer l’événement", ButtonStyle.Primary), button(cid("ges_ev_fix", ref.slice(1)), "✏️ Corriger"), button(cid("ges_ev"), "❌ Abandonner"))
        : row(button(cid("ges_ev_edit", e.id), "✏️ Modifier", ButtonStyle.Primary), button(cid("ges_ev_del", e.id), "🗑 Supprimer", ButtonStyle.Danger), button(cid("ges_ev"), "⬅ Retour")),
      row(flip("private", e.private, "🔒 Rendre privé", "🔒 Privé : oui"), flip("discord", e.discord, "🎟️ Événement Discord", "🎟️ Événement Discord : oui"), flip("remind", e.remind, "⏰ Rappels", "⏰ Rappels : oui"),
        ...(draft || !e.announce ? [flip("announce", e.announce, draft?.poll ? "📣 Annoncer la date retenue" : "📣 Annoncer", draft?.poll ? "📣 Annoncer la date : oui" : "📣 Annoncer : oui")] : [])),
      roleSelect(cid("ges_ev_role", ref), e.private ? "Choisir le rôle concerné (il est aussi mentionné)" : "Choisir le rôle à mentionner"),
      channelSelect(cid("ges_ev_chan", ref), "Choisir le salon des messages"),
      row(button(cid("ges_ev_set", `${ref}:mention:spec`), "👁 Rôles spectateurs"), ...(e.private ? [] : [button(cid("ges_ev_set", `${ref}:mention:0`), "🔕 Sans mention"), button(cid("ges_ev_set", `${ref}:channelId:0`), "📌 Salon des notifications")]),
        ...(e.discord ? [button(cid("ges_ev_vocal", ref), "🔊 Salon vocal")] : []))
    ]
  });
}
async function set(interaction, ref, options) {
  const draft = draftOf(interaction, ref);
  if (draft) { const d = { ...draft, options: { ...draft.options, ...options } }; return orFix(interaction, null, d.values, () => detail(interaction, draftEvent(d), "", d), d.poll, d.options); }
  if (String(ref).startsWith("d")) return list(interaction, "⌛ Brouillon expiré, recommence");
  let note, e;
  try { ({ message: note, event: e } = await act(interaction, { action: "set", id: ref, ...options })); }
  catch (err) { if (!(err instanceof events.Refus)) throw err; note = `❌ ${err.message}`; e = await find(interaction, ref); }
  return e ? detail(interaction, e, note) : gone(interaction);
}
// un nouveau brouillon ; après « Corriger », les options déjà choisies sont gardées
const start = (interaction, values, poll, options) => orFix(interaction, null, values, () => {
  const d = { draft: true, poll, values, options: options || { ...OPTIONS, announce: poll } };
  return detail(interaction, draftEvent(d), "", d);
}, poll, options);

async function pollScreen(interaction, id, note = "") {
  const poll = await polls.get(interaction.guild.id, id);
  if (!poll) return list(interaction, "❌ Sondage introuvable ou terminé");
  return render(interaction, { content: note, embeds: (await polls.view(poll)).embeds, components: [
    stringSelect(cid("ges_ev_poll_ok", poll.id), "Valider une date (crée l’événement)", poll.dates.map((ts, i) => ({ label: `Choix ${i + 1}`, description: fmtDateTime(ts), value: String(i) }))),
    row(button(cid("ges_ev_poll_other", poll.id), "📅 Autre date"), button(cid("ges_ev_poll_del", poll.id), "🗑 Annuler le sondage", ButtonStyle.Danger), button(cid("ges_ev"), "⬅ Retour"))
  ] });
}
async function settle(interaction, body) {
  try { const r = await act(interaction, body); return await (r.event ? detail(interaction, r.event, r.message) : list(interaction, r.message)); }
  catch (err) { if (!(err instanceof events.Refus)) throw err; return pollScreen(interaction, body.id, `❌ ${err.message}`); }
}

const actions = {
  async ges_ev(interaction) { return list(interaction); },
  async ges_ev_add(interaction) { return interaction.showModal(form("ges_ev_add_m", undefined, "Ajouter un événement")); },
  async ges_ev_add_m(interaction, args) { const v = read(interaction); return start(interaction, v, false, unstash(args[0], interaction.user.id)); },

  async ges_ev_poll(interaction) { return interaction.showModal(pollForm()); },
  async ges_ev_poll_m(interaction, args) { const v = read(interaction, ["title", "place", "duration", "dates", "description"]); return start(interaction, v, true, unstash(args[0], interaction.user.id)); },
  async ges_ev_poll_pick(interaction) { return pollScreen(interaction, interaction.values[0]); },
  async ges_ev_poll_ok(interaction, args) { return settle(interaction, { action: "poll_ok", id: args[0], choice: interaction.values[0] }); },
  async ges_ev_poll_other(interaction, args) { return interaction.showModal(modal(cid("ges_ev_poll_om", args[0]), "Autre date", [{ id: "date", label: "JJ/MM/AAAA HH:mm (Paris)", max: 16 }])); },
  async ges_ev_poll_om(interaction, args) { return settle(interaction, { action: "poll_ok", id: args[0], date: interaction.fields.getTextInputValue("date") || "?" }); },
  async ges_ev_poll_del(interaction, args) { return settle(interaction, { action: "poll_del", id: args[0] }); },

  // crée l'événement ou publie le sondage du brouillon
  async ges_ev_ok(interaction, args) {
    const d = draftOf(interaction, args[0]);
    if (!d || d.done) return list(interaction, d ? "✅ Déjà enregistré" : "⌛ Brouillon expiré, recommence");
    d.done = true; // double clic
    try {
      const r = await act(interaction, { ...d.values, ...d.options, action: d.poll ? "poll" : "add" });
      return await (r.event ? detail(interaction, r.event, r.message) : pollScreen(interaction, r.id, r.message));
    } catch (err) {
      d.done = false;
      if (!(err instanceof events.Refus)) throw err;
      return orFix(interaction, null, d.values, () => detail(interaction, draftEvent(d), `❌ ${err.message}`, d), d.poll, d.options);
    }
  },
  async ges_ev_chan(interaction, args) { return set(interaction, args[0], { channelId: interaction.values[0] }); },
  async ges_ev_vocal(interaction, args) {
    return render(interaction, { embeds: [embed("🔊 Salon vocal de l’événement Discord", "Facultatif. Pour un événement privé, choisis un salon que seul le rôle concerné peut voir.", COLOR)], components: [
      channelSelect(cid("ges_ev_voice", args[0]), "Choisir un salon vocal", [2, 13]),
      row(button(cid("ges_ev_set", `${args[0]}:voiceId:0`), "🔇 Sans salon vocal"), button(cid("ges_ev_show", args[0]), "⬅ Retour"))
    ] });
  },
  async ges_ev_show(interaction, args) {
    if (String(args[0]).startsWith("d")) return set(interaction, args[0], {});
    const e = await find(interaction, args[0]);
    return e ? detail(interaction, e) : gone(interaction);
  },

  async ges_ev_pick(interaction) {
    const e = await find(interaction, interaction.values[0]);
    if (!e) return gone(interaction);
    return detail(interaction, e);
  },
  async ges_ev_set(interaction, [id, key, on]) {
    if (!["private", "discord", "remind", "announce", "voiceId", "channelId", "mention"].includes(key)) return gone(interaction);
    return set(interaction, id, { [key]: key === "voiceId" || key === "channelId" ? "" : key === "mention" ? (on === "spec" ? "spec" : "") : on === "1" });
  },
  async ges_ev_role(interaction, args) { return set(interaction, args[0], { mention: interaction.values[0] }); },
  async ges_ev_voice(interaction, args) { return set(interaction, args[0], { voiceId: interaction.values[0] }); },
  async ges_ev_edit(interaction, args) {
    const e = await find(interaction, args[0]);
    if (!e) return gone(interaction);
    return interaction.showModal(form("ges_ev_edit_m", e.id, "Modifier l’événement", { ...e, start: toInputDate(e.startTs), end: toInputDate(events.endOf(e)) }));
  },
  async ges_ev_edit_m(interaction, args) { const id = Number(args[0]), v = read(interaction); return orFix(interaction, id, v, async () => { const r = await act(interaction, { ...v, action: "save", id }); return detail(interaction, r.event, r.message); }); },
  async ges_ev_fix(interaction, args) {
    const data = unstash(args[0], interaction.user.id);
    if (!data) return say(interaction, "⌛ Formulaire expiré, recommence depuis le panel");
    if (data.id) return interaction.showModal(form("ges_ev_edit_m", data.id, "Modifier l’événement", data.values));
    const kept = data.options ? stash(interaction.user.id, data.options) : undefined;
    return interaction.showModal(data.poll ? pollForm(data.values, kept) : form("ges_ev_add_m", kept, "Ajouter un événement", data.values));
  },

  async ges_ev_del(interaction, args) {
    const e = await find(interaction, args[0]);
    if (!e) return gone(interaction);
    return render(interaction, {
      content: `Supprimer l’événement **${escapeMarkdown(e.title)}** ?${e.announce ? " Un message d’annulation sera envoyé." : ""}`, embeds: [],
      components: [row(button(cid("ges_ev_del_ok", e.id), "✔ Oui", ButtonStyle.Danger), button(cid("ges_ev"), "❌ Non"))]
    });
  },
  async ges_ev_del_ok(interaction, args) {
    try { return await list(interaction, (await events.act(interaction.client, interaction.guild, interaction.user.id, { action: "delete", id: args[0] }, false)).message); }
    catch (err) { if (err instanceof events.Refus) return gone(interaction); throw err; }
  }
};

module.exports = { actions };
