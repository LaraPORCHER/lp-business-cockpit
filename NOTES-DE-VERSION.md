# Notes de version

## 2.0.1
- **Année consultée** : sélecteur en haut du tableau de bord (bilan de l'année choisie) et de la page Clients (contrats signés, actifs ou facturés dans l'année, terminés compris, avec le CA de l'année). L'exercice piloté et les objectifs ne changent pas.
- **Tri par colonne** dans la liste du CRM et dans Clients. Trié par étape, le CRM regroupe les affaires avec un sous-total, les signés en premier.
- **Étape et statut modifiables dans les listes.** Précision demandée avant de modifier une affaire close ou d'annuler un contrat.
- **Clients dans le CRM** : un contact qui a déjà un contrat apparaît dans « Signé », avec son montant, et non plus dans « Contact identifié ».
- **Pipeline allégé** : « Relation initiée », « Intérêt exprimé » et « Rendez-vous planifié » deviennent des cases à cocher sur chaque contact, dans la colonne « Contact identifié ». Aucune donnée n'est perdue, les taux et les rendez-vous restent suivis.
- **Signature** : si la vente existe déjà (même contact, même entreprise ou même domaine d'email), le cockpit propose de la relier au lieu de demander un nouveau contrat. Vocabulaire simplifié.

## 2.0.0 (lot A)

### Vos données
- **Mise au nouveau format protégée.** Au premier lancement, l'application demande votre accord, crée une copie de sécurité complète dans votre dossier de sauvegarde (sous-dossier `versions`, fichier `cockpit-avant-migration-format-1-vers-2-...`), la relit pour vérifier qu'elle est intacte, garde aussi l'ancien état dans Chrome, puis convertit. Si la copie échoue, rien n'est modifié.
- **Rapport de migration** : volumes avant / après (contacts, contrats, échéances, paiements, charges, mouvements, actions), chiffres clés avant / après avec l'explication de chaque écart, paiements partiels détectés, liste des transformations. Téléchargeable et consultable ensuite dans Paramètres > À propos.
- Les anciennes sauvegardes (format 1) restent restaurables : elles sont converties automatiquement, avec le même rapport.

### Chiffres plus justes (chantier 0)
- **Prévision fin d'exercice** : seule la part de l'échéancier probable d'une opportunité qui tombe dans l'exercice est comptée (pondérée). Le reste est affiché comme reporté sur l'exercice suivant.
- **Taux de conversion par cohorte** : on suit les opportunités ouvertes sur une période jusqu'à leur issue. Un taux ne peut plus dépasser 100 %. Niveau de lecture affiché : moins de 5 cas, données insuffisantes ; 5 à 14, indicatif ; 15 et plus, exploitable mais à interpréter avec prudence. Renouvellements exclus.
- **Calculateur inversé** : tient compte de la part d'un nouveau contrat encaissable dans l'exercice (cycle de vente, délai de démarrage, échéancier) et de la date limite de signature. Semaines non travaillées paramétrables.
- **Paiements partiels** : plusieurs paiements par échéance, reste dû affiché, option « considérer comme soldée ».
- **Contrats suspendus** : leurs échéances non encaissées sortent du CA sécurisé et de la trésorerie prévue.
- **Couverture du pipeline** : une seule règle (part pondérée attendue dans l'exercice / CA restant à sécuriser), seuil par défaut 1,2.
- **Mouvements prévus / réels** : un mouvement réel peut remplacer le mouvement prévu correspondant (bouton « Réaliser »), sans double comptage.
- **TVA au réel simplifié** : les mois d'acompte sont signalés « à saisir » au lieu d'un zéro implicite (mois paramétrables).
- Changement d'exercice : les objectifs de l'exercice quitté sont archivés.

### CRM par opportunité
- Une carte du pipeline = une affaire (nouvelle, renouvellement, extension). Un contact garde une fiche unique avec toutes ses affaires et son historique.
- Source conservée par affaire (un client peut revenir par un autre canal). CA attribué à 100 % à la source de l'affaire qui a donné le contrat.
- Chaque contrat est rattaché à son opportunité gagnée (aucune double saisie).
- « Proposer la suite » crée une opportunité de renouvellement, sans écraser l'historique.
- Situation de la relation (non qualifié, pas prêt, sans budget, à réactiver) et date de réactivation.

### Activités et objectifs
- 4 activités : Accompagnement individuel, Entreprises, Les Pépites, Activités complémentaires. Rattachement par offre, modifiable par contrat et par opportunité.
- Objectifs annuels et mensuels par activité, ajustables à la main ; objectifs de la semaine ajustables (congés, charge, saisonnalité).
- Écran **Objectifs et activités** : objectif, sécurisé, encaissé, reste, pipeline, prévision, clients restant à signer, RDV par semaine, conversion, cycle, capacité, prévisions 30 / 60 / 90 jours, par activité et consolidé.
- **Les Pépites** : cohortes avec dates, places minimum et maximum, remplissage et alerte si le minimum n'est pas atteint 45 jours avant le démarrage.

### Brief stratégique LP
- Export Markdown et JSON (Paramètres > Brief stratégique, ou depuis le tableau de bord), période au choix.
- Anonymisé par défaut ; niveau choisi avant chaque export ; jamais d'email ni de téléphone.

### Charte
- Titres en Fraunces, textes en Manrope (polices embarquées, aucun appel externe).

### À valider avec votre expert-comptable
- Base de calcul des cotisations sociales, calendrier des acomptes de TVA (réel simplifié), exercice comptable (année civile retenue par défaut).

### Hors périmètre de ce lot
- Lot B (partenaires prescripteurs, moteurs d'acquisition) : après votre validation du lot A.
- Version 2.1 : simulateur de mix d'activités (marges, temps, capacité).

## 1.1.0
- Pictogrammes et rendu arrondi premium.

## 1.0.0
- Première version : CRM, clients, finances, prévisionnel 12 mois, plan d'action, sauvegarde automatique, chiffrement, import / export.
