/**
 * GoëloRides — /js/team-rider.js
 */
(function () {
  "use strict";

  var _currentFilter = "all";
  var _currentRole   = "visitor";
  var _bootDone      = false;
  var _activeUserId  = null;
  var _sessionGeneration = 0;

  var URGENCE_MSGS = {
    retard:    "\u23f1 GOËLORIDES \u2014 Retard\n\nD\u00e9part retard\u00e9 de 15 min.\nMerci de patienter au Parking du Kasino.\n\n\uD83D\uDCAC Message du Ride Leader",
    annulation:"\u274C GOËLORIDES \u2014 Annulation\n\nSortie annul\u00e9e \u2014 conditions m\u00e9t\u00e9o.\n\nProchaine sortie bient\u00f4t\u00a0:\ngoelorides.onrender.com",
    meteo:     "\uD83C\uDF27 GOËLORIDES \u2014 M\u00e9t\u00e9o\n\nSortie maintenue \u2705\nAverses possibles \u2014 coupe-vent recommand\u00e9.\n\n\u23f0 Horaire inchang\u00e9",
    rdv:       "\uD83D\uDCCD GOËLORIDES \u2014 Changement RDV\n\n\u26A0\uFE0F Nouveau point de d\u00e9part\u00a0:\nParking de la plage du Ch\u00e2telet\n(et non le Kasino)\n\n\u23f0 Horaire inchang\u00e9"
  };

  /* ── Toast ─────────────────────────────────────────────────── */
  function toast(msg) {
    var wrap = document.getElementById("toast-wrap");
    if (!wrap) return;
    var el = document.createElement("div");
    el.className   = "toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }

  function initials(str) {
    return String(str || "").split(" ").map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase();
  }

  function scrollToId(id) {
    var el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  }
  window.scrollToId = scrollToId;

  function parseFc(raw) {
    if (!raw) return {};
    if (typeof raw === "object") return raw;
    try { return JSON.parse(raw); } catch (e) { return {}; }
  }

  /* ══════════════════════════════════════════════════════════════
     BOOT
     ══════════════════════════════════════════════════════════════ */
  async function boot(role, user) {
    /* CORRECTION M3+M4 : guard anti-double boot */
    if (_bootDone) {
      console.log("[team-rider] boot() déjà exécuté, ignoré");
      return;
    }
    _bootDone = true;

    _currentRole  = role;

    var profile = window.GoeloProfile && user
      ? window.GoeloProfile.profileFromUser(user)
      : null;
    var displayName = window.GoeloProfile
      ? window.GoeloProfile.getDisplayName(profile || { pseudo: window.GOELO_DISPLAY_NAME })
      : (window.GOELO_DISPLAY_NAME || "User");

    var dash = document.getElementById("dashboard");
    var gate = document.getElementById("gate-panel");

    /* CORRECTION M2+M3 : null-checks exhaustifs */
    if (!dash || !gate) {
      console.warn("[team-rider] Éléments dashboard/gate introuvables dans le DOM");
      return;
    }

    gate.style.display = "none";
    dash.style.display = "block";

    var userNameEl   = document.getElementById("user-name");
    var userAvatarEl = document.getElementById("user-avatar");
    var badgeEl      = document.getElementById("role-badge");
    var userWrap     = document.getElementById("team-rider-user");
    if (userWrap) userWrap.style.display = "";

    if (userNameEl)   userNameEl.textContent   = displayName + " (" + role + ")";
    if (userAvatarEl) {
      userAvatarEl.textContent = window.GoeloProfile
        ? window.GoeloProfile.initials(profile || { pseudo: displayName })
        : displayName.slice(0, 2).toUpperCase();
    }
    if (badgeEl) {
      badgeEl.style.display = "";
      badgeEl.className = "topbar-badge go-role-badge go-role-badge--" + role;
      if (role === "admin") {
        badgeEl.textContent = "ADMIN";
      } else {
        badgeEl.textContent = "RIDE LEADER";
      }
    }

    var generation = _sessionGeneration;
    try {
      await renderSorties();
      if (generation === _sessionGeneration && role === "admin") renderDemands();
    } catch (err) {
      if (generation !== _sessionGeneration) return;
      console.error("[team-rider] chargement des sorties :", err);
      var list = document.getElementById("sorties-list");
      if (list) list.textContent = "Impossible de charger les sorties. Actualise la page.";
    }
  }

  /* ══════════════════════════════════════════════════════════════
     RENDER SORTIES
     ══════════════════════════════════════════════════════════════ */
  async function renderSorties() {
    var generation = _sessionGeneration;
    var list = document.getElementById("sorties-list");
    if (!list) return;
    list.innerHTML = "<p class=\"go-sc-empty\">Chargement…</p>";

    var sb = window.goeloGetSb();
    if (!sb) {
      list.innerHTML = "<p class=\"go-sc-empty\" style=\"color:var(--red)\">Client Supabase non disponible.</p>";
      return;
    }

    if (!window.GoeloSortieCards) {
      list.innerHTML = "<p class=\"go-sc-empty\">Module cartes non chargé.</p>";
      return;
    }

    var query = sb
      .from("routes")
      .select("id, track_name, group_label, pace_label, sort_order, is_active, front_config, created_at, assigned_team_rider_id, team_rider:profiles!assigned_team_rider_id(pseudo)");

    // Tri différent selon le contexte :
    // - Administration : tri décroissant par date de sortie (plus récentes en premier, y compris passées)
    // - Public : tri croissant (prochaines sorties en premier)
    if (_currentRole === "admin") {
      query = query.order("created_at", { ascending: false });
    } else {
      query = query.eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
    }

    var result = await query;
    if (generation !== _sessionGeneration) return;
    if (result.error) {
      console.error("[team-rider.js] renderSorties:", result.error.message);
      list.innerHTML = "<p class=\"go-sc-empty\" style=\"color:var(--red)\">Erreur : " + result.error.message + "</p>";
      return;
    }

    var cards = (result.data || [])
      .map(function (row) {
        return window.GoeloSortieCards.fromRouteRow(row);
      });

    // Filtrer les sorties passées UNIQUEMENT pour les non-admins
    // Les admins voient TOUTES les sorties (passées et futures)
    if (_currentRole !== "admin") {
      cards = cards.filter(function (c) {
        return !window.GoeloSortieDates || window.GoeloSortieDates.isActiveListSortie(c);
      });
    }

    // Tri par date de sortie réelle (rideDateIso)
    // - Administration : tri décroissant (plus récentes en premier)
    // - Public : tri croissant (prochaines sorties en premier)
    if (window.GoeloSortieDates) {
      cards.sort(function (a, b) {
        var dateA = window.GoeloSortieDates.sortieCalendarYmd(a);
        var dateB = window.GoeloSortieDates.sortieCalendarYmd(b);
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        // Admin : décroissant (plus récent = plus grand = premier)
        // Non-admin : croissant (plus proche = plus petit = premier)
        return _currentRole === "admin" ? (dateB > dateA ? 1 : dateB < dateA ? -1 : 0)
                                         : (dateA > dateB ? 1 : dateA < dateB ? -1 : 0);
      });
    }

    if (_currentFilter === "publiee") {
      cards = cards.filter(function (c) { return c.statut === "publiee"; });
    } else if (_currentFilter === "brouillon") {
      cards = cards.filter(function (c) { return c.statut === "brouillon"; });
    } else     if (_currentFilter === "mine") {
      cards = cards.filter(function (c) {
        return window.GoeloSortieCards.isCardOwner(c, window.GOELO_USER);
      });
    }

    if (window.GoeloSignupParticipants) {
      await window.GoeloSignupParticipants.enrichCardsWithParticipants(cards, sb);
    }

    if (generation !== _sessionGeneration) return;
    window.GoeloSortieCards.renderList(cards, list, {
      viewMode: "team-rider",
      emptyHtml: "<p class=\"go-sc-empty\">Aucune sortie pour ce filtre.</p>"
    });
  }

  function _esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function filterSorties(filter, btn) {
    document.querySelectorAll(".stab").forEach(function (b) { b.classList.remove("active"); });
    if (btn) btn.classList.add("active");
    _currentFilter = filter;
    renderSorties();
  }
  window.filterSorties = filterSorties;

  async function cancelSortie(id, titre, btn) {
    if (!confirm("Annuler \"" + titre + "\" ?\n\nPense \u00e0 envoyer un message urgence aux participants.")) return;
    var sb = window.goeloGetSb();
    if (!sb) { toast("Client Supabase non disponible."); return; }
    try {
      var fetch = await sb.from("routes").select("front_config").eq("id", id).single();
      if (fetch.error) throw fetch.error;
      var fc = parseFc(fetch.data.front_config);
      fc.sortieStatus = "cancelled";
      var upd = await sb.from("routes").update({ front_config: fc }).eq("id", id);
      if (upd.error) throw upd.error;
      var card  = btn ? btn.closest(".go-sc-card") : null;
      var badge = card ? card.querySelector(".go-sc-badge--statut") : null;
      if (card) card.classList.add("is-cancelled");
      if (badge) {
        badge.className = "go-sc-badge go-sc-badge--statut go-sc-badge--cancel";
        badge.textContent = "Annulée";
      }
      toast("Sortie \"" + titre + "\" annul\u00e9e \u2014 envoie un message Messenger \u2193");
      setTimeout(function () { scrollToId("urgence-section"); }, 800);
    } catch (err) {
      console.error("[team-rider.js] cancelSortie:", err.message);
      toast("Erreur : " + err.message);
    }
  }
  window.cancelSortie = cancelSortie;

  /* ══════════════════════════════════════════════════════════════
     RENDER DEMANDES
     ══════════════════════════════════════════════════════════════ */
  function _demandDisplayName(d) {
    var fullName = ((d.first_name || "") + " " + (d.last_name || "")).trim();
    if (window.GoeloProfile) {
      return window.GoeloProfile.getDisplayName({
        pseudo: d.pseudo,
        user_name: d.name || fullName
      });
    }
    return d.name || fullName || "User";
  }

  async function renderDemands() {
    var generation = _sessionGeneration;
    var section = document.getElementById("demands-section");
    var list    = document.getElementById("demand-list");
    var label   = document.getElementById("demands-count-label");
    if (!section || !list) return;
    section.style.display = "block";

    var sb = window.goeloGetSb();
    if (!sb) { list.innerHTML = "<p style=\"color:var(--red)\">Client Supabase non disponible.</p>"; return; }

    var result = await sb
      .from("demandes")
      .select("*")
      .order("created_at", { ascending: false });

    if (generation !== _sessionGeneration) return;
    if (result.error) {
      console.error("[team-rider.js] renderDemands:", result.error.message);
      list.innerHTML = "<p style=\"color:var(--red)\">Erreur demandes : " + result.error.message + "</p>";
      return;
    }

    var demands = result.data || [];
    var pending = demands.filter(function (d) { return !d.status || d.status === "pending"; }).length;
    if (label) label.textContent = pending > 0 ? "\u00b7 " + pending + " en attente" : "\u00b7 Aucune en attente";

    if (demands.length === 0) {
      list.innerHTML = "<p style=\"font-size:.82rem;color:var(--muted)\">Aucune demande.</p>";
      return;
    }

    list.innerHTML = demands.map(function (d, i) {
      var isPending = !d.status || d.status === "pending";
      var statusLbl = d.status === "approved" ? "\u2713 APPROUV\u00c9E"
                    : d.status === "refused"  ? "\u2715 REFUS\u00c9E"
                    : "EN ATTENTE";
      var statusCls = d.status === "approved" ? "badge-pub"
                    : d.status === "refused"  ? "badge-cancel"
                    : "badge-att";
      var displayName = _esc(_demandDisplayName(d));
      var quote = d.message ? "<div class=\"d-quote\">\u201c " + _esc(d.message) + " \u201d</div>" : "";
      var date  = d.created_at ? d.created_at.slice(0, 10) : (d.date || "");
      var actions = isPending
        ? "<div class=\"d-actions\">" +
          "<button class=\"da-approve\" onclick=\"approveDemand(" + i + ",'" + d.id + "')\">✓ APPROUVER</button>" +
          "<button class=\"da-refuse\" onclick=\"refuseDemand(" + i + ",'" + d.id + "')\">✕ REFUSER</button>" +
          "</div>"
        : "";
      return [
        "<div class=\"demand-card\" id=\"dc-" + i + "\">",
        "<div class=\"d-head\"><span class=\"d-name\">" + displayName + "</span><span class=\"badge " + statusCls + "\" id=\"dbadge-" + i + "\">" + statusLbl + "</span></div>",
        "<div class=\"d-meta\">" + (date || "") + "</div>",
        quote,
        actions,
        "</div>"
      ].join("");
    }).join("");
  }
  window.renderDemands = renderDemands;

  async function approveDemand(i, id) {
    var sb = window.goeloGetSb();
    if (!sb) { toast("Client Supabase non disponible."); return; }
    try {
      var data = await window.goeloApproveDemande(id);
      var msg = "Demande approuv\u00e9e \u2713";
      if (data.user_created) msg += " — compte cr\u00e9\u00e9";
      toast(msg);
      renderDemands();
    } catch (err) {
      console.error("[team-rider.js] approveDemand:", err);
      toast("Erreur : " + (err.message || err));
    }
  }
  window.approveDemand = approveDemand;

  async function refuseDemand(i, id) {
    var sb = window.goeloGetSb();
    if (!sb) return;
    var r = await sb.from("demandes").update({ status: "refused" }).eq("id", id);
    if (r.error) { toast("Erreur : " + r.error.message); return; }
    toast("Demande refus\u00e9e \u2715");
    renderDemands();
  }
  window.refuseDemand = refuseDemand;

  /* ══════════════════════════════════════════════════════════════
     URGENCE
     ══════════════════════════════════════════════════════════════ */
  function genUrgence(btn, type) {
    /* CORRECTION m DOM : null-check sur u-result */
    var result = btn ? btn.querySelector(".u-result") : null;
    if (!result) return;
    if (result.style.display === "block") { result.style.display = "none"; return; }
    var msg = URGENCE_MSGS[type] || "";
    result.textContent   = msg;
    result.style.display = "block";
    if (navigator.clipboard) {
      navigator.clipboard.writeText(msg).then(function () {
        toast("Message copi\u00e9 \u2014 colle dans Messenger");
      });
    }
    if (!btn.querySelector(".u-copy")) {
      var copyBtn = document.createElement("button");
      copyBtn.className   = "u-copy";
      copyBtn.textContent = "\uD83D\uDCCB Copier \u00e0 nouveau";
      copyBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (navigator.clipboard) {
          navigator.clipboard.writeText(msg).then(function () { toast("Copi\u00e9\u00a0!"); });
        }
      });
      result.after(copyBtn);
    }
  }
  window.genUrgence = genUrgence;

  /* ══════════════════════════════════════════════════════════════
     INIT — point d'entrée unique
     ══════════════════════════════════════════════════════════════ */
  function syncAuthorizedCreate(role, user, pending) {
    // Les liens de création ne sont visibles qu’après résolution du rôle réel.
    var show = !pending && (role === "admin" || role === "team_rider") && !!(user && user.id);
    document.querySelectorAll("[data-authorized-create-sortie]").forEach(function (link) {
      link.hidden = !show;
      link.style.display = show ? "" : "none";
    });
  }

  function syncSession(state) {
    var role = state.role;
    var user = state.user;
    var pending = !!state.pending;
    var authorized = !pending && !!(user && user.id) && (role === "team_rider" || role === "admin");
    syncAuthorizedCreate(role, user, pending);
    var gate = document.getElementById("gate-panel");
    var dash = document.getElementById("dashboard");
    if (!gate || !dash) return;

    if (!authorized || _activeUserId !== user.id || _currentRole !== role) {
      _sessionGeneration++;
      _bootDone = false;
      _activeUserId = null;
      _currentRole = "visitor";
      var demands = document.getElementById("demands-section");
      var demandList = document.getElementById("demand-list");
      var list = document.getElementById("sorties-list");
      if (demands) demands.style.display = "none";
      if (demandList) demandList.textContent = "";
      if (list) list.textContent = "Chargement…";
    }
    if (authorized) {
      _activeUserId = user.id;
      boot(role, user);
      return;
    }

    gate.style.display = "block";
    dash.style.display = "none";
    var badge = document.getElementById("role-badge");
    var wrapper = document.getElementById("team-rider-user");
    var status = document.getElementById("gate-status");
    var login = document.getElementById("gate-login");
    var back = document.getElementById("gate-back");
    if (badge) badge.style.display = "none";
    if (wrapper) wrapper.style.display = "none";
    if (status) status.textContent = pending
      ? "Vérification de ta connexion… Si l’attente se prolonge, recharge la page."
      : user && user.id
        ? "Cette page est réservée aux Ride Leaders et aux administrateurs."
        : "Connecte-toi pour accéder à tes sorties et créer une sortie si tu es Ride Leader ou administrateur.";
    if (login) login.style.display = !pending && user && user.id ? "none" : "";
    if (back) {
      back.href = !pending && user && user.id ? "my-bookings.html" : "index.html";
      back.textContent = !pending && user && user.id ? "Mes réservations" : "Retour à l’accueil";
    }
  }

  function init() {
    // Lire l’état courant ET écouter les changements : le rôle peut avoir été
    // résolu avant ce script, arriver plus tard, ou changer après connexion.
    var auth = window.GoeloAuthState;
    if (auth) {
      auth.subscribe(syncSession);
      syncSession(auth.getState());
    } else {
      var readGlobals = function () {
        syncSession({role: window.GOELO_ROLE, user: window.GOELO_USER, pending: window.GOELO_AUTH_PENDING !== false});
      };
      window.addEventListener("goelo:role-ready", readGlobals);
      window.addEventListener("goelo:auth-success", readGlobals);
      readGlobals();
    }
    document.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-go-sc-cancel]");
      if (!btn) return;
      e.preventDefault();
      cancelSortie(
        btn.getAttribute("data-go-sc-cancel"),
        btn.getAttribute("data-go-sc-title") || "cette sortie",
        btn
      );
    });

    window.addEventListener("goelo:signup-changed", function () {
      if (_bootDone) renderSorties();
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && _bootDone) renderSorties();
    });

    // Un service d’authentification indisponible ne doit jamais laisser un écran vide.
    setTimeout(function () {
      var state = auth ? auth.getState() : {pending: window.GOELO_AUTH_PENDING !== false};
      if (!state.pending) return;
      var status = document.getElementById("gate-status");
      if (status) status.textContent = "La connexion prend trop de temps. Réessaie ou recharge la page.";
    }, 8000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
