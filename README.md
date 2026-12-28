# Maître des éléments

Feu, eau, air, foudre et cosmos contrôlés à la main via la webcam (Three.js + MediaPipe Hand Landmarker).

    ./start.sh          # puis http://localhost:8000

Aucune installation ni connexion : les bibliothèques et le modèle sont dans `vendor/`. L'image de la caméra reste sur la machine.
`?q=0`, `?q=1` ou `?q=2` force la qualité Éco, Équilibré ou Maximum (touche Q dans l'application).
La détection des mains tourne sur le GPU ; `?delegate=CPU` la force sur le processeur.

| Fichier | Rôle |
|---|---|
| `src/main.js` | gestes -> pouvoirs, boucle, qualité, interface |
| `src/compat.js` | conseils quand le navigateur ne convient pas (Instagram, trop ancien) |
| `src/hands.js`, `src/hand-worker.js`, `src/detector.js` | webcam, détection, lissage, classification des gestes |
| `src/fluid.js` | simulation de fluide sur GPU |
| `src/particles.js` | particules 3D sur GPU, formes, serpent, tornades |
| `src/visuals.js` | webcam rééclairée, orbes, sceaux, éclairs |
| `src/spells.js` | sorts : détection des enchaînements et effets |
| `src/sorcery.js` | arts mystiques à deux mains : lasso, fouet, sceau carré, bandes, doubles détourés |
| `src/tracer.js` | reconnaissance des cercles |
| `src/tutorial.js` | tutoriel animé et retour caméra |
| `src/audio.js` | son synthétisé et musique de fond (Moongate, Tsorthan Grove, CC0) |

Seuils des gestes : `classify()` dans `src/hands.js`. Niveaux de qualité : `QUALITY` dans `src/main.js`.

## Mettre en ligne (gratuit, Cloudflare)

    npx wrangler login
    npx wrangler deploy
    npx wrangler secret put STATS_KEY   # clé de la page /stats

`server/index.js` compte les visites : un total par jour et par pays, rien d'autre. `_headers` interdit tout envoi vers un autre site ;
si l'importmap de `index.html` change, son empreinte `sha256` dans `_headers` doit être recalculée.

## Aussi dans ce dépôt

[Cadence](cadence/) : un jeu de tuiles façon piano qui suit le rythme d'un MP3 ou d'une vidéo YouTube (`cadence/start.sh`, puis http://localhost:8001).
