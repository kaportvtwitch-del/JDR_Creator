// Texte mis en forme <-> markdown Discord : même code pour le bot (src/utils/richText.js) et pour le panel
const RichText = (() => {
  // Morceaux de texte { t, b, i, u, s, p (spoiler), c (encadré) } -> markdown Discord
  const MARKS = [["p", "||"], ["u", "__"], ["s", "~~"], ["b", "**"], ["i", "*"]];
  // les caractères tapés restent du texte ; liens, mentions et émojis sont laissés tels quels
  const escape = t => t.split(/(https?:\/\/\S+|<[^<>\s]+>|:\w+:)/).map((part, k) => k % 2 ? part : part.replace(/[\\*_~`|]/g, "\\$&")).join("");

  function wrap(runs, level) {
    if (level === MARKS.length) return runs.map(r => r.c && r.t.trim() ? `\`${r.t.replace(/`/g, "ˋ")}\`` : escape(r.t)).join("");
    const [key, mark] = MARKS[level];
    let out = "";
    for (let i = 0, j; i < runs.length; i = j) {
      for (j = i + 1; j < runs.length && !!runs[j][key] === !!runs[i][key]; j++);
      const inner = wrap(runs.slice(i, j), level + 1);
      // Discord ignore une marque collée à une espace : on la place autour du texte seul
      // (trim plutôt qu'une regex, dont le temps de calcul explosait sur une longue suite d'espaces)
      const core = inner.trim();
      const at = core ? inner.indexOf(core) : 0;
      const before = inner.slice(0, at), after = inner.slice(at + core.length);
      out += runs[i][key] && core ? `${before}${mark}${core}${mark}${after}` : inner;
    }
    return out;
  }

  // la mise en forme est appliquée ligne par ligne
  function toMarkdown(runs) {
    const lines = [[]];
    for (const r of runs) r.t.replace(/\r/g, "").split("\n").forEach((t, k) => {
      if (k) lines.push([]);
      if (t) lines[lines.length - 1].push({ ...r, t });
    });
    return lines.map(l => wrap(l, 0)).join("\n");
  }

  // ---------- lecture : markdown Discord -> morceaux ----------
  const CODE = /```(?:\w*\n)?([\s\S]+?)```|`([^`\n]+)`/y;
  const RAW = /https?:\/\/[^\s*|~`]*[^\s*|~`_]|<[^<>\s]+>|:\w+:/y; // liens, mentions, émojis : jamais interprétés
  const OPEN = [["***", { b: 1, i: 1 }], ["**", { b: 1 }], ["__", { u: 1 }], ["~~", { s: 1 }], ["||", { p: 1 }], ["*", { i: 1 }], ["_", { i: 1 }]];
  const at = (re, text, i) => { re.lastIndex = i; return re.exec(text); };

  // position de la marque fermante (sinon -1)
  function closing(text, from, mark) {
    for (let i = from; i < text.length;) {
      if (text[i] === "\\") { i += 2; continue; }
      const skip = at(CODE, text, i) || at(RAW, text, i);
      if (skip) { i += skip[0].length; continue; }
      if (text[i] !== mark[0]) { i++; continue; }
      let n = 1;
      while (text[i + n] === mark[0]) n++;
      // « * » seul : une paire « ** » est du gras imbriqué ; sinon la marque est à la fin de la série
      const fits = mark.length === 1 ? n !== 2 : n >= mark.length;
      const end = i + n - mark.length;
      if (fits && end > from && !(mark === "_" && /\w/.test(text[i + n] || ""))) return end;
      i += n;
    }
    return -1;
  }

  function fromMarkdown(text, marks = {}) {
    const runs = [];
    let plain = "";
    const flush = () => { if (plain) runs.push({ t: plain, ...marks }); plain = ""; };
    for (let i = 0; i < text.length;) {
      if (text[i] === "\\" && /[^A-Za-z0-9\s]/.test(text[i + 1] || "")) { plain += text[i + 1]; i += 2; continue; }
      const code = at(CODE, text, i);
      if (code) { flush(); runs.push({ t: code[1] ?? code[2], ...marks, c: 1 }); i += code[0].length; continue; }
      const raw = at(RAW, text, i);
      if (raw) { plain += raw[0]; i += raw[0].length; continue; }

      let found = false;
      for (const [mark, own] of OPEN) {
        const start = i + mark.length;
        if (!text.startsWith(mark, i) || (mark === "*" && /\s/.test(text[start] || " ")) || (mark === "_" && /\w/.test(text[i - 1] || ""))) continue;
        const end = closing(text, start, mark);
        if (end < 0) continue;
        flush();
        runs.push(...fromMarkdown(text.slice(start, end), { ...marks, ...own }));
        i = end + mark.length;
        found = true;
        break;
      }
      if (!found) plain += text[i++];
    }
    flush();
    return runs;
  }

  // émojis du serveur : <:nom:id>, ou <a:nom:id> s'il est animé
  const EMOJI = /(<a?:\w+:\d+>)/;
  function emoji(raw) {
    const [, anim, name, id] = raw.match(/^<(a?):(\w+):(\d+)>$/);
    const img = document.createElement("img");
    img.className = "emo"; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
    img.alt = img.title = `:${name}:`;
    img.src = `https://cdn.discordapp.com/emojis/${id}.${anim ? "gif" : "png"}?size=48`;
    return img;
  }

  // sans aucune marque (agenda .ics) ; un spoil n'y serait pas masqué, son contenu est donc retiré
  const plain = (text) => {
    const runs = fromMarkdown(text || "");
    return runs.map((r, k) => (!r.p ? r.t.replace(/<a?(:\w+:)\d+>/g, "$1") : runs[k - 1]?.p ? "" : "[spoil]")).join("");
  };

  // raccourcit à max caractères sans laisser de marque ouverte (« **gra… »)
  function cut(text, max) {
    if (text.length <= max) return text;
    const runs = fromMarkdown(text);
    for (let keep = max - 1; keep > 0;) {
      let left = keep;
      const part = [];
      for (const r of runs) {
        if (left <= 0) break;
        // un émoji du serveur ou une mention coupé en deux s'afficherait en code : on l'enlève
        part.push({ ...r, t: r.t.length > left ? r.t.slice(0, left).replace(/<[^<>\s]*$/, "") : r.t });
        left -= r.t.length;
      }
      const out = toMarkdown(part).trimEnd();
      if (out.length < max) return `${out}…`;
      keep -= out.length - max + 1;
    }
    return "…";
  }

  // affichage dans une page (jamais de HTML interprété) ; un spoil se découvre au clic, comme sur Discord
  function render(text) {
    const frag = document.createDocumentFragment();
    let spoil = null; // morceaux masqués qui se suivent : un seul bouton
    for (const r of fromMarkdown(String(text ?? ""))) {
      let node = document.createDocumentFragment();
      node.append(...(r.c ? [r.t] : r.t.split(EMOJI).map((x, k) => (k % 2 ? emoji(x) : x))));
      for (const [key, tag] of [["c", "code"], ["i", "em"], ["b", "strong"], ["s", "s"], ["u", "u"], ["p", "span"]]) {
        if (!r[key]) continue;
        const el = document.createElement(tag);
        el.append(node); node = el;
      }
      if (!r.p) { spoil = null; frag.append(node); continue; }
      if (!spoil) {
        spoil = document.createElement("button");
        spoil.type = "button"; spoil.className = "spoil"; spoil.title = "Afficher le texte masqué";
        spoil.addEventListener("click", (e) => { e.preventDefault(); e.currentTarget.classList.toggle("open"); });
        frag.append(spoil);
      }
      spoil.append(node);
    }
    return frag;
  }

  return { toMarkdown, fromMarkdown, plain, cut, render, emoji };
})();

if (typeof module !== "undefined") module.exports = RichText;
