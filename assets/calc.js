/* Shopfloor Tools: calculation functions.
   Pure functions, no page access. Each takes a plain object of numbers and
   returns { errors: {fieldId: message}, result: {...} or null }.
   The same file is loaded by the pages and by test_formul.py (through node). */
(function (root) {
  'use strict';

  var MPA_PER = { MPa: 1, bar: 0.1, psi: 0.006894757293168361, kgfcm2: 0.0980665 };
  var M2_PER = { cm2: 1e-4, mm2: 1e-6, in2: 6.4516e-4 };
  var N_PER_TONNE_F = 9806.65;          // metric tonne-force
  var N_PER_US_TON_F = 8896.443230521;  // US short ton-force, 2000 lbf

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function hasErr(e) {
    for (var k in e) { if (Object.prototype.hasOwnProperty.call(e, k)) return true; }
    return false;
  }

  // rules: [[field, {gt, ge, lt, le, int}], ...]
  function validate(input, rules, errors) {
    errors = errors || {};
    for (var i = 0; i < rules.length; i++) {
      var f = rules[i][0], r = rules[i][1] || {}, v = input[f];
      if (errors[f]) continue;
      if (!isNum(v)) { errors[f] = 'Enter a number.'; continue; }
      if (r.int && Math.round(v) !== v) { errors[f] = 'Enter a whole number.'; continue; }
      if (r.gt !== undefined && !(v > r.gt)) { errors[f] = 'Must be more than ' + r.gt + '.'; continue; }
      if (r.ge !== undefined && !(v >= r.ge)) { errors[f] = 'Must be ' + r.ge + ' or more.'; continue; }
      if (r.lt !== undefined && !(v < r.lt)) { errors[f] = 'Must be less than ' + r.lt + '.'; continue; }
      if (r.le !== undefined && !(v <= r.le)) { errors[f] = 'Must be ' + r.le + ' or less.'; continue; }
    }
    return errors;
  }

  function out(errors, result) {
    return hasErr(errors) ? { errors: errors, result: null } : { errors: {}, result: result };
  }

  function roundUp(v, step) { return Math.ceil(v / step - 1e-9) * step; }

  /* 1. Mold shrinkage ---------------------------------------------------- */

  function shrinkFactor(s, basis) {
    return basis === 'mold' ? 1 / (1 - s / 100) : 1 + s / 100;
  }

  // inp: { shrink, basis: 'part'|'mold', dims: [number|null, ...] }  (fields d1..dN)
  function shrinkage(inp) {
    var e = validate(inp, [['shrink', { ge: 0, le: 15 }]]);
    if (inp.basis !== 'part' && inp.basis !== 'mold') e.basis = 'Choose how the shrink is defined.';
    var dims = inp.dims || [], any = false, i;
    for (i = 0; i < dims.length; i++) {
      var v = dims[i];
      if (v === null || v === undefined) continue;
      any = true;
      if (!isNum(v)) e['d' + (i + 1)] = 'Enter a number.';
      else if (!(v > 0)) e['d' + (i + 1)] = 'Must be more than 0.';
    }
    if (!any && !e.d1) e.d1 = 'Enter at least one part dimension.';
    if (hasErr(e)) return out(e);
    var f = shrinkFactor(inp.shrink, inp.basis), rows = [];
    for (i = 0; i < dims.length; i++) {
      if (dims[i] === null || dims[i] === undefined) continue;
      rows.push({ n: i + 1, part: dims[i], mold: dims[i] * f, diff: dims[i] * (f - 1) });
    }
    return out(e, { factor: f, rows: rows });
  }

  // inp: { tmold, tpart }  measured shrink after a tryout
  function shrinkTryout(inp) {
    var e = validate(inp, [['tmold', { gt: 0 }], ['tpart', { gt: 0 }]]);
    if (hasErr(e)) return out(e);
    var d = inp.tmold - inp.tpart;
    return out(e, { diff: d, onPart: d / inp.tpart * 100, onMold: d / inp.tmold * 100 });
  }

  /* 2. Multi-cavity layout ----------------------------------------------- */

  function fitAlong(len, c, gap, ring, margin) {
    var free = len - 2 * margin - 2 * ring - c;
    if (free < -1e-9) return 0;
    return Math.floor(free / (c + gap) + 1e-9) + 1;
  }

  // inp: { shape: 'round'|'rect', lx, ly, shrink, land, groove, steel, margin, count, step, pw, ph }
  function cavityLayout(inp) {
    var round = inp.shape === 'round';
    var rules = [['lx', { gt: 0 }]];
    if (!round) rules.push(['ly', { gt: 0 }]);
    rules.push(['shrink', { ge: 0, le: 15 }], ['land', { ge: 0 }], ['groove', { ge: 0 }], ['steel', { ge: 0 }],
      ['margin', { ge: 0 }], ['count', { int: true, ge: 1, le: 400 }], ['step', { gt: 0 }]);
    var e = validate(inp, rules);
    var pwSet = inp.pw !== null && inp.pw !== undefined, phSet = inp.ph !== null && inp.ph !== undefined;
    if (pwSet || phSet) validate(inp, [['pw', { gt: 0 }], ['ph', { gt: 0 }]], e);
    if (hasErr(e)) return out(e);

    var f = 1 + inp.shrink / 100;
    var cx = inp.lx * f, cy = (round ? inp.lx : inp.ly) * f;
    var gap = Math.max(inp.steel, 2 * inp.land + inp.groove);
    var ring = inp.land + inp.groove;
    var n = inp.count, opts = [], seen = {};
    for (var c = 1; c <= n; c++) {
      var r = Math.ceil(n / c);
      if ((c - 1) * r >= n) continue;               // a whole column would be empty
      var ax = (c - 1) * (cx + gap) + cx + 2 * ring;
      var ay = (r - 1) * (cy + gap) + cy + 2 * ring;
      var px = ax + 2 * inp.margin, py = ay + 2 * inp.margin;
      var key = Math.min(px, py).toFixed(4) + '/' + Math.max(px, py).toFixed(4);
      if (seen[key]) continue;
      seen[key] = 1;
      opts.push({ cols: c, rows: r, positions: c * r, empty: c * r - n, arrayX: ax, arrayY: ay,
        plateX: px, plateY: py, plateXr: roundUp(px, inp.step), plateYr: roundUp(py, inp.step) });
    }
    opts.sort(function (a, b) {
      var d = Math.max(a.plateX, a.plateY) - Math.max(b.plateX, b.plateY);
      if (Math.abs(d) > 1e-9) return d;
      d = a.plateX * a.plateY - b.plateX * b.plateY;
      if (Math.abs(d) > 1e-9) return d;
      return a.empty - b.empty;
    });

    var areaCav = round ? Math.PI * Math.pow(cx / 2 + inp.land, 2) : (cx + 2 * inp.land) * (cy + 2 * inp.land);
    var res = { factor: f, cx: cx, cy: cy, gap: gap, ring: ring, pitchX: cx + gap, pitchY: cy + gap,
      best: opts[0], options: opts.slice(0, 6), areaCavMm2: areaCav, areaTotalCm2: areaCav * n / 100, fit: null };

    if (pwSet && phSet) {
      var a1 = fitAlong(inp.pw, cx, gap, ring, inp.margin), b1 = fitAlong(inp.ph, cy, gap, ring, inp.margin);
      var a2 = fitAlong(inp.pw, cy, gap, ring, inp.margin), b2 = fitAlong(inp.ph, cx, gap, ring, inp.margin);
      res.fit = { asEntered: { cols: a1, rows: b1, count: a1 * b1 }, turned: { cols: a2, rows: b2, count: a2 * b2 } };
      res.fit.best = res.fit.turned.count > res.fit.asEntered.count ? 'turned' : 'asEntered';
      res.fit.max = Math.max(a1 * b1, a2 * b2);
    }
    return out(e, res);
  }

  /* 3. Compression press tonnage ----------------------------------------- */

  // inp: { mode: 'cav'|'area', area, aunit, n, shape, d, w, land, p, punit, margin }
  function pressTonnage(inp) {
    var cav = inp.mode === 'cav';
    var rules = [];
    if (cav) {
      rules.push(['n', { int: true, ge: 1 }], ['d', { gt: 0 }]);
      if (inp.shape === 'rect') rules.push(['w', { gt: 0 }]);
      rules.push(['land', { ge: 0 }]);
    } else {
      rules.push(['area', { gt: 0 }]);
    }
    rules.push(['p', { gt: 0 }], ['margin', { ge: 0, le: 200 }]);
    var e = validate(inp, rules);
    if (!MPA_PER[inp.punit]) e.punit = 'Choose a pressure unit.';
    if (!cav && !M2_PER[inp.aunit]) e.aunit = 'Choose an area unit.';
    if (hasErr(e)) return out(e);

    var areaM2, perCavMm2 = null;
    if (cav) {
      perCavMm2 = inp.shape === 'rect'
        ? (inp.d + 2 * inp.land) * (inp.w + 2 * inp.land)
        : Math.PI * Math.pow(inp.d / 2 + inp.land, 2);
      areaM2 = perCavMm2 * inp.n * 1e-6;
    } else {
      areaM2 = inp.area * M2_PER[inp.aunit];
    }
    var pMPa = inp.p * MPA_PER[inp.punit];
    var N = areaM2 * pMPa * 1e6;
    var k = 1 + inp.margin / 100;
    return out(e, {
      areaCm2: areaM2 * 1e4, areaIn2: areaM2 / M2_PER.in2,
      perCavCm2: perCavMm2 === null ? null : perCavMm2 / 100,
      pMPa: pMPa, pPsi: pMPa / MPA_PER.psi,
      kN: N / 1000, tf: N / N_PER_TONNE_F, ton: N / N_PER_US_TON_F,
      withKN: N * k / 1000, withTf: N * k / N_PER_TONNE_F, withTon: N * k / N_PER_US_TON_F
    });
  }

  /* 4. Molded part cost from cycle --------------------------------------- */

  // inp: { weight, waste, matprice, cav, cycle, mrate, ops, lrate, oee, scrap,
  //        qty, setuph, setuprate, sec, mold, amort, overhead, margin }
  function partCost(g) {
    var e = validate(g, [['weight', { gt: 0 }], ['waste', { ge: 0 }], ['matprice', { ge: 0 }],
      ['cav', { int: true, ge: 1 }], ['cycle', { gt: 0 }], ['mrate', { ge: 0 }], ['ops', { ge: 0 }],
      ['lrate', { ge: 0 }], ['oee', { gt: 0, le: 100 }], ['scrap', { ge: 0, lt: 100 }],
      ['qty', { int: true, ge: 1 }], ['setuph', { ge: 0 }], ['setuprate', { ge: 0 }], ['sec', { ge: 0 }],
      ['mold', { ge: 0 }], ['amort', { ge: 0 }], ['overhead', { ge: 0, le: 500 }], ['margin', { ge: 0, lt: 100 }]]);
    if (!e.mold && !e.amort && g.mold > 0 && g.amort === 0) {
      e.amort = 'Enter the parts the mold cost is spread over, or set the mold cost to 0.';
    }
    if (hasErr(e)) return out(e);

    var y = 1 - g.scrap / 100, oee = g.oee / 100, h = g.cycle / 3600;
    var mat = (g.weight + g.waste / g.cav) / 1000 * g.matprice / y;
    var mach = g.mrate * h / g.cav / oee / y;
    var lab = g.ops * g.lrate * h / g.cav / oee / y;
    var setup = g.setuph * g.setuprate / g.qty;
    var tool = g.amort > 0 ? g.mold / g.amort : 0;
    var mfg = mat + mach + lab + setup + g.sec + tool;
    var total = mfg * (1 + g.overhead / 100);
    var price = total / (1 - g.margin / 100);
    var partsH = 3600 / g.cycle * oee * g.cav * y;
    return out(e, {
      mat: mat, mach: mach, lab: lab, setup: setup, sec: g.sec, tool: tool, mfg: mfg,
      overheadCost: total - mfg, total: total, price: price, per1000: price * 1000,
      partsH: partsH, orderH: g.qty / partsH + g.setuph,
      kgOrder: g.qty / y * (g.weight + g.waste / g.cav) / 1000
    });
  }

  /* 5. CNC shop rate and job quote --------------------------------------- */

  // inp: { price, residual, years, interest, space, maint, kw, load, kwh, tools,
  //        shifts, hshift, days, util, labour, mpo, overhead }
  function shopRate(g) {
    var e = validate(g, [['price', { ge: 0 }], ['residual', { ge: 0, le: 100 }], ['years', { gt: 0 }],
      ['interest', { ge: 0, le: 50 }], ['space', { ge: 0 }], ['maint', { ge: 0 }], ['kw', { ge: 0 }],
      ['load', { ge: 0, le: 100 }], ['kwh', { ge: 0 }], ['tools', { ge: 0 }], ['shifts', { gt: 0, le: 4 }],
      ['hshift', { gt: 0, le: 24 }], ['days', { gt: 0, le: 366 }], ['util', { gt: 0, le: 100 }],
      ['labour', { ge: 0 }], ['mpo', { gt: 0 }], ['overhead', { ge: 0, le: 500 }]]);
    if (!e.shifts && !e.hshift && g.shifts * g.hshift > 24) {
      e.hshift = 'Shifts x hours per shift cannot be more than 24.';
    }
    if (hasErr(e)) return out(e);

    var resale = g.price * g.residual / 100;
    var dep = (g.price - resale) / g.years;
    var interest = (g.price + resale) / 2 * g.interest / 100;
    var fixed = dep + interest + g.space + g.maint;
    var hours = g.shifts * g.hshift * g.days * g.util / 100;
    var fixedH = fixed / hours;
    var powerH = g.kw * g.load / 100 * g.kwh;
    var machineH = fixedH + powerH + g.tools;
    var labourH = g.labour / g.mpo;
    var direct = machineH + labourH;
    var rate = direct * (1 + g.overhead / 100);
    return out(e, {
      dep: dep, interest: interest, fixed: fixed, hours: hours, fixedH: fixedH, powerH: powerH,
      toolsH: g.tools, machineH: machineH, labourH: labourH, direct: direct,
      overheadH: rate - direct, rate: rate
    });
  }

  // inp: { qrate, qsetup, qprog, qprograte, qcycle, qqty, qmat, qtool, qout, qscrap, qmargin }
  function jobQuote(g) {
    var e = validate(g, [['qrate', { ge: 0 }], ['qsetup', { ge: 0 }], ['qprog', { ge: 0 }],
      ['qprograte', { ge: 0 }], ['qcycle', { gt: 0 }], ['qqty', { int: true, ge: 1 }], ['qmat', { ge: 0 }],
      ['qtool', { ge: 0 }], ['qout', { ge: 0 }], ['qscrap', { ge: 0, lt: 100 }], ['qmargin', { ge: 0, lt: 100 }]]);
    if (hasErr(e)) return out(e);

    function at(q) {
      var started = q / (1 - g.qscrap / 100);
      var runH = started * g.qcycle / 60;
      var setup = g.qsetup * g.qrate;
      var prog = g.qprog * g.qprograte;
      var run = runH * g.qrate;
      var mat = started * g.qmat;
      var outside = q * g.qout;
      var cost = setup + prog + run + mat + outside + g.qtool;
      var price = cost / (1 - g.qmargin / 100);
      return { qty: q, started: started, runH: runH, machineH: g.qsetup + runH, setup: setup, prog: prog,
        run: run, mat: mat, outside: outside, tool: g.qtool, cost: cost, price: price, perPart: price / q };
    }
    var qs = [1, 10, 100, 1000];
    if (qs.indexOf(g.qqty) < 0) qs.push(g.qqty);
    qs.sort(function (a, b) { return a - b; });
    return out(e, { job: at(g.qqty), breaks: qs.map(at) });
  }

  var calc = {
    shrinkFactor: shrinkFactor, shrinkage: shrinkage, shrinkTryout: shrinkTryout,
    cavityLayout: cavityLayout, pressTonnage: pressTonnage, partCost: partCost,
    shopRate: shopRate, jobQuote: jobQuote,
    units: { MPA_PER: MPA_PER, M2_PER: M2_PER, N_PER_TONNE_F: N_PER_TONNE_F, N_PER_US_TON_F: N_PER_US_TON_F },
    // shared helpers for the group files (calc-*.js)
    _h: { validate: validate, out: out, isNum: isNum, hasErr: hasErr, roundUp: roundUp }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = calc;
  else { root.ST = root.ST || {}; root.ST.calc = calc; }
})(this);
