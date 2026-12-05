---
slug: scorer-un-lot
kind: how-to
order: 1
title: Scorer un nouveau lot de données
summary: Vous avez un modèle entraîné et un fichier de lignes à prédire. Voici le geste, et ce que LabML vérifie avant d'accepter.
---

Suppose que vous avez déjà entraîné un modèle. Sinon, commencez par le
[tutoriel](/docs/premier-modele).

## Le geste

1. Sous le classement, ouvrez **Scorer un nouveau lot**.
2. Déposez le fichier — CSV, TSV ou Excel.
3. Les prédictions apparaissent ligne par ligne, exportables en CSV.

:::try /ml?demo=iris&target=species | Entraîner iris pour essayer avec iris-field.csv

## Ce que LabML vérifie avant d'accepter

Le fichier doit porter les colonnes que le modèle attend. S'il en manque,
LabML **refuse en les nommant** (`missing-columns`) plutôt que de prédire sur
des variables absentes.

Les colonnes supplémentaires sont ignorées sans bruit : un export de production
porte souvent des identifiants dont le modèle n'a jamais eu besoin.

Le lot est lu comme le fichier d'entraînement l'a été, sous le même budget
mémoire. Un lot de plus de 20 millions de cellules est refusé (`too-large`)
plutôt que lu en entier.

## Si le fichier contient la vraie réponse

Alors LabML ne se contente pas de prédire : il compare, et affiche les mêmes
métriques que le classement.

C'est le geste de production le plus utile — vérifier qu'un modèle tient encore
sur des données qu'il n'a jamais vues. Savoir si un écart avec le score de test
est une vraie baisse ou le tirage d'un petit lot, c'est ce que tranche la
vérification en production ci-dessous.

## La vérification en production

Chaque lot scoré est comparé à ce sur quoi le modèle a été entraîné, et le
panneau rend un verdict avec ses trois signaux.

| Signal      | Question                                                         | Ce qu'il demande                 |
| ----------- | ---------------------------------------------------------------- | -------------------------------- |
| Colonnes    | les entrées ressemblent-elles encore aux lignes d'entraînement ? | rien de plus                     |
| Réponses    | le modèle répond-il encore comme avant ?                         | rien de plus                     |
| Performance | se trompe-t-il davantage ?                                       | la colonne cible dans le fichier |

| Verdict         | Quand                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Stable**      | rien ne se distingue du tirage                                                                                     |
| **Surveiller**  | des colonnes ou les réponses ont bougé, et la performance n'a pas mesurablement baissé, ou n'a pas pu être mesurée |
| **Réentraîner** | sur les lignes étiquetées, la baisse sort de son intervalle                                                        |

Deux règles, écrites sur le panneau :

- **une dérive est une raison de regarder, une baisse mesurée est une raison de
  réentraîner.** Sans étiquettes, le verdict s'arrête à « surveiller », et
  demande des étiquettes ;
- **une dérive ne compte que si elle se distingue du tirage.** Chaque PSI se
  lit contre son propre plafond de bruit : la valeur sous laquelle il reste,
  95 vérifications sur 100, quand le lot et la référence sont deux tirages des
  mêmes données à ces tailles. Les seuils fixes habituels (0,1 et 0,25) lisent
  un petit lot comme une dérive : sur les démos du labo, ils levaient une
  alerte forte sur 8 à 78 % des lots de 100 lignes où rien n'avait bougé, et
  sur presque tous ceux de 30 lignes.

Un modèle réimporté depuis un fichier porte sa référence avec lui (format 5).
Un export plus ancien n'en a pas : le panneau le dit, et vérifie le lot sur ses
seules étiquettes.

## Un fichier de soumission pour une compétition

Une compétition fournit un fichier sans étiquette et en attend un en retour,
avec deux colonnes sous ses propres noms, `PassengerId,Survived`. Le CSV scoré
reprend toutes les colonnes d'origine : le bon fichier pour une jointure dans
un système, le mauvais pour une plateforme. Sous le lot scoré, le bloc
**Fichier de soumission** le réduit à un identifiant et une prédiction.

Le labo ne connaît ni la plateforme ni ses règles : c'est vous qui nommez tout.

| Vous choisissez           | Ce que c'est                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| La colonne d'identifiant  | une colonne du fichier scoré, ou « numéroter les lignes à partir de 1 ». Le labo signale une colonne qui se lit comme un identifiant, sans la choisir à votre place |
| Les deux noms de colonnes | exactement ce que la plateforme attend                                                                                                                              |
| Ce qu'est une prédiction  | la classe par son nom, la probabilité de la seconde classe (binaire), une probabilité par classe (trois classes ou plus), ou la valeur (régression)                 |
| Quel modèle prédit        | le modèle mesuré, ou la même famille réentraînée sur toutes les lignes étiquetées                                                                                   |

Le fichier garde **toutes les lignes du fichier scoré, dans leur ordre**. Une
ligne dont l'identifiant est vide ou répété est écrite et comptée, jamais
supprimée : une plateforme la refuserait, et mieux vaut le savoir avant elle.

### Réentraîner sur toutes les lignes

