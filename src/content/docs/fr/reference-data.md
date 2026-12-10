---
slug: reference-data
kind: reference
order: 3
title: Référence — Data Studio
summary: Score de qualité, règles de validité, recette par colonne, jointure, dérive, anomalies et console SQL.
---

:::try /data | Ouvrir le Data Studio

## Lecture du fichier

Le Studio lit un fichier avec le même lecteur que le ML Lab : encodage tranché
par décodage, séparateur et virgule décimale détectés par colonne, lignes
malformées comptées. Le même budget mémoire s'applique, lignes × colonnes
plafonné à 20 millions de cellules ; au-delà, la lecture s'arrête à cette ligne
et la page dit où (`too-large`), au lieu de laisser tomber l'onglet.

Un fichier chargé pour un **contrôle de dérive** ou une **jointure** est lu de
la même façon, décimales comprises. Comparer un export français à un jeu
normalisé signalerait sinon une dérive qui n'est qu'une virgule décimale.

## Score de qualité

Un score décomposé en parties, chacune avec son poids et ce qu'elle a
réellement coûté. Les poids somment à **105, pas 100** : la validité a apporté
ses 5 points au lieu de les prendre aux autres, parce que redistribuer aurait
silencieusement changé le sens de tous les scores déjà publiés.

## Règles de validité

Une valeur peut être présente, bien typée, et pourtant impossible. Cinq règles
nommées : âge hors 0–120, date dans le futur, pourcentage hors 0–100, montant
négatif, code postal malformé.

Elles obéissent à deux lois : elles se déclenchent **sur des preuves, jamais
sur le nom d'une colonne** — une colonne nommée `age` contenant 20 000 est une
durée en jours, donc la règle vérifie d'abord que l'essentiel de la colonne est
plausible — et elles **signalent sans jamais réparer**.

Une date est jugée dans l'ordre que sa colonne prouve, jour d'abord ou mois
d'abord, comme décrit sur la page [formats](/docs/formats). Il en va de même
pour une date de fin comparée à son début, chaque colonne lue dans son propre
ordre, et pour l'année, le mois et le jour de semaine qu'une recette dérive :
ils suivent le jour tel qu'il est écrit, quel que soit le décalage, et la
recette dit comment chaque colonne de dates a été lue.

## Cohérence entre colonnes

Chaque cellule correcte, la **ligne** impossible : une date de fin avant son
début, un total qui n'est pas quantité × prix. Calculé en mémoire, pas via
DuckDB : router une vérification universelle à travers un téléchargement
optionnel de 18–22 Mo l'aurait rendue conditionnelle.

## Recette

Une liste ordonnée d'étapes **par colonne**, les réglages globaux devenant des
défauts qu'une colonne peut surcharger. Une colonne sans entrée se comporte
exactement comme avant : c'est ce qui garde valides toutes les recettes
exportées auparavant.

Stratégies de valeurs manquantes : médiane, moyenne, plus fréquente, constante
littérale, ou catégorie « MANQUANT ».

**Imputer sans marquer détruit de l'information.** Un blanc est rarement
aléatoire, et le fait du blanc est souvent prédictif. Chaque colonne peut
ajouter un indicateur `<colonne>_absent`, et **tous les indicateurs sont écrits
avant qu'un seul blanc soit rempli**. Quand une stratégie ne peut pas être
honorée, les blancs sont **laissés blancs** plutôt que remplis d'une invention.
Les colonnes remplies sans marquage sont annoncées par leur nom.

### Une recette s'ajuste une fois

Une étape de nettoyage est un petit modèle. La médiane qui remplit un blanc,
les bornes qui écrêtent une valeur extrême, l'orthographe vers laquelle une
variante est fusionnée et les colonnes supprimées comme constantes sont des
**valeurs lues sur un fichier**. Une recette exportée les porte, sous
`fitted`, avec le nom de ce fichier et son nombre de lignes.

Importée sur un autre fichier, la recette **rejoue ces valeurs** et ne les
relit pas. Le panneau le dit : les valeurs de quel fichier, combien de colonnes
ont été nettoyées avec une valeur figée, et pour quelles colonnes la recette n'a
pas de valeur (une colonne jamais vue, une étape activée depuis), qui sont
ajustées sur le fichier courant et nommées. Une recette
exportée avant l'existence de ces valeurs n'en a pas : elle est recalculée sur
le fichier courant, et le panneau dit cela à la place.

Pourquoi c'est important, mesuré sur des lots de 20 lignes tirés des démos. Lu
seul, un lot remplit `age` de titanic avec une valeur entre 16 et 45, là où le
fichier dit 28 ; il écrête `fare` à une borne entre 11,6 et 273,8, là où le
fichier dit 65,6 ; et dans 37 lots sur 200 il supprime la cible de la démo
fraud, constante sur si peu de lignes. Rejoué avec les valeurs figées, chacun
des 200 lots donne les cellules que donne le fichier complet, sur les six
démos.

