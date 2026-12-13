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

- `schema.js` : structure des données, valeurs par défaut, **versions du format et migrations**, contrôle d'intégrité.
- `calc.js` : tous les indicateurs (CA signé, sécurisé, facturé, encaissé, trésorerie, TVA, résultat estimé, pipeline, entonnoir, calculateur inversé, capacité, projection 12 mois, recommandations, alertes).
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
3. Compléter `hydrate()` pour les nouveaux champs. Une sauvegarde de sécurité est créée automatiquement avant chaque migration.

## Licences tierces

Police Inter (SIL Open Font License, `app/fonts/LICENSE-Inter.txt`), pictogrammes Lucide (ISC, `app/icons/LICENSE-Lucide.txt`).

© LP Accompagnements. Tous droits réservés.