Un run s'entraîne sur 64 % des lignes étiquetées et garde le reste pour choisir
(16 %) et pour mesurer (20 %). Une fois ce travail fait, une prédiction sur des
lignes sans étiquette peut se servir de toutes. Le prix : le modèle réentraîné
n'a plus de jeu de test. Son score est celui de son frère entraîné sur moins de
lignes.

Ce que cela rapporte a été mesuré avant de construire l'option, sur les six
démos, dix découpes chacune, avec un quart des lignes tenu à l'écart des deux
modèles :

| Démo    | Lignes étiquetées | Gain moyen sur les lignes tenues à l'écart | Mieux / pire  |
| ------- | ----------------- | ------------------------------------------ | ------------- |
| reviews | 180               | +5,0 points d'exactitude                   | 51 / 11 de 70 |
| mpg     | 298               | RMSE en baisse de 3 %                      | 47 / 13 de 60 |
| energy  | 180               | RMSE en baisse de 2 %                      | 44 / 16 de 60 |
| titanic | 668               | +0,8 point d'exactitude                    | 41 / 20 de 70 |
| fraud   | 480               | aucun                                      | 21 / 25 de 70 |
| iris    | 112               | aucun                                      | 14 / 17 de 70 |

Le gain suit la [courbe d'apprentissage](/docs/lire-une-courbe), pas la taille
du fichier : iris est la plus petite démo et ne gagne rien, parce que sa courbe
est déjà plate. Le réentraînement est donc proposé, jamais par défaut, et le
bloc dit quel modèle a prédit le fichier. Le mélange ne se réentraîne pas : ses
membres sont choisis sur les lignes de validation.

### Ce qu'une soumission n'est pas

Ce n'est pas un score. Le labo ne connaît ni la métrique de la plateforme ni ses
lignes privées, et ne promet aucun rang. Et un classement public s'use comme un
jeu de test : chaque soumission comparée pour garder la meilleure est un choix
fait avec lui, le même effet que le [registre du jeu de test](/docs/reference-ml)
compte à l'intérieur du labo.

## Les colonnes de décision

Si le modèle scoré porte une règle de décision multiclasse — figée dans le
laboratoire, puis exportée avec lui —, le CSV produit gagne deux colonnes :

| Colonne           | Contenu                                                                         |
| ----------------- | ------------------------------------------------------------------------------- |
| `policy_decision` | La classe retenue par la règle, ou une cellule vide si la règle s'est abstenue. |
| `decision_status` | `decided` ou `abstained`.                                                       |

La colonne `predicted` reste la prédiction brute du modèle. Les deux colonnes
de décision ne la remplacent pas : elles disent ce que la règle a choisi d'en
faire. Une ligne en abstention est un dossier à router vers une revue humaine,
pas une erreur du modèle.

Sans règle attachée au modèle, ces colonnes n'apparaissent pas du tout.

Un modèle binaire dont vous avez déplacé le **seuil** hors de 0,50, et un modèle
dont vous avez demandé d'écrire les **ensembles de prédiction**, ajoutent les
leurs :

| Colonne                         | Contenu                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `threshold_decision`            | La classe décidée à votre seuil. `predicted` reste la réponse du modèle. |
| `prediction_set`, `set_size`    | Les classes de l'ensemble de la ligne, jointes par `\|`, et leur nombre. |
| `interval_low`, `interval_high` | En régression : la prédiction moins et plus la même marge.               |

Au-dessus du tableau des métriques, le résultat compte ce que chacun a fait :
les lignes que le seuil a décidées autrement que le modèle, et les lignes avec
une classe, plusieurs ou aucune. Avec la cible dans le fichier, il va plus
loin : le coût du seuil contre celui de la réponse du modèle, chiffré avec vos
deux coûts, et la couverture observée sur le fichier à côté de celle mesurée
sur le jeu de test. Ce sont deux lectures sur ce fichier. Un seuil choisi sur
les lignes d'un run ne paie pas toujours sur d'autres lignes, et une couverture
ne vaut que pour des lignes comme celles qui l'ont calibrée : la
[référence](/docs/reference-ml) donne les chiffres mesurés sur les fichiers de
démonstration.

Les mêmes colonnes et les mêmes comptes sortent d'un modèle réimporté depuis
son export, qui porte le seuil et le quantile depuis le format 6. Le tableau
des métriques continue de lire la réponse du modèle, comme la colonne de test.

## Les cellules remplies dans le fichier scoré

Un fichier scoré est rempli comme les lignes d'entraînement l'ont été : un nombre
manquant prend la médiane d'entraînement, une catégorie manquante la plus
fréquente à l'entraînement. Le résultat dit combien de cellules de chaque colonne
cela représente : un fichier qui arrive à moitié vide dans une colonne dont le
modèle dépend ne passe pas en silence.

## Les étiquettes jamais vues

Si votre lot contient une classe absente de l'entraînement, LabML la prédit
quand même mais l'**exclut des métriques**, en annonçant combien de lignes sont
concernées. Le modèle ne peut pas prédire une classe qu'il n'a jamais
rencontrée ; l'inclure dans la justesse serait la fausser.

## Et ensuite ?

- [Comparer deux runs](/docs/comparer-deux-runs) si le score a bougé.
- La [table des refus](/docs/refus) si le fichier a été refusé.
