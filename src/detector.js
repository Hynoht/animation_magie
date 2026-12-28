// Détection des mains. Tourne d'ordinaire dans un worker (hand-worker.js), ou dans la page si le navigateur ne le permet pas.
import { FilesetResolver, HandLandmarker, ImageSegmenter } from '../vendor/mediapipe/vision_bundle.mjs';

const base = new URL('../vendor/mediapipe/', import.meta.url).href;
let landmarker, segmenter, files, post, delegate, failures = 0;

// MediaPipe charge son moteur différemment dans une page et dans un worker, et le consomme à chaque tâche : on le lui fournit.
async function engine() {
  self.ModuleFactory = (await import(files.wasmLoaderPath)).default;
  return { ...files, wasmLoaderPath: '' };
}

// MediaPipe se fie au nom du navigateur et refuse à tort Chrome sur iPhone dans un worker : on vérifie la capacité réelle.
function canvas() {
  if (typeof document !== 'undefined') return document.createElement('canvas');
  if (!new OffscreenCanvas(1, 1).getContext('webgl2')) throw new Error('WebGL indisponible dans un worker');
  return new OffscreenCanvas(1, 1);
}

async function create(kind) {
  const lm = await HandLandmarker.createFromOptions(await engine(), {
    baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate: kind },
    canvas: canvas(), runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
  // premier passage à vide : la compilation des programmes du GPU se fait pendant le chargement, et un GPU défaillant se voit ici
  lm.detectForVideo(new ImageData(512, 384), 0);
  delegate = kind; return lm;
}

// Essaie le GPU puis le processeur (ou l'inverse si demandé).
export async function init(send, preferred) {
  post = send; files = await FilesetResolver.forVisionTasks(base + 'wasm', true);
  try { landmarker = await create(preferred); } catch (e) { console.warn(e); landmarker = await create(preferred === 'GPU' ? 'CPU' : 'GPU'); }
  post({ type: 'ready', delegate });
}

// Silhouette du joueur, pour détourer ses clones. Chargée et calculée seulement pendant la technique.
async function segment(frame, time) {
  segmenter ??= await ImageSegmenter.createFromOptions(await engine(), {
    baseOptions: { modelAssetPath: base + 'selfie_segmenter.tflite', delegate: 'CPU' },
    canvas: canvas(), runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
  });
  const result = segmenter.segmentForVideo(frame, time), masks = result.confidenceMasks, m = masks[masks.length - 1];
  const src = m.getAsFloat32Array(), step = Math.max(1, Math.round(m.width / 192)), w = Math.floor(m.width / step), h = Math.floor(m.height / step);
  const mask = new Uint8Array(w * h); let sum = 0, sx = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = src[y * step * m.width + x * step]; mask[y * w + x] = v * 255; if (v > 0.5) { sum++; sx += x; }
  }
  result.close();
  post({ type: 'mask', mask, w, h, cx: sum > w * h * 0.01 ? sx / sum / w : null }, [mask.buffer]);
}

export async function handle(data) {
  const { frame, time, at } = data;
  try {
    if (data.segment) await segment(frame, time).catch(e => post({ type: 'maskError', message: String(e) }));
    const t0 = performance.now(), r = landmarker.detectForVideo(frame, time);
    post({ type: 'hands', landmarks: r.landmarks, world: r.worldLandmarks, sides: r.handedness.map(h => (h[0].categoryName === 'Left' ? -1 : 1) * h[0].score), at, ms: performance.now() - t0 });
    failures = 0;
  } catch (e) {
    if (++failures === 3 && delegate === 'GPU') landmarker = await create('CPU').catch(() => landmarker); // GPU perdu en cours de route
    post({ type: 'error', message: String(e) });
  } finally {
    frame.close();
  }
}
