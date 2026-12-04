/* Shopfloor Tools: small page helpers. Reads the form, shows errors, fills results. */
(function () {
  'use strict';
  var ST = window.ST = window.ST || {};

  function $(id) { return document.getElementById(id); }

  // Number from an input: null when blank, NaN when not a number.
  function num(id) {
    var el = $(id);
    if (!el) return null;
    if (el.validity && el.validity.badInput) return NaN;
    var s = String(el.value).trim();
    if (s === '') return null;
    var v = Number(s);
    return isFinite(v) ? v : NaN;
  }

  function val(id) { var el = $(id); return el ? el.value : null; }

  function fmt(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function money(v) { return fmt(v, Math.abs(v) < 1 ? 4 : 2); }

  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }

  function fieldsOf(form) {
    return Array.prototype.slice.call(form.querySelectorAll('input[id], select[id]'));
  }

  function errorEl(input) {
    var id = input.id + '-err', el = $(id);
    if (!el) {
      el = document.createElement('small');
      el.className = 'err';
      el.id = id;
      el.setAttribute('aria-live', 'polite');
      // Above the box: fields in a row are aligned at the bottom, so the message
      // does not push the neighbouring field down.
      input.insertAdjacentElement('beforebegin', el);
      var d = input.getAttribute('aria-describedby');
      input.setAttribute('aria-describedby', d ? d + ' ' + id : id);
    }
    return el;
  }

  function showErrors(form, errors) {
    fieldsOf(form).forEach(function (f) {
      var msg = errors[f.id];
      if (msg) {
        f.setAttribute('aria-invalid', 'true');
        errorEl(f).textContent = msg;
      } else {
        f.removeAttribute('aria-invalid');
        var e = $(f.id + '-err');
        if (e) e.textContent = '';
      }
    });
  }

  var prefilled = false;
  function prefill() {
    if (prefilled || !window.URLSearchParams) return;
    prefilled = true;
    var q = new URLSearchParams(window.location.search);
    q.forEach(function (v, k) {
      var el = $(k);
      if (!el || !el.closest || !el.closest('form.calc-form')) return;
      if (el.tagName === 'SELECT') {
        for (var i = 0; i < el.options.length; i++) {
          if (el.options[i].value === v) { el.value = v; break; }
        }
      } else if (el.tagName === 'INPUT' && (v === '' || isFinite(Number(v)))) {
        el.value = v;
      }
    });
  }

  function linkFor(form) {
    var q = [];
    fieldsOf(form).forEach(function (f) {
      if (f.hasAttribute('data-noshare')) return;
      if (f.closest('[hidden]')) return;
      if (f.value !== '') q.push(encodeURIComponent(f.id) + '=' + encodeURIComponent(f.value));
    });
    var file = window.location.pathname.split('/').pop() || '';
    return file + '?' + q.join('&');
  }

  // o: { form, results, share, before(), read(), calc(input), render(result, input) }
  function page(o) {
    prefill();
    var form = $(o.form), box = $(o.results);
    function run() {
      if (o.before) o.before();
      var input = o.read();
      var r = o.calc(input);
      showErrors(form, r.errors);
      var bad = !r.result;
      box.classList.toggle('stale', bad);
      var note = box.querySelector('.fix');
      if (note) note.hidden = !bad;
      if (!bad) o.render(r.result, input);
      if (o.share) { var a = $(o.share); if (a) a.setAttribute('href', linkFor(form)); }
    }
    form.addEventListener('input', run);
    form.addEventListener('change', run);
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    run();
    return run;
  }

  // A select that fills another input (material presets). Picking "custom" leaves it alone;
  // typing into the target switches the select back to custom.
  function preset(selectId, targetId, onPick) {
    var s = $(selectId), t = $(targetId);
    if (!s || !t) return;
    // On the select itself, so it runs before the form recalculates ('input' comes first).
    function pick() { if (s.value !== '') { t.value = s.value; if (onPick) onPick(s); } }
    s.addEventListener('input', pick);
    s.addEventListener('change', pick);
    t.addEventListener('input', function () { s.value = ''; });
  }

  ST.ui = { $: $, num: num, val: val, fmt: fmt, money: money, setText: setText, page: page, preset: preset };
})();
