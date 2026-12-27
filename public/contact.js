// Formulaire de contact : envoi au serveur, qui l'expédie par mail
const form = document.getElementById("contact");
const statusBox = document.getElementById("contact-status");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  statusBox.className = "";
  statusBox.textContent = "Envoi en cours…";
  try {
    const res = await fetch("/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "jdr-panel" },
      body: JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Envoi impossible, réessaie plus tard");
    form.hidden = true;
    statusBox.className = "ok";
    statusBox.textContent = "✅ Message envoyé, merci ! La réponse arrivera par mail.";
  } catch (err) {
    statusBox.className = "err";
    statusBox.textContent = `❌ ${err instanceof TypeError ? "Connexion impossible, réessaie dans un instant" : err.message}`;
  } finally {
    button.disabled = false;
  }
});
