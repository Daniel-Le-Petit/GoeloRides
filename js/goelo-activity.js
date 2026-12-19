/**
 * GoëloRides — Activity feed : labels depuis activity_feed_human (Supabase).
 *
 * Le texte affiché vient exclusivement du champ `label` (vue SQL).
 * event_type sert uniquement à l'icône et à la sévérité.
 */
(function (global) {
  "use strict";

  var EVENT_TYPES = {
    USER_REGISTERED: "USER_REGISTERED",
    USER_LOGIN: "USER_LOGIN",
    RIDE_CREATED: "RIDE_CREATED",
    RIDE_JOINED: "RIDE_JOINED",
    RIDE_LEFT: "RIDE_LEFT",
    RIDE_VIEWED: "RIDE_VIEWED",
    COMMENT_CREATED: "COMMENT_CREATED",
    LIKE_ADDED: "LIKE_ADDED",
    LIKE_REMOVED: "LIKE_REMOVED",
    ERROR_API: "ERROR_API",
    SUSPICIOUS_LOGIN: "SUSPICIOUS_LOGIN",
    PAGE_HOME_VIEWED: "PAGE_HOME_VIEWED",
    HOME_SCROLL_DEPTH: "HOME_SCROLL_DEPTH",
    HOME_FOOTER_VIEWED: "HOME_FOOTER_VIEWED",
    UPCOMING_RIDE_CARD_CLICKED: "UPCOMING_RIDE_CARD_CLICKED",
    UPCOMING_RIDE_VIEW_CLICKED: "UPCOMING_RIDE_VIEW_CLICKED",
    UPCOMING_RIDE_JOIN_CLICKED: "UPCOMING_RIDE_JOIN_CLICKED",
    TEAM_RIDER_JOIN_CLICKED: "TEAM_RIDER_JOIN_CLICKED",
    PAGE_SORTIES_VIEWED: "PAGE_SORTIES_VIEWED",
    SORTIES_SCROLL_DEPTH: "SORTIES_SCROLL_DEPTH",
    SORTIES_FOOTER_VIEWED: "SORTIES_FOOTER_VIEWED",
    RIDE_PARTICIPATE_CLICKED: "RIDE_PARTICIPATE_CLICKED",
    PAGE_PARCOURS_VIEWED: "PAGE_PARCOURS_VIEWED",
    NAVIGATE_TO_SORTIES_CLICKED: "NAVIGATE_TO_SORTIES_CLICKED",
    RIDE_INFO_OPENED: "RIDE_INFO_OPENED"
  };

  var ICONS = {
    USER_REGISTERED: "👤",
    USER_LOGIN: "🔑",
    RIDE_CREATED: "🚴",
    RIDE_JOINED: "✅",
    RIDE_LEFT: "↩",
    RIDE_VIEWED: "👁",
    COMMENT_CREATED: "💬",
    LIKE_ADDED: "♥",
    LIKE_REMOVED: "♡",
    ERROR_API: "⚠",
    SUSPICIOUS_LOGIN: "🛡",
    PAGE_HOME_VIEWED: "🏠",
    HOME_SCROLL_DEPTH: "📜",
    HOME_FOOTER_VIEWED: "⬇",
    UPCOMING_RIDE_CARD_CLICKED: "🚴",
    UPCOMING_RIDE_VIEW_CLICKED: "👁",
    UPCOMING_RIDE_JOIN_CLICKED: "✅",
    TEAM_RIDER_JOIN_CLICKED: "🚴",
    PAGE_SORTIES_VIEWED: "📋",
    SORTIES_SCROLL_DEPTH: "📜",
    SORTIES_FOOTER_VIEWED: "⬇",
    RIDE_PARTICIPATE_CLICKED: "🙋",
    RIDE_INFO_OPENED: "ℹ"
  };

  var SCROLL_DEPTHS = [25, 50, 75, 100];

  var _memoryVisitorId = null;
  function getVisitorSessionId() {
    var key = "visitor_session_id";
    var existing;
    try { existing = localStorage.getItem(key); } catch (_) {}
    if (existing) return existing;
    if (!_memoryVisitorId) _memoryVisitorId = global.crypto && global.crypto.randomUUID
      ? global.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    try { localStorage.setItem(key, _memoryVisitorId); } catch (_) {}
    return _memoryVisitorId;
  }

  function detectCurrentPage() {
    var path = String(global.location && global.location.pathname || "").toLowerCase();
    var file = path.split("/").pop() || "index.html";
    if (!file || file === "/" || file === "index.html") return "home";
    if (file === "sorties.html") return "sorties";
    if (file === "parcours.html" || /^sortie-[a-f0-9-]+\.html$/.test(file)) return "parcours";
    if (file === "groupes.html") return "groupes";
    if (file === "infos-pratiques.html") return "infos";
    if (file === "admin.html") return "admin";
    return file.replace(/\.html$/i, "") || "unknown";
  }

  function enrichSessionMetadata(metadata) {
    var meta = Object.assign({}, metadata || {});
    if (!meta.page) meta.page = detectCurrentPage();
    if (meta.referrer === undefined) {
      meta.referrer = (global.document && global.document.referrer) ? global.document.referrer : "";
    }
    if (!meta.user_agent) {
      meta.user_agent = (global.navigator && global.navigator.userAgent) ? global.navigator.userAgent : "";
    }
    return meta;
  }

  function visitorSessionShortId(sessionId) {
    if (!sessionId) return "—";
    return String(sessionId).replace(/-/g, "").slice(0, 8).toUpperCase();
  }

  function visitorJourneyLine(ev) {
    if (!ev) return "";
    var type = ev.event_type || "UNKNOWN";
    var meta = ev.metadata || {};
    if (/_SCROLL_DEPTH$/.test(type) && meta.depth != null) {
      return type + " " + meta.depth + "%";
    }
    if (type === "RIDE_INFO_OPENED" && meta.section) {
      return type + " " + meta.section;
    }
    return type;
  }

  function groupByVisitorSession(events) {
    var map = {};
    var order = [];
    (events || []).forEach(function (ev) {
      var sid = ev.visitor_session_id || "";
      if (!map[sid]) {
        map[sid] = [];
        order.push(sid);
      }
      map[sid].push(ev);
    });
    return order.map(function (sid) {
      var items = map[sid].slice().sort(function (a, b) {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });
      return {
        visitor_session_id: sid || null,
        shortId: visitorSessionShortId(sid),
        items: items
      };
    }).sort(function (a, b) {
      var ta = a.items.length
        ? new Date(a.items[a.items.length - 1].created_at).getTime()
        : 0;
      var tb = b.items.length
        ? new Date(b.items[b.items.length - 1].created_at).getTime()
        : 0;
      return tb - ta;
    });
  }

  var JOURNEY_STEP_LABELS = {
    PAGE_HOME_VIEWED: "Accueil",
    UPCOMING_RIDE_CARD_CLICKED: "Fiche d’une sortie",
    UPCOMING_RIDE_VIEW_CLICKED: "Fiche d’une sortie",
    UPCOMING_RIDE_JOIN_CLICKED: "Clic sur « Rejoindre »",
    TEAM_RIDER_JOIN_CLICKED: "Devenir Ride Leader",
    PAGE_SORTIES_VIEWED: "Liste des sorties",
    PAGE_PARCOURS_VIEWED: "Fiche d’une sortie",
    NAVIGATE_TO_SORTIES_CLICKED: "Liste des sorties",
    RIDE_INFO_OPENED: "Informations d’une sortie",
    RIDE_PARTICIPATE_CLICKED: "Clic sur « Je participe »",
    RIDE_JOINED: "Inscription à une sortie confirmée",
    RIDE_LEFT: "Désinscription d’une sortie",
    RIDE_CREATED: "Sortie créée",
    COMMENT_CREATED: "Commentaire publié",
    LIKE_ADDED: "Intérêt pour une sortie",
    LIKE_REMOVED: "Intérêt retiré",
    ERROR_API: "Erreur technique observée",
    SUSPICIOUS_LOGIN: "Alerte de connexion",
    USER_REGISTERED: "Compte créé",
    USER_LOGIN: "Connexion",
    RIDE_VIEWED: "Fiche d’une sortie",
    HOME_FOOTER_VIEWED: "Bas de la page Accueil atteint",
    SORTIES_FOOTER_VIEWED: "Bas de la page Sorties atteint"
  };

  var FUNNEL_STEPS = [
    {
      key: "home",
      title: "Accueil consulté",
      types: ["PAGE_HOME_VIEWED"]
    },
    {
      key: "view",
      title: "Sortie consultée",
      types: ["UPCOMING_RIDE_VIEW_CLICKED", "RIDE_VIEWED", "UPCOMING_RIDE_CARD_CLICKED"]
    },
    {
      key: "participate",
      title: "Clic de participation",
      types: ["RIDE_PARTICIPATE_CLICKED"]
    },
    {
      key: "joined",
      title: "Inscription confirmée",
      types: ["RIDE_JOINED"]
    }
  ];

  function isScrollDepthEvent(type) {
    return type === "HOME_SCROLL_DEPTH" || type === "SORTIES_SCROLL_DEPTH";
  }

  function maxScrollDepth(events, eventType) {
    var max = 0;
    (events || []).forEach(function (ev) {
      if (ev.event_type !== eventType) return;
      var d = parseInt((ev.metadata || {}).depth, 10);
      if (!isNaN(d) && d > max) max = d;
    });
    return max;
  }

  function journeyStepLabel(ev) {
    if (!ev) return null;
    if (global.GoeloJourneyInsights && global.GoeloJourneyInsights.isTracked(ev)) return global.GoeloJourneyInsights.eventLabel(ev);
    var outcome = participationOutcome(ev);
    if (outcome) return {
      joined: 'Inscription à une sortie confirmée', waiting: 'Demande en liste d’attente',
      auth_required: 'Connexion demandée', error: 'Erreur de réponse après le clic',
      removed: 'Désinscription prise en compte', unknown: 'Résultat non détaillé'
    }[outcome];
    var type = ev.event_type || "";
    if (isScrollDepthEvent(type)) return null;
    if (JOURNEY_STEP_LABELS[type]) return JOURNEY_STEP_LABELS[type];
    if (type === "RIDE_INFO_OPENED") return "Infos";
    return null;
  }

  function sessionUserLabel(session) {
    var items = (session && session.items) || [];
    for (var i = 0; i < items.length; i++) {
      var ev = items[i];
      var meta = ev.metadata || {};
      var pseudo = (ev.actor_pseudo && String(ev.actor_pseudo).trim())
        || (meta.actor_pseudo && String(meta.actor_pseudo).trim())
        || "";
      if (pseudo && ["?", "—", "quelqu'un", "utilisateur", "visiteur", "anonymous", "anonyme"].indexOf(pseudo.toLowerCase().replace(/’/g, "'")) === -1) return pseudo;
    }
    return items.some(function (event) { return !!event.actor_id; }) ? 'Membre (nom indisponible)' : 'Visiteur anonyme';
  }

  function buildJourneySummary(events) {
    var sorted = (events || []).slice().sort(function (a, b) {
      return new Date(a.created_at) - new Date(b.created_at);
    });
    var steps = registrationProgress({ items: sorted }).steps;
    return steps.length ? steps.join(' → ') : '—';
  }

  function buildScenarioKey(events) {
    return buildJourneySummary(events);
  }

  function sessionActionCount(items) {
    var requests = new Set((items || []).filter(function (event) {
      return event.event_type === 'RIDE_PARTICIPATE_CLICKED' && (event.metadata || {}).participation_phase === 'request';
    }).map(function (event) { return event.metadata.participation_attempt_id; }).filter(Boolean));
    return (items || []).filter(function (ev) {
      if (participationOutcome(ev) && requests.has((ev.metadata || {}).participation_attempt_id)) return false;
      if (global.GoeloJourneyInsights && global.GoeloJourneyInsights.isTracked(ev) && ['exposed', 'available'].indexOf(ev.metadata.analytics_action) !== -1) return false;
      return !isScrollDepthEvent(ev.event_type) && !/_FOOTER_VIEWED$/.test(ev.event_type);
    }).length;
  }

  function buildVisitorSessions(events) {
    var visits = [];
    groupByVisitorSession(events).filter(function (group) { return !!group.visitor_session_id; }).forEach(function (group) {
      var current = null;
      group.items.forEach(function (event) {
        var previous = current && current.items[current.items.length - 1];
        var gap = previous ? new Date(event.created_at) - new Date(previous.created_at) : Infinity;
        if (!current || gap >= 30 * 60 * 1000) {
          current = {
            visitor_id: group.visitor_session_id,
            visitor_session_id: group.visitor_session_id + '@' + String(event.created_at),
            shortId: group.shortId,
            items: []
          };
          visits.push(current);
        }
        current.items.push(event);
      });
    });
    return visits.sort(function (a, b) {
      return new Date(b.items[b.items.length - 1].created_at) - new Date(a.items[a.items.length - 1].created_at);
    });
  }

  function registrationProgress(session) {
    var items = (session && session.items) || [];
    var types = items.map(function (event) { return event.event_type; });
    var viewed = items.some(function (event) {
      if (global.GoeloJourneyInsights && global.GoeloJourneyInsights.isTracked(event)) {
        return event.metadata.analytics_action === 'page' && event.metadata.page === 'parcours';
      }
      var type = event.event_type;
      return ['UPCOMING_RIDE_CARD_CLICKED', 'UPCOMING_RIDE_VIEW_CLICKED', 'RIDE_VIEWED', 'PAGE_PARCOURS_VIEWED', 'RIDE_INFO_OPENED'].indexOf(type) !== -1;
    });
    var clicked = types.indexOf('RIDE_PARTICIPATE_CLICKED') !== -1 || types.indexOf('UPCOMING_RIDE_JOIN_CLICKED') !== -1;
    var outcomes = items.map(participationOutcome).filter(Boolean);
    var lastOutcome = outcomes[outcomes.length - 1];
    var waiting = items.some(function (event) {
      return event.event_type === 'RIDE_JOINED' && ['waiting', 'waitlist'].indexOf((event.metadata || {}).status) !== -1;
    }) || outcomes.indexOf('waiting') !== -1;
    var confirmed = items.some(function (event) {
      return event.event_type === 'RIDE_JOINED' && ['waiting', 'waitlist'].indexOf((event.metadata || {}).status) === -1;
    }) || outcomes.indexOf('joined') !== -1;
    var accountCreated = types.indexOf('USER_REGISTERED') !== -1;
    var routes = [];
    var steps = [];
    items.forEach(function (event) {
      var title = String(event.route_title || (event.metadata || {}).route_title || '').trim();
      if (title && !containsTechnicalRouteId(title) && routes.indexOf(title) === -1) routes.push(title);
      if (isScrollDepthEvent(event.event_type) || /_FOOTER_VIEWED$/.test(event.event_type)) return;
      if (global.GoeloJourneyInsights && global.GoeloJourneyInsights.isTracked(event) && ['available', 'exposed'].indexOf(event.metadata.analytics_action) !== -1) return;
      var label = journeyStepLabel(event);
      if (label && steps[steps.length - 1] !== label) steps.push(label);
    });
    var status = confirmed ? 'confirmed' : waiting ? 'waiting' : lastOutcome === 'error' ? 'error' : lastOutcome === 'auth_required' ? 'auth' : clicked ? 'clicked' : viewed ? 'viewed' : accountCreated ? 'account' : 'browsing';
    var labels = { confirmed: 'Inscription observée', waiting: 'Liste d’attente observée', error: 'Erreur de réponse', auth: 'Connexion demandée', clicked: 'Clic sans confirmation', viewed: 'Sortie consultée', account: 'Compte créé', browsing: 'Navigation' };
    var descriptions = {
      confirmed: 'Une inscription à une sortie est confirmée dans ce parcours.',
      waiting: 'Une demande en liste d’attente est observée. Cela ne confirme pas une place dans la sortie.',
      error: 'Une erreur de réponse est observée après le clic. Le résultat de cette tentative n’est pas confirmé dans les données chargées.',
      auth: 'Le clic a ouvert la connexion. Aucune inscription à une sortie n’est encore confirmée dans ce parcours.',
      clicked: 'Un clic de participation est enregistré, sans confirmation d’inscription reliée à ce parcours.',
      viewed: 'Une sortie a été consultée, sans clic de participation observé.',
      account: 'Un compte a été créé. Aucune inscription à une sortie n’est observée dans ce parcours.',
      browsing: 'Des actions sur le site sont enregistrées, sans consultation de sortie observée.'
    };
    if (confirmed && types.indexOf('RIDE_LEFT') !== -1) descriptions.confirmed = 'Une inscription et une désinscription sont observées dans ce parcours. Consulte le détail pour voir les sorties concernées.';
    return { viewed: viewed, clicked: clicked, confirmed: confirmed, waiting: waiting, hasError: outcomes.indexOf('error') !== -1, authRequested: outcomes.indexOf('auth_required') !== -1, status: status, label: labels[status], description: descriptions[status], steps: steps, routes: routes };
  }

  function analyzeScenarios(sessions) {
    var map = {};
    (sessions || []).forEach(function (session) {
      var key = buildScenarioKey(session.items);
      if (!key || key === "—") return;
      if (!map[key]) map[key] = 0;
      map[key]++;
    });
    return Object.keys(map).map(function (key) {
      return { scenario: key, count: map[key] };
    }).sort(function (a, b) {
      return b.count - a.count;
    });
  }

  function sessionHasEventType(session, types) {
    return (session.items || []).some(function (ev) {
      return types.indexOf(ev.event_type) >= 0;
    });
  }

  function analyzeFunnel(sessions) {
    return FUNNEL_STEPS.map(function (step) {
      var count = (sessions || []).filter(function (session) {
        var progress = registrationProgress(session);
        if (step.key === 'view') return progress.viewed;
        if (step.key === 'participate') return progress.clicked;
        if (step.key === 'joined') return progress.confirmed;
        return sessionHasEventType(session, step.types);
      }).length;
      // Étapes indépendantes sur des traces partielles : aucun taux de conversion déduit.
      return { key: step.key, title: step.title, count: count, conversionRate: null };
    });
  }

  function collapseScrollDepthTimeline(events) {
    var sorted = (events || []).slice().sort(function (a, b) {
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
    var out = [];
    var i = 0;

    function pushSynthetic(label, createdAt) {
      out.push({
        synthetic: true,
        label: label,
        created_at: createdAt,
        event_type: "SCROLL_SUMMARY"
      });
    }

    while (i < sorted.length) {
      var ev = sorted[i];
      var type = ev.event_type;

      if (type === "HOME_SCROLL_DEPTH") {
        var homeMax = 0;
        var homeAt = ev.created_at;
        while (i < sorted.length && sorted[i].event_type === "HOME_SCROLL_DEPTH") {
          homeMax = Math.max(homeMax, parseInt((sorted[i].metadata || {}).depth, 10) || 0);
          homeAt = sorted[i].created_at;
          i++;
        }
        if (homeMax > 0) pushSynthetic("Défilement sur l’accueil : " + homeMax + "%", homeAt);
        continue;
      }

      if (type === "SORTIES_SCROLL_DEPTH") {
        var sortiesMax = 0;
        var sortiesAt = ev.created_at;
        while (i < sorted.length && sorted[i].event_type === "SORTIES_SCROLL_DEPTH") {
          sortiesMax = Math.max(sortiesMax, parseInt((sorted[i].metadata || {}).depth, 10) || 0);
          sortiesAt = sorted[i].created_at;
          i++;
        }
        if (sortiesMax > 0) pushSynthetic("Défilement sur la liste des sorties : " + sortiesMax + "%", sortiesAt);
        continue;
      }

      out.push(ev);
      i++;
    }

    return out;
  }

  function detailTimelineLabel(ev) {
    if (ev.synthetic) return ev.label;
    if (isScrollDepthEvent(ev.event_type)) return null;
    if (participationOutcome(ev)) return 'Résultat du clic : ' + journeyStepLabel(ev);
    if (ev.event_type === 'RIDE_JOINED' && ['waiting', 'waitlist'].indexOf((ev.metadata || {}).status) !== -1) return 'Demande en liste d’attente';
    var step = journeyStepLabel(ev);
    if (step) {
      return step;
    }
    return 'Autre action enregistrée';
  }

  function _esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function actorName(row) {
    var m = row.metadata || {};
    return (row.actor_pseudo && String(row.actor_pseudo).trim())
      || (m.pseudo && String(m.pseudo).trim())
      || (m.actor && String(m.actor).trim())
      || "Quelqu'un";
  }

  function containsTechnicalRouteId(text) {
    return /c_[0-9a-f]{8,}/i.test(String(text || ""));
  }

  function eventLabel(row) {
    if (global.GoeloJourneyInsights && global.GoeloJourneyInsights.isTracked(row)) return global.GoeloJourneyInsights.eventLabel(row);
    var label = row.label && String(row.label).trim();
    var title = row.route_title && String(row.route_title).trim();
    if (label && containsTechnicalRouteId(label)) {
      if (title && !containsTechnicalRouteId(title)) {
        label = label.replace(/c_[0-9a-f]+/gi, title);
      } else {
        label = label.replace(/\s*c_[0-9a-f]+/gi, " une sortie");
      }
    }
    if (label) return label;
    return actorName(row) + " a effectué une action";
  }

  function labelHtml(label, actorPseudo) {
    var safeLabel = _esc(label);
    var pseudo = actorPseudo && String(actorPseudo).trim();
    if (!pseudo) return safeLabel;
    var idx = label.indexOf(pseudo);
    if (idx === -1) return safeLabel;
    return _esc(label.slice(0, idx))
      + "<strong class=\"act-feed__actor\">" + _esc(pseudo) + "</strong>"
      + _esc(label.slice(idx + pseudo.length));
  }

  function severity(eventType) {
    if (eventType === "ERROR_API" || eventType === "SUSPICIOUS_LOGIN") return "alert";
    if (eventType === "RIDE_LEFT" || eventType === "LIKE_REMOVED") return "muted";
    return "normal";
  }

  function formatEvent(row) {
    if (!row) return null;
    var type = row.event_type || row.type || "UNKNOWN";
    var who = actorName(row);
    var label = eventLabel(row);
    var meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
    return {
      id: row.id,
      actor_id: row.actor_id || row.actor_user_id || row.user_id || meta.actor_id || null,
      event_type: type,
      icon: ICONS[type] || "•",
      label: label,
      text: label,
      textHtml: labelHtml(label, who),
      severity: severity(type),
      actor_pseudo: who,
      created_at: row.created_at,
      metadata: meta,
      visitor_session_id: meta.visitor_session_id || row.visitor_session_id || null,
      route_title: meta.analytics_version === 1 && !meta.route_id ? null : row.route_title || meta.route_title || null
    };
  }

  function formatEvents(rows) {
    return (rows || []).map(formatEvent).filter(Boolean);
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    try {
      var d = new Date(iso);
      var pad = function (n) { return String(n).padStart(2, "0"); };
      return pad(d.getHours()) + ":" + pad(d.getMinutes());
    } catch (e) {
      return "—";
    }
  }

  function fmtDayLabel(iso) {
    if (!iso) return "Activité";
    try {
      var d = new Date(iso);
      var now = new Date();
      var sameDay = d.toDateString() === now.toDateString();
      var yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      if (sameDay) return "Aujourd'hui";
      if (d.toDateString() === yesterday.toDateString()) return "Hier";
      var days = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
      var months = ["janvier", "février", "mars", "avril", "mai", "juin",
        "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
      return days[d.getDay()] + " " + d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear();
    } catch (e2) {
      return "Activité";
    }
  }

  function groupByDay(events) {
    var groups = [];
    var map = {};
    events.forEach(function (ev) {
      var key = ev.created_at ? new Date(ev.created_at).toDateString() : "unknown";
      if (!map[key]) {
        map[key] = { label: fmtDayLabel(ev.created_at), items: [] };
        groups.push(map[key]);
      }
      map[key].items.push(ev);
    });
    return groups;
  }

  function resolveSb() {
    if (typeof global.goeloGetSb === "function") {
      var fromAuth = global.goeloGetSb();
      if (fromAuth) return fromAuth;
    }
    if (global._goeloSbClient) return global._goeloSbClient;
    if (global.supabaseClient) return global.supabaseClient;
    return null;
  }

  function _clientLabel(sb) {
    if (!sb) return "null";
    if (sb === global._goeloSbClient) return "_goeloSbClient";
    if (sb === global.supabaseClient) return "supabaseClient";
    return "unknown";
  }

  function _debugLog(msg, detail) {
    if (global.GOELO_DEBUG !== true) return;
    if (detail !== undefined) console.debug("[GoeloActivity]", msg, detail);
    else console.debug("[GoeloActivity]", msg);
  }

  function observeFooterOnce(sb, footerEl, eventType) {
    if (!footerEl || !eventType) return;
    if (footerEl.dataset.goeloFooterTracked === "1") return;
    if (typeof IntersectionObserver === "undefined") return;

    var fired = false;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting || fired) return;
        fired = true;
        footerEl.dataset.goeloFooterTracked = "1";
        logEvent(sb, eventType, {});
        io.disconnect();
      });
    }, { threshold: 0.05 });
    io.observe(footerEl);
  }

  function trackScrollDepth(sb, eventType, pageName, depths) {
    if (!eventType || !pageName) return { refresh: function () {} };
    depths = depths || SCROLL_DEPTHS;

    var fired = {};
    var markers = [];
    var observer = null;
    var hasScrolled = false;

    function onScroll() {
      hasScrolled = true;
    }

    function cleanup() {
      window.removeEventListener("scroll", onScroll, { passive: true });
      markers.forEach(function (m) {
        if (m.parentNode) m.parentNode.removeChild(m);
      });
      markers = [];
      if (observer) observer.disconnect();
      observer = null;
    }

    function refresh() {
      cleanup();
      if (typeof IntersectionObserver === "undefined") return;

      var scrollHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight
      );
      var viewport = window.innerHeight || document.documentElement.clientHeight;

      if (scrollHeight <= viewport + 2) {
        if (!fired[100]) {
          fired[100] = true;
          logEvent(sb, eventType, { page: pageName, depth: 100 });
        }
        return;
      }

      window.addEventListener("scroll", onScroll, { passive: true });

      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          if (!hasScrolled && (window.scrollY || window.pageYOffset || 0) < 4) return;
          var d = parseInt(entry.target.getAttribute("data-depth"), 10);
          if (!d || fired[d]) return;
          fired[d] = true;
          logEvent(sb, eventType, { page: pageName, depth: d });
          observer.unobserve(entry.target);
        });
      }, { root: null, threshold: 0 });

      depths.forEach(function (depth) {
        if (fired[depth]) return;
        var marker = document.createElement("div");
        marker.setAttribute("data-depth", String(depth));
        marker.setAttribute("aria-hidden", "true");
        marker.style.cssText =
          "position:absolute;width:1px;height:1px;pointer-events:none;visibility:hidden;left:0;";
        marker.style.top = Math.max(0, scrollHeight * depth / 100) + "px";
        document.body.appendChild(marker);
        markers.push(marker);
        observer.observe(marker);
      });
    }

    refresh();
    return { refresh: refresh };
  }

  function participationOutcome(event) {
    var meta = event.metadata || {};
    if (event.event_type !== 'RIDE_PARTICIPATE_CLICKED' || meta.participation_phase !== 'result' || !meta.participation_attempt_id) return '';
    return ['joined', 'waiting', 'auth_required', 'error', 'removed', 'unknown'].indexOf(meta.participation_result) !== -1 ? meta.participation_result : '';
  }

  function classifyParticipationResult(payload) {
    if (!payload || [true, 'true', 1].indexOf(payload.ok) === -1) return 'error';
    var action = String(payload.action || '').toLowerCase();
    if (action === 'removed' || action === 'unjoined') return 'removed';
    if ([true, 'true', 1].indexOf(payload.waitlist) !== -1 || ['waiting', 'waitlist'].indexOf(payload.status) !== -1) return 'waiting';
    if ([true, 'true', 1].indexOf(payload.joined) !== -1 || ['joined', 'active'].indexOf(payload.status) !== -1) return 'joined';
    return 'unknown';
  }

  function beginParticipationAttempt(route) {
    if (!route || !route.id) return null;
    var id = global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    var metadata = { route_id: route.id, route_title: route.title, participation_attempt_id: id };
    var finished = false;
    function emit(phase, outcome) {
      try {
        var result = global.GoeloActivity.logEvent(null, EVENT_TYPES.RIDE_PARTICIPATE_CLICKED,
          Object.assign({}, metadata, { participation_phase: phase }, outcome ? { participation_result: outcome } : {}),
          { route_id: route.id, route_title: route.title });
        Promise.resolve(result).catch(function () {});
      } catch (error) { /* Le suivi ne doit jamais bloquer la participation. */ }
    }
    emit('request');
    return { finish: function (result) {
      if (finished) return;
      finished = true;
      emit('result', typeof result === 'string' ? result : classifyParticipationResult(result));
    } };
  }

  async function logEvent(sb, eventType, metadata, extras) {
    sb = sb || resolveSb();
    if (!eventType) return null;
    if (!sb) {
      _debugLog("logEvent ignoré — client Supabase indisponible", {
        eventType: eventType,
        hasGoeloGetSb: typeof global.goeloGetSb === "function",
        hasSupabaseClient: !!global.supabaseClient,
        hasGoeloSbClient: !!global._goeloSbClient
      });
      return null;
    }

    extras = extras || {};
    var payload = {
      p_event_type: eventType,
      p_metadata: null,
      p_actor_id: extras.actor_id || null,
      p_entity_type: extras.entity_type || (extras.route_id ? "route" : null),
      p_entity_id: extras.entity_id || extras.route_id || null
    };

    try {
      var meta = Object.assign({}, metadata || {});
      try {
        meta.visitor_session_id = getVisitorSessionId();
      } catch (e) { void e; }
      meta = enrichSessionMetadata(meta);
      if (extras.route_id && !meta.route_id) meta.route_id = extras.route_id;
      if (extras.route_title && !meta.route_title) meta.route_title = extras.route_title;
      if (extras.actor_pseudo && !meta.actor_pseudo) meta.actor_pseudo = extras.actor_pseudo;
      payload.p_metadata = meta;

      _debugLog("activity_event_log →", {
        client: _clientLabel(sb),
        eventType: eventType,
        metadata: meta
      });

      var result = await sb.rpc("activity_event_log", payload);

      _debugLog("activity_event_log ←", {
        eventType: eventType,
        data: result.data,
        error: result.error
      });

      if (result.error) throw result.error;
      return result.data;
    } catch (err) {
      console.warn("[GoeloActivity] log:", eventType, err.message || err, {
        client: _clientLabel(sb),
        code: err.code,
        details: err.details,
        hint: err.hint
      });
      return null;
    }
  }

  async function fetchAnalyticsEvents(sb, limit) {
    var data = await fetchDashboard(sb, limit || 200);
    return {
      events: data.events || [],
      stats: data.stats || {},
      error: data.error || null
    };
  }

  async function fetchDashboard(sb, limit) {
    if (!sb) return { stats: {}, events: [] };
    try {
      var result = await sb.rpc("activity_admin_dashboard", {
        p_limit: limit || 60
      });
      if (result.error) throw result.error;
      var payload = result.data || {};
      return {
        stats: payload.stats || {},
        events: formatEvents(payload.events || []),
        feedMode: (payload.stats && payload.stats.feed_mode) || "activity_feed_human",
        eventTypes: (payload.stats && payload.stats.event_types) || null
      };
    } catch (err) {
      console.warn("[GoeloActivity] fetchDashboard:", err.message || err);
      return { stats: {}, events: [], error: err.message || String(err) };
    }
  }

  global.GoeloActivity = {
    EVENT_TYPES: EVENT_TYPES,
    SCROLL_DEPTHS: SCROLL_DEPTHS,
    actorName: actorName,
    eventLabel: eventLabel,
    labelHtml: labelHtml,
    formatEvent: formatEvent,
    formatEvents: formatEvents,
    groupByDay: groupByDay,
    groupByVisitorSession: groupByVisitorSession,
    buildVisitorSessions: buildVisitorSessions,
    buildJourneySummary: buildJourneySummary,
    analyzeScenarios: analyzeScenarios,
    analyzeFunnel: analyzeFunnel,
    collapseScrollDepthTimeline: collapseScrollDepthTimeline,
    detailTimelineLabel: detailTimelineLabel,
    sessionUserLabel: sessionUserLabel,
    registrationProgress: registrationProgress,
    participationOutcome: participationOutcome,
    classifyParticipationResult: classifyParticipationResult,
    beginParticipationAttempt: beginParticipationAttempt,
    sessionActionCount: sessionActionCount,
    isScrollDepthEvent: isScrollDepthEvent,
    FUNNEL_STEPS: FUNNEL_STEPS,
    visitorSessionShortId: visitorSessionShortId,
    visitorJourneyLine: visitorJourneyLine,
    getVisitorSessionId: getVisitorSessionId,
    detectCurrentPage: detectCurrentPage,
    fmtTime: fmtTime,
    fmtDayLabel: fmtDayLabel,
    logEvent: logEvent,
    resolveSb: resolveSb,
    observeFooterOnce: observeFooterOnce,
    trackScrollDepth: trackScrollDepth,
    fetchDashboard: fetchDashboard,
    fetchAnalyticsEvents: fetchAnalyticsEvents,
    _esc: _esc
  };
})(typeof window !== "undefined" ? window : globalThis);
