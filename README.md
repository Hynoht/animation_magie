# Maître des éléments

Feu, eau, air, foudre et cosmos contrôlés à la main via la webcam (Three.js + MediaPipe Hand Landmarker).

    ./start.sh          # puis http://localhost:8000

Aucune installation ni connexion : les bibliothèques et le modèle sont dans `vendor/`. L'image de la caméra reste sur la machine.
`?q=0`, `?q=1` ou `?q=2` force la qualité Éco, Équilibré ou Maximum (touche Q dans l'application).

| Fichier | Rôle |
|---|---|
| `src/main.js` | gestes -> pouvoirs, boucle, qualité, interface |
| `src/hands.js`, `src/hand-worker.js` | webcam, détection, lissage, classification des gestes |
| `src/fluid.js` | simulation de fluide sur GPU |
| `src/particles.js` | particules 3D sur GPU, formes, serpent, tornades |
| `src/visuals.js` | webcam rééclairée, orbes, sceaux, éclairs |
| `src/spells.js` | sorts : détection des enchaînements et effets |
| `src/jutsu.js` | techniques inspirées de Naruto, dont le multiclonage détouré |
| `src/tracer.js` | reconnaissance des cercles |
| `src/tutorial.js` | tutoriel animé et retour caméra |
| `src/audio.js` | son synthétisé |

Seuils des gestes : `classify()` dans `src/hands.js`. Niveaux de qualité : `QUALITY` dans `src/main.js`.

## Aussi dans ce dépôt

[Cadence](cadence/) : un jeu de tuiles façon piano qui suit le rythme d'un MP3 ou d'une vidéo YouTube (`cadence/start.sh`, puis http://localhost:8001).
