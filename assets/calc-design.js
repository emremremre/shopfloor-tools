/* Shopfloor Tools: fits, fasteners and units (bolt torque, press fit, thermal expansion,
   shrink fit temperature, surface roughness, pressure and force units).
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js. */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out, isNum = B._h.isNum, hasErr = B._h.hasErr;
  var U = B.units;

  var MM_PER_IN = 25.4;
  var N_PER_LBF = 4.4482216152605;
  var NM_PER_LBFFT = N_PER_LBF * 0.3048;
  var MPA_PER_KSI = U.MPA_PER.psi * 1000;

  // Up to n significant digits, en-US grouping: 1450.377 -> "1,450.38"
  function sig(v, n) {
    return v.toLocaleString('en-US', { maximumSignificantDigits: n || 6 });
  }

  /* Bolt torque --------------------------------------------------------- */
  // Proof stress (minimum stress under proof load). Metric classes: [d <= 16 mm, d > 16 mm] in MPa.
  // SAE grades: [D <= 1 in, 1 in < D <= 1.5 in] in ksi.
  var METRIC_CLASS = { '8.8': [580, 600], '10.9': [830, 830], '12.9': [970, 970] };
  var INCH_GRADE = { '5': [85, 74], '8': [120, 120] };

  // inp: { sys: 'metric'|'inch', d, p (mm), clsm, dIn (in), tpi, clsi, pct (% of proof load), k }
  function boltTorque(inp) {
    var e = {};
    if (inp.sys !== 'metric' && inp.sys !== 'inch') e.sys = 'Choose metric or inch.';
    var rules = [['pct', { gt: 0, le: 100 }], ['k', { gt: 0, le: 1 }]];
    if (inp.sys === 'metric') rules = [['d', { gt: 0 }], ['p', { gt: 0 }]].concat(rules);
    if (inp.sys === 'inch') rules = [['dIn', { gt: 0 }], ['tpi', { gt: 0 }]].concat(rules);
    validate(inp, rules, e);
    if (inp.sys === 'metric') {
      if (!METRIC_CLASS[inp.clsm]) e.clsm = 'Choose a property class.';
      if (!e.d && !e.p && inp.d - 0.9382 * inp.p <= 0) e.p = 'Pitch too large for this diameter.';
    }
    if (inp.sys === 'inch') {
      if (!INCH_GRADE[inp.clsi]) e.clsi = 'Choose a grade.';
      if (!e.dIn && !e.tpi && inp.dIn - 0.9743 / inp.tpi <= 0) e.tpi = 'Too few threads per inch for this diameter.';
    }
    if (hasErr(e)) return out(e);

    var As, AsIn, Sp, dM, basis, note = '';
    if (inp.sys === 'metric') {
      As = Math.PI / 4 * Math.pow(inp.d - 0.9382 * inp.p, 2);          // mm2
      AsIn = As / (MM_PER_IN * MM_PER_IN);
      Sp = METRIC_CLASS[inp.clsm][inp.d <= 16 ? 0 : 1];                 // MPa
      dM = inp.d / 1000;
      basis = 'Class ' + inp.clsm + ', proof stress ' + Sp + ' MPa' +
        (inp.clsm === '8.8' ? (inp.d <= 16 ? ' (M16 and smaller)' : ' (over M16)') : '');
      if (inp.d < 1.6 || inp.d > 39) note = 'The class values cover M1.6 to M39.';
    } else {
      AsIn = Math.PI / 4 * Math.pow(inp.dIn - 0.9743 / inp.tpi, 2);    // in2
      As = AsIn * MM_PER_IN * MM_PER_IN;
      var ksi = INCH_GRADE[inp.clsi][inp.dIn <= 1 ? 0 : 1];
      Sp = ksi * MPA_PER_KSI;
      dM = inp.dIn * MM_PER_IN / 1000;
      basis = 'Grade ' + inp.clsi + ', proof stress ' + ksi + ' ksi' +
        (inp.clsi === '5' ? (inp.dIn <= 1 ? ' (up to 1 in)' : ' (over 1 in)') : '');
      if (inp.dIn < 0.25 || inp.dIn > 1.5) note = 'The grade values cover 1/4 in to 1 1/2 in.';
    }
    var proofN = As * Sp;
    var F = proofN * inp.pct / 100;
    var T = inp.k * F * dM;
    if (inp.pct > 90) {
      note = (note ? note + ' ' : '') + 'Over 90 % of the proof load the bolt may start to yield; keep this for one-time tightening.';
    }
    return out(e, {
      As: As, AsIn: AsIn, Sp: Sp, proofKN: proofN / 1000, FkN: F / 1000, Flbf: F / N_PER_LBF,
      TNm: T, Tlbft: T / NM_PER_LBFFT, Tlbin: T / NM_PER_LBFFT * 12, basis: basis, note: note
    });
  }

  /* Press fit (thick-wall cylinders) ------------------------------------- */
  // inp: { d, delta (um, diametral), len, mu, hubD, hubE (GPa), hubNu, ys (MPa), bore, shE (GPa), shNu }
  function pressFit(inp) {
    var e = validate(inp, [['d', { gt: 0 }], ['delta', { gt: 0 }], ['len', { gt: 0 }], ['mu', { gt: 0, le: 1 }],
      ['hubD', { gt: 0 }], ['hubE', { gt: 0 }], ['hubNu', { ge: 0, lt: 0.5 }], ['ys', { gt: 0 }],
      ['bore', { ge: 0 }], ['shE', { gt: 0 }], ['shNu', { ge: 0, lt: 0.5 }]]);
    if (!e.hubD && !e.d && !(inp.hubD > inp.d)) e.hubD = 'Must be larger than the fit diameter.';
    if (!e.bore && !e.d && !(inp.bore < inp.d)) e.bore = 'Must be smaller than the fit diameter.';
    if (hasErr(e)) return out(e);
    var d = inp.d, D = inp.hubD, di = inp.bore;
    var ch = (D * D + d * d) / (D * D - d * d);
    var cs = (d * d + di * di) / (d * d - di * di);
    var den = d / (inp.hubE * 1000) * (ch + inp.hubNu) + d / (inp.shE * 1000) * (cs - inp.shNu);
    var p = (inp.delta / 1000) / den;                                    // MPa
    var hoop = p * ch;
    var vm = Math.sqrt(hoop * hoop + hoop * p + p * p);                  // sigma_t, sigma_r = -p
    var sf = inp.ys / vm;
    var force = inp.mu * p * Math.PI * d * inp.len;                     // N
    var note = '';
    if (sf < 1) note = 'The hub yields at this interference. Reduce the interference or use a thicker hub.';
    else if (sf < 1.5) note = 'Less than 1.5 against yield at the hub bore. Check it with the largest interference from the tolerances.';
    return out(e, {
      ch: ch, cs: cs, p: p, hoop: hoop, vm: vm, sf: sf, shaftHoop: p * cs,
      forceKN: force / 1000, forceTf: force / U.N_PER_TONNE_F, torqueNm: force * d / 2 / 1000, note: note
    });
  }

  /* Thermal expansion and shrink fit -------------------------------------- */
  // inp: { alpha (um/m.K), len (mm), t1, t2 (C) }
  function thermalExpansion(inp) {
    var e = validate(inp, [['alpha', { gt: 0, le: 500 }], ['len', { gt: 0 }], ['t1', { ge: -273.15 }],
      ['t2', { ge: -273.15 }]]);
    if (hasErr(e)) return out(e);
    var dT = inp.t2 - inp.t1;
    var dL = inp.alpha * 1e-6 * inp.len * dT;
    return out(e, { dT: dT, dLmm: dL, dLum: dL * 1000, newLen: inp.len + dL, pct: dL / inp.len * 100 });
  }

  // inp: { sfa (um/m.K), sfd (mm), sfi, sfc (um), sft0 (C) }
  function shrinkFitTemp(inp) {
    var e = validate(inp, [['sfa', { gt: 0, le: 500 }], ['sfd', { gt: 0 }], ['sfi', { ge: 0 }], ['sfc', { ge: 0 }],
      ['sft0', { ge: -273.15 }]]);
    if (!e.sfi && !e.sfc && !(inp.sfi + inp.sfc > 0)) e.sfc = 'Interference plus clearance must be more than 0.';
    if (hasErr(e)) return out(e);
    var grow = inp.sfi + inp.sfc;                                        // um
    var dT = grow / 1000 / (inp.sfa * 1e-6 * inp.sfd);
    var hubT = inp.sft0 + dT;
    var note = hubT > 250 ? 'Over 250 °C: check that the hub hardness and heat treatment can take this, or cool the shaft as well.' : '';
    return out(e, { grow: grow, dT: dT, hubT: hubT, shaftT: inp.sft0 - dT, note: note });
  }

  /* Surface roughness ------------------------------------------------------ */
  var N_SERIES = [0.025, 0.05, 0.1, 0.2, 0.4, 0.8, 1.6, 3.2, 6.3, 12.5, 25, 50];  // N1..N12, Ra um
  var UM_PER_UIN = 0.0254;

  // inp: { rv, ru: 'ra_um'|'ra_uin'|'n' }
  function roughnessConvert(inp) {
    var e = {};
    if (inp.ru === 'n') validate(inp, [['rv', { ge: 1, le: 12, int: true }]], e);
    else if (inp.ru === 'ra_um' || inp.ru === 'ra_uin') validate(inp, [['rv', { gt: 0 }]], e);
    else e.ru = 'Choose a unit.';
    if (hasErr(e)) return out(e);
    var ra = inp.ru === 'n' ? N_SERIES[inp.rv - 1] : inp.ru === 'ra_uin' ? inp.rv * UM_PER_UIN : inp.rv;
    var best = 0;
    for (var i = 1; i < N_SERIES.length; i++) {
      if (Math.abs(Math.log(ra / N_SERIES[i])) < Math.abs(Math.log(ra / N_SERIES[best]))) best = i;
    }
    var note = (ra < N_SERIES[0] / 1.5 || ra > N_SERIES[11] * 1.5) ? 'Outside the N1 to N12 range.' : '';
    return out(e, {
      ra: ra, uin: ra / UM_PER_UIN, n: best + 1, nRa: N_SERIES[best],
      nLabel: 'N' + (best + 1) + ' (' + N_SERIES[best] + ' µm)',
      rq: 1.11 * ra, rzLo: 4 * ra, rzHi: 7 * ra, note: note
    });
  }

  /* Pressure and force units ---------------------------------------------- */
  var P_UNITS = { MPa: 1, Nmm2: 1, bar: 0.1, kPa: 0.001, psi: U.MPA_PER.psi, ksi: MPA_PER_KSI,
    kgfcm2: U.MPA_PER.kgfcm2, atm: 0.101325 };                           // MPa per unit
  var F_UNITS = { N: 1, kN: 1000, kgf: 9.80665, tf: U.N_PER_TONNE_F, uston: U.N_PER_US_TON_F, lbf: N_PER_LBF };  // N per unit

  function convertAll(v, from, table) {
    var base = v * table[from], r = { txt: {} };
    for (var k in table) {
      if (Object.prototype.hasOwnProperty.call(table, k)) {
        r[k] = base / table[k];
        r.txt[k] = sig(r[k], 6);
      }
    }
    return r;
  }

  // inp: { pv, pu }
  function pressureConvert(inp) {
    var e = validate(inp, [['pv', {}]]);
    if (!Object.prototype.hasOwnProperty.call(P_UNITS, inp.pu)) e.pu = 'Choose a unit.';
    if (hasErr(e)) return out(e);
    return out(e, convertAll(inp.pv, inp.pu, P_UNITS));
  }

  // inp: { fv, fu }
  function forceConvert(inp) {
    var e = validate(inp, [['fv', {}]]);
    if (!Object.prototype.hasOwnProperty.call(F_UNITS, inp.fu)) e.fu = 'Choose a unit.';
    if (hasErr(e)) return out(e);
    return out(e, convertAll(inp.fv, inp.fu, F_UNITS));
  }

  var fns = {
    boltTorque: boltTorque, pressFit: pressFit, thermalExpansion: thermalExpansion, shrinkFitTemp: shrinkFitTemp,
    roughnessConvert: roughnessConvert, pressureConvert: pressureConvert, forceConvert: forceConvert
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
