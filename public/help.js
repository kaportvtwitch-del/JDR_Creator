"use strict";
// ==================================================
// Aide du panel (#/aide) : même organisation que le panel, avec les explications.
// Les menus, sous-menus et commandes viennent de /help.json (donc de src/web/menus.js) :
// un nouveau sous-menu apparaît tout seul ; ajoute son texte dans HELP_SECTIONS (clé « menu/sousmenu »).
// Chargé avant app.js, dont il utilise h() et md().
// ==================================================
const HELP_LEVELS = {
  admin: "Administrateurs Discord",
  staff: "Admins et rôles gestionnaires",
  mj: "Gestionnaires et MJ (un MJ ne voit que ses JDR)",
  mjfull: "Gestionnaires et MJ (hors MJ secondaires)",
  mjowner: "Gestionnaires et MJ propriétaire du JDR",
  cm: "Gestionnaires et rôles CM",
  week: "Gestionnaires, CM, MJ et joueurs",
  player: "Joueurs d’un JDR",
  recrut: "Spectateurs, joueurs, équipe et membres qui voient le forum des JDR ; tous les membres si la liste des recrutements est affichée sur un site",
  ticket: "Rôles qui gèrent les tickets (choisis dans Admin › Communauté › Tickets) et admins",
  all: "Tout le monde"
};

const HELP_MENUS = {
  admin: "La configuration du serveur. À faire une fois à l’installation, puis de temps en temps. **Configuration** règle le bot (rôles, accueil, site, logs, transfert) ; **Communauté** règle ce que voient les membres (notifications, planning, forum, réseaux, messages, tickets, vocaux temporaires).",
  staff: "La vie du serveur au quotidien : les JDR, toutes les sessions, les streamers et les styles.",
  mj: "La gestion de ses parties : sessions, joueurs, groupes, présentation et rappels.",
  semaine: "Tes sessions, tes réponses, le planning et le journal des parties.",
  recrut: "Les JDR qui cherchent des joueurs.",
  tickets: "Les demandes des membres : celles en cours et les conversations archivées.",
  aide: "L’aide courte du bot, la même que sur Discord."
};

