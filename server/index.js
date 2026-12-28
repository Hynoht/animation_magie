// Compteur de visites. Seuls des totaux par jour et par pays sont enregistrés :
// ni adresse IP, ni identifiant, ni navigateur, ni heure.
const TABLE = 'CREATE TABLE IF NOT EXISTS visites (jour TEXT, pays TEXT, visites INTEGER, nouveaux INTEGER, PRIMARY KEY (jour, pays))';
const ADD = `INSERT INTO visites VALUES (?1, ?2, 1, ?3)
  ON CONFLICT (jour, pays) DO UPDATE SET visites = visites + 1, nouveaux = nouveaux + ?3`;

const digest = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
async function allowed(request, key) {
  const given = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  return !!key && !!given && crypto.subtle.timingSafeEqual(await digest(given), await digest(key));
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url), route = `${request.method} ${pathname}`;
    if (route === 'POST /api/visite') {
      if (request.headers.get('Sec-Fetch-Site') !== 'same-origin') return new Response(null, { status: 403 });
      const first = (await request.text()) === 'nouveau' ? 1 : 0;
      const day = new Date().toISOString().slice(0, 10), country = request.cf?.country ?? 'XX';
      await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare(ADD).bind(day, country, first)]);
      return new Response(null, { status: 204 });
    }
    if (route === 'GET /api/stats') {
      if (!(await allowed(request, env.STATS_KEY))) return new Response(null, { status: 401 });
      const [, rows] = await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare('SELECT * FROM visites ORDER BY jour')]);
      return Response.json(rows.results, { headers: { 'Cache-Control': 'no-store' } });
    }
    return new Response(null, { status: 404 });
  },
};
