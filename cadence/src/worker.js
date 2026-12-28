import { analyse, chart } from './analysis.js';
onmessage = ({ data }) => {
  try { const curves = data.samples ? analyse(data.samples) : data.curves; postMessage({ curves, charts: Object.fromEntries(['facile', 'normal', 'difficile'].map(l => [l, chart(curves, l)])) }); }
  catch (e) { postMessage({ error: String(e?.message ?? e) }); }
};
