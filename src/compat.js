// Script classique, compris même par les vieux navigateurs : explique quoi faire quand le jeu ne peut pas marcher ici.
(function () {
  var ua = navigator.userAgent, box = document.getElementById('compat'), text = box.querySelector('p');
  var app = /Instagram/.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook' : /TikTok|musical_ly|BytedanceWebview/.test(ua) ? 'TikTok' : /Snapchat/.test(ua) ? 'Snapchat' : '';
  var old = !(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports('importmap'));
  if (!app && !old) return;
  box.hidden = false;
  if (!app) { text.textContent = 'Ton navigateur est trop ancien pour ce jeu. Mets à jour ton téléphone (iOS 16.4 ou plus) ou Chrome.'; return; }
  document.body.dataset.app = app;
  var android = /Android/.test(ua), open = box.querySelector('a'), copy = box.querySelector('button');
  text.textContent = 'Tu es dans le navigateur intégré à ' + app + ', qui bloque souvent la caméra. ' + (android ? 'Ouvre le site dans Chrome.' : 'Touche ••• en haut de l’écran, puis « Ouvrir dans le navigateur ».');
  if (android) { open.hidden = false; open.href = 'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;end'; }
  copy.hidden = false;
  copy.onclick = function () {
    var done = function () { copy.textContent = 'Lien copié'; }, fail = function () { copy.textContent = location.host; };
    navigator.clipboard ? navigator.clipboard.writeText(location.origin + location.pathname).then(done, fail) : fail();
  };
})();
