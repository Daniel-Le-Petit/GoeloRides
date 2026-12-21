/** Participation invitée : un pseudo, aucun compte, aucun e-mail. */
(function (global) {
  'use strict';
  var dialog, current, opener, busy = false, own = null;
  var memory = {};
  var currentAttempt = null;
  function beginAttempt() {
    try { return global.GoeloActivity && global.GoeloActivity.beginParticipationAttempt ? global.GoeloActivity.beginParticipationAttempt(current) : null; } catch (_) { return null; }
  }
  function finishAttempt(attempt, result) { try { if (attempt) attempt.finish(result); } catch (_) {} }
  var errors = {
    invalid_pseudo: 'Choisis un pseudo de 2 à 60 caractères.',
    pseudo_taken: 'Ce pseudo est déjà utilisé sur cette sortie. Choisis-en un autre.',
    full: 'La sortie est complète. Tu n’as pas été inscrit·e.',
    unavailable: 'Cette sortie n’est pas ouverte aux inscriptions.',
    past: 'Cette sortie est passée.',
    rate_limited: 'Trop de demandes rapprochées. Réessaie dans quelques minutes.',
    invalid_input: 'La demande est invalide. Ferme la fenêtre puis réessaie.'
  };
  function key(id) { return 'goelo-guest-pseudo:' + encodeURIComponent(id); }
  function saved(id) {
    try { var value = JSON.parse(localStorage.getItem(key(id)) || 'null'); if (value && /^[a-f0-9]{64}$/.test(value.token || '')) return value; } catch (_) { /* Stockage indisponible. */ }
    return memory[id] || null;
  }
  function tokenRecord(id) {
    var existing = saved(id);
    if (existing) return existing;
    var bytes = new Uint8Array(32); global.crypto.getRandomValues(bytes);
    var record = { token: Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join(''), joined: false };
    remember(id, record); return record;
  }
  function remember(id, record) {
    memory[id] = record;
    try { localStorage.setItem(key(id), JSON.stringify(record)); return true; } catch (_) { return false; }
  }
  function hasLocal(id) { var record = saved(id); return !!(record && record.joined); }
  async function refreshLocal(id) {
    var record = saved(id);
    var sb = global.goeloGetSb && global.goeloGetSb();
    if (!record || !sb) return hasLocal(id);
    try {
      var response = await sb.rpc('guest_pseudo_participation', {
        p_action: 'status', p_route_id: String(id), p_token: record.token, p_pseudo: null, p_visitor_session_id: null
      });
      if (response.error || !response.data || response.data.ok !== true || typeof response.data.joined !== 'boolean') return hasLocal(id);
      remember(id, { token: record.token, joined: response.data.joined, pseudo: response.data.pseudo || '' });
    } catch (_) { /* Conserver l’état local si la connexion est interrompue. */ }
    return hasLocal(id);
  }

  function errorText(error) {
    if (error && (error.code === 'PGRST202' || /guest_pseudo_participation.*(not find|schema|exist)/i.test(error.message || ''))) return 'La participation par pseudo n’est pas encore activée sur le serveur. Réessaie plus tard.';
    return errors[error && error.message] || 'La demande n’a pas pu être confirmée. Vérifie ta connexion puis réessaie.';
  }
  async function rpc(action, pseudo) {
    var sb = global.goeloGetSb && global.goeloGetSb();
    if (!sb) throw new Error('server_unavailable');
    var record = tokenRecord(current.id);
    var visitor = null;
    try { visitor = localStorage.getItem('visitor_session_id'); } catch (_) {}
    var response = await sb.rpc('guest_pseudo_participation', { p_action: action, p_route_id: current.id, p_token: record.token, p_pseudo: pseudo || null, p_visitor_session_id: visitor });
    if (response.error) throw response.error;
    if (!response.data || response.data.ok !== true) throw new Error(response.data && response.data.error || 'server_error');
    if (typeof response.data.joined !== 'boolean') throw new Error('server_error');
    return response.data;
  }
  function field(selector) { return dialog.querySelector(selector); }
  function notify() { global.dispatchEvent(new CustomEvent('goelo:signup-changed', { detail: { route_id: current.id, source: 'guest_pseudo' } })); }
  function showState(data, confirmed) {
    own = data;
    var record = tokenRecord(current.id);
    var persistent = remember(current.id, { token: record.token, joined: data.joined, pseudo: data.pseudo || '' });
    field('[data-pseudo-fields]').hidden = data.joined;
    field('[data-pseudo-account]').hidden = data.joined;
    field('[data-pseudo-storage]').hidden = !data.joined;
    dialog.scrollTop = 0;
    field('[data-pseudo-cancel]').hidden = !data.joined;
    field('[data-pseudo-submit]').hidden = data.joined;
    field('[data-pseudo-title]').textContent = data.joined ? 'Participation confirmée' : 'Je participe à cette sortie';
    field('[data-pseudo-message]').textContent = data.joined
      ? (confirmed ? 'Tu es inscrit·e, ' : 'Tu participes à cette sortie, ') + data.pseudo + ' !'
      : confirmed ? 'Ta participation est annulée.' : '';
    field('[data-pseudo-next]').hidden = !data.joined;
    field('[data-pseudo-place]').hidden = !current.place;
    field('[data-pseudo-place]').textContent = current.place ? 'Lieu de rendez-vous : ' + current.place : '';
    field('[data-pseudo-details]').setAttribute('href', 'parcours.html?id=' + encodeURIComponent(current.id));
    field('[data-pseudo-storage]').textContent = data.joined
      ? persistent ? 'Tu peux retrouver et annuler ta participation sur cet appareil. Si tu effaces ses données, contacte l’organisateur pour annuler.' : 'Cet appareil ne peut pas mémoriser ta participation. Contacte l’organisateur si tu souhaites annuler après avoir quitté la page.'
      : '';
  }
  function lock(value) {
    busy = value;
    dialog.setAttribute('aria-busy', String(value));
    dialog.querySelectorAll('button').forEach(function (button) { button.disabled = value || (!own && button.hasAttribute('data-auth-mode')); });
  }
  function fitViewport() {
    var viewport = global.visualViewport;
    dialog.style.setProperty('--visible-height', viewport.height + 'px');
    dialog.style.setProperty('--visible-top', viewport.offsetTop + 'px');
    if (document.activeElement === field('input')) {
      var rect = field('input').getBoundingClientRect();
      if (rect.bottom > viewport.offsetTop + viewport.height - 20 || rect.top < viewport.offsetTop + 20) {
        field('input').scrollIntoView({ block: 'center' });
      }
    }
  }
  function ensureDialog() {
    if (dialog) return;
    dialog = document.createElement('dialog');
    dialog.className = 'go-pseudo-dialog';
    dialog.setAttribute('aria-labelledby', 'go-pseudo-title');
    function icon(path) {
      return '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
    }
    dialog.innerHTML = `
      <button type="button" class="goelo-modal__close go-pseudo-close" data-pseudo-close aria-label="Fermer" autofocus>✕</button>
      <div class="go-pseudo-brand">${icon('M9 17a4 4 0 1 1-8 0 4 4 0 1 1 8 0m14 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 17l5-8h6l3 8M9 6h-3m3 0 4 11H5M16 9l-1-5h3')} GoëloRides</div>
      <h2 id="go-pseudo-title" data-pseudo-title>Je participe à cette sortie</h2>
      <div class="go-pseudo-route">${icon('M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4m8-4v4')}
        <div><strong data-pseudo-route></strong><div data-pseudo-time></div></div>
      </div>
      <form data-pseudo-fields>
        <h3>${icon('M13 2 4 14h7l-1 8 10-13h-8z')} Participation rapide</h3>
        <p>Renseigne simplement ton pseudo et rejoins la sortie en quelques secondes.</p>
        <label for="go-pseudo-input">Ton pseudo</label>
        <div class="go-pseudo-row">
          <input id="go-pseudo-input" name="pseudo" autocomplete="nickname" placeholder="Ex. : Camille" minlength="2" maxlength="60" required>
          <button type="submit" data-pseudo-submit>${icon('M4 12l5 5L20 6')} Je participe</button>
        </div>
        <small>Sans compte, sans e-mail, sans mot de passe.</small>
      </form>
      <p data-pseudo-message role="status" aria-live="polite"></p>
      <div data-pseudo-account>
        <div class="go-pseudo-or">OU</div>
        <section>
          <h3>${icon('M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2q0-5 8-5t8 5v2H2M17 9h6m-3-3v6')} Créer un compte gratuitement</h3>
          <p>Pour bénéficier de toutes les fonctionnalités de GoëloRides :</p>
          <ul><li>Retrouver et gérer tes sorties</li><li>Ajouter tes sorties à ton agenda</li><li>Personnaliser ton profil</li></ul>
          <button type="button" data-auth-mode="signup">Créer mon compte</button>
        </section>
        <div class="go-pseudo-footer">Déjà un compte ? <button type="button" data-auth-mode="login">Se connecter</button></div>
      </div>
      <div class="go-pseudo-next" data-pseudo-next hidden><p data-pseudo-place hidden></p><p>Retrouve les horaires, le point de départ et les informations pratiques dans les détails de la sortie.</p><a class="go-pseudo-details" data-pseudo-details>Voir les détails de la sortie →</a></div>
      <p class="go-pseudo-note" data-pseudo-storage hidden></p>
      <button type="button" data-pseudo-cancel hidden>Annuler ma participation</button>`;
    dialog.querySelectorAll('[data-auth-mode]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (busy || !own || own.joined) return;
        opener = null;
        dialog.close();
        global.openGoeloRideAuth(button.dataset.authMode, current.id);
      });
    });
    document.body.appendChild(dialog);
    dialog.addEventListener('cancel', function (event) { if (busy) event.preventDefault(); });
    dialog.addEventListener('close', function () {
      if (dialog.open) return; // A new opening may precede the queued close event.
      if (global.visualViewport) {
        global.visualViewport.removeEventListener('resize', fitViewport);
        global.visualViewport.removeEventListener('scroll', fitViewport);
      }
      finishAttempt(currentAttempt, 'unknown'); currentAttempt = null;
      if (opener && opener.isConnected) opener.focus();
    });
    field('[data-pseudo-close]').addEventListener('click', function () { if (!busy) dialog.close(); });
    field('form').addEventListener('submit', async function (event) {
      event.preventDefault();
      if (busy || own && own.joined || !field('form').reportValidity()) return;
      lock(true);
      var attempt = currentAttempt || beginAttempt();
      currentAttempt = null;
      try {
        var result = await rpc('join', field('input').value.trim());
        if (!result.joined || !result.pseudo) throw new Error('server_error');
        finishAttempt(attempt, result);
        showState(result, true); notify();
        // Push is optional and must never turn a successful registration into an error.
        if (global.goeloBindGuestParticipationPush) {
          Promise.resolve(global.goeloBindGuestParticipationPush(current.id, tokenRecord(current.id).token)).catch(function () {});
        }
      } catch (error) {
        finishAttempt(attempt, 'error');
        field('[data-pseudo-message]').textContent = errorText(error);
      } finally { lock(false); }
    });
    field('[data-pseudo-cancel]').addEventListener('click', async function () {
      if (busy || !own || !own.joined || !global.confirm('Annuler ta participation à cette sortie ?')) return;
      lock(true);
      try {
        var result = await rpc('cancel');
        if (result.joined) throw new Error('server_error');
        showState(result, true); notify();
      } catch (error) { field('[data-pseudo-message]').textContent = errorText(error); }
      finally { lock(false); }
    });
  }
  async function open(route, source) {
    if (!route || !route.id || busy || dialog && dialog.open) return;
    finishAttempt(currentAttempt, 'unknown'); currentAttempt = null;
    current = route; opener = source || document.activeElement; own = null;
    ensureDialog();
    field('form').reset();
    field('[data-pseudo-title]').textContent = 'Je participe à cette sortie';
    var summary = route.summary || '';
    var dateValue = /^\d{4}-\d{2}-\d{2}$/.test(route.date) ? route.date + 'T12:00:00' : route.date;
    if (!summary && route.date && !isNaN(new Date(dateValue).getTime())) {
      summary = new Date(dateValue).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      var time = route.startTime || route.rideTime || route.meetTime;
      if (time) summary += ' · ' + String(time).replace(':', 'h');
    }
    field('[data-pseudo-route]').textContent = route.title || 'Sortie GoëloRides';
    field('[data-pseudo-time]').textContent = summary || 'Date à préciser';
    field('[data-pseudo-fields]').hidden = false;
    field('[data-pseudo-submit]').hidden = false;
    field('[data-pseudo-cancel]').hidden = true;
    field('[data-pseudo-next]').hidden = true;
    field('[data-pseudo-message]').textContent = 'Vérification de ta participation…';
    field('[data-pseudo-storage]').hidden = true;
    field('[data-pseudo-account]').hidden = false;
    dialog.showModal();
    dialog.scrollTop = 0;
    if (global.visualViewport) {
      fitViewport();
      global.visualViewport.addEventListener('resize', fitViewport);
      global.visualViewport.addEventListener('scroll', fitViewport);
    }
    lock(true);
    currentAttempt = hasLocal(current.id) ? null : beginAttempt();
    try {
      var data = await rpc('status');
      showState(data, false);
      if (data.joined) { finishAttempt(currentAttempt, 'unknown'); currentAttempt = null; }
    }
    catch (error) {
      finishAttempt(currentAttempt, 'error'); currentAttempt = null;
      field('[data-pseudo-message]').textContent = errorText(error);
    }
    finally { lock(false); }
  }
  function init() {
    document.addEventListener('click', function (event) {
      var button = event.target.closest('[data-guest-join]');
      if (!button) return;
      event.preventDefault(); event.stopImmediatePropagation();
      open({ id: button.getAttribute('data-guest-join'), title: button.getAttribute('data-guest-title'), summary: button.getAttribute('data-guest-summary'), place: button.getAttribute('data-guest-place') }, button);
    }, true);
  }
  global.GoeloPseudoParticipation = { open: open, hasLocal: hasLocal, refreshLocal: refreshLocal };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
