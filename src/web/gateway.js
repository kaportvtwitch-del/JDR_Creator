const { PermissionFlagsBits } = require("discord.js");
const { META, FIELDS } = require("./menus");
const { getAllJdr } = require("../database/jdrRepository");
const { respondJdr } = require("../utils/autocomplete");
const { jdrIdFromOptions } = require("../utils/groups");

// Erreur affichable telle quelle à la personne (saisie invalide…)
class UserError extends Error {}

// ==================================================
// Description d'une commande pour le formulaire (déduite de la vraie commande Discord)
// ==================================================
const TYPE_NAMES = { 3: "text", 4: "number", 5: "boolean", 6: "user", 7: "channel", 8: "role", 10: "number" };

function describeCommand(cmd) {
  const j = cmd.data.toJSON();
  const meta = META[j.name] || {};

  const fields = (j.options || []).map(o => {
    const override = FIELDS[j.name]?.[o.name] || FIELDS["*"]?.[o.name] || {};
    let kind = TYPE_NAMES[o.type] || "text";

    if (o.choices?.length) kind = "select";
    else if (o.autocomplete) kind = "autocomplete";
    if (o.type === 3 && override.kind) kind = override.kind;

    return {
      name: o.name,
      label: o.description,
      kind,
      required: !!o.required,
      maxLength: o.max_length || null,
      min: o.min_value ?? null,
      max: o.max_value ?? null,
      choices: o.choices?.map(c => ({ name: c.name, value: c.value })) || null,
      channelTypes: o.channel_types?.length ? o.channel_types : null // salons acceptés (ex : forum)
    };
  });

  // session : l'id est un entier, mais l'utilisateur choisit dans une liste
  for (const f of fields) {
    const o = FIELDS[j.name]?.[f.name];
    if (o?.kind) f.kind = o.kind;
  }

  return {
    name: j.name,
    label: meta.label || j.name,
    description: j.description,
    danger: !!meta.danger,
    auto: meta.auto ?? fields.length === 0, // auto: false => attend un clic sur « Valider »
    fields
  };
}

// ==================================================
// Valeurs du formulaire -> options de la commande (mêmes types que Discord)
// ==================================================
const REMOVALS = new Set(["jdr_joueur_del", "jdr_groupe_joueur_del", "jdr_mj2_del"]);

async function buildOptions(guild, cmd, input = {}) {
  const spec = cmd.data.toJSON();
  const values = {};

  for (const o of spec.options || []) {
    let v = input[o.name];

    if (v === undefined || v === null || v === "") {
      if (o.required) throw new UserError(`Champ obligatoire : « ${o.description} »`);
      values[o.name] = null;
      continue;
    }

    switch (o.type) {
      case 3: {
        v = String(v);
        if (o.max_length && v.length > o.max_length) throw new UserError(`« ${o.name} » : ${o.max_length} caractères maximum`);
        if (o.min_length && v.length < o.min_length) throw new UserError(`« ${o.name} » : ${o.min_length} caractères minimum`);
        if (o.choices && !o.choices.some(c => c.value === v)) throw new UserError(`Choix invalide pour « ${o.name} »`);
        break;
      }
      case 4:
      case 10: {
        v = Number(v);
        if (!Number.isFinite(v) || (o.type === 4 && !Number.isInteger(v))) throw new UserError(`« ${o.name} » doit être un nombre`);
        if (o.min_value != null && v < o.min_value) throw new UserError(`« ${o.name} » : minimum ${o.min_value}`);
        if (o.max_value != null && v > o.max_value) throw new UserError(`« ${o.name} » : maximum ${o.max_value}`);
        break;
      }
      case 5:
        v = v === true || v === "true";
        break;
      case 6: {
        const member = await guild.members.fetch(String(v)).catch(() => null);
        // retrait d'une personne déjà partie du serveur : son compte suffit
        const user = member?.user || (REMOVALS.has(spec.name) && /^\d{17,20}$/.test(v) && (await guild.client.users.fetch(String(v)).catch(() => null)));
        if (!user) throw new UserError("Membre introuvable sur ce serveur");
        v = { user, member };
        break;
      }
      case 7: {
        const ch = guild.channels.cache.get(String(v));
        if (!ch) throw new UserError("Salon introuvable");
        if (o.channel_types?.length && !o.channel_types.includes(ch.type)) throw new UserError("Ce type de salon n’est pas accepté ici");
        v = ch;
        break;
      }
      case 8: {
        const role = guild.roles.cache.get(String(v));
        if (!role) throw new UserError("Rôle introuvable");
        v = role;
        break;
      }
      default:
        throw new UserError(`Option non gérée : ${o.name}`);
    }

    values[o.name] = v;
  }

  return values;
}

