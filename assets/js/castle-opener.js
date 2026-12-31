/* The Home Depot opener install REQUEST, drawn by the website itself (Castle Admin plan "Website
 * booking and status, built into castlegarage.com", step 4, 18 Dec 2026). It used to be a box framed
 * from hq.castlegarage.com/embed/genie-scheduler, which AI tools and search engines skip; now the
 * screens are this page's own, and only the data comes from Castle Admin.
 *
 * This is a line-by-line port of the framed request (castleadmin app/embed/genie-scheduler:
 * GenieScheduler.tsx, page.tsx, lib/api.ts, lib/track.ts, confirmation/page.tsx): the same screens in
 * the same order, the same words, checks and defaults. It is a REQUEST for a 1st, 2nd and 3rd choice
 * of day that the office confirms, never called a booking. Castle Admin keeps every rule that matters
 * (the widget key, the lookup cap, the ticket, the lead days, holidays, the three-days check). Calls,
 * all to data-api with X-Castle-Widget-Key = data-key-opener:
 *   GET  /api/scheduler/config                     settings, once on load
 *   POST /api/genie-scheduler/lookup               { phone } | { email } | { last_name, postal_code }
 *   GET  /api/scheduler/availability?from=&to=&zip=&category=&service_type=&at_least=
 *                                                  the dates step, each time it is reached: only days a
 *                                                  technician has room for an opener at that ZIP code
 *   POST /api/genie-scheduler/photos               { action:'sign', order_id, ticket, slot, name, type, size }
 *   PUT  <signed storage URL>                      the file itself
 *   POST /api/genie-scheduler/photos               { action:'done', order_id, ticket, slot, path, name, type, size }
 *   POST /api/genie-scheduler/book                 { order_id, ticket, requested_dates, garage_ready, notify_earlier, answers }
 *   POST /api/genie-scheduler/track                { session_id, step, detail, order_number }  (every funnel step;
 *                                                   the unfinished-booking text is timed from these)
 *
 * Mount: the booking page's <div id="castle-book-app" data-key-opener="<Genie key>" ...>, reached as
 * /book?for=opener. castle-book.js stands aside for that address; castle-booklink.js for ?b=.
 *
 * The framed request sent no Google Analytics events of its own, so this sends none either.
 * Every value from the server or the customer is set as text, never as markup. The only innerHTML
 * below is this file's own fixed icon. */
