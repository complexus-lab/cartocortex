---
title: Conventions du coffre
type: note
tags: [meta]
status: evergreen
summary: Règles de structure, de nommage, de propriétés et de tags du coffre.
created: 2026-11-28
updated: 2026-11-28
---
# Conventions du coffre

## Structure
| Dossier | Rôle |
|---|---|
| `00-inbox` | Captures brutes, à traiter sous 7 jours |
| `10-notes` | Notes atomiques (une idée par note, formulée en proposition) |
| `20-mocs` | Cartes de contenu, navigation thématique |
| `30-projets` | Un projet = une note avec objectif, statut, échéance |
| `40-ressources` | Livres, articles, personnes, outils |
| `50-journal` | Notes quotidiennes `YYYY-MM-DD` |
| `90-assets` | Pièces jointes (dossier d'attachement par défaut) |
| `99-archive` | Notes obsolètes, jamais supprimées |
| `templates` | Modèles (plugin Modèles) |
| `dashboards` | Fichiers `.base` |

## Propriétés (identiques sur toutes les notes)
`title`, `aliases`, `tags`, `type` (note · moc · projet · ressource · journal), `status` (graine · en-cours · evergreen), `summary`, `created`, `updated`, `related`. Dates ISO `YYYY-MM-DD`. Un seul nom par concept : `created`, jamais `date`.

## Tags (vocabulaire contrôlé)
`moc`, `meta`, `strategie`, `management`, `tech`, `architecture`, `ia`, `gouvernance`, `science`, `lecture`, `a-traiter`. Tout nouveau tag s'ajoute ici avant usage.

## Nommage
Titre en français, casse de phrase, sans `# | ^ : [ ]`. Renommer et déplacer uniquement dans Obsidian pour préserver les wikilinks.

## Liens
Wikilinks `[[Titre]]`. Toute note est liée depuis au moins un MOC.
