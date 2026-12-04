/* Shopfloor Tools: rubber and seal calculators (O-ring groove, Shore hardness, cure time,
   compound phr, compression set, volume swell).
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js. */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out, isNum = B._h.isNum, hasErr = B._h.hasErr;

  var PSI_PER_MPA = 1 / 0.006894757293168361;

  function p1(v) { return (Math.round(v * 10) / 10).toFixed(1) + ' %'; }

  /* O-ring groove -------------------------------------------------------- */
  // Usual squeeze ranges (broad, general): [low, high, text]
  var SQUEEZE = {
    'static': [15, 30, 'a static radial seal'],
    'dynamic': [10, 20, 'a dynamic radial seal'],
    'face': [20, 30, 'a face seal']
  };

  // inp: { stype, d1 (ID), d2 (cross-section), h (gland depth), b (groove width), dg (diameter stretched onto, or null) }
  function oringGroove(inp) {
    var e = validate(inp, [['d1', { gt: 0 }], ['d2', { gt: 0 }], ['h', { gt: 0 }], ['b', { gt: 0 }]]);
    if (!Object.prototype.hasOwnProperty.call(SQUEEZE, inp.stype)) e.stype = 'Choose the seal type.';
    var dg = inp.dg, has = false;
    if (dg !== null && dg !== undefined) {
      if (!isNum(dg)) e.dg = 'Enter a number or leave it blank.';
      else if (!(dg > 0)) e.dg = 'Must be more than 0.';
      else has = true;
    }
    if (hasErr(e)) return out(e);
    var stretch = has ? (dg - inp.d1) / inp.d1 * 100 : null;
    // Volume stays the same: a stretched ring gets a thinner cross-section.
    var d2s = (has && dg > inp.d1) ? inp.d2 * Math.sqrt((inp.d1 + inp.d2) / (dg + inp.d2)) : inp.d2;
    var squeezeMm = d2s - inp.h;
    var squeeze = squeezeMm / d2s * 100;
    var ringArea = Math.PI * d2s * d2s / 4, grooveArea = inp.h * inp.b;
    var fill = ringArea / grooveArea * 100;
    var lim = SQUEEZE[inp.stype], range = lim[0] + ' to ' + lim[1] + ' %';

    var sq;
    if (squeeze <= 0) sq = 'No squeeze: the gland is deeper than the ring cross-section, so it will not seal.';
    else if (squeeze < lim[0]) sq = 'Squeeze ' + p1(squeeze) + ' is below the usual ' + range + ' for ' + lim[2] +
      ': it may leak at low pressure or in the cold.';
    else if (squeeze > lim[1]) sq = 'Squeeze ' + p1(squeeze) + ' is above the usual ' + range + ' for ' + lim[2] +
      ': more friction and compression set, and harder to fit.';
    else sq = 'Squeeze ' + p1(squeeze) + ' is inside the usual ' + range + ' for ' + lim[2] + '.';

    var fl;
    if (fill > 100) fl = 'Gland fill over 100 %: the ring does not fit in the groove. Make the groove wider or deeper.';
    else if (fill > 85) fl = 'Gland fill ' + p1(fill) + ' is over about 85 %: little room for swell and heat. Make the groove wider.';
    else fl = 'Gland fill ' + p1(fill) + ' leaves room for swell and heat (keep it under about 85 %).';

    var st = '';
    if (has && stretch <= 0) st = 'Not stretched: the ring inside diameter is not smaller than the groove diameter.';
    else if (has && stretch > 5) st = 'Stretch ' + p1(stretch) + ' is over about 5 %: the cross-section thins and the ring ages faster. Choose a larger inside diameter.';
    else if (has) st = 'Stretch ' + p1(stretch) + ' is within the usual limit of about 5 %.';

    return out(e, {
      stretch: stretch, d2s: d2s, squeezeMm: squeezeMm, squeeze: squeeze, ringArea: ringArea,
      grooveArea: grooveArea, fill: fill, od: inp.d1 + 2 * inp.d2,
      squeezeNote: sq, fillNote: fl, stretchNote: st
    });
  }

  /* Shore hardness ------------------------------------------------------- */
  // Empirical: log10 E (MPa) = 0.0235 S - 0.6403, S = Shore A, or Shore D + 50.
  function shoreLogE(sa) { return Math.pow(10, 0.0235 * sa - 0.6403); }
  // Gent's relation for Shore A, E in MPa (only below 100 Shore A).
  function shoreGentE(sa) { return 0.0981 * (56 + 7.62336 * sa) / (0.137505 * (254 - 2.54 * sa)); }

  // inp: { hv, hscale: 'A'|'D'|'IRHD' }
  function shoreHardness(inp) {
    var e = validate(inp, [['hv', { ge: 0, le: 100 }]]);
    var sc = inp.hscale;
    if (sc !== 'A' && sc !== 'D' && sc !== 'IRHD') e.hscale = 'Choose the scale.';
    if (hasErr(e)) return out(e);
    var sa = sc === 'D' ? inp.hv + 50 : inp.hv;   // on the Shore A footing
    var eLog = shoreLogE(sa);
    var fit = '';
    if (sa < 20 || sa > 135) fit = 'Outside the range the modulus fit covers (20 to 80 Shore A, 30 to 85 Shore D): treat the modulus as a rough guess.';
    else if (sa < 40) fit = 'Gent’s relation is less reliable below about 40 Shore A.';
    var scale = '';
    if (sa < 50) scale = 'Too soft for the Shore D scale: use Shore A or IRHD.';
    else if (sa < 70) scale = 'Below about 20 Shore D the D scale reads poorly: the Shore D value is only indicative.';
    else if (sa > 100) scale = 'Harder than the Shore A scale: only the Shore D value applies.';
    else if (sa > 90) scale = 'Above about 90 Shore A the A scale reads poorly: measure on Shore D.';
    return out(e, {
      sa: sa,
      shoreA: sa <= 100 ? sa : null,
      shoreD: sa >= 50 ? sa - 50 : null,
      irhd: sa <= 100 ? sa : null,
      eLog: eLog, eLogPsi: eLog * PSI_PER_MPA,
      eGent: (sa > 0 && sa < 100) ? shoreGentE(sa) : null,
      fitNote: fit, scaleNote: scale
    });
  }

  /* Rubber cure time ----------------------------------------------------- */
  // inp: { t90 (min at tref), tref, tmold (deg C), dt (deg C per doubling), thick (mm),
  //        alpha (mm2/s), tin (deg C start), within (K below mold temperature at the centre) }
  function rubberCureTime(inp) {
    var e = validate(inp, [['t90', { gt: 0 }], ['tref', { gt: 0, lt: 300 }], ['tmold', { gt: 0, lt: 300 }],
      ['dt', { gt: 0 }], ['thick', { gt: 0 }], ['alpha', { gt: 0 }], ['tin', { gt: -50, lt: 300 }],
      ['within', { gt: 0 }]]);
    if (!e.tin && !e.tmold && !e.within && !(inp.tin < inp.tmold - inp.within))
      e.tin = 'Must be below the mold temperature minus the margin.';
    if (hasErr(e)) return out(e);
    var factor = Math.pow(2, (inp.tref - inp.tmold) / inp.dt);
    var tCure = inp.t90 * factor;                                   // min
    var L = inp.thick;
    var lagS = L * L / (Math.PI * Math.PI * inp.alpha) *
      Math.log(4 / Math.PI * (inp.tmold - inp.tin) / inp.within);  // s
    var fo = inp.alpha * lagS / ((L / 2) * (L / 2));
    var shift = Math.abs(inp.tmold - inp.tref) > 20 ?
      'The doubling rule is rough over more than about 20 °C: run the rheometer at the mold temperature if you can.' : '';
    // Fo = 4 ln(X) / pi^2 depends only on the temperature ratio: it drops below 0.2 only when the
    // margin is a large part of the whole heat-up.
    var foNote = fo < 0.2 ? 'The centre target is far below the mold temperature: the one-term formula is rough here. Use a smaller margin.' : '';
    return out(e, {
      factor: factor, tCure: tCure, lagS: lagS, lagMin: lagS / 60, fo: fo,
      total: tCure + lagS / 60, shiftNote: shift, foNote: foNote
    });
  }

  /* Compound phr --------------------------------------------------------- */
  // Recipe text: one ingredient per line "name, phr, specific gravity[, price per kg]".
  function parseRecipe(text) {
    var lines = String(text === null || text === undefined ? '' : text).split(/\r?\n/), rows = [];
    for (var i = 0; i < lines.length; i++) {
      var s = lines[i].replace(/^\s+|\s+$/g, '');
      if (s === '' || s.charAt(0) === '#') continue;
      var p = s.split(/\s*[,;\t]\s*/), n = 'Line ' + (i + 1) + ': ';
      if (p.length < 3) return { err: n + 'write name, phr, specific gravity.' };
      var phr = p[1] === '' ? NaN : Number(p[1]), sg = p[2] === '' ? NaN : Number(p[2]);
      var price = (p.length > 3 && p[3] !== '') ? Number(p[3]) : null;
      if (!(isFinite(phr) && phr > 0)) return { err: n + 'phr must be a number above 0.' };
      if (!(isFinite(sg) && sg > 0)) return { err: n + 'specific gravity must be a number above 0.' };
      if (price !== null && !(isFinite(price) && price >= 0)) return { err: n + 'price must be a number.' };
      rows.push({ name: p[0] || ('Line ' + (i + 1)), phr: phr, sg: sg, price: price });
    }
    if (!rows.length) return { err: 'Enter at least one ingredient.' };
    return { rows: rows };
  }

  // inp: { recipe, bmode: 'kg'|'mixer', batch (kg), vol (L), fillf (%) }
  function compoundPhr(inp) {
    var e = {};
    var rec = parseRecipe(inp.recipe);
    if (rec.err) e.recipe = rec.err;
    if (inp.bmode === 'kg') validate(inp, [['batch', { gt: 0 }]], e);
    else if (inp.bmode === 'mixer') validate(inp, [['vol', { gt: 0 }], ['fillf', { gt: 0, le: 100 }]], e);
    else e.bmode = 'Choose how the batch is sized.';
    if (hasErr(e)) return out(e);
    var rows = rec.rows, total = 0, vol = 0, money = 0, priced = 0, missing = [], i;
    for (i = 0; i < rows.length; i++) {
      total += rows[i].phr;
      vol += rows[i].phr / rows[i].sg;
      if (rows[i].price !== null) { money += rows[i].phr * rows[i].price; priced++; } else missing.push(rows[i].name);
    }
    var sg = total / vol;
    var w = inp.bmode === 'kg' ? inp.batch : inp.vol * inp.fillf / 100 * sg;   // kg (1 L x SG = kg)
    var factor = w / total;
    var lines = rows.map(function (r) {
      return { name: r.name, phr: r.phr, kg: r.phr * factor, pct: r.phr / total * 100 };
    });
    var costKg = null, note = '';
    if (priced === rows.length) costKg = money / total;
    else if (priced > 0) note = 'No price for: ' + missing.join(', ') + '. Cost not worked out.';
    return out(e, {
      totalPhr: total, sg: sg, batchKg: w, batchL: w / sg, factor: factor, rows: lines,
      costKg: costKg, costL: costKg === null ? null : costKg * sg, batchCost: costKg === null ? null : costKg * w,
      priceNote: note
    });
  }

  /* Compression set and volume swell ------------------------------------- */
  // inp: { t0 original thickness, tn spacer, t1 after recovery }  (mm)
  function compressionSet(inp) {
    var e = validate(inp, [['t0', { gt: 0 }], ['tn', { gt: 0 }], ['t1', { gt: 0 }]]);
    if (!e.tn && !e.t0 && !(inp.tn < inp.t0)) e.tn = 'Must be less than the original thickness.';
    if (hasErr(e)) return out(e);
    var c = (inp.t0 - inp.t1) / (inp.t0 - inp.tn) * 100;
    var applied = (inp.t0 - inp.tn) / inp.t0 * 100;
    var note = '';
    if (inp.t1 > inp.t0) note = 'Thicker than at the start: the sample swelled, so the set reads below 0.';
    else if (inp.t1 < inp.tn) note = 'Thinner than the spacer: check the reading.';
    else if (applied < 20 || applied > 30) note = 'Most test methods compress by about 25 %: results at ' + p1(applied) +
      ' are not directly comparable with data sheets.';
    return out(e, { cset: c, recovery: 100 - c, applied: applied, deflection: inp.t0 - inp.tn,
      remaining: inp.t0 - inp.t1, csetNote: note });
  }

  // inp: { m1 air before, m2 water before, m3 air after, m4 water after }  (g)
  function volumeSwell(inp) {
    var e = validate(inp, [['m1', { gt: 0 }], ['m2', {}], ['m3', { gt: 0 }], ['m4', {}]]);
    if (!e.m1 && !e.m2 && !(inp.m1 - inp.m2 > 0)) e.m2 = 'Must be less than the mass in air.';
    if (!e.m3 && !e.m4 && !(inp.m3 - inp.m4 > 0)) e.m4 = 'Must be less than the mass in air.';
    if (hasErr(e)) return out(e);
    var v0 = inp.m1 - inp.m2, v1 = inp.m3 - inp.m4;   // cm3, water taken as 1 g/cm3
    var dv = (v1 - v0) / v0 * 100;
    return out(e, { dv: dv, dm: (inp.m3 - inp.m1) / inp.m1 * 100, v0: v0, v1: v1, rho0: inp.m1 / v0,
      rho1: inp.m3 / v1,
      swellNote: dv < 0 ? 'Negative swell: the fluid extracted plasticizer or other ingredients.' : '' });
  }

  var fns = {
    oringGroove: oringGroove, shoreHardness: shoreHardness, shoreLogE: shoreLogE, shoreGentE: shoreGentE,
    rubberCureTime: rubberCureTime, compoundPhr: compoundPhr, parseRecipe: parseRecipe,
    compressionSet: compressionSet, volumeSwell: volumeSwell
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
