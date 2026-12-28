# Cadence

Un jeu de tuiles façon piano : elles tombent du haut de l'écran sur le rythme de ta musique, un fichier MP3 ou une vidéo YouTube.

## Lancer

```sh
./start.sh        # puis ouvre http://localhost:8001
```

Il faut Python 3 et un navigateur récent. Aucune installation. Internet ne sert que pour YouTube.

## Jouer

- Touches `D` `F` `J` `K`, souris ou doigts. Frappe quand la tuile touche la ligne blanche. Garde la touche enfoncée sur les tuiles longues.
- `Échap` met en pause.
- Trois difficultés. La vitesse de chute et le décalage du son (casque Bluetooth) sont dans « Réglages ».

## Choisir la musique

**MP3, M4A, OGG, WAV, FLAC** : le morceau entier est analysé avant la partie. C'est le mode le plus précis. Le fichier reste sur ton ordinateur.

**YouTube** : une page web n'a pas accès au son d'une vidéo YouTube. À la première écoute, il y a donc deux possibilités :

- « Écouter et jouer » (Chrome ou Edge sur ordinateur) : partage « Cet onglet » avec son audio. Le jeu trouve le tempo en 6 secondes environ, puis prédit les temps suivants. Si tu écoutes le morceau en entier, son rythme est mémorisé et les parties suivantes sont plus précises.
- « Donner le rythme moi-même » (tous les navigateurs) : tape 8 temps, les tuiles suivent ce tempo.

Certaines vidéos interdisent la lecture hors de YouTube : essaie alors une autre version du morceau.

## Code

| Fichier | Rôle |
| --- | --- |
| `src/analysis.js` | attaques, tempo, temps, choix des tuiles, prédiction en direct |
| `src/sources.js` | lecture des fichiers et de YouTube, capture du son, démonstration |
| `src/game.js` | plateau, frappes, score |
| `src/main.js` | écrans et commandes |

Polices : Big Shoulders et Figtree, licence OFL (voir `fonts/`).
