// La détection tourne hors du thread de rendu : l'image reste fluide même si le modèle est lent.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const preferred = new URL(self.location.href).searchParams.get('delegate') === 'GPU' ? 'GPU' : 'CPU';
let landmarker;

async function init() {
  const base = new URL('../vendor/mediapipe/', import.meta.url).href;
  const files = await FilesetResolver.forVisionTasks(base + 'wasm', true);
  const options = delegate => ({
    baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
  const other = preferred === 'GPU' ? 'CPU' : 'GPU';
  let delegate = preferred;
  try {
    landmarker = await HandLandmarker.createFromOptions(files, options(preferred));
  } catch {
    delegate = other;
    landmarker = await HandLandmarker.createFromOptions(files, options(other));
  }
  postMessage({ type: 'ready', delegate });
}

onmessage = ({ data }) => {
  const { frame, time } = data;
  try {
    const t0 = performance.now(), r = landmarker.detectForVideo(frame, time);
    postMessage({ type: 'hands', landmarks: r.landmarks, world: r.worldLandmarks, ms: performance.now() - t0 });
  } catch (e) {
    postMessage({ type: 'error', message: String(e) });
  } finally {
    frame.close();
  }
};

init().catch(e => postMessage({ type: 'fatal', message: String(e?.message ?? e) }));
