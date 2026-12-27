// ==================================================
// Formulaire de contact : envoie un mail (rien n'est enregistré en base)
//   SMTP_USER  : adresse mail du bot (envoie et reçoit les messages)
//   SMTP_PASS  : son mot de passe
//   CONTACT_TO : pour recevoir sur une autre adresse (défaut : SMTP_USER)
//   SMTP_HOST / SMTP_PORT : défaut smtp.hostinger.com / 465
// Sans SMTP_USER et SMTP_PASS, le formulaire répond qu'il n'est pas disponible ; le reste fonctionne.
// ==================================================
const { SMTP_USER, SMTP_PASS } = process.env;
const HOST = process.env.SMTP_HOST || "smtp.hostinger.com";
const PORT = Number(process.env.SMTP_PORT) || 465;
const TO = process.env.CONTACT_TO || SMTP_USER;

const SUBJECTS = ["Question sur le bot", "Signaler un problème", "Mes données personnelles", "Autre"];
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/; // une seule adresse, simple
const UNAVAILABLE = "Le formulaire est indisponible pour le moment, contacte-nous sur notre serveur Discord";

let transport = null;
function mailer() {
  // chargé au premier envoi : un souci avec cette bibliothèque ne doit pas empêcher le bot de démarrer
  return transport || (transport = require("nodemailer").createTransport({
    host: HOST, port: PORT, secure: PORT === 465, requireTLS: PORT !== 465,
    // Google affiche le mot de passe d'application avec des espaces
    auth: { user: SMTP_USER, pass: HOST === "smtp.gmail.com" ? SMTP_PASS.replace(/\s/g, "") : SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
  }));
}

const line = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, max);

module.exports = function contactRoute(app, { limiter, baseUrl }) {
  if (!SMTP_USER || !SMTP_PASS) console.log("[CONTACT] formulaire inactif : SMTP_USER ou SMTP_PASS manquant");
  const byIp = limiter(5, 3600000);    // par adresse IP et par heure
  const total = limiter(100, 86400000); // en tout par jour : protège la boîte mail

  app.post("/contact", async (req, res) => {
    const origin = req.headers.origin;
    if (req.headers["x-requested-with"] !== "jdr-panel" || (origin && origin !== baseUrl)) {
      return res.status(403).json({ error: "Requête refusée" });
    }

    const b = req.body || {};
    if (b.site) return res.json({ ok: true }); // champ invisible rempli : robot, rien n'est envoyé

    const name = line(b.name, 80), email = line(b.email, 200);
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (!name) return res.status(400).json({ error: "Indique ton nom ou ton pseudo" });
    if (!EMAIL.test(email)) return res.status(400).json({ error: "Adresse mail invalide" });
    if (!SUBJECTS.includes(b.subject)) return res.status(400).json({ error: "Choisis un sujet" });
    if (message.length < 10 || message.length > 4000) return res.status(400).json({ error: "Le message doit faire entre 10 et 4000 caractères" });

    if (!SMTP_USER || !SMTP_PASS) return res.status(503).json({ error: UNAVAILABLE });
    if (byIp(req.ip)) return res.status(429).json({ error: "Trop de messages envoyés, réessaie dans une heure" });
    if (total("jour")) return res.status(429).json({ error: UNAVAILABLE });

    try {
      await mailer().sendMail({
        from: { name: "JDR Creator", address: SMTP_USER },
        to: TO,
        replyTo: { name, address: email }, // « Répondre » écrit directement à la personne
        subject: `[JDR Creator] ${b.subject} — ${name}`,
        text: `Nom : ${name}\nMail : ${email}\nSujet : ${b.subject}\n\n${message}\n\n—\nEnvoyé depuis ${baseUrl}/contact`
      });
      res.json({ ok: true });
    } catch (err) {
      console.log("[CONTACT] envoi impossible :", err.code || "", err.message);
      res.status(502).json({ error: UNAVAILABLE });
    }
  });
};
