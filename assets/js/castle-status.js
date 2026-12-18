/* The Job Status page, drawn by the website itself (Castle Admin plan "Website booking and status,
 * built into castlegarage.com", step 2, 18 Dec 2026). It used to be a box framed from
 * hq.castlegarage.com, which AI tools and search engines skip; now the screens are this page's own,
 * and only the data comes from Castle Admin.
 *
 * Castle Admin keeps every rule: the two-detail lookup, the locks (3 wrong tries a browser, 20 a
 * network, 5 an order number, an hour each), the 3-year personal link, the 30-day remembered
 * browser, and every word about a job. This file only lays the answers out and sends the forms, to
 *   POST {api}/api/status/lookup   { ref, proof, device }
 *   POST {api}/api/status/open     { token, key? }
 *   POST {api}/api/status/request  { token, key, kind, ... }
 *
 * Mount: <div id="castle-status-app" data-castle-status data-api="https://hq.castlegarage.com">.
 * The lookup form inside it is plain HTML, so a reader with no script still sees what the page is.
 *
 * This browser's memory is localStorage "castleStatus" { t: token, d: device id }: the same key the
 * old box's loader kept on this site, so a browser remembered before the switch is still remembered.
 *
 * Nothing here tells a reader to call or text the office (owner, 13 Nov 2026): the way to reach a
 * person is Request A Call Back. Every value from the server is set as text, never as markup. */
