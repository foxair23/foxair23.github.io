/* A customer's private booking link, castlegarage.com/book?b=<code>, drawn by the website itself
 * (Castle Admin plan "Website booking and status, built into castlegarage.com", 18 Dec 2026). It used
 * to be a box framed from hq.castlegarage.com/embed/book; now the screens are this page's own.
 *
 * A port of the framed page (castleadmin app/book/[token]/BookClient.tsx, `embedded`: the card alone,
 * the website has the logo and footer). It holds NO wording for any kind of visit: every sentence that
 * depends on what is being booked (a Clopay site check, a home delivery, an install, and whatever kind
 * comes next) arrives with the page as `words`, with the days and their labels. Only BookClient's few
 * sentences that are the same for every kind are written here. Calls, to data-api, no key (the code is
 * the login):
 *   GET  /api/book/<code>                        what the link shows (lib/self-book/view.ts BookView)
 *   POST /api/book/<code> {action:'seen'}        once, when the page shows a time still to pick
 *                                                (the unfinished-booking text is timed from it)
 *   POST /api/book/<code> {action:'pick', day, win, adult, notes}   book a half day
 *
 * The code is read only from ?b=, never from the path (a page's own name looks like a code). No code,
 * or one Castle Admin does not know: "This page opens from your link.", as the framed page said.
 * The framed page sent no Google Analytics events, so this sends none either.
 * Every value from the server or the customer is set as text, never as markup. */
