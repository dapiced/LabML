---
slug: sauvegarder-et-restaurer
kind: how-to
order: 8
title: Sauvegarder et restaurer
summary: Vos runs, vos jeux gardés et le registre du jeu de test n'existent que dans ce navigateur. Voici comment en tenir une copie, et comment la ramener.
---

## Pourquoi s'en soucier

Tout ce dont le labo se souvient est dans le stockage de ce navigateur :
l'historique des runs, les jeux de données que vous avez choisi de garder, et
le registre du jeu de test. Rien n'est sur un serveur, c'est le but, et cela
veut aussi dire que personne d'autre n'en a une copie.

Un navigateur peut effacer ce stockage de lui-même quand le disque se remplit.
Un profil est réinitialisé, un poste est remplacé. Perdre les runs est
pénible. Perdre le **registre** est pire, et silencieux : il repart à
« première lecture » sur un jeu de test avec lequel dix runs ont déjà choisi,
et le score suivant paraît plus fiable qu'il ne l'est.

Deux gestes y répondent, et ils ne font pas le même travail :

- **demander au navigateur de garder le stockage** réduit le risque de le
  perdre ;
- **un fichier de sauvegarde** est ce qui reste quand il est perdu quand même.

## Écrire une sauvegarde

1. Ouvrez le **ML Lab** et descendez jusqu'à l'historique. La carte
   **Sauvegarde** est juste dessous.
2. Lisez la ligne « Le fichier contiendra … » : elle compte les runs et les
   lectures du registre qui vont être écrits.
3. Décidez pour les jeux de données. La case **Inclure les jeux gardés** est
   cochée par défaut et dit ce qu'ils pèseront dans le fichier.
4. Cliquez **Télécharger la sauvegarde**. Le fichier s'appelle `labml-backup-`
   suivi du jour, et la carte confirme ce qu'elle a écrit et sa taille exacte.

Le fichier est construit dans l'onglet et vous est remis. Il n'est envoyé
nulle part.

### Avec ou sans les jeux de données

|                         | Avec les jeux                         | Sans                             |
| ----------------------- | ------------------------------------- | -------------------------------- |
| Ce que porte le fichier | runs, registre, **les données mêmes** | runs et registre : des chiffres  |
| Après une restauration  | chaque run peut rouvrir ses données   | les runs reviennent sans ce lien |
| Où le ranger            | là où ces données ont le droit d'être | partout où un rapport peut aller |

Un run stocke des métriques, jamais des lignes. Un jeu gardé, lui, **ce sont**
les lignes. Si les données sont sensibles, décochez la case : l'historique et
le registre sont ce qui ne se reconstruit pas, et les données se rechargent
depuis l'endroit où elles vivent.

## Restaurer

1. Dans la même carte, cliquez **Restaurer une sauvegarde…** et choisissez le
   fichier.
2. Lisez le compte rendu. Il compte, table par table, ce qui a été ajouté et ce
   qui était déjà là.

La restauration **fusionne**. Elle ne supprime rien et n'écrase rien :

- un run, un jeu ou une lecture du registre que le navigateur n'a pas est
  **ajouté** ;
- ce qu'il a déjà est **laissé exactement tel quel**, et compté ;
- le registre ne peut donc que croître. Restaurer deux fois le même fichier ne
  change rien, et le compte rendu dit « Rien de nouveau ».

Une sauvegarde du poste du bureau et une sauvegarde du poste de la maison
peuvent ainsi être restaurées dans un même navigateur : le résultat est leur
réunion.

### Ce que le compte rendu peut vous dire

| Le compte rendu dit                           | Ce qui s'est passé                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| « déjà présents »                             | Le navigateur l'avait. Un run est reconnu même si vous l'avez renommé depuis               |
| « le fichier a été écrit sans eux »           | La sauvegarde n'avait pas les jeux. Les runs sont revenus, sans le lien vers leurs données |
| « revenu sans le lien vers ses données »      | Le run est restauré ; son jeu n'est pas dans ce navigateur                                 |
| « ne tient pas dans le budget du navigateur » | Un jeu a été laissé de côté, pas tronqué. Oubliez-en un, puis restaurez le même fichier    |

## Demander au navigateur de garder le stockage

La première ligne de la carte dit ce que le navigateur promet aujourd'hui :
soit il garde ce stockage tant que vous ne l'effacez pas, soit il peut
l'effacer de lui-même.

Dans le second cas, un bouton demande au navigateur de le garder. La réponse
appartient au navigateur, et la carte la montre telle qu'elle est venue :

- **les navigateurs fondés sur Chromium** décident seuls, d'après l'usage du
  site (installé, en favori, visité souvent). Ils ne vous posent pas la
  question, et une première visite reçoit le plus souvent un « non » ;
- **Firefox** vous pose la question ;
- certains navigateurs ne disent rien. La carte dit alors qu'elle ne sait pas.

Le labo ne demande que sur votre clic, jamais au chargement de la page. Quelle
que soit la réponse, elle ne change rien au fichier de sauvegarde.

## Ce qu'une sauvegarde ne contient pas

- Un modèle que vous avez importé, ou un fichier que vous avez scoré : ni l'un
  ni l'autre n'est stocké, donc ni l'un ni l'autre ne peut être sauvegardé.
  Exportez le modèle et téléchargez les prédictions.
- Les recettes et les contrats du Data Studio : ils ont leurs propres exports.
- Votre langue et votre thème.

Le fichier est du JSON en clair, non chiffré. S'il contient des jeux de
données, traitez-le comme vous traitez ces données.

## Et ensuite ?

- [Tous les refus](/docs/refus) si un fichier a été refusé par son nom.
- [Formats](/docs/formats) pour ce que contient le fichier de sauvegarde, champ par champ.
- [Référence ML Lab](/docs/reference-ml) sur ce que compte le registre et pourquoi il ne doit pas repartir de zéro.
