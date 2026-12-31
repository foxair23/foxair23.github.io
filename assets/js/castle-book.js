/* The online booking form, drawn by the website itself (Castle Admin plan "Website booking and
 * status, built into castlegarage.com", 18 Dec 2026). It used to be a box framed from
 * hq.castlegarage.com/embed/scheduler, which AI tools and search engines skip; now the screens are
 * this page's own, and only the data comes from Castle Admin.
 *
 * This is a line-by-line port of the framed form (castleadmin app/embed/scheduler: FlowShell.tsx,
 * its steps, lib/*.ts and confirmation/page.tsx): the same steps in the same order, the same
 * branching, words, checks, defaults and storage. Castle Admin keeps every rule that matters
 * (the widget key, the ZIP map, capacity, the per-address limits, the bot check). Calls, all to
 * data-api, with the widget key the page chose:
 *   GET  /api/scheduler/config                (X-Castle-Widget-Key)  settings, once on load
 *   GET  /api/scheduler/check-zip?zip=      step 1
 *   POST /api/scheduler/partial             step 2: { zip, first_name, mobile_phone, sms_consent, session_id, widget_key }
 *   POST /api/scheduler/partial/step        each step past 2 once a partial exists: { session_id, widget_key, step }
 *   GET  /api/scheduler/availability?from=&to=  (X-Castle-Widget-Key)  step 9
 *   POST /api/scheduler/uploads/sign        (X-Castle-Widget-Key)  { lead_id, session_id, files: [{ name, type, size }] }
 *   PUT  <signed storage URL>               the file itself
 *   POST /api/scheduler/uploads/complete    (X-Castle-Widget-Key)  { lead_id, session_id, path, filename, mime, size }
 *   POST /api/scheduler/bookings            (X-Castle-Widget-Key)  the booking
 *   POST /api/scheduler/online-estimate     (X-Castle-Widget-Key)  the Free Online Estimate
 *
 * Mount: <div id="castle-book-app" data-castle-booking data-api="https://hq.castlegarage.com"
 *   data-key="<Main Website key>" data-key-sfi="<SF&I key>" [data-maps-key="<Google Maps key>"]>.
 * ?from=sfi picks data-key-sfi, anything else data-key. The first screen inside the div is plain
 * HTML, so a reader with no script still sees what the page is; this script replaces it.
 * Not this file's: ?b=<code> (castle-booklink.js) and ?for=opener (castle-opener.js, data-key-opener).
 *
 * Browser memory, the same keys and shapes as the framed form: localStorage
 * "castle_scheduler_flow_v2" (where the customer got to) and sessionStorage
 * "castle_scheduler_session_id" (ties the started booking, its photos and the finished one).
 *
 * Every value from the server or the customer is set as text, never as markup. The only innerHTML
 * below is this file's own fixed icons. */
