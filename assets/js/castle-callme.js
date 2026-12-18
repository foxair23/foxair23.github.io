/*
 * "Call me to book" on castlegarage.com/book (18 Dec 2026). The form is plain HTML in the page;
 * this sends it to Castle Admin (POST /api/scheduler/call-me), where it becomes a Call to book row
 * in My Work for the office to call. Castle Admin limits the tries per network and per number and
 * checks every field again; nothing here decides anything.
 * Mount: <form id="castle-callme" data-api="https://hq.castlegarage.com">.
 */
(function () {
  'use strict';
  var form = document.getElementById('castle-callme');
  if (!form) return;
  var api = (form.getAttribute('data-api') || 'https://hq.castlegarage.com').replace(/\/+$/, '');
  var note = form.querySelector('.cm-note');
  var button = form.querySelector('button[type="submit"]');
  function say(text, tone) { note.textContent = text; note.className = 'cm-note' + (tone ? ' cm-' + tone : ''); }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var data = {
      name: form.elements.name.value,
      phone: form.elements.phone.value,
      problem: form.elements.problem.value,
      page: window.location.pathname + window.location.search
    };
    var digits = String(data.phone).replace(/\D/g, '');
    if (String(data.name).trim().length < 2) { say('Please give us your name.', 'bad'); form.elements.name.focus(); return; }
    if (digits.length !== 10 && !(digits.length === 11 && digits.charAt(0) === '1')) { say('Please give us a 10-digit phone number we can call.', 'bad'); form.elements.phone.focus(); return; }
    if (String(data.problem).trim().length < 3) { say('Please tell us a little about what is wrong.', 'bad'); form.elements.problem.focus(); return; }
    button.disabled = true; say('Sending…');
    fetch(api + '/api/scheduler/call-me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok && b.ok, error: b.error }; }); })
      .then(function (res) {
        if (res.ok) {
          form.reset();
          say('Thank you. We will call you during office hours: Monday to Friday 7 AM to 6 PM, Saturday 8 AM to 12 PM. Need us sooner? Call (800) 576-1397.', 'ok');
          if (typeof window.gtag === 'function') window.gtag('event', 'call_me_request', { page_path: data.page });
        } else {
          say(res.error || 'That did not go through. Please call us at (800) 576-1397.', 'bad');
        }
      })
      .catch(function () { say('That did not go through. Please check your connection, or call us at (800) 576-1397.', 'bad'); })
      .then(function () { button.disabled = false; });
  });
})();