const HELP_SECTIONS = {
  "admin/roles": {
    but: "Dire au bot qui a le droit de faire quoi, et quels rôles voient les salons des JDR.",
    actions: [
      "**Rôles gestionnaires** : ils gèrent tous les JDR (menu Gestion) et voient leurs salons.",
      "**Rôle MJ automatique** : un rôle commun donné aux MJ principaux et secondaires.",
      "**Rôles staff et modérateurs** : ils voient les salons de tous les JDR, sans droit en plus dans le panel.",
      "**Rôles CM** : ils consultent le planning de la semaine, en lecture seule.",
      "**Rôles spectateurs** : ils lisent les salons des JDR et rejoignent les vocaux.",
      "**Synchroniser les salons** : réapplique ces accès aux JDR déjà créés."
    ],
    bon: ["Après avoir modifié les permissions d’un de ces rôles sur Discord, relance la synchronisation.", "La synchronisation garde les accès des spectateurs choisis par les MJ dans **Accès aux salons**."]
  },
  "admin/permmj": {
    but: "Choisir ce que les MJ peuvent faire dans la catégorie de leur JDR.",
    actions: ["Coche les permissions à donner aux MJ.", "**Enregistrer et synchroniser** les applique à tous les JDR ; les nouveaux les reçoivent aussi."],
    bon: ["Le bot doit avoir le droit « Gérer les rôles » et ne peut donner que les droits qu’il possède.", "Décocher retire l’autorisation dans la catégorie et ses salons.", "« Administrateur » n’est jamais proposé et « Voir le salon » reste actif.", "**Gérer les permissions** est décochée au départ : elle laisserait un MJ couper l’accès du staff. Les MJ règlent leurs joueurs, groupes et spectateurs dans MJ › Accès aux salons."]
  },
  "admin/forum": {
    but: "Présenter chaque JDR dans un sujet d’un salon forum, avec des tags de statut et de style.",
    actions: ["Choisis le salon forum.", "Utilise la mise à jour des sujets pour créer ou rafraîchir ceux des JDR existants."],
    bon: ["Changer de forum supprime les sujets créés par le bot dans l’ancien.", "Les tags ajoutés à la main sont conservés."]
  },
  "admin/fichesmj": {
    but: "Choisir où les fiches des MJ s’affichent sur Discord.",
    actions: [
      "**Bouton « Le MJ »** : sous la présentation de chaque JDR, dans le forum des JDR. Un bouton par MJ, secondaires compris.",
      "**Sujet qui réunit tous les MJ** : choisis un forum, ou laisse le bot en créer un. Tu écris le titre et le texte du message.",
      "Un clic sur un bouton affiche la fiche, visible seulement par la personne qui a cliqué."
    ],
    bon: ["Seuls les MJ qui ont rempli leur fiche ont un bouton.", "Le sujet est verrouillé et se met à jour tout seul : nouveau MJ, nouveau groupe, fiche modifiée…", "Changer de forum ou désactiver le sujet supprime l’ancien.", "Pour une page « Nos MJ » sur ton site, active les fiches dans **Intégration site/Discord**."]
  },
  "admin/calendrier": {
    but: "Relier le bot à Discord et à ton site : publier le calendrier et la liste des JDR dans un salon, et afficher le calendrier, les JDR, les recrutements, les streamers et les fiches des MJ sur un site.",
    actions: [
      "**Calendrier des sessions** : le mois en cours et le suivant, dans le salon choisi.",
      "**Liste des JDR par style** : nom, MJ et descriptif de chaque JDR.",
      "**Calendrier sur un site** : un code à coller sur ton site, avec ou sans les descriptions. Les visiteurs peuvent y ajouter les sessions à leur agenda (.ics).",
      "**Liste des JDR sur un site** : tous les JDR, à filtrer par statut et par style ; un clic ouvre la fiche avec le statut, la description et les sessions jouées.",
      "**JDR qui recrutent sur un site** : seulement les recrutements ouverts ; « Je postule » mène à la connexion Discord puis à la page des recrutements.",
      "**Streamers sur un site** : les streamers suivis par le bot, avec leur photo et un lien vers leur chaîne. Pendant un live de jeu de rôle, un cadre rouge et le titre du live s’affichent, selon les mêmes règles que l’annonce Discord : bonne catégorie et terme dans le titre ou les tags.",
      "**Fiches des MJ sur un site** : photo, présentation, JDR et groupes des MJ qui ont rempli leur fiche et accepté de la montrer sur le site.",
      "**Rôles Discord pour le site** : un lien qui donne à ton site le nom des rôles du serveur, pour régler qui peut le gérer. Il ne montre aucun membre."
    ],
    bon: ["Les messages Discord se mettent à jour tout seuls.", "Depuis `/jdr_panel`, ce menu règle seulement les salons Discord : les liens pour un site se créent ici.", "Sur WordPress, colle le code dans un bloc « HTML personnalisé ».", "Les listes s’activent séparément, et une liste réactivée garde le même lien.", "Tant que la liste des recrutements est active, tous les membres du serveur peuvent postuler depuis le panel.", "« Nouveau lien » rend l’ancien code d’intégration inutilisable."]
  },
  "admin/planning": {
    but: "Publier automatiquement le planning des sessions dans un salon, une fois par semaine.",
    actions: [
      "Choisis le jour, l’heure (heure de Paris) et le salon.",
      "Choisis la semaine publiée : en cours (S) ou suivante (S+1).",
      "**Publier maintenant** : envoie tout de suite le planning avec le réglage enregistré."
    ],
    bon: ["Les descriptifs de toutes les sessions sont publiés : choisis le salon en conséquence.", "Si le bot est arrêté plus d’une heure au moment prévu, l’envoi de la semaine est sauté."]
  },
  "admin/notifs": {
    but: "Choisir où et qui le bot prévient au début d’une session ou d’un live Twitch.",
    actions: [
      "**Salon des notifications** : reçoit « Session en cours ! » et les lives.",
      "**Rôles notifiés** : un pour les lives, un pour les débuts de session, un pour l’ouverture d’un recrutement, un pour les réseaux sociaux (flux RSS).",
      "**Boutons pour prendre ces rôles** : compose le message dans Admin › Communauté › Messages du bot, avec un bouton rôle « Classique » par notification.",
      "**Terme recherché** : le mot que le titre ou les tags d’un live doivent contenir."
    ],
    bon: ["Sans salon défini, aucune de ces annonces n’est envoyée. Les flux RSS ont chacun leur salon.", "Le rôle mentionné doit être mentionnable, ou le bot autorisé à mentionner tous les rôles."]
  },
  "admin/rss": {
    but: "Annoncer automatiquement sur Discord les nouveaux articles d’un site.",
    actions: [
      "Colle l’adresse du **flux RSS** (ou celle du site, s’il annonce son flux), choisis le salon puis **Ajouter le flux**. 5 flux au maximum par serveur.",
      "**Phrase d’annonce** : le texte placé au-dessus de l’article.",
      "**Mentionner le rôle réseaux sociaux** : à activer flux par flux. Le rôle se choisit dans Admin › Communauté › Notifications.",
      "**Envoyer un test** publie le dernier article dans le salon, sans mention."
    ],
    bon: ["Les nouveaux articles sont annoncés en une dizaine de minutes, une seule fois chacun.", "Les articles déjà en ligne à l’ajout, ou parus pendant une pause, ne sont pas annoncés.", "Au plus 5 articles sont annoncés à la fois : les plus récents.", "Le bot doit pouvoir voir le salon, y écrire et y intégrer des liens."]
  },
  "admin/reseaux": {
    but: "Prévenir les membres quand un compte YouTube, Instagram ou TikTok publie quelque chose.",
    actions: [
      "**YouTube** : colle le lien de la chaîne, son @pseudo ou son identifiant.",
      "**Instagram et TikTok** : ces réseaux ne laissent pas un bot lire un compte. Crée un lien RSS pour le compte avec un service comme RSS.app, puis colle-le.",
      "Pour chaque compte, choisis le **salon**, le **rôle à mentionner** (ou aucun) et la **phrase d’annonce**. 10 comptes au maximum par serveur.",
      "**Envoyer un test** publie la dernière publication dans le salon, sans mention."
    ],
    bon: ["Les nouvelles publications sont annoncées en une dizaine de minutes pour YouTube ; pour les autres, ajoute le délai du service qui crée le lien.", "Ce qui est déjà en ligne à l’ajout, ou paru pendant une pause, n’est pas annoncé.", "Si le lien YouTube n’est pas reconnu, colle l’identifiant de la chaîne : sur sa page, « …plus », **Partager la chaîne**, **Copier l’ID de la chaîne**.", "YouTube coupe parfois sa liste pendant quelques heures : le bot réessaie tout seul et annonce ensuite."]
  },
  "admin/message": {
    but: "Composer, publier et mettre à jour les messages du bot (règlement, annonces…).",
    actions: [
      "Choisis **Nouveau message** ou une sauvegarde, donne un nom et un salon.",
      "Sélectionne du texte puis clique : gras, italique, souligné, barré, encadré ou spoil.",
      "**# Insérer un salon** ajoute un salon cliquable à l’endroit du curseur.",
      "Active l’**embed** si besoin, ajoute des boutons **rôle** et des boutons **lien**, avec le texte de ton choix (sans texte, un bouton rôle affiche le nom du rôle).",
      "Pour chaque bouton rôle : **Classique** (un clic donne le rôle, un autre le retire, idéal pour les notifications) ou **Rôle unique** (le rôle est donné et le membre ne peut pas le retirer, idéal pour un règlement).",
      "**Enregistrer** garde le brouillon ; **Envoyer** publie ; **Mettre à jour** modifie le message déjà publié."
    ],
    bon: ["2000 caractères maximum, 4096 en embed.", "Les rôles à pouvoirs sont exclus ; le rôle du bot doit être au-dessus des rôles proposés.", "**Retirer de Discord** garde la sauvegarde, **Supprimer** efface les deux."]
  },
  "admin/accueil": {
    but: "Accueillir les nouveaux membres et annoncer les départs.",
    actions: [
      "**Message de bienvenue** : active-le et choisis son salon. La mention, l’embed et l’image s’activent séparément.",
      "**Texte** : les boutons au-dessus ajoutent le membre, le nom du serveur, le nombre de membres ou un **salon** cliquable, par exemple celui du règlement.",
      "**Image** : choisis un fond, la place de la photo de profil et deux lignes de texte. L’aperçu utilise ta photo.",
      "**Message de départ** : un texte dans le salon de ton choix, avec si tu veux une image. Elle a son propre fond et ses propres lignes.",
      "**Envoyer un essai** publie le message avec ton compte. **Enregistrer** applique les réglages."
    ],
    bon: ["Choisis un salon visible par les nouveaux membres : la page prévient si ce n’est pas le cas.", "Les bots ne sont pas annoncés.", "Si beaucoup de membres arrivent en même temps, certains messages partent sans image.", "Si un autre bot accueille déjà les membres, désactive son message pour éviter les doublons."]
  },
  "admin/tickets": {
    but: "Permettre aux membres de contacter l’équipe en privé, avec un salon par demande.",
    actions: [
      "**L’équipe** : choisis les rôles qui gèrent les tickets, et le rôle à mentionner à chaque ouverture.",
      "**Les sujets** : jusqu’à 25 choix dans le menu, avec émoji, description et, si besoin, un rôle à mentionner différent.",
      "**Le message** : son salon, son titre, son texte et sa couleur.",
      "**Le ticket** : la catégorie des salons, le message d’accueil et le nombre de tickets ouverts par membre.",
      "**Les archives** : la durée de conservation, et un salon facultatif qui reçoit un résumé et une copie des fichiers.",
      "**Enregistrer et publier** envoie le message. Ensuite, chaque enregistrement le met à jour."
    ],
    bon: ["Le bot doit pouvoir lire les messages pour les archiver : active **Message Content Intent** dans le portail Discord (Bot › Privileged Gateway Intents). La page prévient si c’est à faire.", "Dans un ticket, l’équipe a quatre boutons : **Prendre en charge**, **Fil de l’équipe**, **Ajouter ou retirer** un membre et **Fermer**. La personne qui l’a ouvert peut aussi le fermer.", "Le fil de l’équipe est invisible pour la personne qui a ouvert le ticket. Ne la mentionne pas dedans : Discord l’y ajouterait.", "Sans salon d’archives, les fichiers et captures sont perdus à la fermeture. Le texte est toujours gardé.", "Si le salon d’un ticket est supprimé à la main, sa conversation n’est pas archivée : utilise **Fermer**."]
  },
  "admin/vocaux": {
    but: "Laisser chaque membre créer son propre vocal, supprimé tout seul quand il est vide.",
    actions: [
      "**Ajouter un hub** : choisis un salon vocal existant, ou laisse le bot en créer un.",
      "Choisis la catégorie des vocaux créés, leur nom, leur nombre de places et s’ils sont fermés au départ.",
      "Un membre rejoint le hub : son vocal est créé, il y est déplacé, et un panneau de gestion apparaît dans la discussion du vocal.",
      "**Boutons du panneau** : ouvrir ou fermer, masquer, changer le nom ou les places, **Liste blanche**, **Bloquer**, **Micro**, **Expulser**, **Donner la gestion**. Si la personne qui gère est partie, un membre présent peut **Reprendre la gestion**."
    ],
    bon: ["Les vocaux créés reprennent les permissions du hub : règle-les sur ce salon.", "Les membres qui peuvent gérer les salons peuvent aussi utiliser le panneau. L’équipe du serveur ne peut être ni bloquée, ni expulsée, ni rendue muette.", "Un micro coupé l’est seulement dans ce vocal : il est rendu dès que la personne va ailleurs.", "Discord limite à 2 changements de nom toutes les 10 minutes.", "Si un autre bot gère déjà des vocaux temporaires, désactive-le avant ou utilise un autre salon."]
  },
  "tickets/ouverts": {
    but: "Voir les demandes en cours et qui s’en occupe.",
    actions: ["**Ouvrir dans Discord** mène au salon du ticket."],
    bon: ["On répond et on ferme un ticket dans son salon Discord."]
  },
  "tickets/archives": {
    but: "Relire les tickets fermés, y compris le fil de l’équipe.",
    actions: ["Cherche par numéro, pseudo, sujet ou titre.", "**Lire** affiche toute la conversation.", "**Supprimer l’archive** l’efface définitivement (admins)."],
    bon: ["Les archives sont effacées toutes seules après la durée choisie dans Admin › Communauté › Tickets.", "Les messages supprimés avant la fermeture n’y figurent pas."]
  },
  "admin/logs": {
    but: "Garder une trace de ce qui est fait sur le serveur, avec le bot ou à la main dans Discord : qui, quoi et quand.",
    actions: ["Choisis le salon qui reçoit les logs, ou **Logs désactivés**.", "Chaque log indique **qui** a fait l’action, **quand**, et si c’était depuis Discord ou le panel. Pour un message du bot, il donne aussi le salon et le lien.", "Active ou coupe chaque rubrique : JDR, rôles, sessions, joueurs, profil, journal, réglages, tickets, messages, rôles pris par les membres, vocaux temporaires.", "**Fait à la main dans Discord** : salons, rôles, modération et réglages du serveur ont chacun leur interrupteur.", "**Enregistrer** envoie un message de confirmation dans le salon."],
    bon: ["Choisis un salon réservé à ton équipe.", "Seules les actions réussies sont notées.", "Pour les actions à la main, le bot a besoin de la permission **Voir les logs du serveur**. Plusieurs actions d’affilée de la même personne sont regroupées dans un seul message.", "Les actions des autres bots, les pseudos changés par les membres eux-mêmes et le déplacement d’un salon ou d’un rôle dans la liste ne sont pas notés.", "Le contenu des tickets n’est jamais recopié dans les logs, seulement le sujet, le titre et la raison de fermeture : lis la conversation dans **Tickets › Archives**.", "Couper ou déplacer les logs laisse une trace dans l’ancien salon."]
  },
  "admin/transfert": {
    but: "Installer le bot sur un serveur déjà actif : donner les nouveaux rôles à ceux qui ont les anciens, sans passer membre par membre.",
    actions: [
      "Crée d’abord tes JDR et leurs groupes, avec les boutons en haut de la page.",
      "Pour chaque ancien rôle, choisis ce qu’il devient : un rôle existant, un **nouveau rôle**, les **joueurs** ou les **MJ** d’un JDR, ou un **groupe**. **Garder ce rôle** lui donne seulement une fonction dans le bot. **Supprimer ce rôle** l’efface du serveur sans rien donner à la place.", "**Retirer et supprimer les anciens rôles** (option en bas) : chaque membre reçoit le nouveau rôle, puis l’ancien est supprimé.",
      "**Fonction dans le bot** : spectateur, staff, modérateur, CM, gestionnaire ou rôle notifié.",
      "**Salons existants** : renomme un salon ou range-le dans un JDR, il garde ses messages.",
      "**Simuler** montre tout ce qui va changer, sans rien modifier. **Lancer le transfert** l’applique."
    ],
    bon: ["Un ancien rôle est gardé si un membre n’a pas reçu le nouveau, si un accès n’a pas pu être recopié ou s’il sert encore au bot. La raison est affichée, et **Relancer** termine le travail.", "Si ton site donne des droits selon les rôles Discord, ajoute-y les nouveaux rôles avant de lancer.", "Le rôle du bot doit être au-dessus de tous les rôles à donner.", "Le transfert continue si tu fermes la page et reprend après un redémarrage du bot.", "**Tout annuler** remet le dernier transfert à zéro. Les rôles supprimés par le bot sont recréés et rendus à leurs membres, avec un nouvel identifiant. Ce n’est plus possible si tu supprimes toi-même un ancien rôle."]
  },
  "staff/jdr": {
    but: "Voir, créer et supprimer les JDR du serveur.",
    actions: [
      "**Créer un JDR** : crée les rôles MJ et joueurs, une catégorie privée et les salons annonces, général et vocal.",
      "**Propriétaire** : transfère le JDR à un autre MJ.",
      "**Historique** : les sessions d’une année, avec le total.",
      "**Supprimer** : efface les salons, les rôles et les données du JDR."
    ],
    bon: ["La suppression est définitive, sessions passées comprises."]
  },
  "staff/sessions": {
    but: "Planifier et corriger les sessions de tous les JDR.",
    actions: ["Filtre par JDR.", "Ajoute, modifie ou supprime une session.",
      "**Sondage de date** : titre, description, durée et 2 à 10 dates ajoutées une à une (✕ pour en retirer une). Les joueurs votent sur Discord ou dans le panel (Joueur, Mes sessions).",
      "**Valider un sondage** : ✅ à côté d’une date, puis Confirmer, crée la session. « Autre date » permet d’en choisir une hors sondage, « Annuler » ferme le sondage.",
    ],
    bon: ["Chaque changement est annoncé aux joueurs.", "Si un joueur est déjà pris, le conflit est signalé et un bouton permet de forcer.", "Les annonces ont des boutons Présent, Absent, Peut-être, avec la liste des réponses ; décoche la case à la création pour les retirer.", "Changer la date d’une session remet les réponses à zéro.", "Les votes d’un sondage ne comptent pas comme présences."]
  },
  "staff/evenements": {
    but: "Ajouter au calendrier ce qui n’est pas une partie : salon, convention, soirée, assemblée…",
    actions: ["**Ajouter un événement** : titre, lieu, début, fin et description. Le lieu et la description sont facultatifs.", "**Créer aussi un événement Discord** : il s’affiche dans les événements du serveur. Tu peux choisir un **salon vocal**.", "**Annoncer** : un message part dans le salon choisi, et un autre si tu supprimes l’événement.", "**Sondage de date** : propose 2 à 10 dates. Les membres votent avec les boutons du message, puis tu valides une date et l’événement est créé.", "**Événement privé** 🔒 : choisis le rôle concerné et le salon des messages. Seuls les membres de ce rôle voient l’événement dans leur calendrier.", "**Rappels** 24 h et 1 h avant, avec ou sans événement Discord.", "**Rôle à mentionner** dans ces messages : un rôle au choix, les spectateurs, ou personne.", "Modifie ou supprime un événement à venir : l’événement Discord suit."],
    bon: ["Il apparaît avec les sessions, marqué 🎪, dans le calendrier Discord, la Semaine, le planning, l’export .ics et sur ton site.", "Tout le monde peut voir un événement public, description comprise. Le calendrier public la masque si l’affichage des descriptions y est coupé.", "Sans salon choisi, les messages partent dans celui des notifications (Admin › Communauté › Notifications).", "Un événement privé n’apparaît ni sur le site, ni dans le calendrier Discord, ni dans le planning de la semaine. Les membres du rôle le voient dans la Semaine du panel web et dans leur export .ics téléchargé. Les gestionnaires voient tous les événements dans ce menu.", "Avec un événement Discord privé, choisis un salon vocal que seul ce rôle peut voir. Discord montre l’événement à tous ceux qui voient le salon.", "Un sondage privé n’accepte que les votes du rôle concerné.", "Le bot a besoin de la permission « Gérer les événements » pour créer un événement Discord.", "Avec un salon vocal, c’est à toi de démarrer l’événement dans Discord le moment venu.", "Il n’a ni joueurs ni présences, et ne bloque aucun créneau.", "7 jours maximum. Il s’affiche au jour du début.", "Aussi dans Discord : panel, Gestion, Événements."]
  },
  "staff/annonces": {
    but: "Choisir les chaînes Twitch surveillées.",
    actions: ["Ajoute un streamer avec son pseudo ou le lien de sa chaîne.", "Retire ceux que tu ne veux plus suivre."],
    bon: ["Un live est annoncé une fois s’il est dans la catégorie « Tabletop RPGs » et contient le terme recherché.", "Le salon, le terme et le rôle mentionné se règlent dans Admin › Communauté › Notifications."]
  },
  "staff/styles": {
    but: "Gérer les genres proposés aux JDR (fantasy, horreur…).",
    actions: ["Ajoute un style avec une émote et un nom.", "Supprime un style inutile."],
    bon: ["16 styles maximum.", "Les JDR d’un style supprimé repassent « sans style »."]
  },
  "mj/sessions": {
    but: "Planifier les parties de tes JDR.",
    actions: [
      "**Ajouter** : titre, date (heure de Paris), durée de 1 h à 24 h (par quart d’heure) et description (gras, italique, spoil… avec les boutons).",
      "**N° de session** : proposé automatiquement, à la suite du dernier (un compteur par JDR, ou par groupe s’il y en a). Pour un JDR déjà commencé, saisis le bon numéro la première fois, par exemple 47 : les suivantes partiront de là.",
      "**Modifier ou supprimer** avec les boutons de la ligne ; le n° se corrige aussi ici.",
      "Si le JDR a des groupes, choisis le groupe concerné ou « Tous les joueurs ».",
      "**Sondage de date** : titre, description, durée et 2 à 10 dates ajoutées une à une (✕ pour en retirer une). Les joueurs votent sur Discord ou dans le panel (Joueur, Mes sessions).",
      "**Valider un sondage** : ✅ à côté d’une date, puis Confirmer, crée la session. « Autre date » permet d’en choisir une hors sondage, « Annuler » ferme le sondage.",
    ],
    bon: ["L’annonce part dans le salon d’annonces du JDR.", "Si un joueur est déjà pris, le conflit est signalé et un bouton permet de forcer.", "Les annonces ont des boutons Présent, Absent, Peut-être, avec la liste des réponses ; décoche la case à la création pour les retirer.", "Changer la date d’une session remet les réponses à zéro.", "Les votes d’un sondage ne comptent pas comme présences."]
  },
  "mj/joueurs": {
    but: "Gérer qui participe à un JDR.",
    actions: ["Choisis le JDR.", "Ajoute ou retire un joueur : son rôle Discord suit, et donc son accès aux salons."]
  },
  "mj/groupes": {
    but: "Séparer les joueurs d’un même JDR, par exemple pour deux campagnes en parallèle.",
    actions: ["Crée un groupe et coche ce que tu veux : **salon texte** privé, **vocal** privé, **fil** privé dans le salon général du JDR.", "Ajoute-y des joueurs : s’ils ne sont pas encore dans le JDR, ils y sont ajoutés."],
    bon: ["Chaque groupe a son rôle, mentionné pour ses sessions.", "Le fil est réservé au groupe et aux MJ : le bot y ajoute et en retire les joueurs. Supprimer le groupe supprime aussi son fil et ses salons.", "**Relier un fil existant** : pour un fil déjà créé à la main dans un salon du JDR. Il garde ses messages, même si le groupe est supprimé.", "20 groupes maximum par JDR."]
  },
  "mj/recrutement": {
    but: "Ouvrir ou fermer le recrutement d’un JDR, régler les places et traiter les candidatures.",
    actions: [
      "Choisis un JDR, puis un groupe s’il en a.",
      "**Interrupteur** : ouvre ou ferme le recrutement, groupe par groupe. Les MJ secondaires peuvent le faire pour les groupes ; sans groupe, c’est réservé au MJ principal ou à un gestionnaire.",
      "**Ouvert par** : le nom du MJ qui a ouvert le groupe ; il reçoit les candidatures de ce groupe.",
      "**Places** : saisis le nombre par JDR ou par groupe.",
      "**Notifications** : MP, salon de la catégorie ou sujet du forum. Elles vont au MJ qui a ouvert le groupe, mentionné si c’est un salon ou le forum (le message de présentation n’est pas recopié dans le forum).",
      "**Valider** : envoie le statut et les places ; rien ne change avant ce clic.",
      "**Candidatures** : accepte (dans un groupe s’il y en a) ou refuse, ici ou depuis le message privé du bot."
    ],
    bon: [
      "Chaque groupe ouvert a son bouton « Je postule » sur la fiche et sa propre annonce, supprimée à la fermeture.",
      "Si c’est complet, les candidatures restent en liste d’attente : à toi de les accepter quand une place se libère.",
      "Les MJ secondaires gèrent les places et les candidatures.",
      "Le forum des JDR doit être défini, et le bot doit pouvoir y épingler des messages."
    ]
  },
  "mj/journal": {
    but: "Garder la mémoire de la campagne : un résumé après chaque session.",
    actions: [
      "À la fin d’une session, le bot envoie un message privé au MJ qui l’a créée : **Écrire le résumé** ou **Demander à un joueur**.",
      "**Demander à un joueur** publie la demande, avec une mention, dans le salon d’annonces du JDR.",
      "Un résumé écrit par un joueur t’est envoyé pour **Publier** ou **Modifier**.",
      "**Où recevoir mes messages** : MP ou salon de la catégorie, choisi par chaque MJ pour chaque JDR (journal uniquement). Pour les MP, autorise les messages privés du serveur.",
      "**Interrupteurs** : active ou coupe le message privé pour le JDR, groupe par groupe (activé par défaut).",
      "Ici : choisis le salon (sujet du forum ou salon de la catégorie), active le rappel, puis Valider. Le résumé se met en forme avec les boutons (gras, italique, spoil…).",
      "Tu peux aussi écrire, corriger ou supprimer un résumé ; avec des groupes, choisis celui qu’il concerne. Le **n° de session** proposé est celui de la dernière partie jouée, tu peux le changer.",
      "Le rappel d’un groupe reprend son dernier résumé, ou un plus récent destiné à tous les joueurs."
    ],
    bon: ["Les MJ secondaires ont les mêmes accès.", "La note privée n’est jamais publiée.", "La visibilité des résumés dépend des permissions du salon choisi."]
  },
  "mj/acces": {
    but: "Choisir ce que tes joueurs, tes groupes et les spectateurs peuvent faire dans les salons de ton JDR.",
    actions: [
      "**Salon à régler** : un seul salon, ou **Toute la catégorie** pour en régler plusieurs d’un coup.",
      "Active ou coupe : voir, écrire, répondre dans les fils, créer des fils, se connecter, parler.",
      "**Toute la catégorie** : les salons cochés prennent tous ces réglages. Les salons privés 🔒 sont décochés au départ."
    ],
    bon: ["Le staff, les modérateurs et les MJ gardent toujours leurs accès.", "Un droit donné aux joueurs vaut aussi pour les groupes : pour réserver un salon à un groupe, coupe-le aux joueurs.", "Un fil suit les réglages de son salon.", "Page réservée au MJ principal et aux gestionnaires."]
  },
  "mj/mj2": {
    but: "Te faire aider par un autre MJ.",
    actions: ["Ajoute ou retire un MJ secondaire."],
    bon: ["Il gère les joueurs, les groupes et les sessions, mais pas le profil, les rappels ni le salon d’annonces."]
  },
  "mj/fiche": {
    but: "Te présenter aux joueurs : ta photo, ton texte et tes JDR.",
    actions: ["**Photo** : enregistrée dès que tu la choisis. Sans photo, ta photo de profil Discord est utilisée.", "**Présentation** : ton style de jeu, tes univers… 1 000 caractères, avec mise en forme.", "**Montrer aussi cette fiche sur le site** : à couper si tu veux la garder sur Discord."],
    bon: ["Tes JDR, tes groupes et les JDR où tu es MJ secondaire s’ajoutent tout seuls.", "Pour retirer ta fiche, vide le texte et retire la photo.", "Les gestionnaires peuvent modifier la fiche de n’importe quel MJ."]
  },
  "mj/profil": {
    but: "La fiche de présentation de ton JDR, reprise dans la liste des JDR et le forum.",
    actions: ["**Style** et **description** : sélectionne du texte puis clique sur gras, italique, souligné, barré, encadré ou spoil.", "**Statut** : en cours ou à venir.", "**Recrutement** : ouvert ou fermé.", "**Image du JDR** : un logo ou une illustration, pour la fiche du forum et le site."],
    bon: ["Le style change l’émote de la catégorie Discord (Discord limite à 2 renommages par 10 minutes).", "La description est limitée à 400 caractères, mise en forme comprise (le compteur le montre).", "**Sessions déjà jouées** : calculé d’après le n° de la dernière session terminée, par groupe s’il y en a."]
  },
  "mj/rappels": {
    but: "Prévenir tes joueurs avant les sessions.",
    actions: ["Active ou coupe les rappels envoyés 24 h et 1 h avant.", "Choisis le salon d’annonces du JDR."],
    bon: ["Les rappels sont activés par défaut.", "Sans salon choisi, le bot en cherche un dont le nom contient « annonces » dans la catégorie du JDR.", "Un MJ choisit un salon de sa catégorie ; un gestionnaire, n’importe lequel."]
  },
  "semaine/mes_sessions": {
    but: "Répondre aux sessions et aux sondages de tes JDR.",
    actions: ["**Sessions** : choisis Présent, Absent ou Peut-être.", "**Sondages de date** : clique sur toutes les dates qui te conviennent, reclique pour retirer."],
    bon: ["Une seule réponse par personne : celle donnée sur Discord s’affiche ici, et la changer met à jour l’annonce sur Discord.", "Si le MJ déplace une session, les réponses repartent de zéro."]
  },
  "recrut/ouverts": {
    but: "Voir les JDR qui recrutent et postuler.",
    actions: ["Clique sur **Je postule** et présente-toi si tu veux.", "Le MJ accepte ou refuse, et le bot te prévient en message privé."],
    bon: ["S’il n’y a plus de place, ta candidature passe en liste d’attente.", "Visible par les spectateurs, les joueurs, l’équipe et les membres qui voient le forum des JDR ; par tous les membres si la liste est affichée sur un site.", "Autorise les messages privés du serveur pour recevoir la réponse."]
  },
  "semaine/journal_joueur": {
    but: "Relire les résumés des parties.",
    actions: ["Choisis un JDR.", "Ouvre un résumé pour le lire."],
    bon: ["Un joueur voit les résumés de ses JDR et de ses groupes ; un MJ ceux de ses JDR ; les CM, gestionnaires et admins voient tout.", "Les notes privées des MJ n’apparaissent jamais ici."]
  },
  "semaine/semaine": {
    but: "Voir d’un coup d’œil les sessions du serveur.",
    actions: ["Change de mois avec les flèches.", "Clique sur une semaine ou un jour.", "**Copier pour Discord** prépare le texte de l’annonce.", "**Ajouter à mon agenda (.ics)** : coche des JDR ou des groupes (rien = tous), puis télécharge le fichier ou copie le lien d’abonnement."],
    bon: ["Les joueurs d’un JDR ont aussi accès à la Semaine et à l’export.", "Joueurs et MJ voient tout le planning, mais seulement les descriptions de leurs JDR.", "**S’abonner** ou **Copier le lien** suit les changements de planning.", "Le lien d’abonnement demande que le **Calendrier sur un site** soit activé (Admin › Configuration › Intégration site/Discord).", "Les descriptions ne sont exportées que si le calendrier public les affiche."]
  },
  "aide/aide": { but: "Le rappel des commandes pour les MJ et les joueurs." },
  "aide/aide_staff": { but: "Le rappel des commandes pour les admins, les gestionnaires et les CM." }
};