(function () {
  'use strict';
  var root = document.getElementById('castle-book-app');
  if (!root) return;
  var query;
  try { query = new URLSearchParams(location.search); } catch (e) { return; }
  // ?b= (a customer's own booking link) wins over everything; castle-booklink.js has it.
  if (query.has('b') || query.get('for') !== 'opener') return;

  var API = (root.getAttribute('data-api') || 'https://hq.castlegarage.com').replace(/\/+$/, '');
  var WIDGET_KEY = root.getAttribute('data-key-opener') || '';

  // ── Settings (page.tsx DEFAULTS: the opener request's own, not the booking form's) ─────
  var DEFAULTS = {
    office_phone: '(800) 576-1397',
    time_windows: [
      { start: '08:00', end: '12:00', label: '8 AM – 12 PM' },
      { start: '12:00', end: '16:00', label: '12 PM – 4 PM' }
    ],
    available_days: [1, 2, 3, 4, 5, 6],
    scheduling_horizon_days: 14,
    scheduling_enabled: true,
    scheduling_disabled_message: 'Online scheduling is temporarily unavailable. Please call us to book.',
    min_lead_days: 7,
    slot_mode: 'windows'
  };
  // page.tsx: each setting `?? DEFAULTS.x` (only a missing or null value falls back). slot_mode is
  // kept as page.tsx keeps it, though the request screens never read it: a request is for whole
  // days in either mode, and the book route ignores windows for a request.
  function buildConfig(raw) {
    raw = raw || {};
    function or(v, d) { return v != null ? v : d; }
    return {
      office_phone: or(raw.office_phone, DEFAULTS.office_phone),
      time_windows: or(raw.time_windows, DEFAULTS.time_windows),
      available_days: or(raw.available_days, DEFAULTS.available_days),
      scheduling_horizon_days: or(raw.scheduling_horizon_days, DEFAULTS.scheduling_horizon_days),
      scheduling_enabled: or(raw.scheduling_enabled, DEFAULTS.scheduling_enabled),
      scheduling_disabled_message: or(raw.scheduling_disabled_message, DEFAULTS.scheduling_disabled_message),
      min_lead_days: or(raw.genie_min_lead_days, DEFAULTS.min_lead_days),
      slot_mode: raw.genie_slot_mode === 'day' ? 'day' : 'windows'
    };
  }

  // ── Fixed words (lib/vendor-orders/genie-request.ts) ───────────────────────────────────
  var GARAGE_CLEARANCE_IMAGE = API + '/genie/garage-clearance.jpg';
  var GARAGE_INSTRUCTIONS = 'Please clear your garage back at least 10 feet from the garage door, like the picture above.';
  var GARAGE_CHECKBOX = 'My garage will be cleared back at least 10 feet, like this, on install day.';
  var GARAGE_FEE = 'If our technician arrives and the garage isn’t cleared like this, we won’t be able to perform the work and a service fee may apply. For liability reasons, our technicians are not authorized to help clear a garage.';
  var NOTIFY_EARLIER = 'Notify me if any earlier dates become available';
  var OFFICE_CONFIRMS = 'Our office will call or email you to confirm your installation date.';
  var GENIE_PHOTO_SHOTS = [
    { slot: 'outside_door', label: 'Outside — door closed', hint: 'Stand back far enough to get the whole door.', kind: 'photo' },
    { slot: 'inside_door', label: 'Inside — whole door, closed', hint: 'From inside the garage with the door down.', kind: 'photo' },
    { slot: 'mount_area', label: 'Ceiling or wall the opener will mount on', hint: 'Where the new opener will go, above or beside the door.', kind: 'photo' },
    { slot: 'outlet', label: 'Nearest outlet', hint: 'The closest electrical outlet to where the opener will go.', kind: 'photo' },
    { slot: 'opener_box', label: 'Your new opener’s box', hint: 'The box with its label showing. Please keep the box sealed — don’t open it.', kind: 'photo' },
    { slot: 'cleared_garage', label: 'Garage open, showing the cleared space', hint: 'With the door open, the 10 feet in front of it.', kind: 'photo' },
    { slot: 'video', label: 'Short video (optional)', hint: 'A quick walk-around of the door and ceiling.', kind: 'video' }
  ];
  var ORDINALS = ['1st', '2nd', '3rd'];
  var NOTICE_7FT = 'Doors over 7 ft require an extension rail, which may involve an additional charge. If the required extension rail is not available at the installation site, it will need to be obtained from Home Depot and the associated cost will apply.';
  var NOTICE_ADULT = 'Someone 18 years of age or older must be present at the property during the installation.';
  var NOTICE_OUTLET = 'Please ensure there is a working electrical outlet within 3 feet of where the garage door opener will be installed. Our technicians are not electricians and cannot install outlets. It is the homeowner’s responsibility to hire an electrician before the motor is installed in order to have a working outlet for the garage door opener.';

  var SECTION_OF = { identify: 1, notfound: 1, confirm: 1, qualify: 2, garage: 2, schedule: 3, photos: 4, review: 5 };
  var LABELS = ['Your order', 'Details', 'Dates', 'Photos', 'Submit'];

  // ── Checks (app/embed/scheduler/lib/validation.ts) ──────────────────────────────────────
  function validatePhone(p) { return /^\d{10}$/.test(p); }
  function validateEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
  function extractDigits(v) { return String(v || '').replace(/\D/g, ''); }
  function formatPhoneDisplay(digits) {
    var d = extractDigits(digits).slice(0, 10);
    if (d.length <= 3) return d;
    if (d.length <= 6) return '(' + d.slice(0, 3) + ') ' + d.slice(3);
    return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
  }
  function telHref(phone) { return 'tel:' + String(phone || '').replace(/\D/g, ''); }

  // ── Dates, in America/Los_Angeles (GenieScheduler.tsx) ─────────────────────────────────
  function laToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function addDays(dateStr, n) {
    var d = new Date(dateStr + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dow(dateStr) { return new Date(dateStr + 'T12:00:00Z').getUTCDay(); }
  function prettyDate(dateStr) {
    return new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  // confirmation/page.tsx's own, longer form.
  function longDate(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
    return new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  }

  // ── Calls to Castle Admin (lib/api.ts, lib/track.ts) ───────────────────────────────────
  function newSessionId() {
    try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (e) { /* fall through */ }
    return Date.now() + '-' + Math.random().toString(36).slice(2);
  }
  function postJson(path, body) {
    return fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Castle-Widget-Key': WIDGET_KEY },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data || {} }; });
    });
  }
  // Fire and forget. keepalive so the 'booked' event survives the customer closing the tab.
  function track(step, detail, orderNumber) {
    try {
      fetch(API + '/api/genie-scheduler/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Castle-Widget-Key': WIDGET_KEY },
        body: JSON.stringify({ session_id: sessionId, step: step, detail: detail || {}, order_number: orderNumber != null ? orderNumber : null }),
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* best-effort */ }
  }
  function lookupOrder(input) {
    return postJson('/api/genie-scheduler/lookup', input).then(function (r) {
      if (!r.ok) return { ok: false, matches: [], error: r.data.error != null ? r.data.error : 'Lookup failed.' };
      return { ok: true, matches: r.data.matches || [] };
    }).catch(function () { return { ok: false, matches: [], error: 'Network error — please try again.' }; });
  }
  function submitRequest(input) {
    return postJson('/api/genie-scheduler/book', input).then(function (r) {
      if (!r.ok) return { ok: false, error: r.data.error != null ? r.data.error : 'Could not send your request.' };
      return r.data;
    }).catch(function () { return { ok: false, error: 'Network error — please try again.' }; });
  }
  // at_least: the request asks for three days, so with fewer than three left all of them are shown.
  function fetchAvailability(from, to) {
    var about = '&zip=' + encodeURIComponent(String((order && order.postal_code) || '').slice(0, 5)) + '&category=garage_door&service_type=opener_service&at_least=3';
    return fetch(API + '/api/scheduler/availability?from=' + from + '&to=' + to + about, { headers: { 'X-Castle-Widget-Key': WIDGET_KEY } })
      .then(function (res) {
        if (!res.ok) return {};
        return res.json().then(function (data) { return (data && data.dates) || {}; });
      })
      .catch(function () { return {}; });
  }
  // One photo or video onto the order: a signed URL from Castle Admin, the file straight to storage
  // (XHR, for progress), then Castle Admin records it. Phone photos are too big to pass through.
  function uploadPhoto(orderId, ticket, slot, file, onProgress) {
    function call(body) { return postJson('/api/genie-scheduler/photos', body); }
    return call({ action: 'sign', order_id: orderId, ticket: ticket, slot: slot, name: file.name, type: file.type, size: file.size }).then(function (signed) {
      if (!signed.ok || !signed.data.uploadUrl || !signed.data.path) return { ok: false, error: signed.data.error };
      return new Promise(function (resolve) {
        var xhr = new XMLHttpRequest();
        xhr.open('PUT', signed.data.uploadUrl);
        xhr.setRequestHeader('Content-Type', signed.data.mime || file.type);
        xhr.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
        xhr.onload = function () { resolve(xhr.status >= 200 && xhr.status < 300); };
        xhr.onerror = function () { resolve(false); };
        xhr.send(file);
      }).then(function (put) {
        if (!put) return { ok: false, error: 'That upload did not go through. Please try again.' };
        return call({ action: 'done', order_id: orderId, ticket: ticket, slot: slot, path: signed.data.path, name: file.name, type: signed.data.mime || file.type, size: file.size })
          .then(function (done) { return done.ok ? { ok: true } : { ok: false, error: done.data.error }; });
      });
    }).catch(function () { return { ok: false, error: 'Network error — please try again.' }; });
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
  var ICON_BACK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 12L6 8l4-4"/></svg>';
  function backButton() {
    var b = el('button', { type: 'button', class: 'cb-back', 'aria-label': 'Go back', onclick: back });
    var i = el('span', { class: 'cb-back-icon', 'aria-hidden': 'true' }); i.innerHTML = ICON_BACK;
    add(b, [i, 'Back']);
    return b;
  }
  function h2(text) { return el('h2', { class: 'cb-h2 cg-h2', tabindex: '-1', text: text }); }
  function sub(text, cls) { return el('p', { class: 'cg-sub' + (cls ? ' ' + cls : ''), text: text }); }
  function card() { var c = el('div', { class: 'cg-card' }); for (var i = 0; i < arguments.length; i++) add(c, arguments[i]); return c; }
  function primary(text, onClick, disabled, focusKey) {
    return el('button', { type: 'button', class: 'cg-primary', disabled: !!disabled, text: text, onclick: onClick, 'data-focus': focusKey || null });
  }
  function option(text, selected, onClick, focusKey, extra) {
    return el('button', { type: 'button', class: 'cg-opt' + (selected ? ' cg-sel' : '') + (extra ? ' ' + extra : ''), 'aria-pressed': selected ? 'true' : 'false', onclick: onClick, 'data-focus': focusKey || null }, text);
  }
  function errLine(text) { return text ? el('p', { class: 'cg-err', role: 'alert', text: text }) : null; }
  function notice(text) { return el('p', { class: 'cg-sub cg-notice', text: text }); }
  function reviewRow(label, value) {
    return el('div', { class: 'cg-row' }, el('span', { class: 'cg-row-label', text: label }), el('span', { class: 'cg-row-value', text: value || '—' }));
  }
  function progressBar(current) {
    var total = LABELS.length;
    var bar = el('div', { class: 'cb-progress', role: 'progressbar', 'aria-valuenow': String(current), 'aria-valuemin': '1', 'aria-valuemax': String(total), 'aria-label': 'Section ' + current + ' of ' + total + ': ' + (LABELS[current - 1] || '') });
    for (var i = 0; i < total; i++) {
      var n = i + 1, done = n < current, now = n === current, last = n === total;
      add(bar, el('div', { class: 'cb-sec' + (last ? ' cb-sec-last' : '') },
        el('div', { class: 'cb-sec-track' },
          el('div', { class: 'cb-dot' + (done || now ? ' cb-on' : '') }),
          last ? null : el('div', { class: 'cb-line' + (done ? ' cb-on' : '') })),
        el('span', { class: 'cb-sec-label' + (now ? ' cb-now' : '') + (done || now ? ' cb-reached' : ''), text: LABELS[i] })));
    }
    return bar;
  }

  // ── State (GenieScheduler.tsx's useState, one for one) ─────────────────────────────────
  var config = null;
  var sessionId = newSessionId();
  var step = 'identify';
  var history = [];
  var done = null;           // the confirmation, once the request is in (confirmation/page.tsx)
  var method = 'phone', phone = '', email = '', lastName = '', zip = '';
  var looking = false, error = '';
  var matches = [], order = null;
  var answers = {};
  var garageReady = false, choices = [], notifyEarlier = false;
  var photos = {};           // slot → { preview, name }
  var submitting = false;
  // The dates step's own (Schedule): read again each time the step is reached.
  var sched = { avail: {}, loading: true, run: 0 };
  // The photos step's own (Photos).
  var shot = { busy: null, pct: 0, error: '' };

  function go(next) { history.push(step); error = ''; step = next; enter(); }
  function back() { var prev = history.pop(); if (prev) step = prev; enter(); }
  function enter() {
    var hadFocus = root.contains(document.activeElement) || document.activeElement === document.body;
    if (step === 'schedule') startSchedule();
    if (step === 'photos') shot = { busy: null, pct: 0, error: '' };
    render();
    bringIntoView();
    if (hadFocus) focusHeading();
  }

  // The framed request scrolled inside its own frame. In the page, the top of the request is
  // brought back into view only when it has scrolled up out of sight (under the fixed header).
  function headerOffset() {
    var h = document.getElementById('header');
    if (h) { var pos = getComputedStyle(h).position; if (pos === 'fixed' || pos === 'sticky') return h.getBoundingClientRect().bottom + 12; }
    return 12;
  }
  function bringIntoView() {
    var top = root.getBoundingClientRect().top, off = headerOffset();
    if (top < off) {
      var y = window.pageYOffset + top - off;
      try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
    }
  }
  function focusHeading() {
    var h = root.querySelector('.cb-h2');
    if (h) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
  }

  // Redraws the screen; a control that had the focus (data-focus) gets it back.
  function render() {
    var focusKey = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus') : null;
    clear(root);
    root.removeAttribute('aria-busy');
    if (done) { add(root, confirmationView()); return; }
    if (!config.scheduling_enabled) {
      add(root, el('div', { class: 'cg-card cg-center cg-gap-top' },
        sub(config.scheduling_disabled_message),
        el('a', { href: telHref(config.office_phone), class: 'cg-phone', text: config.office_phone })));
      return;
    }
    add(root, progressBar(SECTION_OF[step]));
    if (history.length > 0 && step !== 'review') add(root, el('div', { class: 'cg-back-row' }, backButton()));
    add(root, stepView());
    if (focusKey) {
      var f = root.querySelector('[data-focus="' + focusKey + '"]');
      if (f && !f.disabled) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
    }
  }
  function stepView() {
    if (step === 'identify') return identifyView();
    if (step === 'notfound') return notFoundView();
    if (step === 'confirm') return confirmView();
    if (step === 'qualify') return qualifyView();
    if (step === 'garage') return garageView();
    if (step === 'schedule') return scheduleView();
    if (step === 'photos' && order) return photosView();
    if (step === 'review' && order && choices.length === 3) return reviewView();
    return null;
  }

  // ── Find the order ─────────────────────────────────────────────────────────────────────
  function runLookup() {
    if (looking) return;
    error = '';
    var input;
    if (method === 'phone') {
      if (!validatePhone(phone)) { error = 'Enter a 10-digit phone number.'; render(); return; }
      input = { phone: phone };
    } else if (method === 'email') {
      if (!validateEmail(email)) { error = 'Enter a valid email address.'; render(); return; }
      input = { email: email };
    } else {
      if (lastName.trim().length < 2 || extractDigits(zip).length !== 5) { error = 'Enter your last name and 5-digit ZIP code.'; render(); return; }
      input = { last_name: lastName, postal_code: zip };
    }
    looking = true; render();
    track('lookup_attempt', { method: method });
    lookupOrder(input).then(function (res) {
      looking = false;
      if (!res.ok) { error = res.error != null ? res.error : 'Lookup failed.'; render(); return; }
      if (res.matches.length === 0) { track('lookup_not_found', { method: method }); go('notfound'); return; }
      track('lookup_found', { count: res.matches.length });
      matches = res.matches;
      if (res.matches.length === 1) order = res.matches[0];
      // Several: the customer picks. One picked from an earlier lookup is kept only if it is
      // among these (the framed request kept it either way, so Submit could send an order the
      // customer was not shown).
      else if (order && !res.matches.some(function (m) { return m.order_id === order.order_id; })) order = null;
      go('confirm');
    });
  }
  function identifyView() {
    var onEnter = function (e) { if (e.key === 'Enter') runLookup(); };
    var fields;
    if (method === 'phone') {
      var ph = el('input', { id: 'g-phone', class: 'cg-input', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '(760) 555-1212', onkeydown: onEnter });
      ph.value = formatPhoneDisplay(phone);
      ph.addEventListener('input', function () { phone = extractDigits(ph.value).slice(0, 10); ph.value = formatPhoneDisplay(phone); });
      fields = [el('label', { class: 'cg-label', for: 'g-phone', text: 'Phone number' }), ph];
    } else if (method === 'email') {
      var em = el('input', { id: 'g-email', class: 'cg-input', type: 'email', autocomplete: 'email', placeholder: 'you@example.com', onkeydown: onEnter });
      em.value = email;
      em.addEventListener('input', function () { email = em.value; });
      fields = [el('label', { class: 'cg-label', for: 'g-email', text: 'Email address' }), em];
    } else {
      var ln = el('input', { id: 'g-lname', class: 'cg-input', type: 'text', autocomplete: 'family-name', placeholder: 'Smith', onkeydown: onEnter });
      ln.value = lastName;
      ln.addEventListener('input', function () { lastName = ln.value; });
      var zp = el('input', { id: 'g-zip', class: 'cg-input', type: 'text', inputmode: 'numeric', autocomplete: 'postal-code', placeholder: '92101', onkeydown: onEnter });
      zp.value = zip;
      zp.addEventListener('input', function () { zip = extractDigits(zp.value).slice(0, 5); zp.value = zip; });
      fields = [el('label', { class: 'cg-label', for: 'g-lname', text: 'Last name' }), ln, el('label', { class: 'cg-label', for: 'g-zip', text: 'ZIP code' }), zp];
    }
    var methods = [['phone', 'Phone'], ['email', 'Email'], ['name', 'Name + ZIP']];
    return card(
      h2('Request your Garage Door Opener Installation'),
      sub('Find your order using any of the details you gave Home Depot when you placed your order.'),
      el('div', { class: 'cg-methods', role: 'group', 'aria-label': 'Find your order by' }, methods.map(function (m) {
        return option(m[1], method === m[0], function () { method = m[0]; error = ''; render(); }, 'm' + m[0], 'cg-method');
      })),
      fields,
      errLine(error),
      primary(looking ? 'Looking…' : 'Find my order', runLookup, looking));
  }
  function notFoundView() {
    return el('div', { class: 'cg-card cg-center' },
      h2('We couldn’t find your order'),
      sub('We couldn’t match that to an order yet. Try another detail above (phone, email, or last name + ZIP), or give our office a call and we’ll get you scheduled.'),
      el('a', { href: telHref(config.office_phone), class: 'cg-phone cg-phone-big', text: config.office_phone }),
      el('button', { type: 'button', class: 'cg-primary cg-secondary', text: 'Try again', onclick: back }));
  }
  function confirmView() {
    return card(
      h2(matches.length > 1 ? 'Which order is yours?' : 'Is this you?'),
      sub('Please confirm your name, address, and order number below.'),
      matches.map(function (m) {
        var selected = !!order && order.order_id === m.order_id;
        var place = [m.street_address, m.city, m.state_prov].filter(Boolean).length > 0
          ? el('span', { class: 'cg-match-addr', text: [m.street_address, [m.city, m.state_prov].filter(Boolean).join(', '), m.postal_code].filter(Boolean).join(' · ') })
          : null;
        return el('button', { type: 'button', class: 'cg-opt cg-match' + (selected ? ' cg-sel' : ''), 'aria-pressed': selected ? 'true' : 'false', 'data-focus': 'o' + m.order_id, onclick: function () { order = m; render(); } },
          el('span', { class: 'cg-match-name', text: m.customer_name != null ? m.customer_name : 'Order ' + m.order_number }),
          place,
          el('span', { class: 'cg-match-order', text: 'HD order #' + m.order_number + (m.scope ? ' · ' + m.scope : '') }),
          m.already_scheduled ? el('span', { class: 'cg-match-already', text: 'You already requested ' + prettyDate(m.already_scheduled.date) + ' — sending a new request will update it.' }) : null);
      }),
      errLine(error),
      primary('Yes, that’s me', function () { track('reached_qualification', {}, order ? order.order_number : null); go('qualify'); }, !order));
  }

  // ── A few install details (Qualify) ────────────────────────────────────────────────────
  function qualifyView() {
    function set(patch) { for (var k in patch) answers[k] = patch[k]; render(); }
    var complete = answers.door_type != null && answers.door_over_7ft != null && answers.adult_present != null && answers.outlet_within_3ft != null;
    var notes = el('textarea', { id: 'g-notes', class: 'cg-input cg-area' });
    notes.value = answers.notes != null ? answers.notes : '';
    notes.addEventListener('input', function () { answers.notes = notes.value; });
    return card(
      h2('A few install details'),
      sub('This helps our tech arrive ready.'),
      el('p', { class: 'cg-label', text: 'What type of garage door is it?' }),
      option('Metal sectional (panels)', answers.door_type === 'metal_sectional', function () { set({ door_type: 'metal_sectional' }); }, 'q1a'),
      option('One-piece wood', answers.door_type === 'one_piece_wood', function () { set({ door_type: 'one_piece_wood' }); }, 'q1b'),
      el('p', { class: 'cg-label', text: 'Is the door taller than 7 feet?' }),
      option('7 feet or under', answers.door_over_7ft === false, function () { set({ door_over_7ft: false }); }, 'q2a'),
      option('Over 7 feet', answers.door_over_7ft === true, function () { set({ door_over_7ft: true }); }, 'q2b'),
      answers.door_over_7ft === true ? notice(NOTICE_7FT) : null,
      el('p', { class: 'cg-label', text: 'Will an adult (18+) be present during the install?' }),
      option('Yes', answers.adult_present === true, function () { set({ adult_present: true }); }, 'q3a'),
      option('No', answers.adult_present === false, function () { set({ adult_present: false }); }, 'q3b'),
      answers.adult_present === false ? notice(NOTICE_ADULT) : null,
      el('p', { class: 'cg-label', text: 'Is there a working electrical outlet within 3 feet of where the opener will be installed?' }),
      option('Yes', answers.outlet_within_3ft === 'yes', function () { set({ outlet_within_3ft: 'yes' }); }, 'q4a'),
      option('No', answers.outlet_within_3ft === 'no', function () { set({ outlet_within_3ft: 'no' }); }, 'q4b'),
      answers.outlet_within_3ft === 'no' ? notice(NOTICE_OUTLET) : null,
      el('label', { class: 'cg-label', for: 'g-notes', text: 'Anything else we should know? (optional)' }),
      notes,
      primary('Continue', function () { track('qualification_done', {}, order ? order.order_number : null); go('garage'); }, !complete));
  }

  // ── Is your garage ready? (GarageReady) ────────────────────────────────────────────────
  function garageView() {
    var tick = el('input', { type: 'checkbox', class: 'cg-tick-box', 'data-focus': 'garage' });
    tick.checked = garageReady;
    tick.addEventListener('change', function () { garageReady = tick.checked; render(); });
    return card(
      h2('Is your garage ready?'),
      sub('Our technician needs room to work safely.'),
      el('a', { href: GARAGE_CLEARANCE_IMAGE, target: '_blank', rel: 'noreferrer', class: 'cg-picture-link' },
        el('img', { src: GARAGE_CLEARANCE_IMAGE, class: 'cg-picture', alt: 'Correct: garage cleared back 10 feet from the door. Incorrect: boxes and storage blocking the work area.' })),
      el('p', { class: 'cg-sub cg-instructions', text: GARAGE_INSTRUCTIONS }),
      el('label', { class: 'cg-tick' + (garageReady ? ' cg-sel' : '') }, tick, el('span', { class: 'cg-tick-text', text: GARAGE_CHECKBOX })),
      notice(GARAGE_FEE),
      primary('Continue', function () { track('garage_ready', {}, order ? order.order_number : null); go('schedule'); }, !garageReady));
  }

  // ── Request your installation dates (Schedule) ─────────────────────────────────────────
  // Three different days, tapped in order of preference. The first day offered is min_lead_days
  // out (the opener has to ship first), and only days with room.
  function leadDays() { return Math.max(0, config.min_lead_days != null ? config.min_lead_days : 0); }
  function candidateDates() {
    var today = laToday(), out = [];
    for (var i = leadDays(); i <= config.scheduling_horizon_days; i++) {
      var d = addDays(today, i);
      if (config.available_days.indexOf(dow(d)) >= 0) out.push(d);
    }
    return out;
  }
  function bookableDates() { return candidateDates().filter(function (d) { return sched.avail[d] && sched.avail[d].available; }); }
  function startSchedule() {
    var run = ++sched.run;
    sched.loading = true; sched.avail = {};
    var lead = leadDays();
    fetchAvailability(addDays(laToday(), lead), addDays(laToday(), config.scheduling_horizon_days)).then(function (data) {
      if (run !== sched.run) return;
      sched.avail = data || {}; sched.loading = false;
      // What the customer actually saw, once each time the step is reached: "no days at all"
      // or "days, but too far out".
      var bookable = bookableDates();
      var detail = { bookable_count: bookable.length, earliest_date: bookable[0] != null ? bookable[0] : null, lead_days: lead, horizon: config.scheduling_horizon_days };
      var orderNumber = order ? order.order_number : null;
      track('reached_scheduling', detail, orderNumber);
      if (bookable.length === 0) track('saw_zero_slots', detail, orderNumber);
      if (step === 'schedule' && !done) render();
    });
  }
  function scheduleView() {
    function toggle(d) {
      if (choices.indexOf(d) >= 0) choices = choices.filter(function (x) { return x !== d; });
      else if (choices.length < 3) choices = choices.concat([d]);
      render();
    }
    var body;
    if (sched.loading) body = sub('Loading available days…');
    else {
      var bookable = bookableDates();
      if (bookable.length < 3) {
        body = el('div', { class: 'cg-center' },
          sub('Not enough days are open online right now. Please call us and we’ll find a time.'),
          el('a', { href: telHref(config.office_phone), class: 'cg-phone', text: config.office_phone }));
      } else {
        var notify = el('input', { type: 'checkbox', class: 'cg-notify-box' });
        notify.checked = notifyEarlier;
        notify.addEventListener('change', function () { notifyEarlier = notify.checked; });
        body = [
          el('p', { class: 'cg-label cg-label-top', text: choices.length < 3 ? 'Tap your ' + ORDINALS[choices.length] + ' choice' : 'Your three choices are set — tap one to change it' }),
          el('div', { class: 'cg-days' }, bookable.map(function (d) {
            var at = choices.indexOf(d), picked = at >= 0, full = !picked && choices.length >= 3;
            var p = prettyDate(d);
            return el('button', { type: 'button', class: 'cg-day' + (picked ? ' cg-sel' : ''), disabled: full, 'aria-pressed': picked ? 'true' : 'false', 'data-focus': 'd' + d, onclick: function () { toggle(d); } },
              picked ? el('span', { class: 'cg-badge', text: ORDINALS[at] }) : null,
              el('span', { class: 'cg-day-wd', text: p.split(',')[0] }),
              el('span', { class: 'cg-day-md', text: p.split(' ').slice(1).join(' ') }));
          })),
          choices.length > 0 ? el('div', { class: 'cg-choices' }, choices.map(function (d, i) {
            return el('div', null, el('strong', { text: ORDINALS[i] + ' choice:' }), ' ' + prettyDate(d));
          })) : null,
          // Owner, 12 Nov 2026: the answer goes in the Service Fusion note with the three choices.
          el('label', { class: 'cg-notify' }, notify, NOTIFY_EARLIER)
        ];
      }
    }
    return card(
      h2('Request your installation dates'),
      sub('Pick your 1st, 2nd and 3rd choice of day. This is a request — ' + OFFICE_CONFIRMS.charAt(0).toLowerCase() + OFFICE_CONFIRMS.slice(1)),
      body,
      primary('Continue', function () { track('dates_chosen', { choices: choices }, order ? order.order_number : null); go('photos'); }, choices.length !== 3));
  }

  // ── Photos of your garage, optional (Photos) ───────────────────────────────────────────
  // So we can check the opener they bought and bring everything for one visit. Skipping is fine:
  // Castle Admin then texts them asking for photos.
  function photosView() {
    var count = Object.keys(photos).length;
    function addFile(slot, file) {
      shot.error = ''; shot.busy = slot; shot.pct = 0; render();
      uploadPhoto(order.order_id, order.ticket, slot, file, function (pct) { shot.pct = pct; if (step === 'photos') render(); }).then(function (res) {
        shot.busy = null;
        if (!res.ok) shot.error = res.error != null ? res.error : 'That upload did not go through. Please try again.';
        else photos[slot] = { preview: /^image\//.test(file.type) ? URL.createObjectURL(file) : null, name: file.name };
        if (step === 'photos') render();
      });
    }
    return card(
      h2('Photos of your garage (optional)'),
      sub('These help us make sure you have the right opener and that we bring everything needed to install it in one visit.'),
      GENIE_PHOTO_SHOTS.map(function (s) {
        var got = photos[s.slot], isBusy = shot.busy === s.slot;
        var thumb = el('div', { class: 'cg-shot-thumb' });
        if (got && got.preview) add(thumb, el('img', { src: got.preview, alt: s.label }));
        else add(thumb, el('span', { 'aria-hidden': 'true', class: 'cg-shot-emoji', text: got ? '✓' : s.kind === 'video' ? '📹' : '📷' }));
        var file = el('input', { type: 'file', accept: s.kind === 'video' ? 'video/*' : 'image/*', class: 'cb-file', tabindex: '-1', 'aria-hidden': 'true' });
        file.addEventListener('change', function () { var f = file.files && file.files[0]; if (f) addFile(s.slot, f); file.value = ''; });
        return el('div', { class: 'cg-shot' }, thumb,
          el('div', { class: 'cg-shot-body' },
            el('div', { class: 'cg-shot-label', text: s.label }),
            el('div', { class: 'cg-shot-hint', text: isBusy ? 'Uploading… ' + shot.pct + '%' : s.hint })),
          file,
          el('button', { type: 'button', class: 'cg-shot-btn' + (got ? ' cg-shot-btn-got' : ''), disabled: !!shot.busy, 'data-focus': 's' + s.slot, 'aria-label': (got ? 'Replace: ' : s.kind === 'video' ? 'Record: ' : 'Add: ') + s.label, onclick: function () { file.click(); } },
            isBusy ? '…' : got ? 'Replace' : s.kind === 'video' ? 'Record' : 'Add'));
      }),
      errLine(shot.error),
      count === 0 ? sub('No time now? Skip this and we’ll text you so you can send photos from your phone.', 'cg-sub-after') : null,
      primary(count ? 'Continue' : 'Skip photos', function () { track('photos_done', { count: Object.keys(photos).length }, order.order_number); go('review'); }, !!shot.busy));
  }

  // ── Review and send (the review card) ──────────────────────────────────────────────────
  function sendRequest() {
    if (submitting) return;
    submitting = true; error = ''; render();
    var a = {};
    for (var k in answers) a[k] = answers[k];
    a.clearance_10ft = garageReady;
    var sent = choices.slice();
    submitRequest({ order_id: order.order_id, ticket: order.ticket, requested_dates: sent, garage_ready: garageReady, notify_earlier: notifyEarlier, answers: a }).then(function (res) {
      submitting = false;
      if (!res.ok) { error = res.error != null ? res.error : 'Could not send your request.'; render(); return; }
      track('booked', { choices: sent, photos: Object.keys(photos).length }, order.order_number);
      // The framed request went to its own confirmation page here; on the website it is drawn
      // in place, from the same three things that page was handed.
      done = { order: order.order_number, choices: sent, phone: config.office_phone };
      render();
      bringIntoView();
      focusHeading();
    });
  }
  function reviewView() {
    var n = Object.keys(photos).length;
    return card(
      el('div', { class: 'cg-back-in' }, backButton()),
      h2('Review your request'),
      reviewRow('Order', '#' + order.order_number),
      reviewRow('Address', [order.street_address, order.city, order.state_prov].filter(Boolean).join(', ')),
      choices.map(function (d, i) { return reviewRow(ORDINALS[i] + ' choice', prettyDate(d)); }),
      reviewRow('Earlier dates', notifyEarlier ? 'Notify me' : 'No'),
      el('div', { class: 'cg-rule' }),
      reviewRow('Door type', answers.door_type === 'metal_sectional' ? 'Metal sectional' : answers.door_type === 'one_piece_wood' ? 'One-piece wood' : '—'),
      reviewRow('Door over 7 ft', answers.door_over_7ft ? 'Yes' : 'No'),
      reviewRow('Garage cleared 10 ft', garageReady ? 'Yes, confirmed' : 'No'),
      reviewRow('Adult present', answers.adult_present ? 'Yes' : 'No'),
      reviewRow('Outlet within 3 ft', answers.outlet_within_3ft === 'yes' ? 'Yes' : answers.outlet_within_3ft === 'no' ? 'No' : '—'),
      reviewRow('Photos', n ? n + ' added' : 'None — we’ll text you to ask for some'),
      el('p', { class: 'cg-sub cg-sub-after', text: OFFICE_CONFIRMS }),
      errLine(error),
      primary(submitting ? 'Sending…' : 'Submit request', sendRequest, submitting, 'submit'));
  }

  // ── Request received (confirmation/page.tsx), now in the page ──────────────────────────
  function confirmationView() {
    var d = done;
    var tick = el('div', { class: 'cg-done-icon', 'aria-hidden': 'true', text: '✓' });
    return el('div', { class: 'cg-card cg-center cg-done' },
      tick,
      el('h2', { class: 'cb-h2 cg-h2 cg-done-h', tabindex: '-1', text: 'Request received!' }),
      el('p', { class: 'cg-sub', text: 'Thanks — we have your requested dates. ' + OFFICE_CONFIRMS }),
      el('div', { class: 'cg-done-box' },
        d.order ? reviewRow('Order', '#' + d.order) : null,
        d.choices.map(function (c, i) { return reviewRow(ORDINALS[i] + ' choice', longDate(c)); })),
      el('p', { class: 'cg-sub cg-small', text: 'Please have your garage cleared back at least 10 feet from the door on install day.' }),
      el('p', { class: 'cg-sub cg-small cg-last' }, 'Questions? Call us at ', el('a', { href: telHref(d.phone), class: 'cg-phone', text: d.phone || 'our office' }), '.'));
  }

  // ── Start ──────────────────────────────────────────────────────────────────────────────
  function invalidLink() {
    clear(root); root.removeAttribute('aria-busy');
    add(root, el('div', { class: 'cb-invalid', text: 'Invalid scheduling link.' }));
  }
  function cannotLoad() {
    clear(root); root.removeAttribute('aria-busy');
    add(root, el('div', { class: 'cg-card cg-center' },
      h2('We couldn’t load the request form'),
      el('p', { class: 'cg-sub' }, 'Please check your connection and try again, or call us at ', el('a', { href: telHref(DEFAULTS.office_phone), class: 'cg-phone', text: DEFAULTS.office_phone }), '.'),
      el('button', { type: 'button', class: 'cg-primary', text: 'Try again', onclick: start })));
  }
  function begin(raw) {
    config = buildConfig(raw);
    // The framed request counted every visit as started, even with scheduling switched off.
    track('start');
    render();
  }
  function start() {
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
