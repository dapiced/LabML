---
slug: reference-ml
kind: reference
order: 2
title: Référence — ML Lab
summary: Ce que fait chaque panneau du ML Lab, ce qu'il calcule exactement, et ce qu'il ne prétend pas faire.
---

À consulter, pas à lire. Un panneau par section, dans l'ordre où ils
apparaissent sous le classement.

:::try /ml?demo=titanic&target=survived | Ouvrir le ML Lab, titanic prêt

## Lecture du fichier

Le fichier est lu dans le navigateur. L'encodage est décidé **en essayant** :
UTF-8 en mode strict échoue sur des accents cp1252, donc le repli est une
certitude et non une préférence. Le délimiteur est le candidat qui découpe
chaque ligne échantillonnée en le même nombre de colonnes. Le séparateur
décimal est décidé **par colonne**, jamais par fichier, et une colonne n'est
réécrite que si au moins 90 % de ses valeurs sont des nombres sous cette forme.

La lecture est annoncée avec ses compteurs quand elle s'écarte du défaut. Un
fichier UTF-8 à virgules ne déclenche aucune carte : pas de friction pour le
cas ordinaire.

## Profil et choix de la cible

Chaque colonne reçoit un type inféré (numérique, catégorielle, booléenne,
texte, date), son nombre de valeurs distinctes, son taux de valeurs manquantes
et ses extrêmes. Choisir une cible déclenche la détection de tâche
(classification binaire, multiclasse, régression) et la **détection de fuite** :
une colonne qui reflète presque parfaitement la cible est exclue
automatiquement et nommée.

