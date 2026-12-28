// La détection tourne hors du thread de rendu : l'image reste fluide même si le modèle est lent.
import { FilesetResolver, HandLandmarker, ImageSegmenter } from '../vendor/mediapipe/vision_bundle.mjs';

const preferred = new URL(self.location.href).searchParams.get('delegate') === 'CPU' ? 'CPU' : 'GPU';
let landmarker, segmenter, files;

async function init() {
  const base = new URL('../vendor/mediapipe/', import.meta.url).href;
  files = await FilesetResolver.forVisionTasks(base + 'wasm', true);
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
  // premier passage à vide : la compilation des programmes du GPU, longue de quelques secondes, se fait pendant le chargement
  const blank = new OffscreenCanvas(512, 384); blank.getContext('2d').fillRect(0, 0, 512, 384);
  landmarker.detectForVideo(blank, 0);
  postMessage({ type: 'ready', delegate });
}

// Silhouette du joueur, pour détourer ses clones. Chargée et calculée seulement pendant la technique.
async function segment(frame, time) {
  const base = new URL('../vendor/mediapipe/', import.meta.url).href;
  segmenter ??= await ImageSegmenter.createFromOptions(
    // MediaPipe consomme son chargeur à chaque tâche : une autre adresse force le navigateur à le relire
    { ...files, wasmLoaderPath: files.wasmLoaderPath + '?silhouette' }, {
    baseOptions: { modelAssetPath: base + 'selfie_segmenter.tflite', delegate: 'CPU' },
    runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
  });
  const result = segmenter.segmentForVideo(frame, time), masks = result.confidenceMasks, m = masks[masks.length - 1];
  const src = m.getAsFloat32Array(), step = Math.max(1, Math.round(m.width / 192)), w = Math.floor(m.width / step), h = Math.floor(m.height / step);
  const mask = new Uint8Array(w * h); let sum = 0, sx = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = src[y * step * m.width + x * step]; mask[y * w + x] = v * 255; if (v > 0.5) { sum++; sx += x; }
  }
  result.close();
  postMessage({ type: 'mask', mask, w, h, cx: sum > w * h * 0.01 ? sx / sum / w : null }, [mask.buffer]);
}

onmessage = async ({ data }) => {
  const { frame, time, at } = data;
  try {
    if (data.segment) await segment(frame, time).catch(e => postMessage({ type: 'maskError', message: String(e) }));
    const t0 = performance.now(), r = landmarker.detectForVideo(frame, time);
    postMessage({ type: 'hands', landmarks: r.landmarks, world: r.worldLandmarks, sides: r.handedness.map(h => (h[0].categoryName === 'Left' ? -1 : 1) * h[0].score), at, ms: performance.now() - t0 });
  } catch (e) {
    postMessage({ type: 'error', message: String(e) });
  } finally {
    frame.close();
  }
};

init().catch(e => postMessage({ type: 'fatal', message: String(e?.message ?? e) }));