// ==================================================
// Textes Discord -> texte lisible (mentions, dates)
// ==================================================
const fmtDiscordTime = (ts, style) => {
  const d = new Date(Number(ts) * 1000);
  const tz = { timeZone: "Europe/Paris" };
  const f = (o) => new Intl.DateTimeFormat("fr-FR", { ...tz, ...o }).format(d);

  switch (style) {
    case "R": {
      const diff = Number(ts) * 1000 - Date.now();
      const abs = Math.abs(diff);
      const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
      if (abs < 3600e3) return rtf.format(Math.round(diff / 60e3), "minute");
      if (abs < 86400e3) return rtf.format(Math.round(diff / 3600e3), "hour");
      return rtf.format(Math.round(diff / 86400e3), "day");
    }
    case "t": return f({ hour: "2-digit", minute: "2-digit" });
    case "T": return f({ timeStyle: "medium" });
    case "d": return f({ dateStyle: "short" });
    case "D": return f({ dateStyle: "long" });
    case "f": return f({ dateStyle: "long", timeStyle: "short" });
    default: return f({ dateStyle: "full", timeStyle: "short" }); // F
  }
};

async function humanize(guild, text) {
  if (!text) return text;
  let out = String(text);

  const ids = [...new Set([...out.matchAll(/<@!?(\d+)>/g)].map(m => m[1]))];
  const names = new Map();
  await Promise.all(ids.map(async id => {
    const m = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
    names.set(id, m?.displayName || "membre inconnu");
  }));

  return out
    .replace(/<@&(\d+)>/g, (_, id) => `@${guild.roles.cache.get(id)?.name || "rôle supprimé"}`)
    .replace(/<@!?(\d+)>/g, (_, id) => `@${names.get(id)}`)
    .replace(/<#(\d+)>/g, (_, id) => `#${guild.channels.cache.get(id)?.name || "salon"}`)
    .replace(/<t:(\d+)(?::([a-zA-Z]))?>/g, (_, ts, st) => fmtDiscordTime(ts, st));
}

async function cleanMessage(guild, payload) {
  const p = typeof payload === "string" ? { content: payload } : payload || {};
  const embeds = [];

  for (const e of p.embeds || []) {
    const j = typeof e.toJSON === "function" ? e.toJSON() : e;
    embeds.push({
      title: await humanize(guild, j.title),
      description: await humanize(guild, j.description),
      color: j.color ?? null,
      fields: await Promise.all((j.fields || []).map(async f => ({
        name: await humanize(guild, f.name),
        value: await humanize(guild, f.value),
        inline: !!f.inline
      }))),
      footer: j.footer?.text ? await humanize(guild, j.footer.text) : null
    });
  }

  return { content: (await humanize(guild, p.content)) || "", embeds };
}

// ==================================================
// Exécution d'une VRAIE commande du bot avec les droits de la personne connectée
// (mêmes contrôles, mêmes annonces, aucune logique dupliquée — comme le panel Discord)
// ==================================================
async function runCommand({ client, guild, member, name, input }) {
  const cmd = client.commands.get(name);
  if (!cmd) throw new UserError("Commande indisponible");

  const values = await buildOptions(guild, cmd, input);
  const get = (n) => (values[n] === undefined ? null : values[n]);

  const options = {
    getString: get,
    getInteger: get,
    getNumber: get,
    getBoolean: get,
    getRole: get,
    getChannel: get,
    getUser: (n) => get(n)?.user ?? null,
    getMember: (n) => get(n)?.member ?? null,
    getFocused: () => ""
  };

  let main = null;
  const extra = [];
  let replied = false;
  let deferred = false;

  const fake = {
    client,
    guild,
    guildId: guild.id,
    member,
    user: member.user,
    commandName: name,
    fromWeb: true, // pour les logs
    options,
    channel: null,
    get replied() { return replied; },
    get deferred() { return deferred; },
    isChatInputCommand: () => true,
    deferReply: async () => { deferred = true; },
    reply: async (p) => { replied = true; main = p; },
    editReply: async (p) => { main = p; },
    followUp: async (p) => { extra.push(p); }
  };

  try {
    await cmd.execute(fake);
  } catch (err) {
    console.log(`[WEB] erreur commande ${name} :`, err);
    return [{ content: "❌ Erreur lors de l’exécution de la commande", embeds: [] }];
  }

  const payloads = [main, ...extra].filter(Boolean);
  if (!payloads.length) payloads.push({ content: "✅ Terminé" });

  return Promise.all(payloads.map(p => cleanMessage(guild, p)));
}

// ==================================================
// Autocomplétion (même logique que sur Discord)
// ==================================================
async function autocomplete({ client, guild, member, name, option, q, manageableIds, ctx = {} }) {
  const cmd = client.commands.get(name);
  if (!cmd) return [];

  let choices = [];
  const fake = {
    client,
    guild,
    member,
    user: member.user,
    options: {
      getFocused: (full) => (full ? { name: option, value: q || "" } : q || ""),
      // champs déjà remplis du formulaire (ex : le JDR ou la session, pour lister ses groupes)
      getString: (n) => (ctx[n] ? String(ctx[n]) : null),
      getInteger: (n) => (ctx[n] ? Number(ctx[n]) : null)
    },
    respond: async (list) => { choices = list; }
  };

  if (typeof cmd.autocomplete === "function") await cmd.autocomplete(fake);
  else await respondJdr(fake);

  // groupes : seulement ceux d'un JDR que la personne gère
  if (option === "groupe") {
    const jdrId = await jdrIdFromOptions(fake);
    if (!jdrId || !manageableIds.has(jdrId)) return [];
  }

  // un MJ ne voit que ses JDR
  if (option === "jdr" || (name === "jdr_delete" && option === "id")) {
    choices = choices.filter(c => manageableIds.has(c.value));
  }

  return choices.slice(0, 25);
}

// ==================================================
// Listes pour les sélecteurs (rôles, salons) et la recherche de membres
// ==================================================
function listRoles(guild) {
  return [...guild.roles.cache.values()]
    .filter(r => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map(r => ({ id: r.id, name: r.name, color: r.hexColor === "#000000" ? null : r.hexColor }));
}

// émojis du serveur que le bot peut écrire
function listEmojis(guild) {
  const me = guild.members.me;
  return [...guild.emojis.cache.values()]
    .filter(e => e.available !== false && (!e.roles.cache.size || e.roles.cache.some(r => me?.roles.cache.has(r.id))))
    .map(e => ({ id: e.id, name: e.name, animated: !!e.animated }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

function listChannels(guild) {
  const me = guild.members.me;
  return [...guild.channels.cache.values()]
    .filter(c => (c.isTextBased?.() && !c.isThread?.() && !c.isVoiceBased?.() && [0, 5].includes(c.type)) || c.type === 15)
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map(c => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parent: c.parent?.name || null,
      canSend: !!me && c.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)
    }));
}

async function searchMembers(guild, q) {
  const query = String(q || "").trim().slice(0, 32);
  if (query.length < 2) return [];

  const found = await guild.members.search({ query, limit: 10 }).catch(() => null);
  return found
    ? [...found.values()].filter(m => !m.user.bot).map(m => ({
        id: m.id,
        name: m.displayName,
        username: m.user.username,
        avatar: m.displayAvatarURL({ size: 64 })
      }))
    : [];
}

module.exports = {
  UserError,
  describeCommand,
  runCommand,
  autocomplete,
  listRoles,
  listChannels,
  listEmojis,
  searchMembers,
  humanize
};