Deux choses ne sont pas figées, et le panneau dit la première : l'étape des
anomalies cherche dans les lignes qu'on lui donne, et l'ordre d'une colonne de
dates ambiguë se prouve sur les cellules du fichier courant.

**Le nettoyage avant la découpe a été mesuré, et laissé tel quel.** La recette
s'exécute avant que le labo ne mette des lignes de côté, donc les lignes du jeu
de test participent à une médiane. Sur quatre démos et dix graines, ajuster les
remplissages et les bornes sur les seules lignes d'entraînement a déplacé
l'exactitude de 0,4 point au plus, dans un sens ou dans l'autre. Aucun
nettoyage conscient de la découpe n'a été construit.

**Ce qu'un nettoyage retire d'un score est dit avant l'envoi.** Au-dessus de
« Ouvrir dans le ML Lab », le Studio compte les lignes retirées comme anomalies
et nomme chaque colonne qu'il a écrêtée, avec son nombre de cellules : il ne
sait pas quelle colonne vous allez prédire.

## Diff avant / après

Quelles lignes, quelles colonnes, quelles valeurs ont changé. La partie
difficile : une recette supprime des lignes et en ajoute des colonnes, donc
`applyRecipe` renvoie de quelle ligne **source** vient chaque ligne survivante
— sans quoi le diff apparierait la ligne 7 avec une autre ligne 7.

## Jointure

Jointure gauche sur une clé, avec ses statistiques : taux de correspondance,
lignes orphelines, doublons de clé, colonnes ajoutées. Comparaison exacte après
suppression des espaces de bord.

## Dérive

Deux fichiers comparés : schéma, PSI par colonne sur des bins de quantiles,
catégories apparues ou disparues, sévérités. Un **profil de référence
rejouable** stocke bins et parts — jamais de lignes —, ce qui le rend sûr à
committer à côté du code.

Une sévérité n'est donnée qu'à un PSI qui **dépasse son plafond de bruit**.
Deux échantillons des mêmes données ne tombent jamais dans les mêmes tranches :
sur B tranches, leur PSI vaut en moyenne environ (B − 1) × (1/n + 1/n_réf), soit
0,11 pour dix tranches et 100 lignes contre 500. La lecture habituelle (sous 0,1
stable, de 0,1 à 0,25 modéré, au-delà de 0,25 fort) prend donc un petit fichier
pour une dérive.

| PSI           | Sous son plafond | Au-dessus de son plafond |
| ------------- | ---------------- | ------------------------ |
| sous 0,1      | stable           | stable                   |
| de 0,1 à 0,25 | dans le bruit    | dérive modérée           |
| 0,25 et plus  | dans le bruit    | dérive forte             |

Le plafond est la valeur sous laquelle un PSI reste, 95 rapports sur 100, quand
les deux fichiers sont deux tirages des mêmes données à leurs tailles réelles.
Il est simulé avec une graine fixe, à partir des deux fichiers mis en commun, et
affiché à côté du PSI. Mesuré sur deux moitiés d'un même fichier, où toute
alerte est fausse : les seuils fixes signalaient 95 à 100 % des rapports sur des
fichiers de 120 et 400 lignes, et encore 21 à 52 % à 640 et 890 lignes ; le
plafond en signale 0,5 à 9,5 %. Rien ne change pour un gros fichier, dont le
plafond est bas.

## Contrat de données

Le rapport de qualité demande si un fichier a l'air propre. Un **contrat**
demande s'il est encore le fichier sur lequel on s'était entendus : il fige ce à
quoi ressemble un fichier de référence, et le fichier suivant est lu contre
lui, clause par clause.

Le rapport ne peut pas le faire seul, par construction. Ses règles décident si
elles s'appliquent : une colonne nommée `age` qui contient 20 000 est une
durée, pas une foule de personnes impossibles. Le prix de cette garde a été
mesuré : dès qu'un cinquième d'une colonne est impossible, la règle cesse de
s'appliquer et le rapport ne dit plus rien. Sur la démo titanic, 134 âges à
999 sont signalés ; 178 ne le sont pas.

| Clause             | Ce qu'elle exige                                                      | Quand elle ne tient pas |
| ------------------ | --------------------------------------------------------------------- | ----------------------- |
| Colonne présente   | chaque colonne de la référence est là                                 | **rompue**              |
| Lecture            | les valeurs se lisent encore comme des nombres, des dates ou des mots | **rompue**              |
| Valeurs manquantes | pas de part mesurablement plus élevée qu'à la référence               | **rompue**              |
| Règle              | une règle qui s'appliquait à la référence passe encore                | **rompue**              |
| Distribution       | la colonne n'a pas dépassé son plafond de bruit                       | **avertissement**       |

Deux règles, écrites sur le panneau :

