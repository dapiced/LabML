---
slug: formats
kind: reference
order: 5
title: Référence — formats de fichiers
summary: Ce que LabML lit, ce qu'il écrit, et la forme exacte du manifeste de modèle.
---

## Ce qui peut entrer

| Format                | Où                  | Notes                                                                          |
| --------------------- | ------------------- | ------------------------------------------------------------------------------ |
| CSV                   | partout             | délimiteur détecté par preuve ; virgule, point-virgule, tabulation             |
| TSV                   | partout             | cas particulier du précédent                                                   |
| Excel (.xlsx)         | ML Lab, Data Studio | première feuille, première ligne comme en-tête ; en SQL par la table `cleaned` |
| Parquet               | console SQL         | lu par DuckDB                                                                  |
| JSON                  | console SQL         | tableau d'objets                                                               |
| Modèle LabML (.json)  | ML Lab              | export réimporté, voir plus bas                                                |
| Recette LabML (.json) | Data Studio         | recette rejouée, valeurs figées                                                |
| Sauvegarde LabML      | ML Lab              | runs, registre, jeux gardés : fusionnés, voir plus bas                         |
| Image                 | vision              | JPEG, PNG, WebP — tout ce que le navigateur décode                             |

### Encodage et séparateur décimal

L'encodage est établi **en essayant** : UTF-8 en mode strict lève sur des
accents cp1252, donc le repli est une certitude. Le séparateur décimal est
décidé **par colonne** : une colonne n'est réécrite que si au moins 90 % de ses
valeurs sont des nombres à virgule **et** qu'elle ne serait pas numérique
autrement. Une colonne de texte contenant « vis, tête plate » ressort intacte.

### Dates

Un seul motif décide à la fois qu'une colonne est une colonne de dates et
comment chacune de ses cellules est lue. Une colonne proposée pour une découpe
chronologique ou une prévision est donc une colonne que le labo sait lire.

| Écrit                                                      | Lu                                                  |
| ---------------------------------------------------------- | --------------------------------------------------- |
| `2025-03-01`, `2025/03/01`                                 | le 1er mars 2025                                    |
| `2025-03`                                                  | le premier jour de ce mois                          |
| `2025-03-01 10:30`, `2025-03-01T10:30:15.5`                | le même jour, avec son heure                        |
| `2025-03-01T10:30:00Z`, `+02:00`, `+0200`                  | un instant, avec son décalage par rapport à UTC     |
| `31/12/2025`, `31-12-2025`, `31.12.25`, avec ou sans heure | jour et mois dans l'ordre de la colonne, ci-dessous |

**Un ordre par colonne.** `03/04/2025` ne dit pas s'il s'agit du 3 avril ou du
4 mars. La colonne, elle, le dit : un nombre supérieur à 12 ne peut pas être un
mois, donc `13/04/2025` prouve jour d'abord et `04/13/2025` prouve mois
d'abord. Toute la colonne est lue dans l'ordre que ses propres cellules
prouvent :

- seulement des preuves jour d'abord, ou seulement mois d'abord : cet ordre,
  pour toutes les cellules ;
- aucune cellule ne prouve rien, comme douze mois datés chacun du 1er : jour
  d'abord, annoncé comme **non prouvé** ;
- les deux : l'ordre qui a le plus de preuves vaut. Les cellules qui prouvent
  l'autre ne sont pas lues comme des dates, et elles sont comptées.

L'ordre, le nombre de cellules qui le prouvent et chaque cellule écartée sont
affichés partout où la colonne sert : sous le classement d'une découpe
chronologique, dans la fiche du modèle, sous une prévision, et à côté des
colonnes dérivées d'une recette. Une colonne qui commence par l'année n'a pas
besoin d'ordre et n'ajoute aucune ligne.

**Aucune date n'est inventée.** `31/02/2025` et `2025-02-30` désignent un jour
qui n'existe pas. La cellule est illisible et comptée ; elle n'est jamais
reportée en mars.

**Les années sur deux chiffres suivent une seule règle.** 00 à 68 vaut 2000 à
2068, 69 à 99 vaut 1969 à 1999, quelle que soit la date du jour : le même
fichier se lit de la même façon l'an prochain. Ces cellules sont comptées
aussi.

**Un décalage donne deux lectures.** `2025-03-01T23:30:00-05:00` est un
instant, le 2 mars à 04:30 UTC, et un jour tel que son auteur l'a écrit, le
samedi 1er. L'instant ordonne les lignes d'une découpe ou d'une série. Le jour
écrit donne l'année, le mois et le jour de semaine d'une colonne dérivée. Rien
n'est converti vers le fuseau du navigateur : le résultat dépendrait du poste.

