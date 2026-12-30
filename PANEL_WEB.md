# Panel web — jdrcreate.heritagedesmj.fr

Connexion avec Discord, choix du serveur, puis tous les menus (Admin, Gestion, MJ, Joueur, Aide), à déplier. Admin est rangé en deux sous-menus : Configuration et Communauté.
Le panel tourne **dans la même application Node.js que le bot** : mêmes commandes, mêmes contrôles de droits, mêmes annonces.

## Mise en route (une seule fois)

1. **Discord Developer Portal** → ton application → *OAuth2* :
   - ajouter la redirection : `https://jdrcreate.heritagedesmj.fr/auth/callback`
   - copier le **Client Secret** (bouton « Reset Secret » si besoin).
2. **Hostinger** → l'app Node.js → variables d'environnement, ajouter :
   - `DISCORD_CLIENT_SECRET` : le Client Secret ci-dessus
   - `WEB_SESSION_SECRET` : une longue chaîne aléatoire (ex. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `WEB_BASE_URL` : `https://jdrcreate.heritagedesmj.fr` (valeur par défaut)
   - `CLIENT_ID` et `TOKEN` existent déjà ; `PORT` est fourni par Hostinger.
3. Redéployer l'app (Hostinger installe `express`), puis redémarrer. Le journal doit afficher `[WEB] panel web en ligne…`.
4. WordPress : ajouter un lien ou un bouton vers `https://jdrcreate.heritagedesmj.fr` (menu du site, page « Panel »).
   Ne pas l'intégrer en iframe : la connexion Discord et les cookies ne le permettent pas.

Sans `DISCORD_CLIENT_SECRET` ou `WEB_SESSION_SECRET`, le panel reste désactivé et le bot fonctionne comme avant.

## Pages publiques et formulaire de contact

Accessibles sans connexion, avec un lien en bas de toutes les pages :

- `/conditions` : conditions d'utilisation (à indiquer dans *General Information* → *Terms of Service URL*)
- `/confidentialite` : politique de confidentialité (*Privacy Policy URL*)
- `/contact` : formulaire envoyé par mail

Variables d'environnement du formulaire :

- `SMTP_USER` : adresse mail du bot, en entier (envoie et reçoit les messages)
- `SMTP_PASS` : le mot de passe de cette adresse
- `CONTACT_TO` : seulement pour recevoir sur une autre adresse
- `SMTP_HOST` / `SMTP_PORT` : seulement si l'adresse n'est pas chez Hostinger (par défaut `smtp.hostinger.com` / `465`)

L'envoi de mails demande Node.js 20 ou plus récent. Sans ces variables, seul le formulaire est inactif.

## Droits

Calculés par le bot à partir des rôles Discord de la personne, à chaque requête :

| Menu | Qui le voit |
|---|---|
| 👑 Admin | Administrateurs Discord |
| 🛠️ Gestion | Admins + rôles gestionnaires |
| 🎲 MJ | Gestionnaires + MJ (propriétaire ou rôle MJ d'un JDR) — un MJ ne voit que ses JDR |
| 📣 Semaine | Gestionnaires + rôles CM |
| 📖 Aide | Tout le monde (l'aide staff : gestionnaires et CM) |

Les commandes revérifient les droits elles-mêmes : même si quelqu'un contournait l'interface, le serveur refuserait.

## Sécurité

- Scope Discord `identify` uniquement ; le jeton Discord n'est pas conservé.
- Cookie de connexion signé, `HttpOnly`, `Secure`, `SameSite=Lax`, 7 jours.
- Écritures protégées (en-tête personnalisé + contrôle de l'origine), limite de 60 requêtes/minute/personne.
- Le panel ne montre que les serveurs où le bot est présent et dont la personne est membre.

## Ajouter une commande au panel

Toute nouvelle commande du dossier `src/commands/jdr` peut être placée dans un menu : il suffit de l'ajouter dans `src/web/menus.js`
(le formulaire est généré automatiquement depuis les options de la commande).

## Transfert d'un serveur existant

*Admin › Transfert du serveur* (administrateurs Discord uniquement, pas de commande Discord) : associe chaque ancien rôle à un nouveau rôle, aux joueurs ou MJ d'un JDR, ou à un groupe.

- Moteur : `src/utils/transfer.js` ; routes : `src/web/transfer.js` ; page : `public/transfert.js`.
- Les tables `jdr_transfers` et `jdr_transfer_log` se créent toutes seules. La seconde note chaque changement : elle sert à reprendre après une coupure et à annuler.
- Les anciens rôles ne sont jamais retirés ni supprimés par le bot.