- **un fait n'est pas une estimation.** Une colonne disparue, des valeurs qui
  ne se lisent plus comme des nombres, une valeur impossible rompent une clause
  tout net. Une part de valeurs manquantes et une distribution sont des
  estimations : elles ne comptent qu'au-delà de leur bruit, à un niveau partagé
  entre les colonnes ;
- **bouger n'est pas rompre.** Une distribution qui a dérivé est un
  avertissement.

Une règle propre à la référence est rompue par son premier échec ; une règle
qui y échouait déjà n'est rompue que par un taux mesurablement plus élevé. Une
colonne que le contrat ne décrit pas est notée, pas rompue.

La clause teste la façon dont les valeurs **se lisent**, pas le type que le
labo infère. Le type inféré (catégoriel ou texte, nombre ou identifiant) dépend
du nombre de valeurs distinctes qu'un fichier se trouve contenir : sur deux
moitiés d'un même fichier de 118 lignes, il changeait pour une colonne dans une
vérification sur deux.

Mesuré sur deux moitiés d'un même fichier, où rien n'a changé : aucune clause
rompue sur trois démos sur cinq, 2 % des vérifications sur titanic, et des
avertissements de dérive dans 0,5 à 7,5 % des cas. La cinquième démo contient un
prix négatif, et la moitié qui ne le contient pas donne un contrat que l'autre
moitié rompt : un constat exact.

Le contrat contient des noms, des bornes, des parts et des effectifs, jamais une
ligne. Vérifier n'est pas nettoyer : rien n'est réparé, et rien n'est bloqué.

## Anomalies

Isolation forest écrite à la main et seedée : 100 arbres, sous-échantillon 256,
c(n) exact. Rejouable depuis la recette.

Les lignes qu'elle retire ne sont pas des lignes ordinaires. Mesuré sur les
lignes de test de quatre démos, le meilleur modèle se trompe sur 15,4 % des
lignes que la forêt signale contre 1,8 % des autres sur la démo fraud, et
23,1 % contre 18,1 % sur titanic. Un score mesuré après cette étape l'est sans
elles, et le Studio le dit avant que les données partent au labo.

## Console SQL

DuckDB-Wasm, MIT, auto-hébergé, mono-thread (pas d'en-têtes COOP/COEP). Épinglé
à **1.28.0** pour une raison mesurée : à partir de 1.29 les binaires dépassent
la limite Cloudflare de 25 Mio par fichier.

Deux tables sont prêtes à l'ouverture de la console, et tout CSV, Parquet ou
JSON attaché à la session en ajoute une.

| Table     | Ce qu'elle est                                                                       | Lue par       |
| --------- | ------------------------------------------------------------------------------------ | ------------- |
| `dataset` | le fichier tel qu'il a été déposé, avant la recette et avant une jointure            | DuckDB        |
| `cleaned` | la table que le Data Studio tient en ce moment : sa lecture, la jointure, la recette | l'application |

Deux tables et non une, parce que les deux lectures diffèrent et que chacune a
son usage. Un résultat sur `dataset` se rattache à un fichier que vous pouvez
rouvrir ; un résultat sur `cleaned` est celui sur lequel le ML Lab
s'entraînerait. Mesuré sur les dix fichiers de démonstration et sur deux
exports français : les deux lectures concordent sur huit démos. Sur
`cafe-sales`, DuckDB lit `quantity` comme du texte, parce que deux cellules
portent une marque que l'application compte comme manquante, et refuse
`SUM(quantity)` ; sur une virgule décimale il lit le prix comme du texte et
`AVG` ne répond rien ; un fichier windows-1252, il le refuse en bloc. Et la
recette change les réponses à elle seule : 891 lignes contre 784 sur `titanic`,
sept graphies d'un produit contre quatre sur `cafe-sales`.

`cleaned` est rechargée chaque fois que la recette ou une jointure déplace la
table. Un résultat à l'écran qui lisait la précédente est marqué comme tel et
reste là jusqu'à ce que vous relanciez la requête. Quand DuckDB ne sait pas lire
le fichier d'origine, la console s'ouvre sur `cleaned` seule et montre le
message de DuckDB. Relue par DuckDB, `cleaned` retrouve la table de
l'application sur 73 colonnes sur 74 de ces douze fichiers ; la dernière compte
« 4.5 » et « 4.50 » pour un seul nombre.

Un résultat s'exporte en CSV ou en **Parquet**, ou part au ML Lab, en un clic.
Les trois sont écrits par le moteur via `COPY … TO` et portent toutes les lignes
du résultat, pas les 200 que la console peint ; un NULL part comme une cellule
vide. Voir [envoyer un résultat SQL au ML Lab](/docs/sql-vers-le-lab).

## Et ensuite ?

- [Passer un résultat SQL au ML Lab](/docs/sql-vers-le-lab) — le geste le plus utile de cette section.
- La [référence du ML Lab](/docs/reference-ml) pour ce qui se passe ensuite.