Non lus : les noms de mois (`12 mars 2025`), les fuseaux nommés
(`Europe/Paris`) et les horodatages Unix. Une telle colonne reste du texte, ou
un nombre.

## Ce qui peut sortir

| Format         | Contenu                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| CSV            | dataset nettoyé, prédictions d'un lot, résultat SQL                                                          |
| Parquet        | résultat SQL, via `COPY … TO`                                                                                |
| JSON           | modèle entraîné avec son manifeste ; recette de nettoyage ; profil de référence ; contrat de données         |
| HTML           | rapport de run, autonome et lisible hors ligne                                                               |
| HTML, Markdown | fiche de modèle d'un run : son usage, ses données, sa valeur, et ce qui n'a jamais été vérifié               |
| Python         | une exécution en script scikit-learn : les lignes de chaque découpe, le prétraitement, chaque modèle traduit |
| JSON           | une sauvegarde de l'historique des runs, du registre du jeu de test et, au choix, des jeux gardés            |

## Le manifeste de modèle

Un export de modèle est un JSON qui se réimporte dans une session vierge. Il
contient la famille, ses paramètres appris, le pipeline complet (encodages,
échelles, vocabulaire TF-IDF le cas échéant) et un manifeste :

```json
{
  "app": "LabML",
  "formatVersion": 6,
  "model": "logistic",
  "task": "classification",
  "target": "survived",
  "seed": 42,
  "createdAt": 1759312800000,
  "sourceDataset": { "name": "titanic.csv", "rowCount": 891 },
  "classes": ["0", "1"],
  "testMetrics": { "accuracy": 0.792 },
  "testRows": 179,
  "pipeline": { "specs": [] },
  "featureNames": ["pclass", "sex", "age"],
  "parameters": {}
}
```

`app` et `formatVersion` sont vérifiés avant toute autre chose : un JSON qui
n'est pas un export LabML est refusé par son nom (`not-labml`), pas par un
plantage. Les versions 2 à 6 se réimportent ; une version plus ancienne ou
plus récente est refusée en la nommant (`unsupported-version:N`). Un manifeste
incomplet est refusé (`bad-manifest`) plutôt que complété par des suppositions —
un export auquel on ne peut pas se fier pour prédire ne doit pas prédire.

`testMetrics` et `testRows` conservent le score de test du run qui a produit
l'export : c'est la référence honnête à laquelle comparer un lot futur.

### La référence de production

Depuis le format 5, un export porte une clé `reference` : ce à quoi
ressemblaient les colonnes et les réponses du modèle au moment de l'export,
pour qu'un lot ultérieur puisse leur être comparé.

```json
{
  "reference": {
    "v": 1,
    "rows": 570,
    "columns": [
      {
        "kind": "numeric",
        "column": "age",
        "missingRatio": 0.2,
        "mean": 29.6,
        "edges": [14, 19, 22, 25, 28, 31, 36, 41, 50],
        "shares": [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]
      },
      { "kind": "categorical", "column": "sex", "missingRatio": 0, "shares": { "male": 0.65 } }
    ],
    "predictions": { "kind": "classes", "rows": 321, "shares": [0.62, 0.38] },
    "performance": { "rows": 178, "accuracy": 0.82 }
  }
}
```

Elle contient des bornes de tranches, des parts et des effectifs, jamais une
ligne. Les colonnes sont profilées sur les lignes d'entraînement ; les réponses
sont lues sur les lignes que le modèle n'a pas vues à l'ajustement. Une
régression garde les tranches de ses valeurs prédites, son erreur quadratique
moyenne et la dispersion de ses erreurs au carré.

Une référence incomplète est **écartée, pas fatale** : le modèle se charge sans
elle, le panneau dit que le bloc n'a pas pu être lu, et un lot est alors
vérifié sur ses seules étiquettes. Les exports des formats 2 à 4 n'en portent
pas et se chargent comme avant.

### La politique de décision multiclasse

Un export peut porter une clé `decisionPolicy` facultative, un seuil par classe
dans l'ordre de `classes` :

```json
{ "decisionPolicy": { "thresholds": [0.5, 0.4, 0.6] } }
```

