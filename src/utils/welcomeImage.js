// Image de bienvenue : un fond, la photo de profil et deux lignes de texte.
// La bibliothèque d'images est facultative : si l'hébergeur ne peut pas l'installer, le bot tourne et le message part sans image.
const path = require("path");
const W = 1000, H = 400;
const FONT = "Accueil";

let canvas;
function lib() {
  if (canvas !== undefined) return canvas;
  try {
    canvas = require("@napi-rs/canvas");
    for (const part of ["latin", "latin-ext", "cyrillic", "greek"]) canvas.GlobalFonts.registerFromPath(path.join(__dirname, "..", "fonts", `alegreya-sans-${part}-800-normal.woff2`), `${FONT} ${part}`);
  } catch (e) { console.log("[ACCUEIL] images indisponibles :", e.message); canvas = null; }
  return canvas;
}
const FAMILY = ["latin", "latin-ext", "cyrillic", "greek"].map(p => `"${FONT} ${p}"`).join(", ");

// dimensions lues dans l'en-tête du JPEG, sans décoder l'image ; null si ce n'en est pas un
function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
// le panel recadre et réduit l'image avant de l'envoyer : tout autre format est refusé
const validBackground = (b) => { const s = Buffer.isBuffer(b) && jpegSize(b); return !!s && s.width === W && s.height === H; };

// la police n'a ni émojis ni idéogrammes : lettres décoratives ramenées à l'alphabet, reste retiré
const printable = (text) => text.normalize("NFKC").replace(/[\uFE00-\uFE0F]/g, "").replace(/[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}\p{N}\p{P}\p{Zs}$+<=>^`|~°€£]/gu, "").replace(/\s+/g, " ").trim();

function night(ctx) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#1a1440"); g.addColorStop(.55, "#3b2478"); g.addColorStop(1, "#0f1030");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) { // étoiles : toujours aux mêmes places
    const r = (k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
    ctx.fillStyle = `rgba(255,255,255,${.15 + r(3) * .55})`;
    ctx.beginPath(); ctx.arc(r(1) * W, r(2) * H, .6 + r(4) * 1.8, 0, Math.PI * 2); ctx.fill();
  }
}

// réduit le texte pour qu'il tienne, puis le coupe s'il est encore trop long
function line(ctx, text, x, y, size, max) {
  const font = (s) => { ctx.font = `800 ${s}px ${FAMILY}`; };
  let s = size;
  for (font(s); s > size * .55 && ctx.measureText(text).width > max; font(s)) s -= 2;
  if (ctx.measureText(text).width > max) {
    const chars = [...text];
    while (chars.length && ctx.measureText(`${chars.join("")}…`).width > max) chars.pop();
    text = `${chars.join("").trim()}…`;
  }
  ctx.fillText(text, x, y);
}

// o : { background (Buffer ou null), avatar (Buffer ou null), name, lines [2], position, color, dark }
async function draw(o) {
  const C = lib();
  if (!C) return null;
  const cv = C.createCanvas(W, H), ctx = cv.getContext("2d");
  if (o.background) ctx.drawImage(await C.loadImage(o.background), 0, 0, W, H); else night(ctx);
  if (o.dark) { ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, W, H); }

  const lines = o.lines.map(printable), some = lines.some(Boolean), middle = o.position === "center";
  const r = middle && some ? 95 : 120;
  const x = middle ? W / 2 : o.position === "left" ? 190 : W - 190, y = middle && some ? 130 : H / 2;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 24;
  ctx.fillStyle = o.color; ctx.beginPath(); ctx.arc(x, y, r + 8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  const avatar = o.avatar && await C.loadImage(o.avatar).catch(() => null);
  if (avatar) ctx.drawImage(avatar, x - r, y - r, r * 2, r * 2);
  else {
    ctx.fillStyle = "#2b2d42"; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `800 ${r}px ${FAMILY}`;
    ctx.fillText((printable(o.name)[0] || "?").toUpperCase(), x, y);
  }
  ctx.restore();

  ctx.shadowColor = "rgba(0,0,0,.85)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 2;
  ctx.textBaseline = "middle"; ctx.textAlign = middle ? "center" : "left";
  const tx = middle ? W / 2 : o.position === "left" ? 350 : 50, max = middle ? W - 80 : W - 400;
  const both = lines[0] && lines[1];
  if (lines[0]) { ctx.fillStyle = "#fff"; line(ctx, lines[0], tx, middle ? (both ? 285 : 310) : both ? H / 2 - 28 : H / 2, 62, max); }
  if (lines[1]) { ctx.fillStyle = o.color; line(ctx, lines[1], tx, middle ? (both ? 345 : 310) : both ? H / 2 + 36 : H / 2, 40, max); }
  return cv.encode("jpeg", 90);
}

module.exports = { W, H, available: () => !!lib(), validBackground, jpegSize, printable, draw };