(function () {
  'use strict';
  var root = document.getElementById('castle-status-app');
  if (!root) return;
  var API = (root.getAttribute('data-api') || 'https://hq.castlegarage.com').replace(/\/+$/, '');
  var STORE = 'castleStatus';
  var OK = /^[A-Za-z0-9_-]{8,64}$/;

  // ── This browser's memory ──────────────────────────────────────────────────────────────
  function readStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { return {}; } }
  function writeStore(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* private window: still works */ } }
  function deviceId() {
    var s = readStore();
    var id = s.d && OK.test(s.d) ? s.d : null;
    if (!id) {
      var a = new Uint8Array(12);
      (window.crypto || window.msCrypto).getRandomValues(a);
      id = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      s.d = id; writeStore(s);
    }
    return id;
  }
  function remember(t) { writeStore({ t: t, d: deviceId() }); }
  function forget() { var d = readStore().d; writeStore(d ? { d: d } : {}); }

  function post(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data || {} }; });
      })
      .catch(function () { return { ok: false, status: 0, data: {} }; });
  }

  // ── Building blocks: elements with text, never HTML from the server ────────────────────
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
  var CHECK = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var CROSS = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function icon(cls, svg) { var n = el('span', { class: cls, 'aria-hidden': 'true' }); if (svg) n.innerHTML = svg; return n; }
  function field(id, label, opts) {
    opts = opts || {};
    var input = el(opts.area ? 'textarea' : 'input', { id: id, class: 'cs-input' + (opts.area ? ' cs-area' : ''), type: opts.area ? null : (opts.type || 'text'), inputmode: opts.mode, autocomplete: opts.auto || 'off', maxlength: opts.max, rows: opts.area ? 3 : null });
    return { wrap: el('div', { class: 'cs-field' }, el('label', { for: id, class: 'cs-label', text: label }), input, opts.hint ? el('div', { class: 'cs-hint', text: opts.hint }) : null), input: input };
  }
  function busyButton(btn, busy, words) { btn.disabled = busy; btn.classList.toggle('cs-busy', busy); if (words) btn.textContent = words; }

  // ── State ──────────────────────────────────────────────────────────────────────────────
  var state = { token: null, jobs: [], many: false, lockedUntil: null, lockTimer: null };

  function show(data, t) {
    var list = data.jobs || [];
    state.token = t; state.jobs = list; state.many = list.length > 1;
    remember(t);
    if (data.view) renderJob(data.view); else renderList();
  }

  function startOver(message) {
    forget();
    state.token = null; state.jobs = []; state.many = false;
    renderLookup(message || null);
  }

  // ── The lookup ─────────────────────────────────────────────────────────────────────────
  function renderLookup(notice, error) {
    clear(root);
    if (state.lockedUntil && Date.parse(state.lockedUntil) > Date.now()) {
      var at = new Date(state.lockedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      add(root, el('div', { class: 'cs-card' },
        el('div', { class: 'cs-eyebrow cs-red', text: 'JOB STATUS' }),
        el('h2', { class: 'cs-title', text: 'Lookups Are Locked For 60 Minutes' }),
        el('p', { class: 'cs-p cs-lg', text: 'Too many tries didn’t match an order. To protect our customers’ information, you can try again at ' + at + '.' })));
      clearTimeout(state.lockTimer);
      state.lockTimer = setTimeout(function () { state.lockedUntil = null; renderLookup(); }, Math.min(Math.max(0, Date.parse(state.lockedUntil) - Date.now()) + 1000, 2147483647));
      return;
    }
    var ref = field('status-ref', 'Order number, PO number or ZIP code');
    var proof = field('status-proof', 'Customer’s phone, email or last name', { hint: 'As it appears on the order. With a ZIP code, use the phone or email.' });
    var err = el('p', { class: 'cs-err', role: 'alert', text: error || '' });
    if (!error) err.hidden = true;
    var btn = el('button', { type: 'submit', class: 'cs-primary', text: 'Check Status', disabled: true });
    function ready() { btn.disabled = !ref.input.value.trim() || !proof.input.value.trim(); }
    ref.input.addEventListener('input', ready); proof.input.addEventListener('input', ready);
    var form = el('form', { class: 'cs-card cs-gap', novalidate: true },
      el('div', { class: 'cs-eyebrow cs-red', text: 'JOB STATUS' }),
      el('h2', { class: 'cs-title cs-xl', text: 'Check The Status Of Your Job' }),
      el('p', { class: 'cs-p cs-lg', text: 'Enter two details from the order. We’ll show where the job stands and when we last reached out.' }),
      notice ? el('p', { class: 'cs-p cs-strong', text: notice }) : null,
      ref.wrap, proof.wrap, err, btn);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (btn.disabled) return;
      busyButton(btn, true, 'Checking…'); err.hidden = true;
      post('/api/status/lookup', { ref: ref.input.value, proof: proof.input.value, device: deviceId() }).then(function (r) {
        busyButton(btn, false, 'Check Status'); ready();
        var d = r.data;
        if (r.ok && typeof d.token === 'string') { show(d, d.token); return; }
        if (typeof d.lockedUntil === 'string') { state.lockedUntil = d.lockedUntil; renderLookup(); return; }
        var text;
        if (r.status === 400 && typeof d.message === 'string') text = d.message;
        else if (r.status === 404) { var left = Number(d.triesLeft || 0); text = 'We couldn’t find a job with those details. Check the number and try again. The phone, email or last name has to match what’s on the order. ' + left + ' ' + (left === 1 ? 'try' : 'tries') + ' left.'; }
        else text = 'We couldn’t check that just now. Please try again in a minute.';
        err.textContent = text; err.hidden = false;
      });
    });
    add(root, form);
  }

  // ── Several jobs ───────────────────────────────────────────────────────────────────────
  function renderList() {
    clear(root);
    add(root, el('div', { class: 'cs-card' },
      el('div', { class: 'cs-eyebrow cs-red', text: 'JOB STATUS' }),
      el('h2', { class: 'cs-title', text: 'Your Jobs With Castle' }),
      el('p', { class: 'cs-p', text: 'Choose a job to see where it stands.' })));
    state.jobs.forEach(function (j) {
      var b = el('button', { type: 'button', class: 'cs-card cs-job' },
        j.refLine ? el('span', { class: 'cs-eyebrow cs-muted', text: j.refLine }) : null,
        el('span', { class: 'cs-job-head', text: j.heading }),
        el('span', { class: 'cs-who', text: j.who }),
        el('span', { class: 'cs-job-line', text: j.headline }),
        el('span', { class: 'cs-more', text: 'See the details' }));
      b.addEventListener('click', function () { openJob(j.key, b); });
      add(root, b);
    });
    add(root, foot(null, false));
  }

  function openJob(key, btn) {
    if (!state.token) return;
    root.querySelectorAll('.cs-job').forEach(function (x) { x.disabled = true; x.classList.add('cs-busy'); });
    post('/api/status/open', { token: state.token, key: key }).then(function (r) {
      if (r.ok && r.data.view) { renderJob(r.data.view); scrollToTop(); return; }
      startOver('That page has expired. Look the job up again.');
    });
  }

  function foot(updated, back) {
    return el('div', { class: 'cs-foot' },
      updated ? el('p', { class: 'cs-small', text: 'Updated ' + updated + ' from our scheduling system.' }) : null,
      back ? el('button', { type: 'button', class: 'cs-link', text: 'Back to your jobs', onclick: function () { renderList(); scrollToTop(); } }) : null,
      el('button', { type: 'button', class: 'cs-link', text: 'Look up a different job', onclick: function () { startOver(); } }));
  }
  function scrollToTop() { try { root.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { root.scrollIntoView(); } }

  // ── One job ────────────────────────────────────────────────────────────────────────────
  function renderJob(v) {
    clear(root);
    var sent = {};
    var token = state.token;

    function send(kind, body, btn, words, errBox, onDone) {
      if (btn.disabled) return;
      busyButton(btn, true, 'Sending…'); errBox.hidden = true;
      var payload = { token: token, key: v.key, kind: kind };
      for (var k in body) payload[k] = body[k];
      post('/api/status/request', payload).then(function (r) {
        busyButton(btn, false, words);
        if (r.ok) { sent[kind] = true; onDone(); return; }
        if (r.status === 401) { startOver('That page has expired. Look the job up again.'); return; }
        errBox.textContent = typeof r.data.message === 'string' ? r.data.message : 'We couldn’t send that just now. Please try again in a minute.';
        errBox.hidden = false;
      });
    }
    function errBox() { var e = el('p', { class: 'cs-err', role: 'alert' }); e.hidden = true; return e; }
    function okBox(strong, rest) { return el('div', { class: 'cs-ok', role: 'status' }, el('strong', { text: strong }), ' ' + rest); }

    var callNumber = v.onFile.phone ? 'We’ll call the number on file (' + v.onFile.phone + ').' : 'We don’t have a phone number on file for this job.';
    var callbackSentText = 'Our office will call you back. ' + (v.onFile.phone ? callNumber : '');
    // One call-back form, shown in the card that offers it (the cta) or at the foot.
    function callbackForm(onSent) {
      var note = field('status-note', 'Best time to reach you, or what this is about (optional)', { area: true, max: 500 });
      var e = errBox();
      var btn = el('button', { type: 'button', class: 'cs-primary', text: 'Send Request' });
      btn.addEventListener('click', function () { send('callback', { note: note.input.value }, btn, 'Send Request', e, onSent); });
      return el('div', { class: 'cs-stack' }, note.wrap, el('p', { class: 'cs-p cs-sm', text: callNumber + ' If that isn’t the best number, send a better one under Contact Info We Have On File.' }), e, btn);
    }

    // Heading and where it stands
    add(root, el('div', { class: 'cs-card' },
      v.refLine ? el('div', { class: 'cs-eyebrow cs-muted', text: v.refLine }) : null,
      el('h2', { class: 'cs-title', text: v.heading }),
      el('div', { class: 'cs-who', text: v.who }),
      el('div', { class: 'cs-stands' },
        el('div', { class: 'cs-eyebrow cs-pink', text: 'WHERE IT STANDS' }),
        el('div', { class: 'cs-stands-head', text: v.headline }),
        v.detail ? el('div', { class: 'cs-stands-detail', text: v.detail }) : null)));

    // What the reader can do next
    var cta = v.cta;
    var footCall = null;
    if (cta) {
      var box = el('div', { class: 'cs-card cs-cta' }, el('h3', { class: 'cs-h3', text: cta.title }), el('p', { class: 'cs-p', text: cta.text }));
      if (cta.kind === 'link' && cta.href && /^https:\/\//.test(cta.href)) {
        add(box, el('a', { class: 'cs-primary cs-a', href: cta.href, text: cta.button }));
      } else if (cta.kind === 'callback') {
        var slot = el('div');
        var openBtn = el('button', { type: 'button', class: 'cs-primary', text: cta.button });
        openBtn.addEventListener('click', function () { clear(slot); add(slot, callbackForm(function () { clear(slot); add(slot, okBox('Request sent.', callbackSentText)); })); });
        add(slot, openBtn); add(box, slot);
      } else if (cta.kind === 'dates') {
        var picked = [];
        var datesSlot = el('div', { class: 'cs-stack' });
        var grid = el('div', { class: 'cs-days' });
        var sendBtn = el('button', { type: 'button', class: 'cs-primary', text: cta.button, disabled: true });
        var dayBtns = (v.dateChoices || []).map(function (d) {
          var parts = String(d.label).split(', ');
          var b = el('button', { type: 'button', class: 'cs-day', 'aria-pressed': 'false' }, el('span', { class: 'cs-day-wd', text: parts[0] || '' }), el('span', { class: 'cs-day-md', text: parts[1] || d.label }));
          b.addEventListener('click', function () {
            var i = picked.indexOf(d.day);
            if (i >= 0) picked.splice(i, 1); else if (picked.length < 3) picked.push(d.day);
            dayBtns.forEach(function (x) { var on = picked.indexOf(x._day) >= 0; x.setAttribute('aria-pressed', on ? 'true' : 'false'); x.classList.toggle('cs-on', on); x.disabled = !on && picked.length >= 3; });
            sendBtn.disabled = !picked.length;
          });
          b._day = d.day;
          return b;
        });
        add(grid, dayBtns);
        var daysNote = field('status-days-note', 'Best number or time to reach you (optional)');
        var e2 = errBox();
        sendBtn.addEventListener('click', function () {
          send('dates', { days: picked.slice(), note: daysNote.input.value }, sendBtn, cta.button, e2, function () { clear(datesSlot); add(datesSlot, okBox('Dates sent.', 'Our office will check them and confirm one with you.')); });
        });
        add(datesSlot, [el('div', { class: 'cs-label', text: 'Tap up to three days' }), grid, daysNote.wrap, e2, sendBtn, el('p', { class: 'cs-p cs-sm', text: 'This is a request, not a booking. Our office will confirm a date with you.' })]);
        add(box, datesSlot);
      }
      add(root, box);
    }

    // Progress
    if (v.steps && v.steps.length) {
      var steps = el('div', { class: 'cs-card cs-steps' }, el('h3', { class: 'cs-h3', text: 'Progress' }));
      v.steps.forEach(function (s, i) {
        var last = i === v.steps.length - 1;
        var mark = s.state === 'done' ? icon('cs-dot cs-done', CHECK) : s.state === 'now' ? icon('cs-dot cs-now') : icon('cs-dot cs-next');
        var label = el('div', { class: 'cs-step-label cs-st-' + s.state, text: s.label });
        if (s.state === 'now') add(label, el('span', { class: 'cs-now-tag', text: 'NOW' }));
        add(steps, el('div', { class: 'cs-step' + (last ? ' cs-last' : '') },
          el('div', { class: 'cs-rail' }, mark, last ? null : el('div', { class: 'cs-line' + (s.state === 'done' ? ' cs-line-done' : '') })),
          el('div', { class: 'cs-step-body' }, label, s.note ? el('div', { class: 'cs-step-note', text: s.note }) : null)));
      });
      add(root, steps);
    }

    // The signed form
    if (v.waiver) {
      var w = v.waiver;
      add(root, el('div', { class: 'cs-card' }, el('h3', { class: 'cs-h3', text: w.title }),
        el('div', { class: 'cs-waiver' },
          w.state === 'signed' ? icon('cs-dot cs-big cs-done', CHECK) : w.state === 'unsigned' ? icon('cs-dot cs-big cs-bad', CROSS) : icon('cs-dot cs-big cs-next'),
          el('div', null, el('div', { class: 'cs-waiver-label' + (w.state === 'pending' ? ' cs-muted' : ''), text: w.label }), el('div', { class: 'cs-step-note', text: w.text })))));
    }

    // Our contact with the customer
    var rowsAll = (v.contact && v.contact.rows) || [];
    if ((v.contact && v.contact.lead) || rowsAll.length) {
      var contact = el('div', { class: 'cs-card' }, el('h3', { class: 'cs-h3', text: 'Our Contact With The Customer' }));
      if (v.contact.lead) add(contact, el('div', { class: 'cs-lead' }, el('div', { class: 'cs-lead-title', text: v.contact.lead.title }), el('div', { class: 'cs-step-note', text: v.contact.lead.text })));
      var list = el('div', { class: 'cs-rows' });
      function drawRows(all) {
        clear(list);
        (all ? rowsAll : rowsAll.slice(0, 4)).forEach(function (r) { add(list, el('div', { class: 'cs-row' }, el('div', { class: 'cs-row-label', text: r.label }), el('div', { class: 'cs-row-day', text: r.day }))); });
      }
      drawRows(false);
      if (rowsAll.length) add(contact, list);
      if (rowsAll.length > 4) {
        var more = el('button', { type: 'button', class: 'cs-quiet', text: 'Show All ' + rowsAll.length + ' Contacts' });
        more.addEventListener('click', function () { drawRows(true); more.remove(); });
        add(contact, more);
      }
      add(root, contact);
    }

    // Contact info on file
    var onFile = el('div', { class: 'cs-card' }, el('h3', { class: 'cs-h3', text: 'Contact Info We Have On File' }),
      el('div', { class: 'cs-kv' }, el('span', { class: 'cs-muted', text: 'Phone' }), el('span', { class: 'cs-strong', text: v.onFile.phone || 'None on file' })),
      v.onFile.unreachable && v.onFile.phone ? el('p', { class: 'cs-p cs-sm cs-ink', text: 'We haven’t been able to reach this number.' }) : null,
      el('div', { class: 'cs-kv' }, el('span', { class: 'cs-muted', text: 'Email' }), el('span', { class: 'cs-strong', text: v.onFile.email || 'None on file' })));
    var editSlot = el('div');
    function drawEdit() {
      clear(editSlot);
      var phone = field('status-new-phone', 'Better phone number', { type: 'tel', mode: 'tel', auto: 'tel' });
      var email = field('status-new-email', 'Better email', { type: 'email', mode: 'email', auto: 'email' });
      var from = 'customer';
      var sender = field('status-sender', 'Your name and store (optional)');
      sender.wrap.hidden = true;
      var whoBtns = ['customer', 'store'].map(function (who) {
        var b = el('button', { type: 'button', class: 'cs-who-btn' + (who === from ? ' cs-on' : ''), 'aria-pressed': who === from ? 'true' : 'false', text: who === 'customer' ? 'The Customer' : 'Retail Store' });
        b.addEventListener('click', function () { from = who; whoBtns.forEach(function (x, i) { var on = (i === 0 ? 'customer' : 'store') === from; x.classList.toggle('cs-on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); }); sender.wrap.hidden = from !== 'store'; });
        return b;
      });
      var e3 = errBox();
      var btn = el('button', { type: 'button', class: 'cs-primary', text: 'Send Update', disabled: true });
      function ready() { btn.disabled = !phone.input.value.trim() && !email.input.value.trim(); }
      phone.input.addEventListener('input', ready); email.input.addEventListener('input', ready);
      btn.addEventListener('click', function () {
        send('contact', { phone: phone.input.value, email: email.input.value, from: from, sender: sender.input.value }, btn, 'Send Update', e3, function () { clear(editSlot); add(editSlot, okBox('Update sent.', 'Our office reviews every update before it’s saved.')); });
      });
      add(editSlot, el('div', { class: 'cs-stack cs-edit' }, phone.wrap, email.wrap,
        el('div', { class: 'cs-field' }, el('div', { class: 'cs-label', text: 'Who is sending this?' }), el('div', { class: 'cs-two' }, whoBtns)),
        sender.wrap, e3, btn, el('p', { class: 'cs-p cs-sm', text: 'Our office reviews every update before it’s saved.' })));
    }
    if (v.onFile.unreachable) drawEdit();
    else { var openEdit = el('button', { type: 'button', class: 'cs-quiet', text: 'Update Contact Info' }); openEdit.addEventListener('click', drawEdit); add(editSlot, openEdit); }
    add(onFile, editSlot);
    add(root, onFile);

    // The plain way to reach a person, on every page that has not already led with it.
    if (!cta || cta.kind !== 'callback') {
      footCall = el('div');
      var outline = el('button', { type: 'button', class: 'cs-outline', text: 'Request A Call Back' });
      outline.addEventListener('click', function () {
        clear(footCall);
        add(footCall, el('div', { class: 'cs-card' }, el('h3', { class: 'cs-h3', text: 'Request A Call Back' }), callbackForm(function () { clear(footCall); add(footCall, okBox('Request sent.', callbackSentText)); })));
      });
      add(footCall, outline);
      add(root, footCall);
    }

    add(root, foot(v.updated, state.many));
  }

  // ── Start ──────────────────────────────────────────────────────────────────────────────
  // A customer's own link (?j=, or /status/<code> on a host that routes it), else a browser
  // the lookup remembered, else the lookup form already in the page.
  var path = location.pathname.match(/\/status(?:-new)?\/([A-Za-z0-9]{8,40})\/?$/);
  var link = (path && path[1]) || new URLSearchParams(location.search).get('j');
  if (link && OK.test(link)) {
    root.setAttribute('aria-busy', 'true');
    post('/api/status/open', { token: link }).then(function (r) {
      root.removeAttribute('aria-busy');
      if (r.ok) show(r.data, link);
      // Only a link someone was sent is told it has expired.
      else { forget(); renderLookup('That link has expired. Look the job up below.'); }
    });
    return;
  }
  var saved = readStore().t;
  if (saved && OK.test(saved)) {
    post('/api/status/open', { token: saved }).then(function (r) {
      if (r.ok) show(r.data, saved);
      else { if (r.status === 401) forget(); renderLookup(); }
    });
    return;
  }
  renderLookup();
})();
