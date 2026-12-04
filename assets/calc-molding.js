/* Shopfloor Tools: molding calculators (injection clamp force, cooling time, shot size and residence time,
   hydraulic press force, draft angle, mold heater power).
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js. */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out, isNum = B._h.isNum, hasErr = B._h.hasErr;
  var U = B.units;
  var FORCE_N = { kN: 1000, tf: U.N_PER_TONNE_F, ton: U.N_PER_US_TON_F };

  function forces(N) {
    return { N: N, kN: N / 1000, tf: N / U.N_PER_TONNE_F, ton: N / U.N_PER_US_TON_F };
  }

  /* 1. Injection molding clamp force -------------------------------------- */
  // inp: { partarea (cm2 per part), ncav, runarea (cm2), tsi (US tons per in2), margin (%) }
  function injectionTonnage(inp) {
    var e = validate(inp, [['partarea', { gt: 0 }], ['ncav', { ge: 1, int: true }], ['runarea', { ge: 0 }],
      ['tsi', { gt: 0, le: 15 }], ['margin', { ge: 0, le: 100 }]]);
    if (hasErr(e)) return out(e);
    var cm2 = inp.partarea * inp.ncav + inp.runarea;
    var in2 = cm2 * U.M2_PER.cm2 / U.M2_PER.in2;
    var f = forces(in2 * inp.tsi * U.N_PER_US_TON_F);
    var k = 1 + inp.margin / 100;
    return out(e, {
      areaCm2: cm2, areaIn2: in2, pMPa: inp.tsi * 2000 * U.MPA_PER.psi,
      kN: f.kN, tf: f.tf, ton: f.ton, withKN: f.kN * k, withTf: f.tf * k, withTon: f.ton * k
    });
  }

  /* 2. Cooling time and cycle --------------------------------------------- */
  // inp: { wall (mm), tm, tw, te (C), alpha (mm2/s), tfill (s), topen (s), ccav }
  function coolingTime(inp) {
    var e = validate(inp, [['wall', { gt: 0, le: 20 }], ['tm', {}], ['tw', {}], ['te', {}],
      ['alpha', { gt: 0, le: 1 }], ['tfill', { ge: 0 }], ['topen', { ge: 0 }], ['ccav', { ge: 1, int: true }]]);
    if (!e.tm && !e.tw && !(inp.tw < inp.tm)) e.tw = 'Must be below the melt temperature.';
    if (!e.te && !e.tw && !(inp.te > inp.tw)) e.te = 'Must be above the mold temperature.';
    if (!e.te && !e.tm && !(inp.te < inp.tm)) e.te = 'Must be below the melt temperature.';
    if (hasErr(e)) return out(e);
    var ratio = 8 / (Math.PI * Math.PI) * (inp.tm - inp.tw) / (inp.te - inp.tw);
    if (!(ratio > 1)) return out({ te: 'Too close to the melt temperature for this formula.' });
    var t = inp.wall * inp.wall / (Math.PI * Math.PI * inp.alpha) * Math.log(ratio);
    var cycle = inp.tfill + t + inp.topen;
    var shotsH = 3600 / cycle;
    return out(e, {
      cool: t, cycle: cycle, coolShare: t / cycle * 100, shotsH: shotsH, partsH: shotsH * inp.ccav,
      ratio: ratio, coolDouble: 4 * t
    });
  }

  /* 3. Shot size and barrel residence time --------------------------------- */
  // inp: { pw (g), scav, runner (g), rho (melt g/cm3), screw (mm), maxstroke (mm), bfactor, rcycle (s) }
  function shotSize(inp) {
    var e = validate(inp, [['pw', { gt: 0 }], ['scav', { ge: 1, int: true }], ['runner', { ge: 0 }],
      ['rho', { gt: 0, le: 3 }], ['screw', { gt: 0 }], ['maxstroke', { gt: 0 }], ['bfactor', { ge: 1, le: 5 }],
      ['rcycle', { gt: 0 }]]);
    if (hasErr(e)) return out(e);
    var shotG = inp.pw * inp.scav + inp.runner;
    var shotCm3 = shotG / inp.rho;
    var screwCm2 = Math.PI / 4 * (inp.screw / 10) * (inp.screw / 10);
    var capCm3 = screwCm2 * inp.maxstroke / 10;
    var use = shotCm3 / capCm3 * 100;
    var shots = capCm3 / shotCm3;
    var resMin = shots * inp.rcycle / 60;
    var note;
    if (use > 100) note = 'The shot is bigger than the rated capacity: this barrel cannot make it.';
    else if (use > 80) note = 'Over 80 % of the barrel: little reserve, the melt may not be even. A bigger barrel would suit.';
    else if (use < 20) note = 'Under 20 % of the barrel: the melt stays long in the heat and the shot is hard to control. A smaller barrel would suit.';
    else note = 'Inside the usual 20 to 80 % of barrel capacity.';
    return out(e, {
      shotG: shotG, shotCm3: shotCm3, screwCm2: screwCm2, stroke: shotCm3 / screwCm2 * 10, capCm3: capCm3,
      capG: capCm3 * inp.rho, use: use, shots: shots, resMin: resMin, resMaxMin: resMin * inp.bfactor, note: note
    });
  }

  /* 4. Hydraulic press force ----------------------------------------------- */
  // inp: { hp, hpunit: MPa|bar|psi|kgfcm2, ram (mm), ncyl, eff (%) }
  function pressForce(inp) {
    var e = validate(inp, [['hp', { gt: 0 }], ['ram', { gt: 0 }], ['ncyl', { ge: 1, int: true }],
      ['eff', { gt: 0, le: 100 }]]);
    if (!U.MPA_PER[inp.hpunit]) e.hpunit = 'Choose a pressure unit.';
    if (hasErr(e)) return out(e);
    var mpa = inp.hp * U.MPA_PER[inp.hpunit];
    var mm2 = Math.PI / 4 * inp.ram * inp.ram * inp.ncyl;
    var f = forces(mpa * mm2 * inp.eff / 100);
    return out(e, { MPa: mpa, bar: mpa * 10, areaCm2: mm2 / 100, kN: f.kN, tf: f.tf, ton: f.ton });
  }

  // inp: { tforce, tunit: kN|tf|ton, tram (mm), tcyl, teff (%) }
  function pressPressure(inp) {
    var e = validate(inp, [['tforce', { gt: 0 }], ['tram', { gt: 0 }], ['tcyl', { ge: 1, int: true }],
      ['teff', { gt: 0, le: 100 }]]);
    if (!FORCE_N[inp.tunit]) e.tunit = 'Choose a force unit.';
    if (hasErr(e)) return out(e);
    var N = inp.tforce * FORCE_N[inp.tunit];
    var mm2 = Math.PI / 4 * inp.tram * inp.tram * inp.tcyl;
    var mpa = N / (mm2 * inp.teff / 100);
    return out(e, { N: N, areaCm2: mm2 / 100, MPa: mpa, bar: mpa * 10, psi: mpa / U.MPA_PER.psi,
      kgfcm2: mpa / U.MPA_PER.kgfcm2 });
  }

  /* 5. Draft angle ---------------------------------------------------------- */
  var DEG = Math.PI / 180;
  var TEX_DEG_PER_MM = 1.5 / 0.025;   // rule of thumb: 1.5 degrees per 0.025 mm (0.001 in) of texture depth

  // inp: { depth (mm), angle (deg per side), tex (texture depth mm), big (size at the larger end, mm, optional) }
  function draftOffset(inp) {
    var e = validate(inp, [['depth', { gt: 0 }], ['angle', { gt: 0, lt: 45 }], ['tex', { ge: 0, le: 0.5 }]]);
    var big = inp.big;
    if (big === null || big === undefined) big = null;
    else validate(inp, [['big', { gt: 0 }]], e);
    if (hasErr(e)) return out(e);
    var off = inp.depth * Math.tan(inp.angle * DEG);
    var extra = inp.tex * TEX_DEG_PER_MM;
    var withTex = inp.angle + extra;
    var small = big === null ? null : big - 2 * off;
    if (small !== null && !(small > 0)) return out({ big: 'Too small for this depth and draft.' });
    return out(e, {
      off: off, dia: 2 * off, small: small, texExtra: extra, withTex: withTex,
      offTex: inp.depth * Math.tan(withTex * DEG),
      note: extra > 0 ? 'With the texture, plan at least ' + withTex.toFixed(1) + '° per side.' : ''
    });
  }

  // inp: { adepth (mm), aoff (offset per side, mm) }
  function draftAngle(inp) {
    var e = validate(inp, [['adepth', { gt: 0 }], ['aoff', { gt: 0 }]]);
    if (hasErr(e)) return out(e);
    var ang = Math.atan(inp.aoff / inp.adepth) / DEG;
    return out(e, { angle: ang, included: 2 * ang, perMm: inp.aoff / inp.adepth });
  }

  /* 6. Mold heater power ---------------------------------------------------- */
  // inp: { plen, pwid, pthk (mm), nplate, hrho (g/cm3), hc (kJ/kg K), t0, t1 (C), htime (min), allow (%), hw (W) }
  function heaterPower(inp) {
    var e = validate(inp, [['plen', { gt: 0 }], ['pwid', { gt: 0 }], ['pthk', { gt: 0 }],
      ['nplate', { ge: 1, int: true }], ['hrho', { gt: 0, le: 25 }], ['hc', { gt: 0, le: 5 }], ['t0', {}],
      ['t1', {}], ['htime', { gt: 0 }], ['allow', { ge: 0, le: 200 }], ['hw', { gt: 0 }]]);
    if (!e.t0 && !e.t1 && !(inp.t1 > inp.t0)) e.t1 = 'Must be above the start temperature.';
    if (hasErr(e)) return out(e);
    var volCm3 = inp.plen * inp.pwid * inp.pthk / 1000;
    var plateKg = volCm3 * inp.hrho / 1000;
    var kg = plateKg * inp.nplate;
    var kJ = kg * inp.hc * (inp.t1 - inp.t0);
    var kWh = kJ / 3600;
    var kW = kWh / (inp.htime / 60);
    var k = 1 + inp.allow / 100;
    var kWtot = kW * k;
    var heaters = Math.ceil(kWtot * 1000 / inp.hw - 1e-9);
    var perPlate = Math.ceil(heaters / inp.nplate - 1e-9);
    var installed = perPlate * inp.nplate * inp.hw / 1000;
    return out(e, {
      plateKg: plateKg, kg: kg, kWh: kWh, kW: kW, kWtot: kWtot, heaters: heaters, perPlate: perPlate,
      installed: installed, upTime: kWh * k / installed * 60
    });
  }

  var fns = {
    injectionTonnage: injectionTonnage, coolingTime: coolingTime, shotSize: shotSize, pressForce: pressForce,
    pressPressure: pressPressure, draftOffset: draftOffset, draftAngle: draftAngle, heaterPower: heaterPower
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