(function () {
  'use strict';
  var root = document.getElementById('castle-book-app');
  if (!root) return;
  var query;
  try { query = new URLSearchParams(location.search); } catch (e) { return; }
  if (!query.has('b')) return;

  var API = (root.getAttribute('data-api') || 'https://hq.castlegarage.com').replace(/\/+$/, '');
  var CODE = /^[A-Za-z0-9_-]{16,60}$/;
  var raw = query.get('b') || '';
  var code = CODE.test(raw) ? raw : null;
  var PHONE = '(800) 576-1397';

  function telOf(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length === 10) d = '1' + d;
    return 'tel:+' + d;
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
  function str(v) { return typeof v === 'string' ? v : ''; }

  // ── Calls to Castle Admin (app/api/book/[token]/route.ts) ──────────────────────────────
  function url() { return API + '/api/book/' + encodeURIComponent(code); }
  function post(body) {
    return fetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  // ── The page in the browser (BookClient's state) ───────────────────────────────────────
  var v = null;            // the BookView
  var pick = null;         // { day, win, short, label }
  var adult = false, notes = '', error = '', pending = false;

  function headerOffset() {
    var h = document.getElementById('header');
    if (h) { var pos = getComputedStyle(h).position; if (pos === 'fixed' || pos === 'sticky') return h.getBoundingClientRect().bottom + 12; }
    return 12;
  }
  // The framed page asked the website to do this once the answer to Book came back: the button is
  // at the bottom of a long list, and the answer is at the top.
  function bringIntoView() {
    var top = root.getBoundingClientRect().top, off = headerOffset();
    if (top < off) {
      var y = window.pageYOffset + top - off;
      try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
    }
  }
  function focusHeading() {
    var h = root.querySelector('.cl-h');
    if (h) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
  }

  function callLink(phone) { return el('a', { href: telOf(phone), class: 'cl-call', text: phone }); }
  function shell() {
    var body = el('div', { class: 'cl-body' });
    for (var i = 0; i < arguments.length; i++) add(body, arguments[i]);
    return el('div', { class: 'cl-wrap' }, el('div', { class: 'cl-card' }, body));
  }
  function heading(text) { return el('h2', { class: 'cl-h', tabindex: '-1', text: text }); }
  function p(cls) {
    var n = el('p', { class: 'cl-p' + (cls ? ' ' + cls : '') });
    for (var i = 1; i < arguments.length; i++) add(n, arguments[i]);
    return n;
  }

  function render() {
    var focusKey = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus') : null;
    clear(root);
    root.removeAttribute('aria-busy');
    add(root, view());
    if (focusKey) {
      var f = root.querySelector('[data-focus="' + focusKey + '"]');
      if (f && !f.disabled) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
    }
  }

  function view() {
    var w = v.words || {};
    var phone = str(v.phone) || PHONE;
    if (v.state === 'closed') {
      return shell(
        heading('This link is no longer needed.'),
        p('', str(w.closed) + ' If you have a question, call us at ', callLink(phone), '.'));
    }
    if (v.state === 'booked' && v.booked) {
      return shell(
        heading('Thank you' + (v.firstName ? ', ' + v.firstName : '') + '. ' + str(w.bookedTitle)),
        el('div', { class: 'cl-booked' },
          el('p', { class: 'cl-booked-label', text: str(w.cardLabel) }),
          el('p', { class: 'cl-booked-day', text: str(v.booked.label) }),
          el('p', { class: 'cl-booked-win', text: 'Arriving between ' + str(v.booked.time).replace(' to ', ' and ') })),
        p('', str(w.arrive)),
        p('', str(w.remember)),
        p('cl-small', 'Need a different day? Call us at ', callLink(phone), '.'));
    }

    var days = Array.isArray(v.days) ? v.days : [];
    var parts = [
      heading((v.firstName ? 'Hi ' + v.firstName + '. ' : '') + str(w.pickTitle)),
      p('', str(w.what)),
      v.street ? p('cl-small', 'At: ' + v.street) : null
    ];
    if (days.length === 0) {
      parts.push(p('', 'There are no open times to show right now. Please call us at ', callLink(phone), ' and we will find one with you.'));
    } else {
      parts.push(el('p', { class: 'cl-step', text: '1. Pick a morning or an afternoon' }));
      parts.push(el('div', { role: 'radiogroup', 'aria-label': 'Open times' }, days.map(function (d) {
        var wins = Array.isArray(d.windows) ? d.windows : [];
        return el('div', { class: 'cl-day' },
          el('p', { class: 'cl-day-label', text: str(d.label) }),
          el('div', { class: 'cl-wins' }, wins.map(function (wi) {
            if (!wi.open) {
              return el('div', { class: 'cl-full', 'aria-hidden': 'true' }, el('span', { class: 'cl-full-label', text: str(wi.label) }), 'Full');
            }
            var on = !!pick && pick.day === d.day && pick.win === wi.win;
            return el('button', { type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', class: 'cl-slot' + (on ? ' cl-on' : ''), disabled: pending, 'data-focus': d.day + wi.win,
              onclick: function () { pick = { day: d.day, win: wi.win, short: str(d.short), label: str(wi.label) }; error = ''; render(); } },
              el('span', { class: 'cl-slot-label', text: str(wi.label) }),
              el('span', { class: 'cl-slot-time', text: str(wi.time) }));
          })));
      })));
      parts.push(el('p', { class: 'cl-step cl-step-2', text: '2. Two quick things' }));
      var box = el('input', { type: 'checkbox', class: 'cl-tick-box', 'data-focus': 'adult' });
      box.checked = adult;
      box.addEventListener('change', function () { adult = box.checked; error = ''; render(); });
      parts.push(el('label', { class: 'cl-tick' }, box, el('span', { text: str(w.tick) })));
      if (w.under) parts.push(p('cl-small cl-under', str(w.under)));
      parts.push(el('label', { class: 'cl-notes-label', for: 'cl-notes', text: 'Anything we should know? (optional)' }));
      var area = el('textarea', { id: 'cl-notes', class: 'cl-notes', maxlength: '500', rows: '3', placeholder: 'Gate code, parking, a dog in the yard' });
      area.value = notes;
      area.addEventListener('input', function () { notes = area.value; });
      parts.push(area);
      parts.push(el('button', { type: 'button', class: 'cl-book', disabled: pending, 'data-focus': 'book', onclick: book,
        text: pending ? 'One moment…' : pick ? 'Book ' + pick.short + ', ' + pick.label.toLowerCase() : 'Book this time' }));
      parts.push(p('cl-small cl-none-work', 'None of these work? Call us at ', callLink(phone), '.'));
    }
    if (error) parts.push(el('p', { class: 'cl-p cl-error', role: 'alert', text: error }));
    return shell(parts);
  }

  function book() {
    if (pending) return;
    if (!pick) { error = 'Please pick a time first.'; render(); return; }
    if (!adult) { error = str((v.words || {}).tickError); render(); return; }
    error = ''; pending = true; render();
    var wasState = v.state;
    post({ action: 'pick', day: pick.day, win: pick.win, adult: adult, notes: notes })
      .then(function (res) { return res.json().catch(function () { return null; }); })
      .catch(function () { return null; })
      .then(function (r) {
        pending = false;
        if (!r || typeof r.ok !== 'boolean') { error = 'That did not go through. Please call us at ' + PHONE + '.'; render(); return; }
        if (r.view) v = r.view;
        if (!r.ok) { error = str(r.error); pick = null; }
        render();
        if (v.state !== wasState) { bringIntoView(); focusHeading(); }
      });
  }

  // ── No link of their own, or one that is not ours (app/embed/book/page.tsx) ────────────
  function opensFromLink() {
    clear(root); root.removeAttribute('aria-busy');
    add(root, shell(
      heading('This page opens from your link.'),
      p('', 'To pick your time, tap the link in the text or email we sent you. If you cannot find it, call us at ', callLink(PHONE), ' and we will book it with you.')));
  }
  // Castle Admin could not be reached. The framed page had no such screen (its server read the link
  // itself); "opens from your link" would be untrue here, so the customer is asked to try again.
  function cannotLoad() {
    clear(root); root.removeAttribute('aria-busy');
    add(root, shell(
      heading('We couldn’t load your booking page'),
      p('', 'Please check your connection and try again, or call us at ', callLink(PHONE), '.'),
      el('button', { type: 'button', class: 'cl-book', text: 'Try again', onclick: start })));
  }

  var seenSent = false;
  function start() {
    if (!code) { opensFromLink(); return; }
    root.setAttribute('aria-busy', 'true');
    fetch(url(), { headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (res.status === 404) { opensFromLink(); return; }
        if (!res.ok) { cannotLoad(); return; }
        return res.json().then(function (data) {
          if (!data || !data.state || !data.words) { cannotLoad(); return; }
          v = data;
          render();
          // Once, when the page is on a screen with a time still to pick: Castle Admin is told a
          // person has it open. A text follows if they leave without booking (lib/stopped).
          if (v.state === 'pick' && !seenSent) {
            seenSent = true;
            post({ action: 'seen' }).catch(function () {});
          }
        }, cannotLoad);
      })
      .catch(cannotLoad);
  }
  start();
})();