Elle n'est acceptée que si les quatre conditions tiennent : `formatVersion` vaut
4, 5 ou 6, la tâche est une classification, `classes` compte plus de deux entrées, et
`thresholds` est un tableau de même longueur dont chaque valeur est un nombre
fini entre 0 et 1. Sinon l'import est refusé (`bad-manifest`) — une règle de
décision à moitié lisible est une règle de décision fausse.

Quand un modèle importé porte cette politique, le scoring d'un lot ajoute deux
colonnes au CSV de sortie : `policy_decision`, la classe retenue — **vide**
quand la règle s'abstient — et `decision_status`, qui vaut `decided` ou
`abstained`. Sans politique, ces colonnes n'apparaissent pas.

### La règle de décision

Depuis le format 6, un export peut porter une clé `decisionRule` avec l'un ou
l'autre de deux blocs, ou les deux : le seuil d'un modèle binaire, et le
quantile conforme.

```json
{
  "decisionRule": {
    "threshold": { "threshold": 0.3, "costFp": 1, "costFn": 5 },
    "conformal": {
      "alpha": 0.1,
      "qHat": 0.62,
      "calibrationRows": 48,
      "testRows": 96,
      "coverage": 0.917
    }
  }
}
```

Chaque chiffre part avec sa provenance : le seuil avec les deux coûts réglés à
côté, le quantile avec son niveau (`alpha` 0,1 vise 90 %), les lignes qui l'ont
calibré et la couverture mesurée sur le jeu de test à l'export.

Une règle décide des lignes : contrairement à la référence de production, elle
n'est **jamais mise de côté**. Un bloc qui n'est pas une règle entière pour ce
modèle fait refuser le fichier (`bad-manifest`). `threshold` exige un
classifieur binaire qui donne des probabilités, un seuil entre 0 et 1 et deux
coûts non négatifs. Les bornes sont aussi des seuils, et le panneau peut les
suggérer : à 1 seules les lignes notées exactement 1 sont signalées, à 0 toutes
le sont. Jusqu'à V83 l'import les refusait, donc un export écrit à un tel seuil
ne pouvait pas être relu. `conformal` exige un niveau strictement entre 0 et 1,
un quantile non négatif (et d'au plus 1 pour un classifieur, qui doit donner
des probabilités), des nombres de lignes entiers et positifs, et une couverture
entre 0 et 1. Un `decisionRule` dans un fichier dont le `formatVersion` est
inférieur à 6 est refusé aussi : LabML n'a écrit aucun fichier de ce genre.

Quand le modèle porte un seuil, un CSV scoré gagne `threshold_decision`. Avec
un quantile, il gagne `prediction_set` et `set_size` (classes jointes par `|`,
cellule vide pour un ensemble vide), ou `interval_low` et `interval_high` pour
une régression. `predicted` reste la réponse du modèle dans tous les cas. Les
exports de formats 2 à 5 ne portent aucune règle, se chargent comme avant, et
le panneau le dit.

## Le fichier de recette

Une recette exportée du Data Studio est un fichier JSON en trois parties.

| Clé       | Ce qu'elle contient                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------- |
| `options` | Les étapes : lesquelles s'exécutent, la stratégie des valeurs manquantes, les réglages par colonne  |
| `fitted`  | Ce que les étapes ont appris sur le fichier : des valeurs et des noms de colonnes, jamais une ligne |
| `effect`  | Ce que la recette a fait sur ce fichier, en comptes. Écrit pour le lecteur, ignoré à l'import       |

Sous `fitted` : `source` et `rows` nomment le fichier d'où viennent les
valeurs, puis `droppedColumns` liste les colonnes constantes ou presque vides
qui ont été supprimées, et `columns` donne, par colonne, le `type` sous lequel
elle a été lue, la valeur `fill` de ses blancs et la stratégie `fillStrategy` qui l'a produite
(une colonne qui demande une autre stratégie est ajustée de nouveau), les bornes `fences` de
l'écrêtage et les orthographes `spellings` gardées pour les variantes
fusionnées. Un `fill` ou des `fences` à `null` signifient que le fichier
n'avait rien à donner : un rejeu ne remplit ou n'écrête alors rien dans cette
colonne, là où une lecture du nouveau fichier aurait pu trouver quelque chose.

À l'import, `fitted` est rejoué tel quel, et une colonne qu'il ne connaît pas
est ajustée sur le fichier courant et nommée. Une recette sans clé `fitted`,
exportée par une version antérieure, s'importe toujours : ses valeurs sont lues
sur le fichier courant, et le panneau le dit. Une clé que cette version ne
comprend pas est laissée de côté, jamais devinée.

