<!-- tmd: mode=preview; sidebar=outline; outline_numbering=true -->

# Démo des fonctionnalités de tmdcheck — Pense-bête

Bienvenue dans **tmdcheck — Pense-bête** — une applet et un éditeur Todo-Markdown avec vues *Aperçu*, **Divisée** et <u>Source</u>.

## 1. États des tâches et imbrication

- [ ] Tâche ouverte — cliquez sur la case ou appuyez sur `Space` pour changer d’état
  - [ ] Sous-tâche imbriquée (indentée)
  - [x] Sous-tâche terminée
- [x] Tâche terminée
- [-] Tâche fermée (afficher/masquer avec `Ctrl+Alt+C`)
- [/] Tâche annulée

## 2. Tâches privées

- [ ] Note personnelle / tâche confidentielle {.private}
- [ ] Cliquez sur la petite icône de clé d’une tâche privée pour retirer `{.private}`, ou appuyez sur `Ctrl+'` {.private}

## 3. Tâches planifiées (cliquez sur une plage horaire pour la modifier)

- [ ] Revue en retard (En retard) [ started:: 2020-01-01 09:00 ] [ due:: 2020-01-01 10:00 ]
- [ ] Exemple en cours (Actif / Aujourd’hui) [ started:: 00:00 ] [ due:: 23:59 ]
- [ ] Jalon de l’année prochaine (À venir / Futur) [ started:: 2027-06-01 09:00 ] [ due:: 2027-06-01 17:00 ]
- [ ] Élément non planifié (Non planifié)

## 4. Listes et tableaux

Liste numérotée (`Ctrl+Alt+O`) :

1. Première étape
2. Deuxième étape
3. Troisième étape

Liste à puces (`Ctrl+Alt+U`) :

- Alpha
- Bêta
- Gamma

Tableau (`Ctrl+Alt+T`, clic droit sur une cellule pour ajouter/supprimer des lignes et colonnes) :

| Fonction | Raccourci | Remarques |
| --- | --- | --- |
| Gras / Italique / Souligné | `Ctrl+B` / `I` / `U` | Appuyez de nouveau pour annuler un marqueur vide ou sortir des balises |
| Basculer Privé | `Ctrl+'` | Ajoute ou retire `{.private}` |
| Changer le focus en vue divisée | `Ctrl+Tab` | Alterne entre Source et Aperçu |
| Modifier l’horaire | Tâche → Modifier l’horaire | Prend en charge 12h/24h et les préréglages rapides |

## 5. Notes et pièces jointes

Les images, fichiers audio et vidéos insérés sont enregistrés par défaut dans `${name}/` (ex. `overview/*` pour `overview.md`).
Vous pouvez supprimer, copier ou coller n’importe quelle ligne, pas seulement les tâches.
