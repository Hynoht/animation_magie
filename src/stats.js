// Page privée des visites : la clé reste dans cet onglet.
const $ = s => document.querySelector(s), names = new Intl.DisplayNames('fr', { type: 'region' });
const country = c => (c === 'XX' ? 'Inconnu' : c === 'T1' ? 'Réseau Tor' : names.of(c));
const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);

function table(body, rows, by, name) {
  const groups = Map.groupBy(rows, r => r[by]);
  return { groups, fill: order => body.replaceChildren(...order.map(([key, list]) => {
    const tr = document.createElement('tr');
    [name(key), sum(list, 'nouveaux'), sum(list, 'visites')].forEach((v, i) => { const td = tr.insertCell(); td.textContent = v; if (i) td.className = 'n'; });
    return tr;
  })) };
}

async function show(key) {
  const r = await fetch('api/stats', { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!r?.ok) { sessionStorage.removeItem('cle'); $('form').hidden = false; $('#message').textContent = r?.status === 401 ? 'Clé incorrecte.' : 'Statistiques indisponibles. Réessaie plus tard.'; return; }
  sessionStorage.setItem('cle', key);
  const rows = await r.json(), today = new Date().toISOString().slice(0, 10);
  $('form').hidden = true; $('#result').hidden = false; $('#message').textContent = rows.length ? '' : 'Aucune visite pour le moment.';
  $('#users').textContent = sum(rows, 'nouveaux'); $('#visits').textContent = sum(rows, 'visites'); $('#today').textContent = sum(rows.filter(x => x.jour === today), 'visites');
  const lands = table($('#countries'), rows, 'pays', country), days = table($('#days'), rows, 'jour', d => new Date(d).toLocaleDateString('fr', { timeZone: 'UTC', dateStyle: 'long' }));
  $('#lands').textContent = lands.groups.size;
  lands.fill([...lands.groups].sort((a, b) => sum(b[1], 'visites') - sum(a[1], 'visites'))); days.fill([...days.groups].reverse().slice(0, 30));
}

$('form').onsubmit = e => { e.preventDefault(); show($('input').value.trim()); };
const saved = sessionStorage.getItem('cle'); if (saved) show(saved); else $('form').hidden = false;