## Le profil de référence

Un profil de dérive stocke **des bins et des parts, jamais des lignes**. Le
profil d'un fichier de paie décrit la forme de la distribution des salaires et
le salaire de personne — c'est ce qui le rend sûr à committer à côté du code.

## Le contrat de données

Un contrat est un JSON exporté depuis le Data Studio, et relu par lui :

```json
{
  "format": "labml-data-contract/1",
  "source": "cafe-sales.csv",
  "createdAt": "2026-11-13T15:00:00.000Z",
  "rowCount": 118,
  "columns": [
    {
      "name": "quantity",
      "type": "numeric",
      "reading": "number",
      "missingRatio": 0.017,
      "profile": {
        "kind": "numeric",
        "column": "quantity",
        "missingRatio": 0.017,
        "mean": 2.55,
        "edges": [1, 2, 3, 4],
        "shares": [0.22, 0.28, 0.25, 0.17, 0.08]
      }
    }
  ],
  "rules": [
    {
      "kind": "validity",
      "rule": "negativeAmount",
      "columns": ["quantity"],
      "bound": { "min": 0 },
      "failures": 0,
      "tested": 116
    }
  ]
}
```

`reading` est ce que le contrat exige d'une colonne ; `type` est le type que le
labo a inféré, gardé pour le lecteur. `profile` est présent là où une
distribution veut dire quelque chose : une colonne numérique, catégorielle ou
booléenne. Chaque règle garde son nombre d'échecs à la référence, puisqu'une
règle qui y échouait déjà n'est pas rompue par le même taux.

Un fichier qui n'est pas un contrat entier est **refusé, pas appliqué en
partie** : un format inconnu, une colonne sans lecture, une règle inconnue, une
règle qui nomme une colonne que le contrat ne décrit pas. Une clause écartée en
silence serait une vérification sautée en silence.

## Le fichier de sauvegarde

Un seul fichier JSON porte ce que le ML Lab garde dans le navigateur. Son
premier champ nomme le format : un fichier qui est autre chose est refusé avant
qu'on y lise quoi que ce soit.

```json
{
  "format": "labml-backup/1",
  "app": "1.76.0",
  "exportedAt": 1796519166562,
  "runs": [],
  "ledger": [],
  "datasets": null
}
```

| Champ      | Contenu                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| `runs`     | chaque run stocké tel que l'historique le tient : configuration, métriques, analyses, notes, jamais de lignes |
| `ledger`   | chaque lecture du registre du jeu de test : des empreintes, aucun nom de colonne                              |
| `datasets` | les jeux gardés, compressés ; `null` s'ils ont été laissés de côté, une liste vide si aucun n'est gardé       |

Un run désigne son jeu par un numéro qui n'a de sens que dans le navigateur qui
a écrit le fichier. Une restauration donne à chaque jeu un nouveau numéro et
refait pointer les runs ; un run dont le jeu n'est pas restauré perd ce lien,
et le compte rendu le compte.

Chaque jeu coûte environ une fois et demie sa taille stockée dans le fichier
(mesuré : 1,45 à 1,47) : son texte est compressé en unités qui prennent deux
octets dans le navigateur et environ trois dans un fichier. La carte annonce la
taille dans le fichier.

Un fichier qui n'est pas une sauvegarde entière est **refusé, pas restauré en
partie** : un run, une lecture ou un jeu malformé nomme sa table et sa
position, et rien n'est écrit. Un fichier écrit dans un format plus récent est
refusé aussi, puisqu'il peut porter des tables que cette version ne connaît
pas.

## Les limites

| Limite           | Valeur                     | Pourquoi                                                                                                     |
| ---------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Budget mémoire   | lignes × colonnes plafonné | la lecture s'arrête et le dit (`too-large`), plutôt que de faire tomber l'onglet, dans chaque section        |
| Fichier servi    | 25 Mio                     | limite dure de Cloudflare Pages ; le modèle de langage est découpé pour la respecter                         |
| Classes de cible | 20 au plus                 | au-delà, la tâche n'est plus une classification exploitable                                                  |
| Sauvegarde       | 256 Mio                    | au-dessus de toute sauvegarde écrite ici ; un fichier plus gros est refusé sans être lu (`backup-too-large`) |

## Et ensuite ?

- [Scorer un nouveau lot](/docs/scorer-un-lot) — le format d'entrée le plus souvent en question.
- La [table des refus](/docs/refus) si un fichier a été refusé par son nom.
