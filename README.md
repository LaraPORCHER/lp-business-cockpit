# LP Business Cockpit 360°

*Piloter. Anticiper. Développer.*

Application web progressive (PWA) de pilotage commercial et financier, conçue pour fonctionner **entièrement en local** dans Google Chrome, hors connexion, sans compte ni serveur.

- **Application en ligne :** https://laraporcher.github.io/lp-business-cockpit/
- **Aucune donnée n'est stockée dans ce dépôt.** Les données restent dans le navigateur de l'utilisatrice (IndexedDB) et dans un dossier de sauvegarde local qu'elle choisit. Le code ne contient que des valeurs par défaut vides et des données de démonstration fictives.

## Structure

| Dossier | Contenu |
|---|---|
| `app/` | Code source (HTML, CSS, JavaScript natif en modules, sans dépendance ni étape de compilation) |
| `docs/` | Version publiée sur GitHub Pages (copie de `app/` + service worker généré). Ne pas modifier à la main |
| `tests/unit/` | Tests du moteur de calcul, des imports CSV et des sauvegardes (`node --test`) |
| `tests/e2e/` | Parcours complet dans Chrome (Playwright) |
| `tools/` | Génération de `docs/`, serveur local, script de lancement Windows de secours |

## Modules principaux (`app/js/`)

- `schema.js` : structure des données (contacts, **opportunités**, contrats, **cohortes**, charges, mouvements, actions), valeurs par défaut, **versions du format et migrations** (format 2 depuis la version 2.0), contrôle d'intégrité.
- `calc.js` : tous les indicateurs (CA signé, sécurisé, facturé, encaissé, trésorerie, TVA, résultat estimé, pipeline par opportunité, conversions par cohorte avec niveau de fiabilité, calculateur inversé par activité avec part encaissable dans l'exercice, capacité, projection 12 mois, recommandations, alertes).
- `report.js`, `migrationui.js` : rapport de contrôle avant / après migration.
- `brief.js` : Brief stratégique LP (Markdown et JSON, anonymisation au choix).
- `store.js` : stockage IndexedDB (base réelle et base de démonstration séparées).
- `backup.js`, `backupfile.js` : sauvegarde automatique (File System Access API), versions datées, empreinte SHA-256, chiffrement AES-GCM facultatif.
- `csv.js` : import et export CSV compatibles Excel (point-virgule, UTF-8 avec BOM).
- `views/` : écrans.

## Développement

```bash
node tools/build-sw.mjs          # régénère docs/
node --test tests/unit/*.test.js # tests unitaires
node tools/serve.mjs docs 8765   # serveur local
PW_DIR=<chemin>/playwright-core node tests/e2e/run.mjs
```

### Faire évoluer le format des données

1. Incrémenter `SCHEMA_VERSION` dans `schema.js`.
2. Ajouter `MIGRATIONS[n]` (transformation de la version n vers n+1). Ne jamais modifier une migration publiée.
3. Compléter `hydrate()` pour les nouveaux champs. Avant toute migration, l'application crée une copie de sécurité complète, la relit pour la vérifier, conserve aussi l'ancien état dans IndexedDB (`state-avant-format-N`), puis affiche un rapport de contrôle avant / après (`report.js`). Sans copie de sécurité réussie, rien n'est modifié.
4. Ajouter un jeu de données fictif de l'ancien format dans `tests/fixtures/` et les tests de migration correspondants.

## Licences tierces

Polices Fraunces et Manrope (SIL Open Font License, `app/fonts/LICENSE-Fraunces.txt` et `app/fonts/LICENSE-Manrope.txt`), pictogrammes Lucide (ISC, `app/icons/LICENSE-Lucide.txt`).

## Historique des versions

Voir [NOTES-DE-VERSION.md](NOTES-DE-VERSION.md).

© LP Accompagnements. Tous droits réservés.