(function () {
  'use strict';
  var root = document.getElementById('castle-book-app');
  if (!root) return;

  var API = (root.getAttribute('data-api') || 'https://hq.castlegarage.com').replace(/\/+$/, '');
  var query;
  try { query = new URLSearchParams(location.search); } catch (e) { query = { get: function () { return null; }, has: function () { return false; } }; }
  // The same page has two more ways in, each drawn by its own file: a customer's private booking
  // link (?b=<code>, castle-booklink.js) and the Home Depot opener request (?for=opener,
  // castle-opener.js). This form stands aside for both.
  if (query.has('b') || query.get('for') === 'opener') return;
  // Only the two website keys. Answer Force and every other widget keep their own framed form.
  // The SFI page's ?sfi=<lead id> is ignored, as the framed form ignored it.
  var WIDGET_KEY = (query.get('from') === 'sfi' ? root.getAttribute('data-key-sfi') : root.getAttribute('data-key')) || '';
  var MAPS_KEY = root.getAttribute('data-maps-key') || '';

  // ── Defaults (lib/api.ts DEFAULT_CONFIG) ───────────────────────────────────────────────
  var DEFAULT_CONFIG = {
    office_phone: '(800) 576-1397',
    time_windows: [
      { start: '08:00', end: '12:00', label: '8 AM – 12 PM' },
      { start: '12:00', end: '16:00', label: '12 PM – 4 PM' }
    ],
    scheduling_horizon_days: 14,
    available_days: [1, 2, 3, 4, 5, 6],
    incentive_banner_enabled: true,
    incentive_banner_text: '$50 off your first service',
    tcpa_copy: "We'll send appointment reminders, updates, and the occasional offer from Castle Garage Inc. Reply STOP to opt out or HELP for help anytime. Message frequency varies; msg & data rates may apply.",
    marketing_sms_copy: "I'd like to receive promotions and tips by SMS.",
    legal_url: 'https://castlegarage.com/legal',
    scheduling_enabled: true,
    scheduling_disabled_message: 'Online scheduling is temporarily unavailable. Please call us to book.',
    service_call_fee: 99,
    gate_service_call_fee: 99,
    online_estimate_enabled: false
  };

  // page.tsx: each setting, else its default (`??`: only a missing or null value falls back).
  function buildConfig(raw) {
    raw = raw || {};
    var c = {};
    for (var k in DEFAULT_CONFIG) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, k)) continue;
      c[k] = raw[k] != null ? raw[k] : DEFAULT_CONFIG[k];
    }
    // The bot check is shown only when Castle Admin hands over a site key (TurnstileBox.tsx).
    c.turnstile_site_key = typeof raw.turnstile_site_key === 'string' && raw.turnstile_site_key.trim() ? raw.turnstile_site_key.trim() : '';
    return c;
  }

  // ── This browser's memory (lib/storage.ts, FlowShell.tsx) ──────────────────────────────
  var STORAGE_KEY = 'castle_scheduler_flow_v2';
  var SESSION_KEY = 'castle_scheduler_session_id';
  var INITIAL_FLOW_STATE = {
    currentStep: 1,
    zip: '', service_area_valid: null,
    first_name: '', mobile_phone: '',
    // Ticked to start (owner, 22 Nov 2026); Castle Admin lib/scheduler/sms-consent.ts.
    sms_consent: true,
    partial_lead_id: null,
    notify_earlier: false,
    primary_category: null, service_type: null,
    can_open_close: null, estimated_age: null, replacement_type: null, multiple_doors: null, opener_need: null, gate_type: null,
    optional_note: '', uploaded_photo_urls: [],
    estimate_channel: null, estimate_media: [],
    appointment_date: null, appointment_window_start: null, appointment_window_end: null,
    address_line1: '', address_city: '', address_state: 'CA', address_zip: '', address_is_owner: true,
    customer_email: '', customer_last_name: '', additional_notes: ''
  };
  function initialState() { return JSON.parse(JSON.stringify(INITIAL_FLOW_STATE)); }
  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }
  function loadFlowState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return initialState();
      return assign(initialState(), JSON.parse(raw));
    } catch (e) { return initialState(); }
  }
  function saveFlowState(s) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
  function clearFlowState() { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } }

  function generateSessionId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return Date.now() + '-' + Math.random().toString(36).slice(2);
  }
  function getOrCreateSessionId() {
    try {
      var existing = sessionStorage.getItem(SESSION_KEY);
      if (existing) return existing;
      var id = generateSessionId();
      sessionStorage.setItem(SESSION_KEY, id);
      return id;
    } catch (e) { return generateSessionId(); }
  }

  // ── Analytics (lib/analytics.ts). The framed form posted these to the page, which handed them
  //    to gtag; the page is now the form, so they go to gtag directly, same names and params. ──
  var STEP_NAMES = { 1: 'zip_code', 2: 'contact_info', 3: 'service_category', 4: 'service_type', 5: 'question_1', 6: 'question_2', 7: 'question_3', 8: 'optional_details', 9: 'schedule', 10: 'property_details', 11: 'review' };
  function sendEvent(event, params) {
    try { if (typeof window.gtag === 'function') window.gtag('event', event, params || {}); } catch (e) { /* never break the form */ }
  }
  function trackStep(n) { sendEvent('scheduler_step', { step_number: n, step_name: STEP_NAMES[n] || ('step_' + n) }); }
  function trackBookingConfirmed(p) {
    sendEvent('booking_confirmed', { booking_id: p.booking_id != null ? p.booking_id : undefined, appointment_date: p.date != null ? p.date : undefined });
  }

  // ── Checks (lib/validation.ts) ──────────────────────────────────────────────────────────
  function validatePhone(p) { return /^\d{10}$/.test(p); }
  function validateEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
  function validateZip(z) { return /^\d{5}$/.test(z); }
  function extractDigits(v) { return String(v || '').replace(/\D/g, ''); }
  function formatPhoneDisplay(digits) {
    var d = extractDigits(digits).slice(0, 10);
    if (d.length <= 3) return d;
    if (d.length <= 6) return '(' + d.slice(0, 3) + ') ' + d.slice(3);
    return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
  }
  function telHref(phone) { return 'tel:' + String(phone || '').replace(/\D/g, ''); }

  // ── Calls to Castle Admin (lib/api.ts) ─────────────────────────────────────────────────
  function jsonOrEmpty(res) { return res.json().catch(function () { return {}; }); }

  // With where the visit is and what it is for, Castle Admin answers with the half days a technician can really
  // take: working that day, able to do the job, and with room for it after the drive.
  function fetchAvailability(from, to) {
    var about = '&zip=' + encodeURIComponent(S.zip || '') + '&category=' + encodeURIComponent(S.primary_category || '') + '&service_type=' + encodeURIComponent(S.service_type || '');
    return fetch(API + '/api/scheduler/availability?from=' + from + '&to=' + to + about, { headers: { 'X-Castle-Widget-Key': WIDGET_KEY } })
      .then(function (res) {
        if (!res.ok) return {};
        return res.json().then(function (data) { return (data && data.dates) || {}; });
      })
      .catch(function () { return {}; });
  }

  function savePartialLead(payload) {
    return fetch(API + '/api/scheduler/partial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) return null;
      return res.json().then(function (data) { return (data && data.id) || null; });
    }).catch(function () { return null; });
  }

  // Tell the office how far this booking got. Fire and forget; keepalive so a tab closed right
  // after a step still reports it.
  function recordPartialStep(step) {
    try {
      fetch(API + '/api/scheduler/partial/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, widget_key: WIDGET_KEY, step: step }),
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* best-effort */ }
  }

  // submitBooking / submitOnlineEstimate. A request that never reaches Castle Admin comes back as
  // status 0 with no error (the framed form left its button spinning forever then).
  function postWithKey(path, payload) {
    return fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Castle-Widget-Key': WIDGET_KEY },
      body: JSON.stringify(assign({}, payload, { widget_key: WIDGET_KEY }))
    }).then(function (res) {
      if (res.ok) return res.json().then(function (data) { return { ok: true, data: data || {} }; });
      return jsonOrEmpty(res).then(function (body) { return { ok: false, status: res.status, error: (body && body.error) || '' }; });
    }).catch(function () { return { ok: false, status: 0, error: '' }; });
  }

  function signUploads(leadId, files) {
    return fetch(API + '/api/scheduler/uploads/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Castle-Widget-Key': WIDGET_KEY },
      body: JSON.stringify({ lead_id: leadId, session_id: sessionId, files: files.map(function (f) { return { name: f.name, type: f.type, size: f.size }; }) })
    }).then(function (res) { return jsonOrEmpty(res).then(function (data) { return { ok: res.ok, data: data || {} }; }); });
  }
  function completeUpload(leadId, target, file) {
    return fetch(API + '/api/scheduler/uploads/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Castle-Widget-Key': WIDGET_KEY },
      body: JSON.stringify({ lead_id: leadId, session_id: sessionId, path: target.path, filename: file.name, mime: target.mime, size: file.size })
    });
  }
  // PUT a file straight to its signed upload URL. XHR (not fetch) for upload progress.
  function putWithProgress(url, file, mime, onProgress) {
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', mime);
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded, e.total); };
      xhr.onload = function () { onProgress(file.size, file.size, true); resolve(xhr.status >= 200 && xhr.status < 300); };
      xhr.onerror = function () { resolve(false); };
      xhr.send(file);
    });
  }
  function safeUrl(u) { return typeof u === 'string' && /^https:\/\//i.test(u) ? u : ''; }

  // ── The flow (FlowShell.tsx) ───────────────────────────────────────────────────────────
  // Free Online Estimate branch step numbers, kept in the 20s so steps 1–11 stay untouched.
  var FORK_STEP = 20, CAPTURE_STEP = 21, ONLINE_REVIEW_STEP = 22;
  var SECTION_LABELS = ['Service Area', 'Contact', 'Service', 'Details', 'Schedule', 'Confirm'];

  function stepToSection(step) {
    if (step === 1) return 1;
    if (step === 2) return 2;
    if (step >= 3 && step <= 7) return 3;
    if (step === FORK_STEP) return 3;
    if (step === CAPTURE_STEP) return 4;
    if (step === 8) return 4;
    if (step === 9) return 5;
    if (step === ONLINE_REVIEW_STEP) return 6;
    if (step >= 10) return 6;
    return 1;
  }
  function hasAnyQuestions(s) { return s.service_type !== 'annual_maintenance'; }
  function hasThirdQuestion(s) {
    return (s.primary_category === 'garage_door' && s.service_type === 'door_panel_replacement') ||
      (s.primary_category === 'gate' && s.service_type === 'gate_opener_service');
  }
  function lastDiagnosticStep(s) { if (hasThirdQuestion(s)) return 7; if (hasAnyQuestions(s)) return 6; return 4; }

  // lib/online-estimate.ts: offered only for garage-door install work that would otherwise be a
  // free in-person estimate (a new door or panel, a new or added opener).
  function isOnlineEstimateEligible(s, c) {
    if (!c.online_estimate_enabled) return false;
    if (s.primary_category !== 'garage_door') return false;
    if (s.service_type === 'door_panel_replacement') return true;
    if (s.service_type === 'opener_service') return s.opener_need === 'replace' || s.opener_need === 'add_opener';
    return false;
  }
  function landingAfterDiagnostics(s, c) {
    if (isOnlineEstimateEligible(s, c) && !s.estimate_channel) return FORK_STEP;
    return 8;
  }
  function getNextStep(current, next, prevState, c) {
    var merged = assign({}, prevState, next);
    if (current === FORK_STEP) return merged.estimate_channel === 'online' ? CAPTURE_STEP : 8;
    if (current === CAPTURE_STEP) return 10;
    if (current === 10 && merged.estimate_channel === 'online' && isOnlineEstimateEligible(merged, c)) return ONLINE_REVIEW_STEP;
    var after = current + 1;
    if (after === 5 && !hasAnyQuestions(merged)) return landingAfterDiagnostics(merged, c);
    if (after === 7 && !hasThirdQuestion(merged)) return landingAfterDiagnostics(merged, c);
    if (after === 8) return landingAfterDiagnostics(merged, c);
    return after;
  }
  function getPrevStep(current, s, c) {
    if (current === FORK_STEP) return lastDiagnosticStep(s);
    if (current === CAPTURE_STEP) return FORK_STEP;
    if (current === 10 && s.estimate_channel === 'online') return CAPTURE_STEP;
    if (current === ONLINE_REVIEW_STEP) return 10;
    if (current === 8 && isOnlineEstimateEligible(s, c)) return FORK_STEP;
    var before = current - 1;
    if (before >= 5 && before <= 7 && !hasAnyQuestions(s)) return 4;
    if (before === 7 && !hasThirdQuestion(s)) return 6;
    return Math.max(1, before);
  }

  // ── Branch questions ────────────────────────────────────────────────────────────────────
  var YES_NO = [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }];
  var DOOR_AGE = [{ label: 'Less than 8 years old', value: 'less_than_8_years' }, { label: '8 years or older', value: '8_years_or_older' }, { label: 'Not sure', value: 'not_sure' }];
  var LOOKING_FOR = [{ label: 'Something Basic and Functional', value: 'basic_functional' }, { label: 'Something Nicer with More Features', value: 'nicer_more_features' }, { label: 'Not sure', value: 'not_sure' }];
  var GATE_HAVE = [{ label: 'Swing Gate', value: 'swing' }, { label: 'Sliding Gate', value: 'sliding' }, { label: 'Not sure', value: 'not_sure' }];
  function openerNeed(thing) {
    return [{ label: 'Repair existing opener', value: 'repair_existing' }, { label: 'Replace opener', value: 'replace' }, { label: 'Add opener to existing ' + thing, value: 'add_opener' }, { label: 'Not sure', value: 'not_sure' }];
  }
  function getQ1(s) {
    var cat = s.primary_category, type = s.service_type;
    if (cat === 'garage_door') {
      if (type === 'repairs_service') return { field: 'can_open_close', question: 'Are you able to open and close your door?', options: YES_NO };
      if (type === 'door_panel_replacement') return { field: 'replacement_type', question: 'What type of door are you looking for?', options: LOOKING_FOR };
      if (type === 'opener_service') return { field: 'opener_need', question: 'What do you need help with?', options: openerNeed('door') };
    }
    if (cat === 'gate') {
      if (type === 'repairs_service') return { field: 'can_open_close', question: 'Is your gate able to open and close?', options: YES_NO };
      if (type === 'gate_opener_service') return { field: 'opener_need', question: 'What do you need help with?', options: openerNeed('gate') };
      if (type === 'new_gate_replacement') return { field: 'replacement_type', question: 'What type of gate are you looking for?', options: LOOKING_FOR };
    }
    return null;
  }
  function getQ2(s) {
    var cat = s.primary_category, type = s.service_type;
    if (cat === 'garage_door') {
      if (type === 'repairs_service' || type === 'door_panel_replacement') return { field: 'estimated_age', question: 'What is the estimated age of your garage door?', options: DOOR_AGE };
      if (type === 'opener_service') return { field: 'can_open_close', question: 'Is your garage door able to open and close?', options: YES_NO };
    }
    if (cat === 'gate') {
      if (type === 'repairs_service') return { field: 'gate_type', question: 'What type of gate do you have?', options: GATE_HAVE };
      if (type === 'gate_opener_service') return { field: 'can_open_close', question: 'Is your gate able to open and close?', options: YES_NO };
      if (type === 'new_gate_replacement') return { field: 'gate_type', question: 'What type of gate do you need?', options: [{ label: 'Swing Gate', value: 'swing' }, { label: 'Sliding Gate', value: 'sliding' }, { label: 'Pedestrian Gate', value: 'pedestrian' }, { label: 'Not sure', value: 'not_sure' }] };
    }
    return null;
  }
  function getQ3(s) {
    if (s.primary_category === 'garage_door' && s.service_type === 'door_panel_replacement') return { field: 'multiple_doors', question: 'Do you have more than one garage door?', options: YES_NO };
    if (s.primary_category === 'gate' && s.service_type === 'gate_opener_service') return { field: 'gate_type', question: 'What type of gate do you have?', options: GATE_HAVE };
    return null;
  }

  // lib/online-estimate.ts
  function getGuidedShots(s) {
    if (s.service_type === 'opener_service') {
      return [
        { slot: 'opener_motor', label: 'Opener motor', hint: 'The motor unit hanging from the ceiling.', kind: 'photo' },
        { slot: 'opener_label', label: 'Model label', hint: 'Close-up of the brand/model label, if you can reach it.', kind: 'photo' },
        { slot: 'inside_door', label: 'Inside — whole door', hint: 'From inside the garage, door closed.', kind: 'photo' },
        { slot: 'operating_video', label: 'Short video (optional)', hint: '10-second clip of the door operating. Stay clear of moving parts.', kind: 'video', optional: true }
      ];
    }
    return [
      { slot: 'outside_door', label: 'Outside — whole door', hint: 'Stand back far enough to capture the entire door.', kind: 'photo' },
      { slot: 'inside_door', label: 'Inside — whole door', hint: 'From inside the garage, door closed.', kind: 'photo' },
      { slot: 'opening_framing', label: 'Opening & framing', hint: 'The opening and the surrounding framing/stucco.', kind: 'photo' },
      { slot: 'problem_area', label: 'Anything notable (optional)', hint: 'Close-up of anything damaged, worn, or unusual.', kind: 'photo', optional: true }
    ];
  }
  var ONLINE_ESTIMATE_DISCLAIMER = 'This is a preliminary estimate, subject to onsite verification — especially where measurements, hidden damage, structural conditions, or additional required parts can’t be confirmed from photos.';
  var ONLINE_ESTIMATE_TURNAROUND = 'within 1–2 business days';

  // ── Words shared by the review screens ─────────────────────────────────────────────────
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function formatDate(ymd) {
    var p = String(ymd).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return DAY_NAMES[d.getDay()] + ', ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getDate() + ', ' + p[0];
  }
  function fmtTime(t) {
    var p = String(t).split(':').map(Number);
    var h = p[0], m = p[1];
    var period = h >= 12 ? 'PM' : 'AM';
    var hour = h % 12 === 0 ? 12 : h % 12;
    return m === 0 ? hour + ' ' + period : hour + ':' + String(m).padStart(2, '0') + ' ' + period;
  }
  function formatWindow(start, end) { return fmtTime(start) + ' – ' + fmtTime(end); }
  var TYPE_MAP = {
    repairs_service: 'Repairs & Service', door_panel_replacement: 'Door / Panel Replacement', opener_service: 'Opener Service / Replacement',
    gate_opener_service: 'Gate Opener Service / Replacement', new_gate_replacement: 'New Gate / Gate Replacement', annual_maintenance: 'Annual Maintenance'
  };
  function formatServiceType(cat, type) {
    var catLabel = cat === 'gate' ? 'Gate' : 'Garage Door';
    if (!type) return catLabel;
    return catLabel + ' — ' + (TYPE_MAP[type] || type);
  }
  function lookingForWords(v) { return v === 'basic_functional' ? 'Something basic and functional' : v === 'nicer_more_features' ? 'Something nicer with more features' : 'Not sure'; }
  var FREE_ESTIMATE_TYPES = ['door_panel_replacement', 'new_gate_replacement'];
  function feeFor(s) {
    var c = config;
    if (s.primary_category === 'gate') return c.gate_service_call_fee != null ? c.gate_service_call_fee : (c.service_call_fee != null ? c.service_call_fee : 99);
    return c.service_call_fee != null ? c.service_call_fee : 99;
  }

  // ── Building blocks: elements with text, never HTML from the server or the customer ────
  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (!Object.prototype.hasOwnProperty.call(attrs, k) || attrs[k] == null || attrs[k] === false) continue;
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (var i = 2; i < arguments.length; i++) add(n, arguments[i]);
    return n;
  }
  function add(n, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(n, x); }); return; }
    n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  // This file's own fixed icons only.
  function icon(cls, svg) { var n = el('span', { class: cls, 'aria-hidden': 'true' }); n.innerHTML = svg; return n; }
  var ICON_DOOR = '<svg width="48" height="48" viewBox="0 0 48 48" fill="none"><rect x="4" y="10" width="40" height="30" rx="3" stroke="currentColor" stroke-width="2.5" fill="none"/><line x1="4" y1="20" x2="44" y2="20" stroke="currentColor" stroke-width="2"/><line x1="4" y1="28" x2="44" y2="28" stroke="currentColor" stroke-width="2"/><line x1="14" y1="10" x2="14" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="34" y1="10" x2="34" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><circle cx="24" cy="34" r="2" fill="currentColor"/></svg>';
  var ICON_GATE = '<svg width="48" height="48" viewBox="0 0 48 48" fill="none"><rect x="3" y="8" width="19" height="32" rx="2" stroke="currentColor" stroke-width="2.5" fill="none"/><rect x="26" y="8" width="19" height="32" rx="2" stroke="currentColor" stroke-width="2.5" fill="none"/><line x1="3" y1="24" x2="22" y2="24" stroke="currentColor" stroke-width="2"/><line x1="26" y1="24" x2="45" y2="24" stroke="currentColor" stroke-width="2"/><line x1="8" y1="8" x2="8" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="15" y1="8" x2="15" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="33" y1="8" x2="33" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="40" y1="8" x2="40" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><circle cx="22" cy="24" r="2" fill="currentColor"/><circle cx="26" cy="24" r="2" fill="currentColor"/></svg>';
  var ICON_BACK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 12L6 8l4-4"/></svg>';
  var ICON_IMAGE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  var ICON_TICK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E7D32" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  var ICON_TICK_BIG = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2E7D32" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  var ICON_SPIN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>';

  function heading(text, cls) { return el('h2', { class: 'cb-h2' + (cls ? ' ' + cls : ''), tabindex: '-1', text: text }); }
  function sub(text, cls) { return el('p', { class: 'cb-sub' + (cls ? ' ' + cls : ''), text: text }); }
  function primaryButton(text, onClick, extra) { return el('button', { type: 'button', class: 'cb-btn' + (extra ? ' ' + extra : ''), text: text, onclick: onClick }); }
  function setBusy(btn, busy, words) { btn.disabled = busy; btn.classList.toggle('cb-busy', busy); if (words != null) btn.textContent = words; }
  function errLine(id) { var p = el('p', { class: 'cb-err', role: 'alert', id: id || null }); p.hidden = true; return p; }
  function showErr(p, text, input) {
    p.textContent = text || ''; p.hidden = !text;
    if (input) {
      input.classList.toggle('cb-bad', !!text);
      if (text && p.id) input.setAttribute('aria-describedby', p.id); else input.removeAttribute('aria-describedby');
    }
  }
  function fieldLabel(forId, text, after) { return el('label', { class: 'cb-label', for: forId }, text, after || null); }
  function req() { return el('span', { class: 'cb-req', text: '*' }); }
  function optional() { return el('span', { class: 'cb-opt', text: '(optional)' }); }
  function input(attrs) { return el('input', assign({ class: 'cb-input', type: 'text' }, attrs)); }

  // ── State and drawing ──────────────────────────────────────────────────────────────────
  var config = null;
  var S = null;
  var sessionId = '';
  var view = 'flow';        // flow | confirm
  var confirmData = null;
  var tracked = null;       // the step and partial the step effects last ran for
  var cleanups = [];        // run before the next screen (a bot check to remove, a timer)
  function onCleanup(fn) { cleanups.push(fn); }
  function runCleanups() { var list = cleanups; cleanups = []; list.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } }); }

  // handleNext: changing the service throws away an earlier estimate choice (a repair must never
  // inherit 'online' from a new-door pick made before).
  function next(partial) {
    var prev = S;
    var serviceChanged =
      (partial.primary_category !== undefined && partial.primary_category !== prev.primary_category) ||
      (partial.service_type !== undefined && partial.service_type !== prev.service_type);
    var reset = serviceChanged ? { estimate_channel: null, estimate_media: [] } : {};
    var nextStep = getNextStep(prev.currentStep, assign({}, partial, reset), prev, config);
    S = assign({}, prev, partial, reset, { currentStep: nextStep });
    commit(true);
  }
  function back() {
    S = assign({}, S, { currentStep: getPrevStep(S.currentStep, S, config) });
    commit(true);
  }
  // A change to the flow's state that keeps the same screen (a question's answer).
  function patch(partial) { S = assign({}, S, partial); saveFlowState(S); }

  function commit(fromUser) {
    saveFlowState(S);
    var hadFocus = fromUser && (root.contains(document.activeElement) || document.activeElement === document.body);
    render();
    stepEffects();
    if (fromUser) { bringIntoView(); if (hadFocus) focusHeading(); }
  }

  // FlowShell's effect: every step reached is counted in Analytics, and once a partial exists
  // (name and phone saved) each step past 2 is stamped on it, so a booking that stops says where.
  function stepEffects() {
    var step = S.currentStep, pid = S.partial_lead_id;
    if (tracked && tracked.step === step && tracked.pid === pid) return;
    tracked = { step: step, pid: pid };
    trackStep(step);
    if (pid && step > 2) recordPartialStep(step);
  }

  // The framed form scrolled its own frame to the top on every step. In the page, the form's top
  // is brought back into view only when it has scrolled up out of sight (under the fixed header).
  function headerOffset() {
    var h = document.getElementById('header');
    if (h) { var pos = getComputedStyle(h).position; if (pos === 'fixed' || pos === 'sticky') return h.getBoundingClientRect().bottom + 12; }
    return 12;
  }
  function bringIntoView() {
    var top = root.getBoundingClientRect().top;
    var off = headerOffset();
    if (top < off) {
      var y = window.pageYOffset + top - off;
      try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
    }
  }
  function focusHeading() {
    var h = root.querySelector('.cb-h2');
    if (h) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
  }

  function render() {
    runCleanups();
    clear(root);
    root.removeAttribute('aria-busy');
    if (view === 'confirm') { add(root, confirmationView(confirmData)); return; }
    if (!config.scheduling_enabled) { add(root, disabledView()); return; }

    var section = stepToSection(S.currentStep);
    var card = el('div', { class: 'cb-card' });
    if (S.currentStep > 1) {
      var b = el('button', { type: 'button', class: 'cb-back', 'aria-label': 'Go back', onclick: back });
      add(b, [icon('cb-back-icon', ICON_BACK), 'Back']);
      add(card, el('div', { class: 'cb-back-row' }, b));
    }
    add(card, stepView(S.currentStep));
    add(root, [progressBar(section), card]);
  }

  function progressBar(current) {
    var total = SECTION_LABELS.length;
    var bar = el('div', { class: 'cb-progress', role: 'progressbar', 'aria-valuenow': String(current), 'aria-valuemin': '1', 'aria-valuemax': String(total), 'aria-label': 'Section ' + current + ' of ' + total + ': ' + (SECTION_LABELS[current - 1] || '') });
    for (var i = 0; i < total; i++) {
      var n = i + 1, done = n < current, now = n === current, last = n === total;
      add(bar, el('div', { class: 'cb-sec' + (last ? ' cb-sec-last' : '') },
        el('div', { class: 'cb-sec-track' },
          el('div', { class: 'cb-dot' + (done || now ? ' cb-on' : '') }),
          last ? null : el('div', { class: 'cb-line' + (done ? ' cb-on' : '') })),
        el('span', { class: 'cb-sec-label' + (now ? ' cb-now' : '') + (done || now ? ' cb-reached' : ''), text: SECTION_LABELS[i] })));
    }
    return bar;
  }

  function disabledView() {
    return el('div', { class: 'cb-card cb-center cb-roomy' },
      heading('Scheduling Unavailable', 'cb-h2-gap'),
      el('p', { class: 'cb-sub cb-sub-gap', text: config.scheduling_disabled_message }),
      el('a', { class: 'cb-btn cb-btn-inline', href: telHref(config.office_phone), text: config.office_phone }));
  }

  function stepView(step) {
    if (step === 1) return stepZip();
    if (step === 2) return stepLeadCapture();
    if (step === 3) return stepServiceCategory();
    if (step === 4) return stepServiceType();
    if (step === 5) return stepQuestion(getQ1(S));
    if (step === 6) return stepQuestion(getQ2(S));
    if (step === 7) return stepQuestion(getQ3(S));
    if (step === 8) return stepOptionalDetails();
    if (step === 9) return stepSchedule();
    if (step === 10) return stepPropertyDetails();
    if (step === 11) return stepReview();
    if (step === FORK_STEP) return stepEstimateChoice();
    if (step === CAPTURE_STEP) return stepGuidedCapture();
    if (step === ONLINE_REVIEW_STEP) return stepOnlineEstimateReview();
    return null;
  }

  // ── Step 1: ZIP (StepZip.tsx) ──────────────────────────────────────────────────────────
  var carriedZip = '';
  function stepZip() {
    var zipIn = input({ id: 'cb-zip', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '5', placeholder: 'e.g. 91001', 'aria-label': 'ZIP code', autocomplete: 'postal-code', class: 'cb-input cb-input-zip' });
    zipIn.value = S.zip || carriedZip;
    carriedZip = '';
    var err = errLine('cb-zip-error');
    var btn = primaryButton('Check My Area', submit);
    var checking = false;
    zipIn.addEventListener('input', function () { zipIn.value = extractDigits(zipIn.value).slice(0, 5); showErr(err, '', zipIn); });
    zipIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    function submit() {
      if (checking) return;
      var digits = extractDigits(zipIn.value).slice(0, 5);
      if (!validateZip(digits)) { showErr(err, 'Please enter a valid 5-digit ZIP code.', zipIn); return; }
      checking = true; setBusy(btn, true, 'Checking…'); showErr(err, '', zipIn);
      fetch(API + '/api/scheduler/check-zip?zip=' + digits)
        .then(function (res) { if (!res.ok) throw new Error('network'); return res.json(); })
        .then(function (data) {
          checking = false; setBusy(btn, false, 'Check My Area');
          if (!data.in_service_area) {
            showErr(err, 'Sorry, we don\'t currently service ZIP code ' + digits + '. Please call us at ' + config.office_phone + ' to check availability.', zipIn);
            return;
          }
          next({ zip: digits, service_area_valid: true });
        })
        .catch(function () {
          checking = false; setBusy(btn, false, 'Check My Area');
          showErr(err, 'Unable to verify your ZIP code. Please try again.', zipIn);
        });
    }
    return el('div', null,
      heading('Enter your ZIP or postal code'),
      sub('So we can check if we service your area.'),
      el('div', { class: 'cb-field' }, zipIn, err),
      btn);
  }

  // ── Step 2: name, phone, text opt-in (StepLeadCapture.tsx) ─────────────────────────────
  function stepLeadCapture() {
    var first = input({ id: 'cb-first-name', autocomplete: 'given-name', placeholder: 'e.g. Alex' });
    first.value = S.first_name;
    var phone = input({ id: 'cb-mobile-phone', type: 'tel', autocomplete: 'tel', placeholder: '(555) 555-5555' });
    phone.value = S.mobile_phone ? formatPhoneDisplay(S.mobile_phone) : '';
    var fnErr = errLine('cb-fn-error'), phErr = errLine('cb-phone-error');
    first.addEventListener('input', function () { showErr(fnErr, '', first); });
    phone.addEventListener('input', function () { phone.value = formatPhoneDisplay(extractDigits(phone.value).slice(0, 10)); showErr(phErr, '', phone); });

    // The text opt-in, ticked to start by the owner's decision (22 Nov 2026), made after being told
    // that TCPA and carrier (10DLC) rules treat consent from a pre-ticked box as doubtful. The
    // customer can untick it; booking goes ahead either way. The fine print is the editable
    // tcpa_copy; the Privacy Policy link is the configured legal URL.
    var consent = el('input', { id: 'cb-sms-consent', type: 'checkbox', class: 'cb-check' });
    consent.checked = S.sms_consent;
    var privacy = el('a', { href: config.legal_url, target: '_blank', rel: 'noopener noreferrer', class: 'cb-inline-link', text: 'Privacy Policy' });
    privacy.addEventListener('click', function (e) { e.stopPropagation(); });
    var consentBox = el('label', { for: 'cb-sms-consent', class: 'cb-consent' }, consent,
      el('span', { class: 'cb-consent-text' },
        el('span', { class: 'cb-consent-head', text: 'Yes, keep me posted by text!' }),
        el('span', { class: 'cb-consent-fine' }, config.tcpa_copy + ' See our ', privacy, '.')));

    var btn = primaryButton('Continue', submit);
    var submitting = false;
    function submit() {
      if (submitting) return;
      var ok = true;
      if (!first.value.trim()) { showErr(fnErr, 'First name is required.', first); ok = false; } else showErr(fnErr, '', first);
      var digits = extractDigits(phone.value);
      if (!validatePhone(digits)) { showErr(phErr, 'Please enter a valid 10-digit phone number.', phone); ok = false; } else showErr(phErr, '', phone);
      if (!ok) return;
      submitting = true; setBusy(btn, true, 'Saving…');
      var name = first.value.trim(), sms = consent.checked;
      savePartialLead({ zip: S.zip, first_name: name, mobile_phone: digits, sms_consent: sms, session_id: sessionId, widget_key: WIDGET_KEY })
        .then(function (leadId) {
          submitting = false; setBusy(btn, false, 'Continue');
          next({ first_name: name, mobile_phone: digits, sms_consent: sms, partial_lead_id: leadId });
        });
    }
    return el('div', null,
      heading('Let’s get your appointment started'),
      sub('We’ll use this to reach you about your appointment.'),
      el('div', { class: 'cb-field' }, fieldLabel('cb-first-name', 'First Name'), first, fnErr),
      el('div', { class: 'cb-field cb-field-lg' }, fieldLabel('cb-mobile-phone', 'Mobile Phone'), phone, phErr),
      consentBox,
      btn);
  }

  // ── Step 3: category (StepServiceCategory.tsx) ─────────────────────────────────────────
  function stepServiceCategory() {
    var cats = [
      { value: 'garage_door', label: 'Garage Door', description: 'Repairs, replacement, opener service', icon: ICON_DOOR },
      { value: 'gate', label: 'Gate', description: 'Repairs, opener service, new gate installation', icon: ICON_GATE }
    ];
    return el('div', null,
      heading('What do you need help with?'),
      sub('Select a category to get started.'),
      el('div', { class: 'cb-list cb-list-cat' }, cats.map(function (c) {
        var on = S.primary_category === c.value;
        return el('button', { type: 'button', class: 'cb-choice cb-cat' + (on ? ' cb-sel' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: function () { next({ primary_category: c.value, service_type: null }); } },
          icon('cb-cat-icon', c.icon),
          el('span', { class: 'cb-cat-text' }, el('span', { class: 'cb-cat-label', text: c.label }), el('span', { class: 'cb-desc', text: c.description })));
      })));
  }

  // ── Step 4: service (StepServiceType.tsx) ──────────────────────────────────────────────
  var GD_SERVICES = [
    { value: 'repairs_service', label: 'Repairs & Service', description: 'Fix a broken, noisy, or malfunctioning garage door' },
    { value: 'door_panel_replacement', label: 'Door / Panel Replacement', description: 'Replace damaged panels or the entire door' },
    { value: 'opener_service', label: 'Opener Service / Replacement', description: 'Repair or replace a garage door opener' },
    { value: 'annual_maintenance', label: 'Annual Maintenance', description: 'Tune-up, lubrication, safety inspection, and adjustments' }
  ];
  var GATE_SERVICES = [
    { value: 'repairs_service', label: 'Repairs & Service', description: 'Fix a broken, noisy, or malfunctioning gate' },
    { value: 'gate_opener_service', label: 'Gate Opener Service / Replacement', description: 'Repair or replace a gate opener or motor' },
    { value: 'new_gate_replacement', label: 'New Gate / Gate Replacement', description: 'Install a brand new gate or replace an existing one' },
    { value: 'annual_maintenance', label: 'Annual Maintenance', description: 'Tune-up, lubrication, safety inspection, and adjustments' }
  ];
  function stepServiceType() {
    var options = S.primary_category === 'gate' ? GATE_SERVICES : GD_SERVICES;
    return el('div', null,
      heading('Please select your service'),
      sub('Choose the option that best describes what you need.'),
      el('div', { class: 'cb-list' }, options.map(function (o) {
        var on = S.service_type === o.value;
        return el('button', { type: 'button', class: 'cb-choice cb-svc' + (on ? ' cb-sel' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: function () { next({ service_type: o.value }); } },
          el('span', { class: 'cb-svc-label', text: o.label }), el('span', { class: 'cb-desc', text: o.description }));
      })));
  }

  // ── Steps 5–7: one question each (StepQuestion.tsx) ────────────────────────────────────
  function stepQuestion(q) {
    if (!q) return null;
    var moving = false;
    var buttons = q.options.map(function (o) {
      var b = el('button', { type: 'button', class: 'cb-choice cb-q', 'aria-pressed': 'false' }, el('span', { class: 'cb-radio' }), el('span', { class: 'cb-q-label', text: o.label }));
      b._value = o.value;
      b.addEventListener('click', function () {
        // One answer moves on once: a second tap inside the pause no longer skips a question.
        if (moving) return;
        moving = true;
        var change = {}; change[q.field] = o.value;
        patch(change);
        mark();
        // A short pause so the selection is visible, then on.
        setTimeout(function () { next({}); }, 120);
      });
      return b;
    });
    function mark() {
      buttons.forEach(function (b) { var on = S[q.field] === b._value; b.classList.toggle('cb-sel', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    mark();
    return el('div', null, heading(q.question, 'cb-h2-q'), el('div', { class: 'cb-list' }, buttons));
  }

  // ── Step 8: notes and photos (StepOptionalDetails.tsx) ─────────────────────────────────
  function stepOptionalDetails() {
    var note = el('textarea', { id: 'cb-optional-note', class: 'cb-input cb-area', rows: '4', placeholder: 'Anything else you\'d like us to know?' });
    note.value = S.optional_note;
    var photoUrls = S.uploaded_photo_urls.slice();
    var uploading = false, progress = null, uploadError = null;
    var fileIn = el('input', { type: 'file', accept: 'image/*', multiple: true, id: 'cb-photo-upload', class: 'cb-file' });
    var addBtn = el('button', { type: 'button', class: 'cb-add-photos', onclick: function () { fileIn.click(); } });
    var thumbs = el('div', { class: 'cb-thumbs' });
    var bar = el('div', { class: 'cb-upbar' }, el('div', { class: 'cb-upbar-fill' }));
    var errP = el('p', { class: 'cb-err cb-err-upload' });

    function draw() {
      clear(thumbs);
      thumbs.hidden = photoUrls.length === 0;
      photoUrls.forEach(function (url, i) {
        var img = el('img', { alt: 'Uploaded photo ' + (i + 1), class: 'cb-thumb-img' });
        var src = safeUrl(url); if (src) img.src = src;
        add(thumbs, el('div', { class: 'cb-thumb' }, img,
          el('button', { type: 'button', class: 'cb-thumb-x', 'aria-label': 'Remove photo ' + (i + 1), onclick: function () { photoUrls = photoUrls.filter(function (_, j) { return j !== i; }); draw(); } },
            el('span', { class: 'cb-thumb-x-dot', 'aria-hidden': 'true', text: '×' }))));
      });
      addBtn.disabled = uploading;
      clear(addBtn);
      add(addBtn, [icon('cb-add-icon', ICON_IMAGE), uploading ? 'Uploading…' + (progress != null ? ' ' + progress + '%' : '') : 'Add photos']);
      bar.hidden = !(uploading && progress != null);
      bar.firstChild.style.width = (progress || 0) + '%';
      errP.textContent = uploadError || ''; errP.hidden = !uploadError;
    }

    fileIn.addEventListener('change', function () {
      var files = Array.prototype.slice.call(fileIn.files || []);
      if (files.length === 0) return;
      uploadError = null;
      var leadId = S.partial_lead_id;
      if (!leadId) {
        // Photos attach to the lead made at the contact step; if that save failed, say so
        // (photos are optional, the booking is unaffected).
        uploadError = 'Photos couldn’t be attached — you can continue without them.';
        draw();
        return;
      }
      uploading = true; progress = 0; draw();
      signUploads(leadId, files).then(function (sign) {
        var signData = sign.data;
        if (!sign.ok || !signData.files) {
          uploadError = signData.error || 'Upload failed — you can continue without photos.';
          uploading = false; draw(); fileIn.value = '';
          return null;
        }
        var totalBytes = files.reduce(function (s, f) { return s + f.size; }, 0) || 1;
        var loadedPerFile = files.map(function () { return 0; });
        var newUrls = [], failed = 0;
        var chain = Promise.resolve();
        files.forEach(function (file, i) {
          chain = chain.then(function () {
            var target = signData.files[i];
            if (!target) { failed++; return; }
            return putWithProgress(target.uploadUrl, file, target.mime, function (loaded) {
              loadedPerFile[i] = loaded;
              var sum = loadedPerFile.reduce(function (a, b) { return a + b; }, 0);
              progress = Math.min(99, Math.round((sum / totalBytes) * 100));
              draw();
            }).then(function (ok) {
              if (!ok) { failed++; return; }
              return completeUpload(leadId, target, file).then(function (res) {
                if (!res.ok) { failed++; return; }
                return res.json().then(function (data) { if (data && data.url) newUrls.push(data.url); else failed++; });
              });
            });
          });
        });
        return chain.then(function () {
          progress = 100;
          photoUrls = photoUrls.concat(newUrls);
          if (failed > 0) uploadError = failed + ' photo' + (failed === 1 ? '' : 's') + ' couldn’t be uploaded — you can continue without ' + (failed === 1 ? 'it' : 'them') + '.';
          return true;
        });
      }).catch(function () {
        uploadError = 'Upload failed — please check your connection, or continue without photos.';
        return true;
      }).then(function (finished) {
        if (!finished) return;
        uploading = false; progress = null; draw();
        // So the same file can be chosen again.
        fileIn.value = '';
      });
    });

    draw();
    return el('div', null,
      heading('Want to tell us more?'),
      sub('This step is optional, but it can help our technicians prepare.'),
      el('div', { class: 'cb-field cb-field-notes' }, fieldLabel('cb-optional-note', 'Notes'), note,
        el('p', { class: 'cb-hint', text: 'Examples: the door is stuck open, the opener is making noise...' })),
      el('div', { class: 'cb-field cb-field-lg' },
        el('p', { class: 'cb-label cb-label-p', text: 'Photos (optional)' }),
        thumbs, fileIn, addBtn, bar, errP),
      primaryButton('Continue', function () { next({ optional_note: note.value, uploaded_photo_urls: photoUrls }); }, 'cb-btn-gap'),
      el('button', { type: 'button', class: 'cb-skip', text: 'Skip this step', onclick: function () { next({ optional_note: '', uploaded_photo_urls: [] }); } }));
  }

  // ── Step 9: date and window (StepSchedule.tsx) ─────────────────────────────────────────
  function toYMD(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function buildCandidateDates(horizon, availableDays) {
    var dates = [];
    var today = new Date(); today.setHours(0, 0, 0, 0);
    for (var i = 1; i <= horizon; i++) {
      var d = new Date(today); d.setDate(today.getDate() + i);
      if (availableDays.indexOf(d.getDay()) >= 0) dates.push(d);
    }
    return dates;
  }
  function feeBox(cls) {
    if (!S.service_type) return null;
    var free = FREE_ESTIMATE_TYPES.indexOf(S.service_type) >= 0;
    return el('div', { class: 'cb-fee' + (cls ? ' ' + cls : '') },
      el('p', { class: 'cb-fee-head', text: free ? 'Free Estimate' : '$' + feeFor(S) + ' Service Call Fee' }),
      el('p', { class: 'cb-fee-text', text: free ? 'No service call fee — this visit is a free estimate.' : 'Covers the technician visit, inspection, diagnosis, and simple adjustments. If repairs require parts or additional labor, we\'ll provide upfront pricing before any work begins.' }));
  }
  function stepSchedule() {
    var allWindows = function () { return config.time_windows.map(function (w) { return assign({}, w, { available: true }); }); };
    var selectedDate = S.appointment_date;
    var selectedWindow = null;
    if (S.appointment_window_start) {
      var found = config.time_windows.filter(function (w) { return w.start === S.appointment_window_start && w.end === S.appointment_window_end; })[0];
      selectedWindow = found ? assign({}, found, { available: true }) : null;
    }
    var errors = {};
    // The Genie request page's box (owner, 22 Nov 2026): starts unticked.
    var notifyEarlier = S.notify_earlier === true;
    var availability = {};
    var loading = true;
    var candidateDates = buildCandidateDates(config.scheduling_horizon_days, config.available_days);

    var strip = el('div', { class: 'cb-dates', role: 'group', 'aria-label': 'Available appointment dates' });
    var dateErr = el('p', { class: 'cb-err cb-err-after', role: 'alert' });
    var winGroup = el('div', { class: 'cb-windows', role: 'group', 'aria-label': 'Available time windows' });
    var winErr = el('p', { class: 'cb-err cb-err-after', role: 'alert' });

    function windowsForDate() {
      if (selectedDate) { var a = availability[selectedDate]; return (a && a.windows) || allWindows(); }
      return allWindows();
    }
    // If the chosen window turns out to be taken, it is cleared.
    function dropTakenWindow() {
      if (!selectedWindow || !selectedDate || loading) return;
      var a = availability[selectedDate];
      if (!a || !a.windows) return;
      var match = a.windows.filter(function (w) { return w.start === selectedWindow.start && w.end === selectedWindow.end; })[0];
      if (match && !match.available) selectedWindow = null;
    }
    function draw() {
      dropTakenWindow();
      var keep = strip.scrollLeft;
      var focusKey = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus') : null;
      clear(strip);
      if (loading) {
        candidateDates.slice(0, 7).forEach(function () { add(strip, el('div', { class: 'cb-date-skel', 'aria-hidden': 'true' })); });
      } else {
        var shown = candidateDates.filter(function (d) { var a = availability[toYMD(d)]; return !a || a.available; });
        shown.forEach(function (d) {
          var ymd = toYMD(d), on = selectedDate === ymd;
          add(strip, el('button', { type: 'button', class: 'cb-date' + (on ? ' cb-sel' : ''), 'data-date': ymd, 'data-focus': 'd' + ymd, 'aria-pressed': on ? 'true' : 'false', onclick: function () { pickDate(ymd); } },
            el('span', { class: 'cb-date-wd', text: DAY_ABBR[d.getDay()] }),
            el('span', { class: 'cb-date-n', text: String(d.getDate()) }),
            el('span', { class: 'cb-date-m', text: MONTH_ABBR[d.getMonth()] })));
        });
        if (shown.length === 0) add(strip, el('p', { class: 'cb-none', text: 'No available dates found. Please call us to schedule.' }));
      }
      strip.classList.toggle('cb-dates-err', !!errors.date);
      strip.scrollLeft = keep;
      dateErr.textContent = errors.date || ''; dateErr.hidden = !errors.date;

      clear(winGroup);
      // Too-soon windows are hidden; full ones stay, greyed.
      windowsForDate().filter(function (w) { return w.reason !== 'too_soon'; }).forEach(function (w) {
        var on = !!selectedWindow && selectedWindow.start === w.start && selectedWindow.end === w.end;
        var off = !w.available;
        add(winGroup, el('button', { type: 'button', class: 'cb-window' + (on ? ' cb-sel' : '') + (off ? ' cb-full' : ''), 'aria-pressed': on ? 'true' : 'false', disabled: off, 'data-focus': 'w' + w.start + '-' + w.end, onclick: function () {
          if (off) return;
          selectedWindow = w; errors.window = undefined; draw();
        } }, w.label, off ? el('span', { class: 'cb-full-tag', text: '(Full)' }) : null));
      });
      winGroup.classList.toggle('cb-windows-err', !!errors.window);
      winErr.textContent = errors.window || ''; winErr.hidden = !errors.window;
      if (focusKey) { var f = root.querySelector('[data-focus="' + focusKey + '"]'); if (f && !f.disabled) f.focus({ preventScroll: true }); }
    }
    function centerSelected() {
      if (!selectedDate) return;
      var btn = strip.querySelector('[data-date="' + selectedDate + '"]');
      if (!btn) return;
      // Sideways only: the framed form's scrollIntoView could also move the page.
      var target = btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2;
      try { strip.scrollTo({ left: Math.max(0, target), behavior: 'smooth' }); } catch (e) { strip.scrollLeft = Math.max(0, target); }
    }
    function pickDate(ymd) {
      selectedDate = ymd;
      errors.date = undefined;
      if (selectedWindow) {
        var a = availability[ymd];
        if (a) {
          var match = a.windows.filter(function (w) { return w.start === selectedWindow.start && w.end === selectedWindow.end; })[0];
          if (match && !match.available) selectedWindow = null;
        }
      }
      draw();
      centerSelected();
    }

    if (candidateDates.length === 0) loading = false;
    else {
      fetchAvailability(toYMD(candidateDates[0]), toYMD(candidateDates[candidateDates.length - 1])).then(function (data) {
        availability = data || {};
        loading = false;
        if (strip.isConnected) { draw(); centerSelected(); }
      });
    }

    var notify = el('input', { id: 'cb-notify-earlier', type: 'checkbox', class: 'cb-check' });
    notify.checked = notifyEarlier;
    notify.addEventListener('change', function () { notifyEarlier = notify.checked; });

    function submit() {
      errors = {};
      if (!selectedDate) errors.date = 'Please select a date.';
      if (!selectedWindow) errors.window = 'Please select a time window.';
      if (errors.date || errors.window) { draw(); return; }
      next({ appointment_date: selectedDate, appointment_window_start: selectedWindow.start, appointment_window_end: selectedWindow.end, notify_earlier: notifyEarlier });
    }

    draw();
    return el('div', null,
      heading('Request a Time', 'cb-h2-sched'),
      el('p', { class: 'cb-sub cb-sub-sched' }, 'Pick your ', el('strong', { class: 'cb-preferred', text: 'preferred' }), ' date and time window — we’ll call you to confirm the appointment.'),
      feeBox('cb-fee-sched'),
      el('p', { class: 'cb-label cb-label-p cb-label-sched', text: 'Select a date' }),
      strip, dateErr,
      el('p', { class: 'cb-label cb-label-p cb-label-sched', text: 'Select a time window' }),
      winGroup,
      el('label', { for: 'cb-notify-earlier', class: 'cb-check-row' }, notify, 'Let me know if an earlier time opens up'),
      el('p', { class: 'cb-sooner' }, 'Need service sooner? Give us a call to see if we can accommodate — ', el('a', { href: telHref(config.office_phone), class: 'cb-phone-link', text: config.office_phone })),
      winErr,
      primaryButton('Continue', submit));
  }

  // ── Step 10: address and email (StepPropertyDetails.tsx) ───────────────────────────────
  var mapsLoad = null;
  function loadGoogleMaps(key) {
    if (window.google && window.google.maps && window.google.maps.places) return Promise.resolve();
    if (!mapsLoad) mapsLoad = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.id = 'castle-gmaps';
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&libraries=places';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { mapsLoad = null; reject(new Error('Failed to load Google Maps script')); };
      document.head.appendChild(s);
    });
    return mapsLoad;
  }
  function stepPropertyDetails() {
    var first = input({ id: 'cb-pd-first-name', autocomplete: 'given-name' }); first.value = S.first_name;
    var last = input({ id: 'cb-last-name', autocomplete: 'family-name', placeholder: 'Smith' }); last.value = S.customer_last_name;
    var line1 = input({ id: 'cb-address-line1', autocomplete: 'off', placeholder: '123 Main St' }); line1.value = S.address_line1;
    var city = input({ id: 'cb-city', autocomplete: 'address-level2', placeholder: 'Los Angeles' }); city.value = S.address_city;
    var st = input({ id: 'cb-state-abbr', autocomplete: 'address-level1', maxlength: '2', placeholder: 'CA' }); st.value = S.address_state || 'CA';
    var zip = input({ id: 'cb-zip-code', inputmode: 'numeric', autocomplete: 'postal-code', maxlength: '5', placeholder: '91001' }); zip.value = S.address_zip || S.zip;
    var email = input({ id: 'cb-customer-email', type: 'email', autocomplete: 'email', placeholder: 'you@example.com' }); email.value = S.customer_email;
    var owner = el('input', { type: 'checkbox', class: 'cb-check', id: 'cb-owner' }); owner.checked = S.address_is_owner;
    var notes = el('textarea', { id: 'cb-additional-notes', class: 'cb-input cb-area', rows: '3', placeholder: 'Gate code, parking instructions, etc.' }); notes.value = S.additional_notes;

    var errs = {
      line1: errLine('cb-err-line1'), city: errLine('cb-err-city'), state: errLine('cb-err-state'), zip: errLine('cb-err-zip'), email: errLine('cb-err-email')
    };
    var pairs = [[line1, errs.line1], [city, errs.city], [st, errs.state], [zip, errs.zip], [email, errs.email]];
    line1.addEventListener('input', function () { showErr(errs.line1, '', line1); });
    city.addEventListener('input', function () { showErr(errs.city, '', city); });
    st.addEventListener('input', function () { st.value = st.value.toUpperCase(); showErr(errs.state, '', st); });
    zip.addEventListener('input', function () { zip.value = zip.value.replace(/\D/g, '').slice(0, 5); showErr(errs.zip, '', zip); });
    email.addEventListener('input', function () { showErr(errs.email, '', email); });

    // Google's address suggestions, when the page is given a Maps key that works on this site.
    if (MAPS_KEY) {
      loadGoogleMaps(MAPS_KEY).then(function () {
        if (!line1.isConnected || !(window.google && window.google.maps && window.google.maps.places)) return;
        var ac = new window.google.maps.places.Autocomplete(line1, { types: ['address'], componentRestrictions: { country: 'us' }, fields: ['address_components'] });
        ac.addListener('place_changed', function () {
          var place = ac.getPlace();
          if (!place.address_components) return;
          var num = '', route = '', locality = '', admin = '', postal = '';
          place.address_components.forEach(function (c) {
            if (c.types.indexOf('street_number') >= 0) num = c.long_name;
            if (c.types.indexOf('route') >= 0) route = c.long_name;
            if (c.types.indexOf('locality') >= 0) locality = c.long_name;
            if (c.types.indexOf('administrative_area_level_1') >= 0) admin = c.short_name;
            if (c.types.indexOf('postal_code') >= 0) postal = c.long_name;
          });
          line1.value = [num, route].filter(Boolean).join(' ');
          city.value = locality; st.value = admin; zip.value = postal;
          pairs.forEach(function (p) { showErr(p[1], '', p[0]); });
        });
      }).catch(function () { /* typed by hand, as with no key */ });
    }

    function submit() {
      var e = {};
      if (!line1.value.trim()) e.line1 = 'Street address is required.';
      if (!city.value.trim()) e.city = 'City is required.';
      if (!st.value.trim()) e.state = 'State is required.';
      if (!zip.value.trim()) e.zip = 'ZIP code is required.';
      if (!email.value.trim()) e.email = 'Email is required.';
      else if (!validateEmail(email.value.trim())) e.email = 'Enter a valid email address.';
      showErr(errs.line1, e.line1, line1); showErr(errs.city, e.city, city); showErr(errs.state, e.state, st); showErr(errs.zip, e.zip, zip); showErr(errs.email, e.email, email);
      if (Object.keys(e).length) return;
      next({
        first_name: first.value.trim(), customer_last_name: last.value.trim(),
        address_line1: line1.value.trim(), address_city: city.value.trim(), address_state: st.value.trim(), address_zip: zip.value.trim(),
        address_is_owner: owner.checked, customer_email: email.value.trim(), additional_notes: notes.value.trim()
      });
    }
    return el('div', null,
      heading('Where do you need service?'),
      sub('We’ll use this address for your appointment.'),
      el('div', { class: 'cb-row2' },
        el('div', { class: 'cb-col' }, fieldLabel('cb-pd-first-name', 'First Name'), first),
        el('div', { class: 'cb-col' }, fieldLabel('cb-last-name', 'Last Name ', optional()), last)),
      el('div', { class: 'cb-field' }, fieldLabel('cb-address-line1', 'Street Address ', req()), line1, errs.line1),
      el('div', { class: 'cb-row2' },
        el('div', { class: 'cb-col cb-col-2' }, fieldLabel('cb-city', 'City ', req()), city, errs.city),
        el('div', { class: 'cb-col' }, fieldLabel('cb-state-abbr', 'State ', req()), st, errs.state)),
      el('div', { class: 'cb-field' }, fieldLabel('cb-zip-code', 'ZIP Code ', req()), zip, errs.zip),
      el('div', { class: 'cb-field' }, fieldLabel('cb-customer-email', 'Email ', req()), email, errs.email),
      el('div', { class: 'cb-field' }, el('label', { class: 'cb-check-row cb-check-owner', for: 'cb-owner' }, owner, el('span', { text: 'I am the property owner' }))),
      el('div', { class: 'cb-field cb-field-lg' }, fieldLabel('cb-additional-notes', 'Additional Notes ', optional()), notes),
      primaryButton('Continue', submit));
  }

  // ── Bot check (TurnstileBox.tsx): only when Castle Admin hands over a site key ─────────
  var tsLoad = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    if (!tsLoad) tsLoad = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { tsLoad = null; reject(new Error('turnstile script')); };
      document.head.appendChild(s);
    });
    return tsLoad;
  }
  // A token is good for one submission, so a failed one asks for a fresh check (reset).
  function turnstileBox(onToken) {
    var siteKey = config.turnstile_site_key;
    if (!siteKey) return { node: null, reset: function () {} };
    var box = el('div', { class: 'cb-turnstile' });
    var id = null, gone = false;
    loadTurnstile().then(function () {
      if (gone || !window.turnstile || id) return;
      id = window.turnstile.render(box, {
        sitekey: siteKey, appearance: 'interaction-only',
        callback: function (t) { onToken(t); },
        'expired-callback': function () { onToken(null); },
        'error-callback': function () { onToken(null); }
      });
    }).catch(function () { /* no token is sent; the server's refusal tells them to call */ });
    onCleanup(function () { gone = true; if (id && window.turnstile) window.turnstile.remove(id); id = null; });
    return { node: box, reset: function () { if (id && window.turnstile) { onToken(null); window.turnstile.reset(id); } } };
  }

  // ── Review cards ───────────────────────────────────────────────────────────────────────
  function summaryCard(title, rows) { return el('div', { class: 'cb-sum' }, el('p', { class: 'cb-sum-title', text: title }), rows); }
  function summaryRow(label, value, narrow) {
    if (!value) return null;
    return el('div', { class: 'cb-sum-row' }, el('span', { class: 'cb-sum-label' + (narrow ? ' cb-sum-label-n' : ''), text: label }), el('span', { class: 'cb-sum-value', text: value }));
  }
  function fullAddress() { return [S.address_line1, S.address_city, S.address_state + ' ' + S.address_zip].filter(Boolean).join(', '); }
  function notesCard() {
    if (!(S.optional_note || S.additional_notes)) return null;
    return summaryCard('Notes', [
      S.optional_note ? el('p', { class: 'cb-sum-note', text: S.optional_note }) : null,
      S.additional_notes ? el('p', { class: 'cb-sum-note cb-sum-note-last', text: S.additional_notes }) : null
    ]);
  }
  function errorBox() { var box = el('div', { class: 'cb-alert', role: 'alert' }, el('p', { class: 'cb-alert-text' })); box.hidden = true; return box; }
  function setErrorBox(box, text) { box.firstChild.textContent = text || ''; box.hidden = !text; }
  function answersOf(s) {
    return {
      can_open_close: s.can_open_close != null ? s.can_open_close : undefined,
      estimated_age: s.estimated_age != null ? s.estimated_age : undefined,
      replacement_type: s.replacement_type != null ? s.replacement_type : undefined,
      multiple_doors: s.multiple_doors != null ? s.multiple_doors : undefined,
      opener_need: s.opener_need != null ? s.opener_need : undefined,
      gate_type: s.gate_type != null ? s.gate_type : undefined
    };
  }

  // ── Step 11: review and request (StepReview.tsx) ───────────────────────────────────────
  var TRUST_ELEMENTS = ['Family-owned local company', 'Licensed & insured', 'CSLB #1154002', 'Warranty-backed service'];
  function stepReview() {
    var loading = false, token = null;
    var err = errorBox();
    var ts = turnstileBox(function (t) { token = t; });
    var btn = el('button', { type: 'submit', class: 'cb-btn cb-btn-icon', text: 'Request Appointment' });
    btn.addEventListener('click', submit);
    function busy(on) {
      loading = on; btn.disabled = on; btn.classList.toggle('cb-busy', on);
      clear(btn);
      if (on) add(btn, [icon('cb-spin', ICON_SPIN), 'Requesting…']); else add(btn, 'Request Appointment');
    }
    function submit() {
      if (loading) return;
      var s = S;
      if (!s.primary_category || !s.service_type || !s.appointment_date || !s.appointment_window_start || !s.appointment_window_end) {
        setErrorBox(err, 'Something is missing. Please go back and complete all steps.');
        return;
      }
      var payload = {
        partial_lead_id: s.partial_lead_id != null ? s.partial_lead_id : undefined,
        session_id: sessionId,
        first_name: s.first_name,
        last_name: s.customer_last_name || undefined,
        mobile_phone: s.mobile_phone,
        sms_consent: s.sms_consent,
        notify_earlier: s.notify_earlier === true,
        primary_category: s.primary_category,
        service_type: s.service_type,
        answers: answersOf(s),
        optional_note: s.optional_note || undefined,
        uploaded_photo_urls: s.uploaded_photo_urls.length > 0 ? s.uploaded_photo_urls : undefined,
        appointment_date: s.appointment_date,
        appointment_window_start: s.appointment_window_start,
        appointment_window_end: s.appointment_window_end,
        // The ZIP code those times were shown for: they are checked for it once more as the visit is booked.
        times_zip: s.zip || undefined,
        address_line1: s.address_line1,
        address_city: s.address_city,
        address_state: s.address_state,
        address_zip: s.address_zip,
        address_is_owner: s.address_is_owner,
        customer_email: s.customer_email.trim(),
        additional_notes: s.additional_notes || undefined,
        widget_key: WIDGET_KEY,
        turnstile_token: token != null ? token : undefined
      };
      busy(true); setErrorBox(err, '');
      postWithKey('/api/scheduler/bookings', payload).then(function (result) {
        busy(false);
        if (result.ok) {
          var d = result.data;
          clearFlowState();
          showConfirmation({
            id: d.id, date: d.appointment_date || s.appointment_date,
            ws: d.appointment_window_start || s.appointment_window_start, we: d.appointment_window_end || s.appointment_window_end,
            name: s.first_name, estimate: false, email: ''
          });
        } else if (result.status === 429) {
          // The same phone within the hour, or too many bookings from one connection.
          setErrorBox(err, result.error || 'A booking was already submitted recently with this contact info.');
          ts.reset();
        } else {
          ts.reset();
          setErrorBox(err, result.error ? 'Error: ' + result.error : 'Something went wrong. Please try again or call us at ' + config.office_phone + '.');
        }
      });
    }

    var s = S;
    var opener = s.opener_need === 'repair_existing' ? 'Repair existing opener' : s.opener_need === 'replace' ? 'Replace opener' : s.opener_need === 'add_opener' ? 'Add opener to existing door/gate' : 'Not sure';
    var gate = s.gate_type === 'swing' ? 'Swing gate' : s.gate_type === 'sliding' ? 'Sliding gate' : s.gate_type === 'pedestrian' ? 'Pedestrian gate' : 'Not sure';
    var age = s.estimated_age === 'less_than_8_years' ? 'Less than 8 years' : s.estimated_age === '8_years_or_older' ? '8 years or older' : 'Not sure';
    return el('div', null,
      heading('Review your request', 'cb-h2-review'),
      sub('Please confirm everything looks correct. We’ll call you to confirm the appointment.'),
      summaryCard('Service', [
        summaryRow('Service', formatServiceType(s.primary_category, s.service_type)),
        s.can_open_close ? summaryRow('Can open/close', s.can_open_close === 'yes' ? 'Yes' : 'No') : null,
        s.estimated_age ? summaryRow('Door age', age) : null,
        s.replacement_type ? summaryRow('Looking for', lookingForWords(s.replacement_type)) : null,
        s.multiple_doors ? summaryRow('Multiple doors', s.multiple_doors === 'yes' ? 'Yes' : 'No') : null,
        s.opener_need ? summaryRow('Opener need', opener) : null,
        s.gate_type ? summaryRow('Gate type', gate) : null
      ]),
      summaryCard('Contact', [
        summaryRow('Name', [s.first_name, s.customer_last_name].filter(Boolean).join(' ')),
        summaryRow('Phone', formatPhoneDisplay(s.mobile_phone)),
        s.customer_email ? summaryRow('Email', s.customer_email) : null
      ]),
      summaryCard('Address', [summaryRow('Address', fullAddress()), summaryRow('Property owner', s.address_is_owner ? 'Yes' : 'No')]),
      summaryCard('Requested Time', [
        s.appointment_date ? summaryRow('Date', formatDate(s.appointment_date)) : null,
        s.appointment_window_start && s.appointment_window_end ? summaryRow('Time window', formatWindow(s.appointment_window_start, s.appointment_window_end)) : null,
        summaryRow('Confirmation', 'We\'ll call you to confirm')
      ]),
      feeBox('cb-fee-review'),
      notesCard(),
      el('div', { class: 'cb-trust' }, TRUST_ELEMENTS.map(function (t) { return el('div', { class: 'cb-trust-row' }, icon('cb-trust-icon', ICON_TICK), el('span', { text: t })); })),
      err,
      ts.node,
      btn);
  }

  // ── Step 20: online or in person (StepEstimateChoice.tsx) ──────────────────────────────
  function stepEstimateChoice() {
    var options = [
      { value: 'online', emoji: '📷', label: 'Free Online Estimate', description: 'Send a few photos (and an optional short video) and we\'ll email your price — usually within 1–2 business days. No appointment needed.' },
      { value: 'in_person', emoji: '📅', label: 'Free In-Person Estimate', description: 'Pick a time and we\'ll come measure and give you an exact quote on-site.' }
    ];
    return el('div', null,
      heading('Good news — this qualifies for a free estimate. How would you like to get it?'),
      sub('Choose whichever is easier for you — both are free.'),
      el('div', { class: 'cb-list' }, options.map(function (o) {
        var on = S.estimate_channel === o.value;
        return el('button', { type: 'button', class: 'cb-choice cb-fork' + (on ? ' cb-sel' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: function () { next({ estimate_channel: o.value }); } },
          el('span', { class: 'cb-emoji', 'aria-hidden': 'true', text: o.emoji }),
          el('span', { class: 'cb-fork-text' }, el('span', { class: 'cb-svc-label', text: o.label }), el('span', { class: 'cb-desc', text: o.description })));
      })));
  }

  // ── Step 21: guided photos (StepGuidedCapture.tsx) ─────────────────────────────────────
  function stepGuidedCapture() {
    var shots = getGuidedShots(S);
    var media = S.estimate_media.slice();
    var busySlot = null, progress = 0, error = null;
    var list = el('div', { class: 'cb-list cb-shots' });
    var meterFill = el('div', { class: 'cb-meter-fill' });
    var meterText = el('p', { class: 'cb-meter-text' });
    var errP = el('p', { class: 'cb-err cb-err-shots' });
    var cont = primaryButton('Continue', function () { next({ estimate_media: media }); });
    var inputs = {};

    function mediaFor(slot) { return media.filter(function (m) { return m.slot === slot; })[0] || null; }
    function draw() {
      var filled = shots.filter(function (s) { return mediaFor(s.slot); }).length;
      meterFill.style.width = Math.round((filled / shots.length) * 100) + '%';
      meterText.textContent = filled === 0
        ? 'Add at least one photo for a rough quote — the more you show us, the more exact your estimate.'
        : filled < shots.length
          ? filled + ' of ' + shots.length + ' — enough for a ballpark; add the rest for an exact quote.'
          : 'All ' + shots.length + ' added — this gives us the most accurate quote. Thank you!';
      clear(list);
      shots.forEach(function (shot) {
        var m = mediaFor(shot.slot), isBusy = busySlot === shot.slot;
        var thumb = el('div', { class: 'cb-shot-thumb' });
        if (m && shot.kind === 'photo' && safeUrl(m.url)) { var img = el('img', { alt: shot.label, class: 'cb-thumb-img' }); img.src = safeUrl(m.url); add(thumb, img); }
        else add(thumb, el('span', { class: 'cb-shot-emoji', 'aria-hidden': 'true', text: m && shot.kind === 'video' ? '🎬' : (shot.kind === 'video' ? '📹' : '📷') }));
        var fileIn = inputs[shot.slot];
        if (!fileIn) {
          fileIn = el('input', { type: 'file', accept: shot.kind === 'video' ? 'video/*' : 'image/*', capture: 'environment', class: 'cb-file' });
          fileIn.addEventListener('change', function () { var f = fileIn.files && fileIn.files[0]; if (f) upload(shot.slot, shot.kind, f); });
          inputs[shot.slot] = fileIn;
        }
        var action = m
          ? el('button', { type: 'button', class: 'cb-shot-retake', disabled: isBusy, text: 'Retake', 'data-focus': 'r' + shot.slot, onclick: function () { media = media.filter(function (x) { return x.slot !== shot.slot; }); draw(); } })
          : el('button', { type: 'button', class: 'cb-shot-add', disabled: isBusy, text: isBusy ? '…' : shot.kind === 'video' ? 'Record' : 'Add', 'data-focus': 'a' + shot.slot, onclick: function () { fileIn.click(); } });
        add(list, el('div', { class: 'cb-shot' + (m ? ' cb-shot-done' : '') }, thumb,
          el('div', { class: 'cb-shot-body' },
            el('p', { class: 'cb-shot-label', text: shot.label }),
            el('p', { class: 'cb-shot-hint', text: shot.hint }),
            isBusy ? (function () { var b = el('div', { class: 'cb-upbar cb-upbar-sm' }, el('div', { class: 'cb-upbar-fill' })); b.firstChild.style.width = progress + '%'; return b; })() : null),
          fileIn, action));
      });
      errP.textContent = error || ''; errP.hidden = !error;
      cont.disabled = busySlot !== null;
      cont.classList.toggle('cb-wait', busySlot !== null);
    }

    function upload(slot, kind, file) {
      error = null;
      var leadId = S.partial_lead_id;
      if (!leadId) { error = 'We couldn’t attach your files — please go back a step and try again.'; draw(); return; }
      busySlot = slot; progress = 0; draw();
      function done() { busySlot = null; progress = 0; if (inputs[slot]) inputs[slot].value = ''; draw(); }
      signUploads(leadId, [file]).then(function (sign) {
        var target = sign.data.files && sign.data.files[0];
        if (!sign.ok || !target) { error = sign.data.error || 'Upload failed — please try again.'; return; }
        return putWithProgress(target.uploadUrl, file, target.mime, function (loaded, total, finished) {
          if (finished) return;
          progress = Math.round((loaded / total) * 100); draw();
        }).then(function (ok) {
          if (!ok) { error = 'Upload failed — please check your connection and try again.'; return; }
          return completeUpload(leadId, target, file).then(function (res) {
            if (!res.ok) { error = 'That file couldn’t be saved — please try again.'; return; }
            return res.json().then(function (data) {
              var entry = { slot: slot, kind: kind, path: target.path, url: (data && data.url) || '', filename: file.name };
              // One file a slot: a new one replaces the old.
              media = media.filter(function (x) { return x.slot !== slot; }).concat([entry]);
            });
          });
        });
      }).catch(function () {
        error = 'Upload failed — please check your connection and try again.';
      }).then(done, done);
    }

    draw();
    return el('div', null,
      heading('Show us your garage'),
      sub('Snap these with your phone — tap a card to open your camera. Every photo is optional, but more detail means a more accurate estimate.', 'cb-sub-tight'),
      el('div', { class: 'cb-meter-wrap' }, el('div', { class: 'cb-meter' }, meterFill), meterText),
      list, errP,
      el('p', { class: 'cb-disclaimer', text: ONLINE_ESTIMATE_DISCLAIMER }),
      cont);
  }

  // ── Step 22: online estimate review and send (StepOnlineEstimateReview.tsx) ────────────
  function stepOnlineEstimateReview() {
    var s = S;
    var loading = false, token = null;
    var err = errorBox();
    var ts = turnstileBox(function (t) { token = t; });
    var btn = primaryButton('Submit for Online Estimate', submit);
    var photoCount = s.estimate_media.filter(function (m) { return m.kind === 'photo'; }).length;
    var videoCount = s.estimate_media.filter(function (m) { return m.kind === 'video'; }).length;
    var serviceLabel = s.service_type === 'door_panel_replacement' ? 'Garage Door — New Door / Panel'
      : s.service_type === 'opener_service' ? 'Garage Door Opener — ' + (s.opener_need === 'add_opener' ? 'Add Opener' : 'Replace Opener')
      : 'Garage Door';
    var mediaSummary = [photoCount > 0 ? photoCount + ' photo' + (photoCount === 1 ? '' : 's') : null, videoCount > 0 ? videoCount + ' video' : null].filter(Boolean).join(' + ') || 'None added';

    function submit() {
      if (loading) return;
      if (!s.primary_category || !s.service_type || !s.customer_email) { setErrorBox(err, 'Something is missing. Please go back and complete all steps.'); return; }
      var payload = {
        partial_lead_id: s.partial_lead_id != null ? s.partial_lead_id : undefined,
        session_id: sessionId,
        first_name: s.first_name,
        last_name: s.customer_last_name || undefined,
        mobile_phone: s.mobile_phone,
        sms_consent: s.sms_consent,
        primary_category: s.primary_category,
        service_type: s.service_type,
        answers: answersOf(s),
        optional_note: s.optional_note || undefined,
        address_line1: s.address_line1,
        address_city: s.address_city,
        address_state: s.address_state,
        address_zip: s.address_zip,
        address_is_owner: s.address_is_owner,
        customer_email: s.customer_email.trim(),
        additional_notes: s.additional_notes || undefined,
        widget_key: WIDGET_KEY,
        turnstile_token: token != null ? token : undefined
      };
      loading = true; setBusy(btn, true, 'Submitting…'); setErrorBox(err, '');
      postWithKey('/api/scheduler/online-estimate', payload).then(function (result) {
        loading = false; setBusy(btn, false, 'Submit for Online Estimate');
        if (result.ok) {
          clearFlowState();
          showConfirmation({ id: result.data.id, date: null, ws: null, we: null, name: s.first_name, email: s.customer_email.trim(), estimate: true });
        } else {
          ts.reset();
          setErrorBox(err, result.error ? 'Error: ' + result.error : 'Something went wrong. Please try again or call us at ' + config.office_phone + '.');
        }
      });
    }
    return el('div', null,
      heading('Review your online estimate request', 'cb-h2-review'),
      sub('We’ll review your photos and email your estimate ' + ONLINE_ESTIMATE_TURNAROUND + '.'),
      summaryCard('Service', [
        summaryRow('Service', serviceLabel, true),
        s.replacement_type ? summaryRow('Looking for', lookingForWords(s.replacement_type), true) : null,
        s.multiple_doors ? summaryRow('Multiple doors', s.multiple_doors === 'yes' ? 'Yes' : 'No', true) : null
      ]),
      summaryCard('Contact', [
        summaryRow('Name', [s.first_name, s.customer_last_name].filter(Boolean).join(' '), true),
        summaryRow('Phone', formatPhoneDisplay(s.mobile_phone), true),
        summaryRow('Email', s.customer_email, true)
      ]),
      summaryCard('Address', [summaryRow('Address', fullAddress(), true), summaryRow('Property owner', s.address_is_owner ? 'Yes' : 'No', true)]),
      summaryCard('Photos & Video', [summaryRow('Attached', mediaSummary, true)]),
      notesCard(),
      el('p', { class: 'cb-disclaimer', text: ONLINE_ESTIMATE_DISCLAIMER }),
      err,
      ts.node,
      btn);
  }

  // ── The confirmation (confirmation/page.tsx), now in the page ──────────────────────────
  // The office number here was fixed in the framed form's confirmation page, not from settings.
  var OFFICE_PHONE = '(800) 576-1397';
  var OFFICE_PHONE_DIGITS = '8005761397';
  function formatAppointmentDate(ymd) {
    var p = String(ymd).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  function showConfirmation(data) {
    view = 'confirm';
    confirmData = data;
    render();
    clearFlowState();
    trackBookingConfirmed({ booking_id: data.id != null ? String(data.id) : null, date: data.date || null });
    bringIntoView();
    focusHeading();
  }
  function confirmationView(d) {
    var name = d.name || '';
    var lead = d.estimate
      ? el('p', { class: 'cb-done-sub' }, 'We’ve got your photos. Our team will review them and email your estimate', d.email ? [' to ', el('strong', { text: d.email })] : null, ' within 1–2 business days.')
      : el('p', { class: 'cb-done-sub', text: 'Your appointment is confirmed. We’ll see you soon.' });
    function box(title, body, extra) { return el('div', { class: 'cb-done-box' + (extra ? ' ' + extra : '') }, el('p', { class: 'cb-sum-title cb-done-title', text: title }), body); }
    var again = el('button', { type: 'button', class: 'cb-btn cb-btn-inline', text: 'Book another appointment', onclick: function () {
      view = 'flow'; confirmData = null;
      S = loadFlowState();
      tracked = null;
      commit(true);
    } });
    return el('div', { class: 'cb-card cb-center cb-roomy cb-done' },
      icon('cb-done-icon', ICON_TICK_BIG),
      el('h2', { class: 'cb-h2 cb-done-h', tabindex: '-1', text: name ? 'Thank you, ' + name + '!' : 'Thank you!' }),
      lead,
      d.id ? box(d.estimate ? 'Request ID' : 'Booking ID', el('p', { class: 'cb-done-id', text: String(d.id) })) : null,
      d.date ? box('Appointment Date', [el('p', { class: 'cb-done-date', text: formatAppointmentDate(d.date) }), d.ws && d.we ? el('p', { class: 'cb-done-win', text: formatWindow(d.ws, d.we) }) : null]) : null,
      box('Questions? Call Us', el('a', { class: 'cb-done-phone', href: 'tel:' + OFFICE_PHONE_DIGITS, text: OFFICE_PHONE }), 'cb-done-box-last'),
      d.estimate ? el('p', { class: 'cb-disclaimer cb-done-disclaimer', text: 'This is a preliminary estimate, subject to onsite verification — especially where measurements, hidden damage, structural conditions, or additional required parts can’t be confirmed from photos.' }) : null,
      again);
  }

  // ── Start ──────────────────────────────────────────────────────────────────────────────
  function invalidLink() {
    clear(root);
    root.removeAttribute('aria-busy');
    add(root, el('div', { class: 'cb-invalid', text: 'Invalid booking link.' }));
  }
  function cannotLoad() {
    clear(root);
    root.removeAttribute('aria-busy');
    var retry = el('button', { type: 'button', class: 'cb-btn cb-btn-inline', text: 'Try again', onclick: start });
    add(root, el('div', { class: 'cb-card cb-center cb-roomy' },
      heading('We couldn’t load the booking form', 'cb-h2-gap'),
      el('p', { class: 'cb-sub cb-sub-gap' }, 'Please check your connection and try again, or call us at ', el('a', { href: telHref(DEFAULT_CONFIG.office_phone), class: 'cb-phone-link', text: DEFAULT_CONFIG.office_phone }), '.'),
      retry));
  }
  function begin(raw) {
    config = buildConfig(raw);
    S = loadFlowState();
    sessionId = getOrCreateSessionId();
    view = 'flow';
    tracked = null;
    commit(false);
  }
  function start() {
    // A ZIP typed into the page's own first screen before the script took over is kept.
    var staticZip = root.querySelector('input');
    if (staticZip && staticZip.value) carriedZip = extractDigits(staticZip.value).slice(0, 5);
    if (!WIDGET_KEY) { invalidLink(); return; }
    root.setAttribute('aria-busy', 'true');
    fetch(API + '/api/scheduler/config', { headers: { 'X-Castle-Widget-Key': WIDGET_KEY } })
      .then(function (res) {
        if (res.status === 401) { invalidLink(); return; }
        // page.tsx: settings it could not read fell back to the defaults.
        if (!res.ok) { begin({}); return; }
        return res.json().then(function (data) { begin((data && data.config) || {}); }, function () { begin({}); });
      })
      .catch(cannotLoad);
  }
  start();
})();