Les **colonnes jumelles** sont signalées aussi, dès la lecture du fichier : deux
colonnes en correspondance un pour un (`class` et `pclass`), ou une colonne qui
se déduit d'une autre (`adult_male` de `who`). Contrairement à une fuite, une
jumelle n'est **pas exclue** : sa carte le dit et vous laisse le choix. Des
jumelles se partagent l'importance et les valeurs de Shapley, et laissent un
contrefactuel changer l'une sans l'autre. Mesuré sur titanic sur dix découpes,
les retirer ne déplace aucun score (0,813 contre 0,814 d'exactitude moyenne) :
c'est une affaire de lecture du modèle, pas de performance. Le test est exact,
sur des valeurs vues assez souvent pour en juger : il a trouvé les trois paires
de titanic et rien sur les neuf autres fichiers de démonstration.

Pendant un entraînement, et pendant tout calcul qui en dépend (recherche
d'hyperparamètres, courbe d'apprentissage, classement robuste, scoring d'un
lot), la cible et les colonnes sont **verrouillées**. Les changer à ce
moment-là classerait les résultats sous une question à laquelle ils ne
répondent pas ; il faut attendre la fin ou annuler.

## Entraînement et classement

Huit familles écrites à la main, plus un ensemble, plus une baseline naïve.
Découpe **64 / 16 / 20** — entraînement, validation, test — seedée à 42.

Le gagnant est **élu sur la validation** ; le chiffre publié vient du **test**,
jamais touché pour choisir. L'écart entre les deux est affiché : c'est le prix
de la sélection, et le cacher rendrait le score flatteur.

La baseline répond toujours la classe majoritaire (ou la moyenne en
régression). Un modèle qui ne la dépasse pas n'a rien appris, quel que soit son
score absolu.

La découpe est stratifiée par classe. Une classe qui n'a **qu'une seule
ligne** reste du côté entraînement : l'envoyer au test laisserait les modèles
sans aucun exemple d'elle. Si toutes les classes n'ont qu'une ligne, il ne
reste rien à tester, et l'entraînement refuse avec `too-few-rows` plutôt que
de publier des métriques calculées sur un ensemble vide.

Précision, rappel et F1 sont des moyennes **macro**, calculées comme dans
scikit-learn : sur les classes présentes dans les vraies valeurs ou dans les
prédictions. Une classe absente des deux ne compte pas comme un zéro ; une
classe prédite mais jamais vraie compte, parce que ces prédictions sont toutes
fausses.

### Classer sur autre chose que l'exactitude

La métrique du classement est un choix : l'exactitude par défaut, le F1, le
rappel, la précision, la ROC-AUC en binaire, et depuis V73 la **log loss** et le
**Brier**. Quelle que soit la métrique, la validation choisit et le test mesure.

L'exactitude regarde seulement de quel côté tombe la prédiction : dire 51 % ou
99 % pour une ligne qui se révèle positive compte pareil. Quand la probabilité
elle-même sert (un seuil de décision, un coût, une liste triée par risque),
c'est sa qualité qui compte, et deux scores la mesurent. Pour les deux, plus
bas est meilleur.

- **Log loss** : la moyenne de −log(probabilité donnée à la vraie classe). Elle
  punit fort une réponse annoncée avec assurance et fausse.
- **Brier** : la moyenne du carré de l'écart entre la probabilité annoncée et
  ce qui est arrivé, divisée par deux pour qu'en binaire ce soit le (p − y)²
  habituel. Il est borné : aucune ligne ne décide seule de l'ordre.

Mesuré sur les quatre démos de classification, dix graines, un quart des lignes
tenu à l'écart de tout : le modèle couronné diffère de celui de l'exactitude
dans 5 à 9 runs sur 10. Le choix tient sur les lignes tenues à l'écart là où il
compte : sur reviews la log loss du champion passe de 2,88 à 0,78, sur iris de
0,27 à 0,12, pour 1,3 point d'exactitude perdu au plus (et un gain sur iris).
Sur fraud et titanic il change peu. La log loss est aussi la plus fragile : sur
une validation de quelques dizaines de lignes, le Bayes naïf a atteint 7,1 et
le k-NN 3,2 à cause d'une poignée d'erreurs très assurées. C'est pourquoi
l'interface renvoie au Brier sur les petits fichiers.

L'arbre et la forêt ne donnent pas de probabilités ici. Sous log loss, Brier ou
ROC-AUC, ils sont **placés en dernier et nommés**, pas jugés moins bons.

Sous le classement, « Qualité des probabilités » liste la log loss, le Brier et
l'**erreur de calibration** (ECE) de chaque famille sur les lignes de test.
L'erreur de calibration demande : quand le modèle dit 80 %, a-t-il raison 80 %
du temps ? Elle est affichée et ne classe jamais, pour une raison que le
tableau montre lui-même : la baseline naïve annonce toujours la part de chaque
classe, son erreur de calibration vaut donc 0,001 à 0,009 sur les démos, et
elle dit la même chose à toutes les lignes. Sous 100 lignes de test la colonne
n'est pas affichée : répartie en dix tranches, la valeur bougeait d'une graine
à l'autre d'autant que sa propre taille.

## Ce qui tient lieu d'une cellule manquante

Un modèle ne sait pas lire une cellule vide. Avant l'entraînement, un nombre
manquant ou illisible devient la **médiane** des lignes d'entraînement, une
catégorie manquante la **plus fréquente**, et un texte manquant reste sans aucun
mot. Les valeurs de remplissage sont ajustées sur les seules lignes
d'entraînement.

Depuis V71, c'est compté. Sous le classement, dans le rapport et dans la fiche de
modèle, chaque colonne remplie dit combien de cellules étaient vides, combien
contenaient quelque chose d'illisible comme nombre (plus souvent un problème de
lecture qu'un trou), et ce qui les a remplacées. Un fichier scoré dit la même
chose pour ses propres lignes. Les marqueurs habituels d'une valeur manquante
(`NA`, `n/a` et semblables) comptent comme vides.

Une colonne remplie à plus de **la moitié** est dite « surtout sa valeur de
remplissage ». C'est une règle de lecture, pas un seuil tiré des scores : sur
titanic, `deck` est vide à 77 %, et la garder, la retirer ou la recoder en
connu/inconnu donne 0,813, 0,818 et 0,817 d'exactitude moyenne sur dix découpes,
ce qui est du bruit. Ce qui change, c'est la lecture de son importance : celle
d'une colonne presque constante.

## Le journal du run

Certaines étapes d'un run sont facultatives : l'ensemble est optionnel, les
workers auxiliaires ne font que gagner du temps, une famille qui échoue sur un
pli du classement robuste rapporte quand même les autres. Quand l'une d'elles
renonce, le run reste utilisable et le **journal du run** dit ce qui s'est
passé, à côté du résultat concerné et dans le rapport HTML : quelle étape,
quelle famille, combien de fois, et l'erreur rencontrée.

Un run dont toutes les étapes ont réussi n'affiche aucun journal. Le journal
reste dans le run ; rien n'est envoyé nulle part.

## Solidité des chiffres

Le jeu de test est rééchantillonné 1 000 fois par bootstrap et la métrique
recalculée à chaque fois ; l'intervalle est l'endroit où elle atterrit 95 fois
sur 100. Les tirages sont **appariés** entre modèles, donc les comparaisons
sont légitimes. Ces intervalles mesurent la sensibilité au tirage du test —
**pas** la variance d'entraînement, et le panneau le dit.

Un intervalle large est une information, pas un défaut.

## Ce jeu de test a-t-il trop servi ?

Dans un run, la validation choisit le gagnant et le jeu de test ne fait que le
mesurer. Entre les runs, rien ne faisait respecter cette règle : entraîner,
lire le score de test, retirer une colonne, réentraîner, garder le meilleur des
deux, et c'est le jeu de test qui vient de choisir. Le score qui reste est le
plus chanceux.

Le **registre du jeu de test** compte, pour le fichier et la cible en cours,
combien de **configurations distinctes** le jeu de test actuel a notées. Une
configuration est un ensemble de colonnes, plus la pondération de classes.
Réentraîner la même ne compte pas : le labo est déterministe, les chiffres sont
les mêmes, et lire deux fois un chiffre ne choisit rien.

| Runs notés | Ce que dit le panneau                                                      |
| ---------- | -------------------------------------------------------------------------- |
| 1          | une mesure : rien n'a été choisi avec lui                                  |
| 2 à 4      | comparer, c'est déjà choisir ; l'effet reste faible                        |
| 5 à 9      | **usé** : lire le meilleur score comme optimiste                           |
| 10 et plus | **épuisé** : le jeu de test ne distingue plus le meilleur du plus chanceux |

Les deux seuils ont été mesurés, pas tirés d'une formule. Sur les trois démos,
un utilisateur qui garde le meilleur score de test de 5 configurations le voit
dépasser de 0,2 à 0,8 fois le bruit entre deux découpes ce que la même
configuration obtient sur une autre découpe, et jusqu'à ce bruit lui-même à
partir de 10. Sur titanic, cela fait +1,7 point d'exactitude à 5 runs. Plus les
configurations se valent vraiment, plus la meilleure n'est que la plus
chanceuse.

À partir du seuil « usé », le panneau propose une **nouvelle découpe** : la
graine suivante, un jeu de test que ce fichier n'a jamais eu. Entraînez une
seule fois la configuration retenue, et lisez ce score. Trois choses à savoir :

- une nouvelle découpe redistribue **les mêmes lignes**. Ce ne sont pas de
  nouvelles données, et le panneau compte les découpes déjà tirées ;
- la proposition attend le seuil « usé » à dessein : une découpe qu'on retire
  à volonté est une chose de plus avec laquelle chercher le bon chiffre ;
- une découpe **chronologique** n'a qu'un jeu de test, les lignes les plus
  récentes. Aucun autre tirage n'existe, et le panneau dit que seules des
  données plus récentes peuvent le remplacer.

Le registre est tenu dans ce navigateur, à part des runs : supprimer un run ne
dé-lit pas son jeu de test. Il garde une empreinte de chaque configuration,
jamais un nom de colonne ni une ligne. Le compte, tel qu'il était, rejoint le
run, son rapport et les limites de sa fiche de modèle.

Parce qu'il vit dans le navigateur, le registre se perd avec le stockage du
navigateur, et un registre perdu repart à « première lecture » sans un mot. Une
[sauvegarde](/docs/sauvegarder-et-restaurer) l'emporte, et en restaurer une ne
peut qu'ajouter des lectures, jamais en retirer.

## Le classement est-il réel ?

À la demande : 5 répétitions × 2 moitiés, dix ajustements par famille, avec
moyenne, dispersion, et la fréquence à laquelle le leader bat réellement le
second. Le jeu de test reste **hors** des plis : ceci reclasse, cela ne
re-teste pas.

## Recherche d'hyperparamètres

Recherche aléatoire seedée, jusqu'à 16 configurations, notées par validation
croisée 3 plis **sur l'entraînement seul**. Le test est scoré exactement une
fois, à la fin.

## Courbe d'apprentissage

Un modèle réentraîné sur des fractions croissantes et emboîtées de
l'entraînement, chacune scorée sur le même test complet, avec une bande
bootstrap. Si la courbe monte encore au bord droit, collecter plus de lignes
vaut le coup ; si elle est plate, travaillez les variables ou le modèle.

## Explications

- **Lecture en clair** : le score, l'écart à la baseline, le rappel, les
  colonnes décisives.
- **Matrice de confusion**, **courbe ROC**, **importance par permutation**
  (agnostique au modèle : la chute de justesse quand la colonne est mélangée).
- **Dépendance partielle** : la prédiction moyenne quand une colonne balaie sa
  plage, tout le reste inchangé.
- **What-if** : éditez les valeurs, la prédiction se recalcule localement.

## Ensembles de prédiction

Une prédiction est une réponse ; elle ne dit pas à quel point le modèle est sûr
de cette ligne. Le panneau des ensembles de prédiction fait répondre le modèle
par un **ensemble de classes** (« chat ou lynx »), ou par une **valeur avec une
marge** (« 42 ± 6 »), dimensionnés pour que la vérité tombe dedans au taux que
vous choisissez : 80, 90 ou 95 %. Une réponse large, c'est le modèle qui dit
qu'il ne sait pas trancher.

La méthode est la prédiction conforme par découpe. Sur des lignes que le modèle
n'a pas vues à l'ajustement, le laboratoire mesure à quel point il se trompe,
prend le quantile de ces erreurs au niveau demandé, et s'en sert comme seuil
pour toute nouvelle ligne.

Le laboratoire ne demande pas à être cru. Le seuil est calibré sur une moitié
du jeu de test et **mesuré sur l'autre**, dans les deux sens, et la couverture
mesurée est affichée à côté de la cible avec son intervalle. Le jeu de
validation n'est pas utilisé : il a choisi le modèle gagnant, ce qui fait
paraître ses erreurs plus petites qu'elles ne sont.

Trois limites, écrites aussi dans le panneau :

- la promesse est une **moyenne** sur des lignes comme celles-ci, pas une
  promesse pour chaque classe, chaque segment ou chaque ligne ;
- elle cesse de tenir quand les nouvelles données dérivent de celles du run ;
- en régression, la marge est la même pour toutes les lignes.

Quand le jeu de test est trop petit pour le niveau demandé (95 % exige 19
lignes par moitié), aucun seuil n'est donné et le panneau dit combien de lignes
manquent.

### Dans un fichier scoré, et dans l'export

Le panneau a une case, « écrire ces ensembles ou intervalles dans les fichiers
scorés et l'export du modèle », **décochée tant que vous ne la cochez pas** :
l'analyse tourne d'elle-même après chaque entraînement, et un fichier ne doit
pas gagner des colonnes que personne n'a choisies. Cochée, chaque ligne scorée
reçoit son ensemble (`prediction_set`, `set_size`) ou son intervalle
(`interval_low`, `interval_high`), et l'export porte le seuil avec son niveau,
les lignes qui l'ont calibré et la couverture mesurée ici. Un modèle réimporté
écrit alors les mêmes ensembles sur les mêmes lignes.

Le fichier scoré dit ce que le seuil a donné : combien de lignes ont reçu une
classe, plusieurs, aucune. Quand le fichier porte la cible, il donne aussi la
couverture observée sur ce fichier, avec son intervalle, à côté de celle
mesurée sur le jeu de test. Sans cible, il dit que la couverture ne peut pas y
être mesurée, et renvoie à la vérification en production.

Ce chiffre est une lecture, jamais une promesse, pour deux raisons que le labo
a mesurées :

- **un seuil tiré de peu de lignes est lui-même un tirage.** Mesuré sur 2 000
  lignes fraîches de même nature, un seuil à 90 % calibré sur 80 lignes de test
  a couvert 82, 89 et 90 % selon trois tirages d'entraînement ;
- **un petit lot bouge beaucoup.** Sur les fichiers de démonstration, dix
  graines et un quart des lignes mis de côté, la couverture sur ces lignes a
  valu 76 à 83 % en moyenne pour 80 visés, et de 59 à 100 % sur des lots de 37
  à 222 lignes. Sur le lot iris dérivé, elle a lu 72 % pour 80 visés.

## Seuil de décision

Courbe précision-rappel, courbe de calibration, et un seuil que **vous**
décidez, chiffré par vos coûts de faux positif et de cas manqué. Une
probabilité n'est pas une décision ; le seuil est enregistré avec le run.

La suggestion « optimal pour ces coûts » est choisie sur le jeu de
**validation**, et les chiffres affichés à côté sont mesurés sur le jeu de
test, qui n'a pas participé au choix. Un seuil choisi sur le jeu de test lui
serait ajusté, et ses métriques cesseraient d'être une mesure. Quand un run n'a
pas de jeu de validation contenant les deux classes, aucun seuil n'est suggéré
et le panneau dit pourquoi.

**Ne rien signaler est aussi une réponse.** Quand une fausse alerte coûte bien
plus qu'un cas manqué, la décision la moins chère sur la validation peut être
de ne signaler aucune ligne. Ce n'est pas un seuil : le panneau le dit en une
phrase et n'offre aucun bouton, puisque même à 0,99 le curseur signale encore
les lignes dont le modèle est le plus sûr. Jusqu'à V83, cette décision revenait
sous la forme d'un seuil de 1,00, qui signale toute ligne dont la probabilité
vaut exactement 1. Les k plus proches voisins et le Bayes naïf donnent de
telles lignes, 2 à 56 % des lignes de validation sur les démos binaires, et
pour eux l'économie affichée à côté de la suggestion était calculée pour une
autre décision que celle choisie : un chiffre affiché a bougé dans 428 cas sur
2 940 mesurés, et dans aucun sur les autres modèles. Les rééchantillons qui ont
préféré ne rien signaler sont désormais comptés à côté de la plage.

### À quel point une suggestion est sûre

**Un seuil choisi sur cent lignes est un tirage.** Rééchantillonnez les lignes
de validation et choisissez de nouveau : sur 20 graines, le seuil suggéré a
bougé sur une plage large de 0,27 à 0,36 sur titanic (133 lignes de validation)
et de 0,40 à 0,47 sur fraud (96 lignes, dont 8 fraudes). Le panneau affiche
cette plage à côté de la suggestion.

**Les coûts impliquent leur propre seuil.** Si un cas manqué coûte cinq fois une
fausse alerte, signaler une ligne dès que sa probabilité atteint 1 / (1 + 5)
minimise le coût attendu, dans la mesure où les probabilités sont calibrées.
Rien n'est choisi sur aucune ligne. Mesuré sur les lignes de test des trois
démos binaires, pour trois paires de coûts, ce seuil a coûté autant que celui
choisi sur la validation, ou moins, dans 8 cas sur 9 : 104,1 contre 110,3 sur
titanic, 12,2 contre 14,3 sur fraud. Le panneau propose les deux, et la courbe
de calibration à côté dit jusqu'où se fier au second.

**Chacun dit ce que les lignes de validation peuvent dire.** Le panneau estime
ce qu'un seuil économise face à la réponse du modèle, pour 100 lignes, avec
l'intervalle que donnent 90 % des validations rééchantillonnées. Pour le seuil
choisi sur la validation, l'économie est lue sur les lignes absentes de chaque
rééchantillon, car une économie lue sur les lignes qui l'ont choisi est
optimiste. Puis l'un de deux verdicts :

- **la validation dit que ça paie**, quand tout l'intervalle est une économie.
  Sur les 360 verdicts de la mesure, 12 l'ont dit, et les 12 seuils ont coûté
  moins sur les lignes de test ;
- **elle ne peut pas le dire**, avec le nombre de lignes qui n'ont pas suffi.
  C'est la réponse habituelle sur quelques dizaines de lignes, et c'est la
  réponse honnête.

Il n'y a pas de troisième verdict. Un intervalle entièrement du côté de la
perte s'est trompé 7 fois sur 9 sur la démo fraud, donc il n'est pas annoncé
comme une perte. Et aucune règle rééchantillonnée n'a remplacé la suggestion :
la médiane des seuils rééchantillonnés et le milieu de la partie plate de la
courbe de coût ont coûté la même chose sur le test.

Le tableau sous les suggestions mesure toujours, sur le jeu de test, le seuil
que vous avez réglé. C'est le chiffre à lire ; les lignes au-dessus disent quoi
en attendre à l'avance.

### Le seuil décide les fichiers scorés

Sur un modèle binaire, le seuil que vous réglez **décide chaque fichier scoré
et part avec l'export du modèle**. Laissé à 0,50, c'est la réponse du modèle et
rien ne change : le fichier est le même, au caractère près. Déplacé, un fichier
scoré gagne une colonne `threshold_decision` à côté de `predicted`, qui reste
la réponse du modèle, et le résultat compte les lignes décidées autrement.
L'export porte le seuil avec ses deux coûts, et un modèle réimporté décide les
mêmes lignes de la même façon.

Jusqu'à V75, le seuil restait dans son panneau : un fichier était décidé à 0,5
quoi que dise le curseur, et rien ne le disait. Sur titanic, un seuil choisi
pour un cas manqué cinq fois plus cher qu'une fausse alerte a déplacé 15 à 113
lignes sur 222.

Quand le fichier porte la cible, le résultat chiffre les deux décisions avec
vos coûts, côte à côte, et dit laquelle a coûté le moins. Lisez cette ligne.
Sur dix graines, avec un quart des lignes mis de côté, le seuil suggéré sur la
validation a coûté moins sur ces lignes pour titanic (119,5 contre 121,3 en
moyenne) et **plus** pour fraud (17,0 contre 15,2) et pour reviews (14,1 contre
11,6). Un seuil choisi sur quelques dizaines de lignes de validation est
lui-même un chiffre bruité.

## Décider en multiclasse

Au-delà de deux classes, un seul curseur ne suffit plus. Le panneau de décision
multiclasse donne **un seuil par classe**, et une règle énoncée : une classe est
candidate si sa probabilité atteint son seuil ; entre plusieurs candidates, celle
dont l'excédent normalisé est le plus grand l'emporte ; les égalités sont
tranchées par l'ordre des classes, toujours le même.

Quand aucune classe n'atteint son seuil, la règle **s'abstient** et le dit. Elle
ne retombe pas en silence sur la classe la plus probable — c'est précisément ce
qu'un seuil sert à empêcher. Mettre tous les seuils à zéro reproduit exactement
l'argmax, avec une couverture totale : la règle par défaut ne change rien tant
que vous n'avez rien demandé.

Deux justesses sont affichées côte à côte : la justesse globale, où une
abstention compte comme une erreur, et la justesse conditionnelle aux lignes
décidées. La première répond à « que vaut le système », la seconde à « que vaut
la règle quand elle se prononce ».

L'éditeur travaille sur la **partition de validation**, jamais sur le test. Vous
figez la règle avant de révéler le résultat de test ; la modifier après cette
révélation marque le résultat comme exploratoire plutôt que de laisser croire
qu'il a été obtenu à l'aveugle. Sans partition de validation — un dataset trop
petit, par exemple — le panneau explique pourquoi il ne s'affiche pas.

## Où le modèle échoue

Le test est découpé par chaque colonne catégorielle — **y compris celles hors
des variables**, où des effets de proxy peuvent se cacher. Les tranches de
moins de 8 lignes sont exclues. Un écart est une piste à examiner, pas un
verdict.

## Le modèle traite-t-il les groupes différemment ?

L'analyse par segments regarde toutes les colonnes et cherche où le modèle est
le plus faible. L'**audit par groupe** pose une autre question, sur **une
colonne que vous désignez** : un modèle peut être exact à 80 % partout et dire
pourtant « oui » à la plupart d'un groupe et à peu d'un autre, ou rater plus de
cas réels chez l'un.

Pour une cible binaire, chaque groupe reçoit trois taux, chacun avec un
intervalle :

- **a dit « oui »** : la part prédite positive (l'écart entre groupes est la
  parité démographique) ;
- **cas réels retrouvés** : la part des vrais positifs retrouvés (égalité des
  chances) ;
- **fausses alertes** : la part des vrais négatifs signalés.

Chaque écart est lu par rapport au groupe le plus nombreux et porte son propre
intervalle. Quand l'intervalle contient zéro, l'écart est dans le bruit. Ce
n'est **pas** une preuve de traitement égal : avec peu de lignes, seul un écart
important se verrait, et le panneau le dit. Une cible multiclasse reçoit la
part de réponses correctes par groupe ; une régression, l'erreur moyenne,
signée et absolue.

Trois règles, écrites dans le panneau :

- **le laboratoire ne décide pas quelle colonne est sensible** : vous la
  désignez, et rien ne tourne avant. Une colonne écartée des variables peut être
  auditée aussi : un modèle peut l'atteindre par d'autres colonnes qui la
  remplacent ;
- **un écart est un constat, pas un verdict** : aucun seuil légal n'est
  appliqué et rien n'est corrigé ;
- **un groupe trop petit n'est pas comparé** : sous 20 lignes de test il est
  listé avec son effectif, et un taux reposant sur moins de 10 cas n'est pas
  calculé.

La décision auditée est celle que vous avez réglée : le seuil choisi dans le
panneau de décision s'il y en a un, la réponse du modèle sinon.

## La fiche de modèle

Le rapport de run est un compte rendu technique pour celui qui a entraîné le
modèle. La **fiche de modèle** s'adresse à celui qui doit décider de s'en servir
ou de l'approuver : à quoi le modèle sert, sur quoi il a été construit, ce qu'il
vaut, où il échoue, et ce qui n'a jamais été vérifié. Elle se télécharge en HTML
ou en Markdown, depuis le run à l'écran comme depuis un run enregistré ou
partagé.

Deux règles la gouvernent :

- **Rien n'est inventé.** L'usage prévu, ce pour quoi le modèle ne doit pas
  servir et qui en répond sont saisis par vous. Laissés vides, la fiche écrit
  « non renseigné » et annonce en tête qu'elle est incomplète. Elle ne devine
  pas un usage.
- **Ce qui n'a pas été évalué est listé.** Une analyse que personne n'a lancée
  (le classement robuste, les segments, les ensembles de prédiction…) apparaît
  sous « Non évalué » au lieu de disparaître. Un audit par groupe jamais lancé
  y figure aussi : une fiche muette se lirait comme « vérifié, rien trouvé ».

Les analyses rattachées à un run décrivent le modèle qui était inspecté quand
elles ont été calculées, qui n'est pas toujours le gagnant. Chaque section
nomme son modèle et le dit quand ce n'est pas celui de la fiche.

La fiche ne contient que des chiffres, jamais une ligne des données. Ce que
vous saisissez est conservé avec le run dans votre navigateur et voyage dans son
lien de partage.

## Rejouer une ligne

Le panneau « Et si… » peut **rejouer** sa ligne à travers le modèle inspecté :
les questions posées par un arbre de décision, le décompte des arbres d'une
forêt, les cinq lignes auxquelles un k-NN l'a comparée, la prédiction qu'un
boosting construit tour après tour. Le rejeu parcourt le modèle lui-même : sa
dernière étape est la prédiction affichée, et ses questions sont écrites dans
les unités du fichier. Voir
[rejouer une prédiction](/docs/rejouer-une-prediction).

## Ce qui changerait la réponse

Sur une classification, le même panneau peut chercher un **contrefactuel** : le
plus petit changement de la ligne, sur une ou deux colonnes, qui fait répondre
une autre classe au modèle inspecté. Seules des valeurs observées dans les lignes
d'entraînement sont essayées, les colonnes que vous verrouillez sont laissées
telles quelles, et chaque changement vient avec deux lectures : la ligne modifiée
ressemble-t-elle encore à une ligne d'entraînement, et combien des autres modèles
entraînés suivent. Voir
[chercher ce qui changerait une prédiction](/docs/chercher-un-contrefactuel).

## Exporter, importer, scorer

Le modèle s'exporte en JSON avec son manifeste : famille, pipeline, versions.
Il se réimporte dans une session vierge et score un CSV. Une règle de décision
multiclasse figée voyage avec l'export, et le CSV scoré porte alors deux
colonnes de plus — voir [la page des formats](/docs/formats). Depuis le format
6, le seuil d'un modèle binaire et le quantile conforme voyagent aussi, chacun
avec sa provenance : un fichier est décidé de la même façon par le run en cours
et par l'export. Les cinq raisons
de refus à l'import sont nommées — voir la [page des refus](/docs/refus).

Depuis le format 5, l'export porte aussi une **référence de production** : des
parts et des effectifs qui décrivent les colonnes et les réponses du modèle,
jamais une ligne. Chaque lot scoré ensuite, par le run en cours ou par le
fichier réimporté, reçoit une **vérification en production** : un verdict
(stable, surveiller, réentraîner) à partir de trois signaux, les colonnes, les
réponses, et la performance quand le fichier porte des étiquettes. Une dérive
ne compte qu'au-dessus de son propre plafond de bruit, et seule une baisse
mesurée dit « réentraîner ». Voir [scorer un lot](/docs/scorer-un-lot).

Un fichier scoré sans étiquette peut repartir en **fichier de soumission** pour
une compétition : un identifiant et une prédiction sous les noms que vous
donnez, toutes les lignes gardées dans leur ordre. Le modèle mesuré prédit par
défaut ; la même famille réentraînée sur toutes les lignes étiquetées est
proposée, et annoncée comme un modèle que personne n'a mesuré. Voir
[scorer un lot](/docs/scorer-un-lot).

Un lien de partage transporte les métriques et les graphiques du run dans le
fragment d'URL, jamais les données. Un lien coupé ou abîmé ne donne jamais une
page à moitié lue : s'il ne se décode pas, ou si une partie du run qu'il porte
n'a pas la forme qu'écrit LabML, la page refuse de l'afficher et dit
pourquoi.

## Prévoir une série datée

Quand un fichier porte une colonne de dates, le labo peut prévoir une colonne
numérique dans le temps. Cinq méthodes écrites à la main concourent : naïve (la
dernière valeur), naïve saisonnière, lissage exponentiel simple, Holt (une
tendance) et Holt-Winters additif (une tendance et une saison). Chacune est
notée **à un pas** sur le dernier cinquième de la série (8 à 60 points), chaque
prévision faite strictement à partir de ce qui la précède. La plus petite MAE
gagne, est réajustée sur toute la série et prévoit 8 à 24 pas.

**La colonne de dates est lue dans un seul ordre.** Une découpe chronologique
et une prévision reposent toutes deux sur l'ordre des lignes dans le temps. Sur
un fichier qui écrit le mois d'abord, lire chaque cellule isolément plaçait 23
des 48 lignes de test de la démo énergie hors des plus récentes, et la RMSE de
test de l'ensemble se lisait 17,82 là où la découpe honnête donne 19,25. La
colonne est maintenant lue d'un seul tenant, dans l'ordre que ses propres
cellules prouvent. Le classement, la fiche du modèle et la prévision disent
quel ordre, combien de cellules le prouvent et combien ont été écartées ; la
prévision montre aussi les lignes qu'elle laisse de côté pour une date ou une
valeur illisible. La règle est sur la page [formats](/docs/formats).

Cette MAE est lue sur les points qui ont choisi la méthode. Mesurée contre des
points tenus à l'écart de tout, elle était environ 20 % sous ce qui a suivi sur
des séries de 40 à 80 points, et égale à 240.

**La bande est dimensionnée pas par pas.** Prévoir demain et prévoir dans deux
semaines ne sont pas le même exercice, et une bande de largeur constante dit le
contraire. Depuis chaque point du holdout, le gagnant prévoit plusieurs pas, et
les erreurs sont gardées par distance. À une distance donnée, la demi-largeur
est la ⌈(n + 1) × 0,8⌉-ième plus petite erreur absolue observée à cette
distance : le rang qu'utilisent les ensembles de prédiction. Un pas garde au
moins la largeur des pas qui le précèdent.

Avant V74, la bande était les 10e et 90e centiles des erreurs à un pas,
appliqués à plat. Mesuré sur des points tenus à l'écart, pour 80 % annoncés :

| Série                    | Bande plate, pas 9 à 14 | Bande par pas, tous les pas |
| ------------------------ | ----------------------- | --------------------------- |
| Marche aléatoire         | 22 à 28 %               | 74 à 79 %                   |
| Autorégressive           | 41 à 55 %               | 78 à 83 %                   |
| Tendance et saison       | 68 à 78 %               | 84 à 88 %                   |
| Bruit simple             | 68 à 80 %               | 84 à 86 %                   |
| démo energy, kwh         | 67 %                    | 84 %                        |
| démo energy, temperature | 69 %                    | 80 %                        |

Élargir la bande plate comme la racine carrée de la distance a été mesuré aussi
et écarté : juste sur une marche aléatoire, où c'est vrai par construction, cela
couvrait 96 à 100 % partout où l'erreur ne grandit pas.

**Pas de bande là où le passé ne peut pas la dimensionner.** Au pas h, le
holdout contient `holdout − h + 1` erreurs. Sous cinq, aucune bande n'est tracée
à ce pas : la ligne de la prévision continue seule, et le panneau dit à quel pas
la bande s'arrête. Sur une série de 40 points, c'est le pas 4 sur 14.

**La couverture est lue, pas promise.** À chaque pas, la première moitié des
erreurs dimensionne une bande et la seconde moitié est lue contre elle ; le
panneau donne le compte. Contre des points tenus à l'écart, cette lecture est en
moyenne 0 à 12 points au-dessus de la vérité et bouge de 8 à 20 points d'une
série à l'autre : elle vient donc sans verdict, et n'est pas donnée sous 20
prévisions lues. Contrairement aux ensembles de prédiction, il n'y a pas de
garantie ici : les erreurs successives d'une série ne sont pas échangeables.

La prévision se télécharge en CSV : la date, la valeur et les deux bornes,
laissées vides là où il n'y a pas de bande.

## Comparer des runs

Deux runs côte à côte (`/ml/compare/:a/:b`) ou jusqu'à six
(`/ml/compare-many/:ids`) : configuration, variables ajoutées ou retirées,
classement par modèle, incertitude croisée.

## Sauvegarder ce que garde le navigateur

La carte **Sauvegarde**, sous l'historique, écrit un seul fichier avec les
runs, le registre et, au choix, les jeux gardés, et fusionne un tel fichier au
retour.

- **Fusionner, jamais remplacer.** Ce que le fichier porte et que le
  navigateur n'a pas est ajouté ; ce que les deux portent est laissé tel quel
  et compté. Rien n'est supprimé, et restaurer deux fois le même fichier ne
  change rien.
- **Comment un run est reconnu.** À l'instant où il a été enregistré, à son
  fichier, à sa cible et à sa graine, pas à son nom : un run renommé reste le
  même run.
- **Comment un jeu est reconnu.** À son nom et à son contenu entier. Deux
  fichiers différents de même nom restent tous les deux.
- **Les jeux sont un choix.** Avec eux, le fichier contient les données
  elles-mêmes ; sans eux, les runs reviennent sans le lien vers leurs données,
  et le compte rendu dit combien.
- **Le budget du navigateur tient.** Un jeu restauré qui ne tient pas dans le
  budget de 50 Mo des jeux gardés est laissé de côté et compté, jamais tronqué.
- **La promesse de stockage.** La carte dit si le navigateur garde ce stockage
  tant que vous ne l'effacez pas, et le lui demande sur un clic. La réponse
  appartient au navigateur.

Le pas-à-pas est sur [sa propre page](/docs/sauvegarder-et-restaurer).

## Et ensuite ?

- [Scorer un nouveau lot](/docs/scorer-un-lot), [comparer deux runs](/docs/comparer-deux-runs), [lire une courbe](/docs/lire-une-courbe) — les gestes, un par page.
- [Les choix de méthode](/docs/methode) — pourquoi la baseline, les intervalles et la graine 42.
