// Compte une visite par jour et par navigateur, quand le visiteur lance le jeu : les robots d'aperçu des réseaux sociaux
// ouvrent la page mais ne cliquent pas. Rien n'identifie le visiteur : le navigateur retient seulement la date de son
// dernier passage, et n'envoie que « nouveau » ou « retour ». Le pays est déduit par l'hébergeur.
export function countVisit() {
  if (location.hostname === 'localhost' || navigator.webdriver) return;
  try {
    const today = new Date().toISOString().slice(0, 10), last = localStorage.getItem('passage');
    if (last !== today) fetch('api/visite', { method: 'POST', body: last ? 'retour' : 'nouveau', keepalive: true })
      .then(r => { if (r.ok) localStorage.setItem('passage', today); }).catch(() => {});
  } catch { /* stockage bloqué : visite non comptée */ }
}
