/* Shopfloor Tools: machining and metalwork calculators (milling and turning speeds and feeds,
   tap drill, bolt circle, material weight, sheet metal bend allowance).
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js. */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out, isNum = B._h.isNum, hasErr = B._h.hasErr;

  var FT_PER_M = 3.280839895013123;   // 1 m = 3.2808 ft
  var MM_PER_IN = 25.4;

  function blank(v) { return v === null || v === undefined || v === ''; }

  // Optional positive number: blank is fine.
  function optPositive(inp, f, e) {
    var v = inp[f];
    if (blank(v)) return;
    if (!isNum(v)) e[f] = 'Enter a number or leave blank.';
    else if (!(v > 0)) e[f] = 'Must be more than 0.';
  }

  // Spindle speed from cutting speed, capped by an optional spindle limit.
  function spindle(vc, dia, nmax) {
    var n = 1000 * vc / (Math.PI * dia), capped = false;
    if (!blank(nmax) && n > nmax) { n = nmax; capped = true; }
    return { n: n, vcReal: Math.PI * dia * n / 1000, capped: capped };
  }

  /* 1. Milling speeds and feeds ----------------------------------------- */

  // Average chip thickness for a square shoulder cutter (entering angle 90 deg),
  // radial width ae on a cutter of diameter D: hm = 2 ae fz / (D phi), phi = engagement angle in radians.
  // Full slot (ae = D) gives 2 fz / pi; light cuts give about fz * sqrt(ae / D).
  function millChip(fz, ae, dia) {
    var phi = Math.acos(1 - 2 * ae / dia);
    return 2 * ae * fz / (dia * phi);
  }

  // inp: { dia, z, vc, fz, ap, ae, kc1, mc, eta, nmax (optional) }
  function millingSpeedsFeeds(inp) {
    var e = validate(inp, [['dia', { gt: 0 }], ['z', { ge: 1, int: true }], ['vc', { gt: 0 }], ['fz', { gt: 0 }],
      ['ap', { gt: 0 }], ['ae', { gt: 0 }], ['kc1', { gt: 0 }], ['mc', { ge: 0, lt: 1 }], ['eta', { gt: 0, le: 100 }]]);
    if (!e.ae && !e.dia && inp.ae > inp.dia) e.ae = 'Cannot be more than the tool diameter.';
    optPositive(inp, 'nmax', e);
    if (hasErr(e)) return out(e);
    var s = spindle(inp.vc, inp.dia, inp.nmax);
    var vf = inp.fz * inp.z * s.n;                       // mm/min
    var mrr = inp.ap * inp.ae * vf / 1000;               // cm3/min
    var hm = millChip(inp.fz, inp.ae, inp.dia);          // mm
    var kc = inp.kc1 * Math.pow(hm, -inp.mc);            // N/mm2
    var pc = inp.ap * inp.ae * vf * kc / 60e6;           // kW at the cutter
    var note = '';
    if (s.capped) note = 'Spindle limit reached: the speed is the maximum and the real cutting speed is lower than entered.';
    else if (inp.ae < inp.dia / 2 && hm < 0.5 * inp.fz) note = 'Light radial cut: the real chip is much thinner than the feed per tooth. The feed can usually go up.';
    return out(e, {
      rpm: s.n, vcReal: s.vcReal, vf: vf, sfm: s.vcReal * FT_PER_M, ipt: inp.fz / MM_PER_IN, ipm: vf / MM_PER_IN,
      hm: hm, kc: kc, mrr: mrr, pc: pc, pmotor: pc / (inp.eta / 100), torque: pc * 1000 * 60 / (2 * Math.PI * s.n),
      note: note
    });
  }

  /* 2. Turning speeds and feeds ----------------------------------------- */

  // inp: { dia, vc, f, ap, r, len, kc1, mc, eta, nmax (optional) }
  function turningSpeedsFeeds(inp) {
    var e = validate(inp, [['dia', { gt: 0 }], ['vc', { gt: 0 }], ['f', { gt: 0 }], ['ap', { gt: 0 }],
      ['r', { gt: 0 }], ['len', { gt: 0 }], ['kc1', { gt: 0 }], ['mc', { ge: 0, lt: 1 }], ['eta', { gt: 0, le: 100 }]]);
    if (!e.ap && !e.dia && inp.ap >= inp.dia / 2) e.ap = 'Must be less than half the diameter.';
    optPositive(inp, 'nmax', e);
    if (hasErr(e)) return out(e);
    var s = spindle(inp.vc, inp.dia, inp.nmax);
    var vf = inp.f * s.n;                                // mm/min
    var tmin = inp.len / vf;                             // min
    var mrr = s.vcReal * inp.ap * inp.f;                 // cm3/min (m/min x mm x mm)
    var kc = inp.kc1 * Math.pow(inp.f, -inp.mc);         // chip thickness = feed at 90 deg entering angle
    var pc = s.vcReal * inp.ap * inp.f * kc / 60000;     // kW
    var note = '';
    if (s.capped) note = 'Spindle limit reached: the speed is the maximum and the real cutting speed is lower than entered.';
    else if (inp.f > inp.r) note = 'Feed is larger than the nose radius: the finish formula is only a rough guide here.';
    return out(e, {
      rpm: s.n, vcReal: s.vcReal, vf: vf, tmin: tmin, tsec: tmin * 60, mrr: mrr, kc: kc, pc: pc,
      pmotor: pc / (inp.eta / 100), sfm: s.vcReal * FT_PER_M, ipr: inp.f / MM_PER_IN,
      rt: inp.f * inp.f / (8 * inp.r) * 1000, ra: inp.f * inp.f / (32 * inp.r) * 1000, note: note
    });
  }

  /* 3. Tap drill size ----------------------------------------------------- */

  function gcd(a, b) { return b ? gcd(b, a % b) : a; }

  function fraction64(v) {
    var n = Math.round(v * 64), whole = Math.floor(n / 64), rest = n - whole * 64;
    if (rest === 0) return whole + '"';
    var g = gcd(rest, 64), frac = (rest / g) + '/' + (64 / g);
    return (whole ? whole + ' ' : '') + frac + '"';
  }

  // inp: { unit: 'mm'|'in', d, p (mm), dIn, tpi, kind: 'cut'|'form', pct, have (optional, in the unit) }
  function tapDrillSize(inp) {
    var e = {}, metric = inp.unit === 'mm';
    if (inp.unit !== 'mm' && inp.unit !== 'in') e.unit = 'Choose metric or inch.';
    if (metric) {
      validate(inp, [['d', { gt: 0 }], ['p', { gt: 0 }]], e);
      if (!e.d && !e.p && inp.p >= inp.d / 2) e.p = 'Pitch looks too large for this diameter.';
    } else if (inp.unit === 'in') {
      validate(inp, [['dIn', { gt: 0 }], ['tpi', { gt: 0 }]], e);
      if (!e.dIn && !e.tpi && 1 / inp.tpi >= inp.dIn / 2) e.tpi = 'Too few threads per inch for this diameter.';
    }
    if (inp.kind !== 'cut' && inp.kind !== 'form') e.kind = 'Choose the tap type.';
    validate(inp, [['pct', { ge: 30, le: 100 }]], e);
    optPositive(inp, 'have', e);
    if (hasErr(e)) return out(e);
    var D = metric ? inp.d : inp.dIn, P = metric ? inp.p : 1 / inp.tpi;
    if (!blank(inp.have) && inp.have >= D) return out({ have: 'Must be smaller than the tap size.' });
    var cut = inp.kind === 'cut';
    function drillFor(pct) { return cut ? D - pct / 100 * 1.299 * P : D - 0.0068 * pct * P; }
    function pctFor(drill) { return cut ? (D - drill) / (1.299 * P) * 100 : (D - drill) / (0.0068 * P); }
    var ideal = drillFor(inp.pct);
    var near = metric ? Math.round(ideal * 10) / 10 : Math.round(ideal * 64) / 64;
    var pctNear = pctFor(near);
    var note = '';
    if (cut && pctNear > 85) note = 'Over about 80 % thread the tap load rises fast and the thread gets little stronger.';
    else if (pctNear < 50) note = 'Under about 50 % thread is weak. Use a smaller drill unless the material is very hard.';
    return out(e, {
      ideal: ideal, idealMm: metric ? ideal : ideal * MM_PER_IN, idealIn: metric ? ideal / MM_PER_IN : ideal,
      near: near, nearMm: metric ? near : near * MM_PER_IN, nearIn: metric ? near / MM_PER_IN : near,
      nearFrac: metric ? '' : fraction64(near), pctNear: pctNear, havePct: blank(inp.have) ? null : pctFor(inp.have),
      minor: D - 1.082532 * P, minorMm: (D - 1.082532 * P) * (metric ? 1 : MM_PER_IN),
      minorIn: (D - 1.082532 * P) / (metric ? MM_PER_IN : 1), pitch: P, note: note
    });
  }

  /* 4. Bolt circle -------------------------------------------------------- */

  function clean(v) { return Math.abs(v) < 1e-9 ? 0 : v; }

  // inp: { pcd, n, start (deg from +X), cx, cy, dir: 'ccw'|'cw' }
  function boltCircle(inp) {
    var e = validate(inp, [['pcd', { gt: 0 }], ['n', { ge: 2, le: 360, int: true }], ['start', {}], ['cx', {}], ['cy', {}]]);
    if (inp.dir !== 'ccw' && inp.dir !== 'cw') e.dir = 'Choose the direction.';
    if (hasErr(e)) return out(e);
    var step = 360 / inp.n, sign = inp.dir === 'cw' ? -1 : 1, r = inp.pcd / 2, rows = [];
    for (var i = 0; i < inp.n; i++) {
      var ang = inp.start + sign * i * step;
      var norm = ((ang % 360) + 360) % 360;
      var rad = ang * Math.PI / 180;
      rows.push({ hole: i + 1, ang: clean(norm), x: clean(inp.cx + r * Math.cos(rad)), y: clean(inp.cy + r * Math.sin(rad)) });
    }
    return out(e, { step: step, chord: inp.pcd * Math.sin(Math.PI / inp.n), arc: Math.PI * inp.pcd / inp.n, rows: rows });
  }

  /* 5. Material weight ---------------------------------------------------- */

  var SHAPES = {
    plate: [['w', { gt: 0 }], ['t', { gt: 0 }]],
    round: [['d', { gt: 0 }]],
    tube: [['od', { gt: 0 }], ['wall', { gt: 0 }]],
    hex: [['af', { gt: 0 }]],
    square: [['a', { gt: 0 }]]
  };

  // inp: { shape, w, t, d, od, wall, af, a, len (mm), qty, dens (g/cm3), price (optional, per kg) }
  function materialWeight(inp) {
    var e = {};
    if (!SHAPES[inp.shape]) e.shape = 'Choose a shape.';
    else validate(inp, SHAPES[inp.shape], e);
    validate(inp, [['len', { gt: 0 }], ['qty', { ge: 1, int: true }], ['dens', { gt: 0, le: 25 }]], e);
    if (inp.shape === 'tube' && !e.od && !e.wall && inp.wall >= inp.od / 2) e.wall = 'Must be less than half the outside diameter.';
    if (!blank(inp.price)) {
      if (!isNum(inp.price)) e.price = 'Enter a number or leave blank.';
      else if (inp.price < 0) e.price = 'Cannot be negative.';
    }
    if (hasErr(e)) return out(e);
    var A;                                                    // cross-section, mm2
    if (inp.shape === 'plate') A = inp.w * inp.t;
    else if (inp.shape === 'round') A = Math.PI / 4 * inp.d * inp.d;
    else if (inp.shape === 'tube') { var id = inp.od - 2 * inp.wall; A = Math.PI / 4 * (inp.od * inp.od - id * id); }
    else if (inp.shape === 'hex') A = Math.sqrt(3) / 2 * inp.af * inp.af;
    else A = inp.a * inp.a;
    var vol = A * inp.len / 1000;                             // cm3
    var kgPiece = vol * inp.dens / 1000;
    var kgTotal = kgPiece * inp.qty;
    var priced = !blank(inp.price);
    return out(e, {
      area: A, kgm: A * inp.dens / 1000, vol: vol, kgPiece: kgPiece, kgTotal: kgTotal,
      lbPiece: kgPiece / 0.45359237, costPiece: priced ? kgPiece * inp.price : null,
      costTotal: priced ? kgTotal * inp.price : null
    });
  }

  /* 6. Sheet metal bend allowance ----------------------------------------- */

  function bendParts(t, r, angle, k) {
    var ba = Math.PI / 180 * angle * (r + k * t);
    var ossb = Math.tan(angle / 2 * Math.PI / 180) * (r + t);
    return { ba: ba, ossb: ossb, bd: 2 * ossb - ba };
  }

  // inp: { t, r, angle (bend angle, 90 for an L), k, l1, l2 (flanges to the outside, mm) }
  function bendAllowance(inp) {
    var e = validate(inp, [['t', { gt: 0 }], ['r', { ge: 0 }], ['angle', { gt: 0, lt: 180 }], ['k', { ge: 0, le: 0.5 }],
      ['l1', { gt: 0 }], ['l2', { gt: 0 }]]);
    if (hasErr(e)) return out(e);
    var b = bendParts(inp.t, inp.r, inp.angle, inp.k);
    if (inp.l1 <= b.ossb) e.l1 = 'Shorter than the bend itself.';
    if (inp.l2 <= b.ossb) e.l2 = 'Shorter than the bend itself.';
    if (hasErr(e)) return out(e);
    return out(e, {
      ba: b.ba, ossb: b.ossb, bd: b.bd, flat: inp.l1 + inp.l2 - b.bd,
      flat1: inp.l1 - b.ossb, flat2: inp.l2 - b.ossb, included: 180 - inp.angle
    });
  }

  // K-factor back from a test bend. inp: { kt, kr, ka, kl1, kl2, kflat }
  function kFactorFromBend(inp) {
    var e = validate(inp, [['kt', { gt: 0 }], ['kr', { ge: 0 }], ['ka', { gt: 0, lt: 180 }], ['kl1', { gt: 0 }],
      ['kl2', { gt: 0 }], ['kflat', { gt: 0 }]]);
    if (!e.kflat && !e.kl1 && !e.kl2 && inp.kflat >= inp.kl1 + inp.kl2) e.kflat = 'Must be shorter than the two flanges added.';
    if (hasErr(e)) return out(e);
    var ossb = Math.tan(inp.ka / 2 * Math.PI / 180) * (inp.kr + inp.kt);
    var bd = inp.kl1 + inp.kl2 - inp.kflat;
    var ba = 2 * ossb - bd;
    var k = (ba / (Math.PI / 180 * inp.ka) - inp.kr) / inp.kt;
    var note = (k < 0 || k > 0.5) ? 'K outside 0 to 0.5: check the measured lengths, the radius and the angle.' : '';
    return out(e, { kbd: bd, kba: ba, k: k, note: note });
  }

  var fns = {
    millingSpeedsFeeds: millingSpeedsFeeds, turningSpeedsFeeds: turningSpeedsFeeds, tapDrillSize: tapDrillSize,
    boltCircle: boltCircle, materialWeight: materialWeight, bendAllowance: bendAllowance,
    kFactorFromBend: kFactorFromBend
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