// pages générales, hors menus du panel
const HELP_PAGES = {
  "": {
    title: "Comment marche JDR Creator",
    blocks: [
      ["Le principe", ["JDR Creator organise les parties de jeu de rôle d’un serveur Discord. Le panel web et les commandes Discord suivent les mêmes droits.", "Certains réglages se font seulement dans le panel web : flux RSS, réseaux sociaux, accueil et départs, tickets, transfert du serveur, liens pour un site, et messages avec embed et boutons."]],
      ["Se repérer dans le menu", ["Clique sur un menu (Admin, Gestion, MJ, Joueur…) pour le déplier. Un seul reste ouvert à la fois.", "Le menu **Admin** contient deux sous-menus : **⚙️ Configuration** et **💬 Communauté**.", "La page affichée est en couleur, et son chemin est écrit sous son titre.", "Sur téléphone, le bouton **☰** ouvre le menu.", "Dans l’aide, la recherche déplie seule les menus qui correspondent."]],
      ["Écrire un texte", ["Sélectionne du texte, puis clique sur un bouton pour le mettre en forme.", "Sur ordinateur, le bouton **😀** ouvre les émojis : choisis une catégorie ou cherche un mot (dragon, fête, cœur…). Les derniers utilisés sont gardés en premier.", "L’onglet **🏠** contient les émojis de ton serveur. Ils ne sont pas proposés dans les titres.", "Sur téléphone et tablette, les émojis classiques sont sur le clavier : le bouton **😀** n’affiche que ceux du serveur, s’il y en a.", "Un émoji ajouté au serveur apparaît après avoir rechargé la page."]],
      ["Pour démarrer un serveur", ["Un admin définit les rôles (Admin › Configuration › Gestion des rôles).", "Il choisit les salons : notifications (Admin › Communauté › Notifications), calendrier et liste (Admin › Configuration › Intégration site/Discord), et forum si besoin (Admin › Communauté › Forum des JDR).", "Un gestionnaire crée les JDR et désigne leur MJ.", "Chaque MJ ajoute ses joueurs, remplit son profil et planifie ses sessions."]]
    ]
  },
  "bot/droits": {
    title: "Rôles et droits",
    blocks: [["Qui peut faire quoi", [
      "**Admin Discord** : tout.",
      "**Gestionnaire** : tous les JDR, sessions, styles et streamers.",
      "**MJ** : les JDR dont il est propriétaire ou dont il a le rôle MJ.",
      "**MJ secondaire** : joueurs, groupes et sessions du JDR.",
      "**CM** : le planning, en lecture seule.",
      "**Joueur** : ses sessions et sondages (avec ses réponses), le planning, les résumés et les salons de son JDR.",
      "**Spectateur** : les salons des JDR en lecture et les recrutements ouverts, pour y postuler."
    ]], ["Si un menu manque", ["Le panel n’affiche que ce que tes rôles permettent. Demande le bon rôle à un administrateur, puis recharge la page."]]]
  },
  "bot/automatique": {
    title: "Ce que le bot fait tout seul",
    blocks: [["Sessions", ["Annonce chaque ajout, modification ou annulation.", "Envoie un rappel 24 h et 1 h avant.", "Fait de même pour les événements du staff, si les rappels sont activés.", "Tient à jour les réponses Présent, Absent, Peut-être et les votes des sondages.", "Publie « Session en cours ! » au début, si un salon de notifications est défini."]],
      ["Affichages", ["Met à jour le calendrier (sessions et événements) et la liste des JDR.", "Décore les catégories avec l’émote du style.", "Publie le planning de la semaine, si l’envoi est réglé.", "Garde à jour les listes affichées sur ton site."]],
      ["Annonces", ["Annonce les lives Twitch de jeu de rôle des streamers suivis.", "Annonce les nouveaux articles des flux RSS ajoutés.", "Annonce les nouvelles publications des réseaux sociaux suivis.", "Annonce l’ouverture d’un recrutement."]],
      ["Journal", ["Demande un résumé au MJ à la fin de chaque session, sauf s’il l’a coupé."]]]
  },
  "bot/discord": {
    title: "Depuis Discord",
    blocks: [["Commandes utiles", ["`/jdr_panel` : le panel en boutons, directement dans Discord.", "`/jdr_sondage_add` et `/jdr_sondage_valider` : sondages de date (dates à saisir en texte).", "`/jdr_help` : l’aide des MJ et des joueurs.", "`/jdr_help_staff` : l’aide du staff."]],
      ["Bon à savoir", ["Les réponses du bot aux commandes ne sont visibles que par toi. Les annonces, rappels, calendrier et listes sont publics."]]]
  }
};

