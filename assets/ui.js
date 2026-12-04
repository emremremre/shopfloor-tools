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
    return Array.prototype.slice.call(form.querySelectorAll('input[id], select[id], textarea[id]'));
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
      if (f.hasAttribute('data-noshare') || f.tagName === 'TEXTAREA') return;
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

  /* Generated pages (sayfa_uret.py): the markup says what to read and where to write.
     <form class="calc-form" data-fn="name" data-results="res-x">  inputs by id, selects as text
       (data-num: as a number), textareas as text.
     [data-when="sel=a|b"]  shown only while select #sel has one of the values.
     select[data-fill="id1,id2"]  preset: the option value "v1,v2" fills those inputs.
     [data-out="key.path" data-d="2|m" data-u=" mm"]  result value; data-hide-empty hides it when blank.
     tbody[data-rows="key" data-cols="k:2,k2:m,k3:t"]  one row per item of a result array. */
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  function getPath(o, k) {
    var p = k.split('.');
    for (var i = 0; i < p.length; i++) {
      if (o === null || o === undefined) return undefined;
      o = o[p[i]];
    }
    return o;
  }

  function show(v, d, u) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v !== 'number') return String(v);
    if (!isFinite(v)) return '-';
    return (d === 'm' ? money(v) : fmt(v, d === null || d === undefined || d === '' ? 2 : Number(d))) + (u || '');
  }

  function renderInto(scope, r) {
    each(scope.querySelectorAll('[data-out]'), function (el) {
      var t = show(getPath(r, el.getAttribute('data-out')), el.getAttribute('data-d'), el.getAttribute('data-u'));
      if (el.hasAttribute('data-hide-empty')) { el.hidden = (t === ''); el.textContent = t; }
      else el.textContent = (t === '' ? '-' : t);
    });
    each(scope.querySelectorAll('tbody[data-rows]'), function (tb) {
      var rows = getPath(r, tb.getAttribute('data-rows')) || [];
      var cols = tb.getAttribute('data-cols').split(',');
      while (tb.firstChild) tb.removeChild(tb.firstChild);
      rows.forEach(function (row) {
        var tr = document.createElement('tr');
        cols.forEach(function (c) {
          var p = c.split(':'), v = row[p[0]], td = document.createElement('td');
          if (typeof v === 'number') td.className = 'n';
          td.textContent = show(v, p[1] === 't' ? null : p[1], p[2] ? ' ' + p[2] : '') || '-';
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
    });
  }

  function applyWhen(form) {
    each(form.querySelectorAll('[data-when]'), function (el) {
      var w = el.getAttribute('data-when').split('='), s = $(w[0]);
      el.hidden = !(s && w[1].split('|').indexOf(s.value) >= 0);
    });
  }

  function readForm(form) {
    var o = {};
    fieldsOf(form).forEach(function (f) {
      if (f.tagName === 'INPUT') o[f.id] = num(f.id);
      else if (f.tagName === 'SELECT') o[f.id] = f.hasAttribute('data-num') ? Number(f.value) : f.value;
      else o[f.id] = f.value;
    });
    return o;
  }

  function fillPreset(s) {
    var targets = s.getAttribute('data-fill').split(',');
    function pick() {
      if (s.value === '') return;
      var vals = s.value.split(',');
      targets.forEach(function (t, i) {
        var el = $(t);
        if (el && vals[i] !== undefined && vals[i] !== '') el.value = vals[i];
      });
    }
    // On the select itself, so it runs before the form recalculates ('input' comes first).
    s.addEventListener('input', pick);
    s.addEventListener('change', pick);
    targets.forEach(function (t) {
      var el = $(t);
      if (el) el.addEventListener('input', function () { s.value = ''; });
    });
  }

  // Returns { formId: run } so a page script can recalculate after changing a field.
  function auto() {
    var runs = {};
    each(document.querySelectorAll('select[data-fill]'), fillPreset);
    each(document.querySelectorAll('form.calc-form[data-fn]'), function (form) {
      var fn = ST.calc[form.getAttribute('data-fn')], box = $(form.getAttribute('data-results'));
      if (!fn || !box) return;
      var a = box.querySelector('.share a');
      runs[form.id] = page({
        form: form.id, results: box.id, share: a ? a.id : null,
        before: function () { applyWhen(form); },
        read: function () { return readForm(form); },
        calc: fn,
        render: function (r) { renderInto(box, r); }
      });
    });
    return runs;
  }

  ST.ui = { $: $, num: num, val: val, fmt: fmt, money: money, setText: setText, page: page, preset: preset,
    auto: auto, show: show, renderInto: renderInto };
})();
