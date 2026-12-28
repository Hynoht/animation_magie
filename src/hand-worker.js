// La détection tourne hors du thread de rendu : l'image reste fluide même si le modèle est lent.
import { init, handle } from './detector.js';

onmessage = ({ data }) => handle(data);
init((message, transfer) => postMessage(message, transfer ?? []), new URL(self.location.href).searchParams.get('delegate') === 'CPU' ? 'CPU' : 'GPU')
  .catch(e => postMessage({ type: 'fatal', message: String(e?.message ?? e) }));