let helpData = null;

const helpLink = (key) => (key ? `#/aide/${key}` : "#/aide");
const helpNorm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const helpList = (items) => h("ul", {}, items.map(t => h("li", {}, md(t))));
const helpCard = (title, ...content) => h("section", { class: "card cmd" }, h("h3", { text: title }), content);

// ctx = contexte du serveur d’où l’on vient (null si on arrive de l’accueil)
function helpView(key, ctx) {
  const menus = helpData.menus.map(m => ({ ...m, sections: m.sections.map(s => ({ ...s, key: `${m.id}/${s.id}` })) }));
  const menu = menus.find(m => m.sections.some(s => s.key === key));
  const section = menu?.sections.find(s => s.key === key);
  const page = section ? null : HELP_PAGES[key] || HELP_PAGES[""];
  const current = section ? key : HELP_PAGES[key] ? key : "";
  const canOpen = (k) => !!ctx?.menus.some(m => m.sections.some(s => `${m.id}/${s.id}` === k));

  const navLink = (k, label, words) => h("a", { href: helpLink(k), class: k === current ? "on" : "", "data-words": helpNorm(`${label} ${words}`) }, label);
  const textOf = (s) => { const t = HELP_SECTIONS[s.key]; return t ? [t.but, ...(t.actions || []), ...(t.bon || [])].join(" ") : ""; };

  const search = h("input", { type: "text", placeholder: "Chercher dans l’aide…", "aria-label": "Chercher dans l’aide" });
  const none = h("div", { class: "empty-state", hidden: true }, "Aucune rubrique ne correspond.");
  const groups = [
    h("div", {}, h("h4", { text: "🤖 Le bot" }),
      Object.entries(HELP_PAGES).map(([k, p]) => navLink(k, p.title, p.blocks.flat(2).join(" ")))),
    ...navMenus(menus, (m, s, label) => navLink(s.key, label, `${menuPath(m, s)} ${textOf(s)} ${s.commands.map(c => `${c.name} ${c.label} ${c.description}`).join(" ")}`), (m, s) => s === section)
  ];
  const folds = groups.flatMap(g => [g, ...g.querySelectorAll("details")]).filter(d => d.tagName === "DETAILS").map(d => [d, d.open]);
  const nav = h("nav", { id: "nav" }, search, groups, none);

  search.addEventListener("input", () => {
    const q = helpNorm(search.value.trim());
    let total = 0;
    for (const g of groups) {
      let shown = 0;
      for (const a of g.querySelectorAll("a")) { a.hidden = !a.dataset.words.includes(q); if (!a.hidden) shown++; }
      g.hidden = !shown;
      total += shown;
    }
    // recherche : tout ce qui correspond est déplié ; champ vidé : le menu redevient comme avant
    for (const [d, open] of folds) { d.hidden = !d.querySelector("a:not([hidden])"); d.open = q ? true : open; }
    none.hidden = !!total;
  });
  nav.addEventListener("click", (e) => { if (e.target.tagName === "A") nav.classList.remove("open"); });

  const main = h("main");
  if (section) {
    const t = HELP_SECTIONS[key] || {};
    const level = section.level || menu.level;
    main.append(
      h("h1", { text: `${section.icon} ${section.label}` }),
      h("p", { class: "sub" }, `${menuPath(menu, section)} : `, md(HELP_MENUS[menu.id] || "")),
      helpCard("À quoi ça sert", h("p", { text: t.but || "Explication à venir. Les actions disponibles sont listées plus bas." }),
        h("p", {}, h("strong", { text: "Accès : " }), HELP_LEVELS[level] || level)));
    if (t.actions) main.append(helpCard("Ce que tu peux faire", helpList(t.actions)));
    if (t.bon) main.append(helpCard("Bon à savoir", helpList(t.bon)));
    if (section.commands.length) {
      main.append(helpCard("Commandes Discord correspondantes",
        h("dl", { class: "help-cmds" }, section.commands.map(c => [h("dt", {}, h("code", { text: `/${c.name}` })), h("dd", { text: c.description })]))));
    }
    if (ctx) {
      main.append(canOpen(key)
        ? h("a", { class: "btn primary", href: `#/${ctx.guild.id}/${key}` }, `Ouvrir ce menu sur ${ctx.guild.name}`)
        : h("p", { class: "sub", text: `Tes rôles sur ${ctx.guild.name} ne donnent pas accès à ce menu.` }));
    }
  } else {
    main.append(h("h1", { text: page.title }), ...page.blocks.map(([title, items]) => helpCard(title, helpList(items))));
    if (current === "") {
      main.append(h("h2", { text: "Les menus du panel" }), h("div", { class: "help-menus" }, menus.map(m =>
        h("div", { class: "card" }, h("h3", { text: `${m.icon} ${m.label}` }), h("p", { class: "sub" }, md(HELP_MENUS[m.id] || "")),
          (m.groups || [{}]).map(g => [g.label ? h("h4", { text: `${g.icon} ${g.label}` }) : null,
            h("ul", {}, m.sections.filter(s => s.group === g.id).map(s => h("li", {}, h("a", { href: helpLink(s.key) }, `${s.icon} ${s.label}`))))])))));
    }
  }

  main.append(siteFooter());

  const header = h("header", {},
    h("button", { class: "btn small", id: "burger", "aria-label": "Rubriques", onclick: () => nav.classList.toggle("open") }, "☰"),
    h("span", { class: "title" }, "❓ Aide"),
    h("span", { class: "grow" }),
    h("a", { class: "btn small", href: ctx ? `#/${ctx.guild.id}` : "#/" }, ctx ? "Retour au panel" : "Retour à l’accueil"));

  return h("div", { class: "shell" }, header, nav, main);
}
