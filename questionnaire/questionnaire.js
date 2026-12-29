/* Wedding questionnaire: one step at a time, saved on this device until sent.
   Without JavaScript the page shows every question at once and still sends. */
(function () {
  var KEY = 'quinn-wedding-questionnaire';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('quote-form'), page = document.querySelector('.quote');
  var steps = [].slice.call(form.querySelectorAll('.step'));
  var marks = [].slice.call(form.querySelectorAll('.progress li'));
  var status = $('quote-status');
  var step = 0, furthest = 0;

  var fields = function () {
    return [].filter.call(form.elements, function (el) { return el.name && el.name[0] !== '_'; });
  };
  var picked = function (name) {
    var el = form.querySelector('[name="' + name + '"]:checked');
    return el ? el.value : '';
  };

  /* Follow-up questions appear only when they apply */
  function reveal() {
    form.querySelectorAll('.reveal').forEach(function (box) {
      var rule = box.dataset.when.split('=');
      box.hidden = picked(rule[0]) !== rule[1];
    });
  }

  /* Drafts stay in this browser only, and are deleted once sent */
  function save() {
    var data = { step: step, furthest: furthest, values: {} };
    fields().forEach(function (el) {
      if (/radio|checkbox/.test(el.type)) {
        if (el.checked) (data.values[el.name] = data.values[el.name] || []).push(el.value);
      } else if (el.value) data.values[el.name] = el.value;
    });
    try { localStorage.setItem(KEY, JSON.stringify(data)); $('saved').hidden = false; } catch (e) {}
  }
  function restore() {
    var data;
    try { data = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!data || !data.values) return;
    fields().forEach(function (el) {
      var value = data.values[el.name];
      if (value === undefined) return;
      if (/radio|checkbox/.test(el.type)) el.checked = value.indexOf(el.value) > -1;
      else el.value = value;
    });
    furthest = Math.min(data.furthest || 0, steps.length - 1);
    step = Math.min(data.step || 0, furthest);
    $('saved').hidden = false;
  }
  function forget() { try { localStorage.removeItem(KEY); } catch (e) {} }

  function show(move) {
    furthest = Math.max(furthest, step);
    steps.forEach(function (el, i) { el.classList.toggle('off', i !== step); });
    marks.forEach(function (li, i) {
      li.className = i === step ? 'now' : i <= furthest ? 'past' : '';
      var button = li.querySelector('button');
      button.disabled = i > furthest;
      if (i === step) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
    });
    $('welcome').hidden = step > 0;
    $('back').hidden = step === 0;
    $('next').hidden = step === steps.length - 1;
    $('send').hidden = step !== steps.length - 1;
    status.textContent = '';
    if (move) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      steps[step].querySelector('h2').focus({ preventScroll: true });
    }
  }

  function clearError(el) {
    el.classList.remove('bad');
    el.removeAttribute('aria-invalid');
    var why = el.parentNode.querySelector('.why');
    if (why) why.remove();
  }
  function check(index) {
    var first = null;
    steps[index].querySelectorAll('input, textarea').forEach(function (el) {
      if (el.closest('.reveal[hidden]')) return;
      clearError(el);
      if (el.checkValidity()) return;
      el.classList.add('bad');
      el.setAttribute('aria-invalid', 'true');
      var why = document.createElement('span');
      why.className = 'why';
      why.textContent = el.validity.valueMissing ? 'I’ll need this to send your quote.'
        : el.type === 'email' ? 'Please check this email address.' : 'Please check this answer.';
      el.parentNode.appendChild(why);
      first = first || el;
    });
    if (first) first.focus();
    return !first;
  }
  function go(to) {
    if (to > step && !check(step)) return;
    step = to;
    show(true);
    save();
  }

  /* Turn the answers into an email that's easy to read: in order, no blanks */
  function tidy(el) {
    if (el.type === 'date') {
      var d = el.value.split('-');
      return new Date(d[0], d[1] - 1, d[2]).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    }
    if (el.type === 'time') {
      var t = el.value.split(':'), h = +t[0];
      return (h % 12 || 12) + ':' + t[1] + (h < 12 ? ' AM' : ' PM');
    }
    return el.value.trim();
  }
  function answers() {
    var data = new FormData(), lists = {};
    var name = $('q-name').value.trim(), partner = $('q-partner').value.trim();
    data.append('_subject', 'Wedding questionnaire: ' + name + (partner ? ' & ' + partner : '') + ($('q-date').value ? ', ' + tidy($('q-date')) : ''));
    data.append('_gotcha', form.elements._gotcha.value);
    fields().forEach(function (el) {
      if (el.closest('.reveal[hidden]') || !el.value.trim()) return;
      if (el.type === 'checkbox') {
        if (!lists[el.name]) {
          lists[el.name] = [].map.call(form.querySelectorAll('[name="' + el.name + '"]:checked'), function (c) { return c.value; });
          if (lists[el.name].length) data.append(el.name, lists[el.name].join(', '));
        }
      } else if (el.type !== 'radio' || el.checked) data.append(el.name, tidy(el));
    });
    return data;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (step < steps.length - 1) { go(step + 1); return; }
    for (var i = 0; i < steps.length; i++) {
      if (steps[i].querySelector(':invalid') && i !== step) { step = i; show(true); }
      if (!check(i)) return;
    }
    var send = $('send');
    send.disabled = true;
    status.className = 'form-status';
    status.textContent = 'Sending…';
    window.quinnSend('questionnaire', answers(), form.action)
      .then(function (result) {
        $('copy-sent').hidden = !result.replied;
        forget();
        form.hidden = true;
        $('welcome').hidden = true;
        $('thanks').hidden = false;
        window.scrollTo({ top: 0, behavior: 'instant' });
        $('thanks').querySelector('h2').focus({ preventScroll: true });
        if (window.quinnPetals) window.quinnPetals($('thanks').querySelector('.hand'));
      })
      .catch(function () {
        status.className = 'form-status is-error';
        status.textContent = 'Your answers weren’t sent, but they’re still saved here. Please try again, or text me at (949) 247-1973.';
      })
      .then(function () { send.disabled = false; });
  });

  form.addEventListener('input', function (event) {
    if (event.target.classList.contains('bad') && event.target.checkValidity()) clearError(event.target);
    if (event.target.name === 'DIY elements') {
      var none = form.querySelector('[name="DIY setup"][value="None"]');
      if (event.target.value === 'No') none.checked = true;
      else none.checked = false;
    }
    reveal();
    save();
  });
  $('next').addEventListener('click', function () { go(step + 1); });
  $('back').addEventListener('click', function () { go(step - 1); });
  marks.forEach(function (li, i) { li.querySelector('button').addEventListener('click', function () { go(i); }); });
  $('reset').addEventListener('click', function () {
    if (!window.confirm('Clear all your answers and start over?')) return;
    forget();
    form.reset();
    step = furthest = 0;
    reveal();
    show(true);
    $('saved').hidden = true;
  });

  form.noValidate = true;
  page.classList.add('stepped');
  restore();
  reveal();
  show(false);
})();
