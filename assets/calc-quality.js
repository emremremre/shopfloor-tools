/* Shopfloor Tools: production and quality calculators (OEE, takt time, process capability, Action
   Priority, sigma level, control chart limits, AQL sampling plans, Gage R&R).
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js. */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out, isNum = B._h.isNum, hasErr = B._h.hasErr;

  /* OEE ------------------------------------------------------------------ */
  // inp: { shift, breaks, down (min), cycle (s per cycle), cav (parts per cycle), total, reject }
  function oee(inp) {
    var e = validate(inp, [['shift', { gt: 0 }], ['breaks', { ge: 0 }], ['down', { ge: 0 }],
      ['cycle', { gt: 0 }], ['cav', { ge: 1, int: true }], ['total', { gt: 0, int: true }],
      ['reject', { ge: 0, int: true }]]);
    if (!e.breaks && !e.shift && inp.breaks >= inp.shift) e.breaks = 'Breaks must be shorter than the shift.';
    if (!hasErr(e) && inp.down >= inp.shift - inp.breaks) e.down = 'Downtime must be less than the planned time.';
    if (!e.reject && !e.total && inp.reject > inp.total) e.reject = 'Cannot be more than the total count.';
    if (hasErr(e)) return out(e);
    var planned = inp.shift - inp.breaks;          // min
    var run = planned - inp.down;                  // min
    var ideal = inp.cycle / inp.cav;               // s per part
    var idealMin = inp.total * ideal / 60;         // min the parts would take at the ideal rate
    var good = inp.total - inp.reject;
    var A = run / planned, P = idealMin / run, Q = good / inp.total;
    var o = A * P * Q;
    var note = '';
    if (P > 1) note = 'Performance is over 100 %: the ideal cycle time is too slow or the count is wrong.';
    return out(e, {
      planned: planned, run: run, idealPart: ideal, good: good,
      availability: A * 100, performance: P * 100, quality: Q * 100, oee: o * 100,
      lossDown: inp.down, lossSpeed: run - idealMin, lossQuality: inp.reject * ideal / 60,
      goodRate: good / (planned / 60), idealRate: 3600 / ideal, note: note
    });
  }

  /* Takt time ------------------------------------------------------------ */
  // inp: { tshift (min), tshifts, tbreak (min per shift), tdemand (per day), tcycle (s), tcav, toee (%) }
  function taktTime(inp) {
    var e = validate(inp, [['tshift', { gt: 0, le: 1440 }], ['tshifts', { ge: 1, int: true }],
      ['tbreak', { ge: 0 }], ['tdemand', { gt: 0, int: true }], ['tcycle', { gt: 0 }],
      ['tcav', { ge: 1, int: true }], ['toee', { gt: 0, le: 100 }]]);
    if (!e.tshift && !e.tshifts && inp.tshift * inp.tshifts > 1440) e.tshifts = 'Shifts × shift length is more than 24 h.';
    if (!e.tshift && !e.tbreak && inp.tbreak >= inp.tshift) e.tbreak = 'Breaks must be shorter than the shift.';
    if (hasErr(e)) return out(e);
    var net = inp.tshifts * (inp.tshift - inp.tbreak);   // min per day
    var takt = net * 60 / inp.tdemand;                     // s per part
    var perPart = inp.tcycle / inp.tcav;                   // s per part at the ideal cycle
    var effPart = perPart / (inp.toee / 100);              // s per part with OEE losses
    var raw = effPart / takt;
    var need = Math.ceil(raw - 1e-9);
    return out(e, {
      net: net, takt: takt, rateH: inp.tdemand / (net / 60), perPart: perPart, effPart: effPart,
      capDay: net * 60 / effPart, machinesRaw: raw, machines: need, load: raw / need * 100,
      note: raw <= 1 ? 'One machine keeps up with the takt.' :
        'One machine is not enough at this OEE: plan ' + need + ' machines or cut the cycle.'
    });
  }

  /* Process capability ---------------------------------------------------- */
  var D2 = { 2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326, 6: 2.534, 7: 2.704, 8: 2.847, 9: 2.970, 10: 3.078 };

  // Complementary error function, Numerical Recipes erfcc (fractional error below 1.2e-7).
  function erfc(x) {
    var z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    var r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 +
      t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  function tail(z) { return 0.5 * erfc(z / Math.SQRT2); }   // P(Z > z)

  // Numbers from pasted text: one per line or separated by spaces, tabs or semicolons.
  // Commas separate values when the text has decimal points; without any point they are decimal commas.
  function parseValues(text) {
    var s = String(text || '').trim();
    if (s === '') return [];
    var dot = s.indexOf('.') >= 0, toks = s.split(dot ? /[\s;,]+/ : /[\s;]+/), vals = [];
    for (var i = 0; i < toks.length; i++) {
      if (toks[i] === '') continue;
      var v = Number(dot ? toks[i] : toks[i].replace(',', '.'));
      if (!isFinite(v)) return null;
      vals.push(v);
    }
    return vals;
  }

  function idx(sd, mean, usl, lsl) {
    if (!(sd > 0)) return { cp: null, cpu: null, cpl: null, cpk: null, ppm: null };
    var cpu = usl === null ? null : (usl - mean) / (3 * sd);
    var cpl = lsl === null ? null : (mean - lsl) / (3 * sd);
    var ppm = ((usl === null ? 0 : tail((usl - mean) / sd)) + (lsl === null ? 0 : tail((mean - lsl) / sd))) * 1e6;
    return { cp: usl !== null && lsl !== null ? (usl - lsl) / (6 * sd) : null, cpu: cpu, cpl: cpl,
      cpk: cpu === null ? cpl : (cpl === null ? cpu : Math.min(cpu, cpl)), ppm: ppm };
  }

  // inp: { pmode: 'data'|'stats', pdata, psub (1..10), usl, lsl, pmean, psdw, psdo }
  function processCapability(inp) {
    var e = {}, usl = inp.usl, lsl = inp.lsl;
    if (usl === null || usl === undefined) usl = null; else if (!isNum(usl)) e.usl = 'Enter a number or leave it blank.';
    if (lsl === null || lsl === undefined) lsl = null; else if (!isNum(lsl)) e.lsl = 'Enter a number or leave it blank.';
    if (!e.usl && !e.lsl && usl === null && lsl === null) e.usl = 'Enter at least one limit.';
    if (!e.usl && !e.lsl && usl !== null && lsl !== null && !(usl > lsl)) e.usl = 'Must be more than the lower limit.';
    var mean, sdo = null, sdw, n = null, obs = null, left = 0, notes = [];
    if (inp.pmode === 'data') {
      var x = parseValues(inp.pdata), sub = inp.psub;
      if (x === null) e.pdata = 'Only numbers, one per line or separated by spaces.';
      else if (x.length < 2) e.pdata = 'Paste at least 2 values.';
      if (!D2[sub] && sub !== 1) e.psub = 'Choose 1 to 10.';
      if (!e.pdata && !e.psub && sub > 1 && Math.floor(x.length / sub) < 2) e.pdata = 'Need at least 2 full subgroups of ' + sub + '.';
      if (hasErr(e)) return out(e);
      n = x.length;
      var sum = 0, i, j;
      for (i = 0; i < n; i++) sum += x[i];
      mean = sum / n;
      var ss = 0;
      for (i = 0; i < n; i++) ss += (x[i] - mean) * (x[i] - mean);
      sdo = Math.sqrt(ss / (n - 1));
      var rsum = 0, k;
      if (sub === 1) {
        for (i = 1; i < n; i++) rsum += Math.abs(x[i] - x[i - 1]);
        sdw = rsum / (n - 1) / D2[2];
      } else {
        k = Math.floor(n / sub);
        for (j = 0; j < k; j++) {
          var lo = Infinity, hi = -Infinity;
          for (i = j * sub; i < (j + 1) * sub; i++) { lo = Math.min(lo, x[i]); hi = Math.max(hi, x[i]); }
          rsum += hi - lo;
        }
        sdw = rsum / k / D2[sub];
        left = n - k * sub;
      }
      obs = 0;
      for (i = 0; i < n; i++) if ((usl !== null && x[i] > usl) || (lsl !== null && x[i] < lsl)) obs++;
      if (n < 30) notes.push('Only ' + n + ' values: treat the indices as a rough estimate.');
      if (left > 0) notes.push('The last ' + left + ' value(s) do not fill a subgroup and are left out of the within estimate.');
    } else if (inp.pmode === 'stats') {
      validate(inp, [['pmean', {}], ['psdw', { gt: 0 }]], e);
      if (inp.psdo !== null && inp.psdo !== undefined) validate(inp, [['psdo', { gt: 0 }]], e);
      if (hasErr(e)) return out(e);
      mean = inp.pmean; sdw = inp.psdw;
      sdo = (inp.psdo === null || inp.psdo === undefined) ? null : inp.psdo;
    } else {
      e.pmode = 'Choose data or summary values.';
    }
    if (hasErr(e)) return out(e);
    if (!(sdw > 0)) return out({ pdata: 'All values are the same: the spread is zero.' });
    var w = idx(sdw, mean, usl, lsl), o = sdo === null ? idx(0) : idx(sdo, mean, usl, lsl);
    var verdict = w.cpk >= 1.33 ? 'Cpk ' + w.cpk.toFixed(2) + ': capable by the usual 1.33 rule.' :
      (w.cpk >= 1 ? 'Cpk ' + w.cpk.toFixed(2) + ': marginal, below the usual 1.33.' :
        'Cpk ' + w.cpk.toFixed(2) + ': not capable, parts out of tolerance are expected.');
    return out(e, {
      n: n, mean: mean, sdo: sdo, sdw: sdw, observed: obs,
      cp: w.cp, cpu: w.cpu, cpl: w.cpl, cpk: w.cpk, ppmW: w.ppm,
      pp: o.cp, ppu: o.cpu, ppl: o.cpl, ppk: o.cpk, ppmO: o.ppm,
      verdict: verdict, note: notes.join(' ')
    });
  }

  /* Action Priority (PFMEA, AIAG-VDA method) ------------------------------ */
  // inp: { aps, apo, apd } severity, occurrence and detection ratings, 1 to 10
  function apLookup(s, o, d) {
    if (s >= 9) {
      if (o >= 6) return 'H';
      if (o >= 4) return d >= 2 ? 'H' : 'M';
      if (o >= 2) return d >= 7 ? 'H' : (d >= 5 ? 'M' : 'L');
      return 'L';
    }
    if (s >= 7) {
      if (o >= 8) return 'H';
      if (o >= 6) return d >= 2 ? 'H' : 'M';
      if (o >= 4) return d >= 7 ? 'H' : 'M';
      if (o >= 2) return d >= 5 ? 'M' : 'L';
      return 'L';
    }
    if (s >= 4) {
      if (o >= 8) return d >= 5 ? 'H' : 'M';
      if (o >= 6) return d >= 2 ? 'M' : 'L';
      if (o >= 4) return d >= 7 ? 'M' : 'L';
      return 'L';
    }
    if (s >= 2) return (o >= 8 && d >= 5) ? 'M' : 'L';
    return 'L';
  }

  function band(v, cuts) {          // cuts from high to low, e.g. [9, 7, 4, 2, 1]
    for (var i = 0; i < cuts.length; i++) {
      if (v >= cuts[i]) {
        var hi = i === 0 ? 10 : cuts[i - 1] - 1;
        return hi === cuts[i] ? String(hi) : cuts[i] + ' to ' + hi;
      }
    }
    return '';
  }

  var AP_NAME = { H: 'High', M: 'Medium', L: 'Low' };
  var AP_RANK = { H: 3, M: 2, L: 1 };

  // the smallest change of one rating (others kept) that gives a lower AP; null if none does
  function apStep(s, o, d, which) {
    var now = AP_RANK[apLookup(s, o, d)], v = which === 'o' ? o : d;
    for (var x = v - 1; x >= 1; x--) {
      var a = which === 'o' ? apLookup(s, x, d) : apLookup(s, o, x);
      if (AP_RANK[a] < now) return { to: x, ap: a };
    }
    return null;
  }

  function actionPriority(inp) {
    var e = validate(inp, [['aps', { ge: 1, le: 10, int: true }], ['apo', { ge: 1, le: 10, int: true }],
      ['apd', { ge: 1, le: 10, int: true }]]);
    if (hasErr(e)) return out(e);
    var s = inp.aps, o = inp.apo, d = inp.apd, ap = apLookup(s, o, d);
    var meaning = {
      H: 'High: the team has to act to improve prevention or detection, or write down why the current ' +
        'controls are enough.',
      M: 'Medium: the team should act to improve the controls, or record why it does not.',
      L: 'Low: action is optional. Keep the row and review it when the process changes.'
    }[ap];
    var steps = [];
    if (ap !== 'L') {
      var so = apStep(s, o, d, 'o'), sd = apStep(s, o, d, 'd');
      steps.push(so ? 'Occurrence down to ' + so.to + ' gives ' + AP_NAME[so.ap] + '.' :
        'No occurrence rating alone brings it lower.');
      steps.push(sd ? 'Detection down to ' + sd.to + ' gives ' + AP_NAME[sd.ap] + '.' :
        'No detection rating alone brings it lower.');
    }
    var note = s >= 9 ? 'Severity ' + s + ': only a design change lowers the severity rating. Better ' +
      'detection does not.' : '';
    return out(e, {
      ap: ap, apName: AP_NAME[ap], meaning: meaning, next: steps.join(' '), note: note,
      sBand: band(s, [9, 7, 4, 2, 1]), oBand: band(o, [8, 6, 4, 2, 1]), dBand: band(d, [7, 5, 2, 1]),
      rpn: s * o * d
    });
  }

  /* Sigma level and DPMO ---------------------------------------------------- */
  // Inverse of the standard normal distribution, Acklam's algorithm (relative error below 1.2e-9).
  var NA = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02,
    -3.066479806614716e+01, 2.506628277459239e+00];
  var NB = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01,
    -1.328068155288572e+01];
  var NC = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00,
    4.374664141464968e+00, 2.938163982698783e+00];
  var ND = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  function normInv(p) {
    var q, r;
    if (p > 1 - 0.02425) return -normInv(1 - p);
    if (p < 0.02425) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((NC[0] * q + NC[1]) * q + NC[2]) * q + NC[3]) * q + NC[4]) * q + NC[5]) /
        ((((ND[0] * q + ND[1]) * q + ND[2]) * q + ND[3]) * q + 1);
    }
    q = p - 0.5; r = q * q;
    return (((((NA[0] * r + NA[1]) * r + NA[2]) * r + NA[3]) * r + NA[4]) * r + NA[5]) * q /
      (((((NB[0] * r + NB[1]) * r + NB[2]) * r + NB[3]) * r + NB[4]) * r + 1);
  }

  // inp: { smode: 'count'|'dpmo'|'yield', sunits, sopp, sdef, sdpmo, syield (%), sshift: 1.5 or 0 }
  function sigmaLevel(inp) {
    var e = {}, shift = inp.sshift, dpo, dpu = null, opps = null;
    if (shift !== 0 && shift !== 1.5) e.sshift = 'Choose 1.5 or 0.';
    if (inp.smode === 'count') {
      validate(inp, [['sunits', { gt: 0, int: true }], ['sopp', { ge: 1, int: true }], ['sdef', { ge: 0, int: true }]], e);
      if (!hasErr(e) && inp.sdef > inp.sunits * inp.sopp) e.sdef = 'Cannot be more than units × opportunities.';
      if (hasErr(e)) return out(e);
      opps = inp.sunits * inp.sopp;
      dpo = inp.sdef / opps;
      dpu = inp.sdef / inp.sunits;
    } else if (inp.smode === 'dpmo') {
      validate(inp, [['sdpmo', { ge: 0, lt: 1000000 }]], e);
      if (hasErr(e)) return out(e);
      dpo = inp.sdpmo / 1e6;
    } else if (inp.smode === 'yield') {
      validate(inp, [['syield', { gt: 0, le: 100 }]], e);
      if (hasErr(e)) return out(e);
      dpo = 1 - inp.syield / 100;
    } else {
      e.smode = 'Choose how you enter the data.';
    }
    if (hasErr(e)) return out(e);
    var r = { dpu: dpu, dpo: dpo, dpmo: dpo * 1e6, yld: (1 - dpo) * 100, z: null, sigma: null, cpk: null, ppk: null,
      atLeast: null, note: '' };
    if (dpo === 0) {
      if (opps !== null && opps >= 3) {
        r.atLeast = -normInv(3 / opps) + shift;
        r.note = 'No defects in ' + opps + ' opportunities, so the sigma level has no upper limit from this ' +
          'data. With 95 % confidence the true rate is below 3 in ' + opps + ' (the rule of three).';
      } else {
        r.note = 'Zero defects: the sigma level has no upper limit. Count over a longer period.';
      }
      return out(e, r);
    }
    r.z = -normInv(dpo);
    r.sigma = r.z + shift;
    r.cpk = r.sigma / 3;
    r.ppk = r.z / 3;
    if (dpo > 0.5) r.note = 'More than half of the opportunities are defects: the sigma scale says little here.';
    else if (opps !== null && inp.sdef < 10) r.note = 'Only ' + inp.sdef + ' defect' + (inp.sdef === 1 ? '' : 's') +
      ': the result can move a lot by chance. Count over a longer period if you can.';
    return out(e, r);
  }

  /* Control chart limits ------------------------------------------------------ */
  // Shewhart chart constants, index = subgroup size (2 to 10).
  var CC = {
    A2: [0, 0, 1.880, 1.023, 0.729, 0.577, 0.483, 0.419, 0.373, 0.337, 0.308],
    D3: [0, 0, 0, 0, 0, 0, 0, 0.076, 0.136, 0.184, 0.223],
    D4: [0, 0, 3.267, 2.574, 2.282, 2.114, 2.004, 1.924, 1.864, 1.816, 1.777],
    A3: [0, 0, 2.659, 1.954, 1.628, 1.427, 1.287, 1.182, 1.099, 1.032, 0.975],
    B3: [0, 0, 0, 0, 0, 0, 0.030, 0.118, 0.185, 0.239, 0.284],
    B4: [0, 0, 3.267, 2.568, 2.266, 2.089, 1.970, 1.882, 1.815, 1.761, 1.716],
    c4: [0, 0, 0.7979, 0.8862, 0.9213, 0.9400, 0.9515, 0.9594, 0.9650, 0.9693, 0.9727]
  };
  var E2 = 2.660;   // individuals chart: 3 / d2 for moving ranges of 2

  function avg(a) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  }

  // inp: { cchart: 'xr'|'xs'|'imr', cmode: 'data'|'stats', cdata, csub (2 to 10), cmean, cspread }
  function controlLimits(inp) {
    var e = {}, ch = inp.cchart, sub = ch === 'imr' ? 2 : inp.csub, notes = [];
    if (ch !== 'xr' && ch !== 'xs' && ch !== 'imr') e.cchart = 'Choose a chart.';
    else if (ch !== 'imr' && !(sub >= 2 && sub <= 10 && Math.round(sub) === sub)) e.csub = 'Choose 2 to 10.';
    if (inp.cmode !== 'data' && inp.cmode !== 'stats') e.cmode = 'Choose data or summary values.';
    if (hasErr(e)) return out(e);
    var mean, spread, p1 = [], p2 = [], n = null, k = null, i, j;
    if (inp.cmode === 'data') {
      var x = parseValues(inp.cdata);
      if (x === null) e.cdata = 'Only numbers, one per line or separated by spaces.';
      else if (ch === 'imr' && x.length < 3) e.cdata = 'Paste at least 3 values.';
      else if (ch !== 'imr' && Math.floor(x.length / sub) < 2) e.cdata = 'Need at least 2 full subgroups of ' + sub + '.';
      if (hasErr(e)) return out(e);
      n = x.length;
      if (ch === 'imr') {
        p1 = x.slice();
        for (i = 1; i < n; i++) p2.push(Math.abs(x[i] - x[i - 1]));
        k = n;
      } else {
        k = Math.floor(n / sub);
        for (j = 0; j < k; j++) {
          var g = x.slice(j * sub, (j + 1) * sub), m = avg(g);
          p1.push(m);
          if (ch === 'xr') {
            p2.push(Math.max.apply(null, g) - Math.min.apply(null, g));
          } else {
            var ss = 0;
            for (i = 0; i < sub; i++) ss += (g[i] - m) * (g[i] - m);
            p2.push(Math.sqrt(ss / (sub - 1)));
          }
        }
        if (n > k * sub) notes.push('The last ' + (n - k * sub) + ' value(s) do not fill a subgroup and are left out.');
      }
      mean = avg(p1);
      spread = avg(p2);
      if (k < 20) notes.push('Only ' + k + (ch === 'imr' ? ' values' : ' subgroups') + ': treat these limits as ' +
        'trial limits and work them out again after 20 to 25.');
    } else {
      validate(inp, [['cmean', {}], ['cspread', { gt: 0 }]], e);
      if (hasErr(e)) return out(e);
      mean = inp.cmean;
      spread = inp.cspread;
    }
    if (!(spread > 0)) return out({ cdata: 'All values are the same: the spread is zero.' });
    var r = { mean: mean, k: k, n: n, cl1: mean, cl2: spread, points1: p1, points2: p2 };
    if (ch === 'xr') {
      r.chart1 = 'X-bar'; r.chart2 = 'R';
      r.ucl1 = mean + CC.A2[sub] * spread; r.lcl1 = mean - CC.A2[sub] * spread;
      r.ucl2 = CC.D4[sub] * spread; r.lcl2 = CC.D3[sub] * spread;
      r.sigma = spread / D2[sub];
    } else if (ch === 'xs') {
      r.chart1 = 'X-bar'; r.chart2 = 'S';
      r.ucl1 = mean + CC.A3[sub] * spread; r.lcl1 = mean - CC.A3[sub] * spread;
      r.ucl2 = CC.B4[sub] * spread; r.lcl2 = CC.B3[sub] * spread;
      r.sigma = spread / CC.c4[sub];
    } else {
      r.chart1 = 'Individuals'; r.chart2 = 'Moving range';
      r.ucl1 = mean + E2 * spread; r.lcl1 = mean - E2 * spread;
      r.ucl2 = CC.D4[2] * spread; r.lcl2 = 0;
      r.sigma = spread / D2[2];
    }
    var outs = [];
    function flag(pts, name, ucl, lcl) {
      for (var q = 0; q < pts.length; q++) {
        var at = ch === 'imr' && name === 'Moving range' ? q + 2 : q + 1;
        if (pts[q] > ucl) outs.push({ pt: at, chart: name, value: pts[q], side: 'above UCL' });
        else if (pts[q] < lcl) outs.push({ pt: at, chart: name, value: pts[q], side: 'below LCL' });
      }
    }
    flag(p1, r.chart1, r.ucl1, r.lcl1);
    flag(p2, r.chart2, r.ucl2, r.lcl2);
    r.outs = outs;
    r.nOut = inp.cmode === 'data' ? outs.length : null;
    var unit = ch === 'imr' ? 'value' : 'subgroup';
    r.verdict = inp.cmode !== 'data' ? '' : (outs.length === 0 ? 'All points are inside the control limits.' :
      (outs.length === 1 ? '1 point is outside the control limits. Find its cause; once the cause is removed, leave ' +
        'that ' + unit + ' out and work out the limits again.' : outs.length + ' points are outside the control ' +
        'limits. Find the cause of each; once the causes are removed, leave those ' + unit + 's out and work out the ' +
        'limits again.'));
    r.note = notes.join(' ');
    return out(e, r);
  }

  /* AQL sampling plan ------------------------------------------------------------ */
  // MIL-STD-105E (1989), Table I code letters and Table II-A single sampling, normal inspection.
  // ISO 2859-1 and ANSI/ASQ Z1.4 use the same numbers. Cells: Ac number (Re = Ac + 1), v and ^ are the arrows.
  var AQL_LOTS = [9, 16, 26, 51, 91, 151, 281, 501, 1201, 3201, 10001, 35001, 150001, 500001];
  var AQL_LEVELS = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'];
  var AQL_LETTER = ['AAAAAAB', 'AAAAABC', 'AABBBCD', 'ABBCCDE', 'BBCCCEF', 'BBCDDFG', 'BCDEEGH', 'BCDEFHJ', 'CCEFGJK', 'CDEGHKL', 'CDFGJLM', 'CDFHKMN', 'DEGJLNP', 'DEGJMPQ', 'DEHKNQR'];
  var AQL_CODES = 'ABCDEFGHJKLMNPQR';
  var AQL_N = [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000];
  var AQL_VALUES = ['0.010', '0.015', '0.025', '0.040', '0.065', '0.10', '0.15', '0.25', '0.40', '0.65', '1.0', '1.5', '2.5', '4.0', '6.5', '10', '15', '25', '40', '65', '100', '150', '250', '400', '650', '1000'];
  var AQL_CELLS = [
    'v v v v v v v v v v v v v v 0 v v 1 2 3 5 7 10 14 21 30',
    'v v v v v v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 30 44',
    'v v v v v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 30 44 ^',
    'v v v v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 30 44 ^ ^',
    'v v v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 30 44 ^ ^ ^',
    'v v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^',
    'v v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^',
    'v v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^',
    'v v v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^',
    'v v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    'v v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    'v v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    'v v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    'v 0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    '0 ^ v 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    '^ ^ 1 2 3 5 7 10 14 21 ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^'
  ];

  // P(X <= c) for X binomial(n, p) and Poisson(lambda).
  function binomCdf(c, n, p) {
    if (p <= 0) return 1;
    if (p >= 1) return c >= n ? 1 : 0;
    var t = Math.exp(n * Math.log(1 - p)), s = t, ratio = p / (1 - p);
    for (var k = 0; k < c && k < n; k++) { t *= (n - k) / (k + 1) * ratio; s += t; }
    return Math.min(1, s);
  }
  function poisCdf(c, lam) {
    var t = Math.exp(-lam), s = t;
    for (var k = 1; k <= c; k++) { t *= lam / k; s += t; }
    return Math.min(1, s);
  }
  // x in [lo, hi] where the falling function f(x) crosses the target
  function solveDown(f, target, lo, hi) {
    for (var i = 0; i < 100; i++) {
      var mid = (lo + hi) / 2;
      if (f(mid) > target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // inp: { alot, alevel: 'S-1'..'III', aql: one of AQL_VALUES as text }
  function aqlPlan(inp) {
    var e = validate(inp, [['alot', { ge: 2, int: true }]]);
    var lv = AQL_LEVELS.indexOf(inp.alevel), col = AQL_VALUES.indexOf(inp.aql);
    if (lv < 0) e.alevel = 'Choose an inspection level.';
    if (col < 0) e.aql = 'Choose an AQL.';
    if (hasErr(e)) return out(e);
    var N = inp.alot, i = 0;
    while (i < AQL_LOTS.length && N >= AQL_LOTS[i]) i++;
    var letter = AQL_LETTER[i].charAt(lv), row = AQL_CODES.indexOf(letter), cell = AQL_CELLS[row].split(' ')[col];
    while (cell === 'v' || cell === '^') {
      row += cell === 'v' ? 1 : -1;
      cell = AQL_CELLS[row].split(' ')[col];
    }
    var ac = Number(cell), n = AQL_N[row], used = AQL_CODES.charAt(row), all = n >= N;
    var per100 = Number(inp.aql) > 10, q = Number(inp.aql) / 100;
    var pa, lq;
    if (per100) {
      pa = poisCdf(ac, n * q);
      lq = solveDown(function (l) { return poisCdf(ac, l); }, 0.1, 0, ac + 20 * Math.sqrt(ac + 1) + 20) / n * 100;
    } else {
      pa = binomCdf(ac, n, q);
      lq = solveDown(function (p) { return binomCdf(ac, n, p); }, 0.1, 0, 1) * 100;
    }
    var unit = per100 ? ' nonconformities per 100 units' : ' % nonconforming';
    var what = per100 ? 'nonconformities' : 'defective units';
    var notes = [];
    if (used !== letter) notes.push('The table has an arrow for code letter ' + letter + ' at this AQL: use the first ' +
      'plan ' + (row > AQL_CODES.indexOf(letter) ? 'below' : 'above') + ' it, code letter ' + used + ', with its sample ' +
      'size ' + n + '.');
    if (all) notes.push('The sample is as large as the lot: inspect every unit (100 %).');
    return out(e, {
      letter: letter, used: used, n: n, ac: ac, re: ac + 1, inspect: all ? N : n, share: Math.min(n, N) / N * 100,
      plan: 'Inspect ' + (all ? 'all ' + N : n) + ' units. ' + (ac === 0 ? 'Accept the lot only if there are no ' +
        what + ', reject it with 1 or more.' : 'Accept the lot with ' + ac + ' or fewer ' + what + ', reject it with ' +
        (ac + 1) + ' or more.'),
      pa: all ? null : pa * 100, lq: all ? null : lq, lqText: all ? '' : lq.toFixed(lq < 1 ? 3 : 2) + unit,
      note: notes.join(' ')
    });
  }

  /* Gage R&R, average and range method ----------------------------------------- */
  // AIAG MSA constants: K1 by trials, K2 by operators, K3 by parts (1 / d2*).
  var GK1 = { 2: 0.8862, 3: 0.5908 }, GK2 = { 2: 0.7071, 3: 0.5231 };
  var GK3 = { 2: 0.7071, 3: 0.5231, 4: 0.4467, 5: 0.4030, 6: 0.3742, 7: 0.3534, 8: 0.3375, 9: 0.3249, 10: 0.3146 };
  var GD4 = { 2: 3.267, 3: 2.574 };
  var OPS = 'ABC';

  // inp: { gops: 2|3, gtr: 2|3, gdata: one line per operator and trial (A1, A2, .., B1, ..), gtol (optional) }
  function gageRR(inp) {
    var e = {}, ops = inp.gops, tr = inp.gtr, i, o, t, p;
    if (!GK2[ops]) e.gops = 'Choose 2 or 3.';
    if (!GK1[tr]) e.gtr = 'Choose 2 or 3.';
    if (inp.gtol !== null && inp.gtol !== undefined) validate(inp, [['gtol', { gt: 0 }]], e);
    if (hasErr(e)) return out(e);
    var lines = String(inp.gdata || '').split(/\r?\n/).filter(function (s) { return s.trim() !== ''; }), rows = [];
    if (lines.length !== ops * tr) {
      return out({ gdata: 'Need ' + ops * tr + ' lines (' + ops + ' operators × ' + tr + ' trials), found ' +
        lines.length + '.' });
    }
    for (i = 0; i < lines.length; i++) {
      var v = parseValues(lines[i]);
      if (v === null) return out({ gdata: 'Line ' + (i + 1) + ': only numbers.' });
      rows.push(v);
    }
    var n = rows[0].length;
    for (i = 1; i < rows.length; i++) {
      if (rows[i].length !== n) return out({ gdata: 'Line ' + (i + 1) + ' has ' + rows[i].length + ' values, line 1 has ' + n + '.' });
    }
    if (!GK3[n]) return out({ gdata: 'Each line needs 2 to 10 parts, found ' + n + '.' });
    // x[o][t][p]
    var x = [];
    for (o = 0; o < ops; o++) { x.push([]); for (t = 0; t < tr; t++) x[o].push(rows[o * tr + t]); }
    var opRows = [], rsum = 0, xa = [], ranges = [];
    for (o = 0; o < ops; o++) {
      var s = 0, rs = 0;
      for (p = 0; p < n; p++) {
        var lo = Infinity, hi = -Infinity;
        for (t = 0; t < tr; t++) { s += x[o][t][p]; lo = Math.min(lo, x[o][t][p]); hi = Math.max(hi, x[o][t][p]); }
        rs += hi - lo;
        ranges.push({ op: OPS.charAt(o), part: p + 1, range: hi - lo });
      }
      xa.push(s / (tr * n));
      opRows.push({ op: OPS.charAt(o), avg: s / (tr * n), rbar: rs / n });
      rsum += rs / n;
    }
    var rbb = rsum / ops, xdiff = Math.max.apply(null, xa) - Math.min.apply(null, xa), pav = [];
    for (p = 0; p < n; p++) {
      var ps = 0;
      for (o = 0; o < ops; o++) for (t = 0; t < tr; t++) ps += x[o][t][p];
      pav.push(ps / (ops * tr));
    }
    var rp = Math.max.apply(null, pav) - Math.min.apply(null, pav);
    var ev = rbb * GK1[tr], av2 = Math.pow(xdiff * GK2[ops], 2) - ev * ev / (n * tr), av = av2 > 0 ? Math.sqrt(av2) : 0;
    var grr = Math.sqrt(ev * ev + av * av), pv = rp * GK3[n], tv = Math.sqrt(grr * grr + pv * pv);
    if (!(grr > 0)) return out({ gdata: 'No measurement variation at all: check the data and the gauge resolution.' });
    if (!(pv > 0)) return out({ gdata: 'All part averages are the same: use parts that cover the process range.' });
    var pct = grr / tv * 100, ndc = Math.floor(1.41 * pv / grr), ucl = GD4[tr] * rbb, over = [];
    ranges.forEach(function (q) { if (q.range > ucl + 1e-12) over.push('operator ' + q.op + ' part ' + q.part); });
    var notes = [];
    if (over.length) notes.push('Ranges above the range chart limit (' + ucl.toPrecision(3) + '): ' + over.join(', ') +
      '. Repeat those measurements or find out why before you trust the study.');
    if (av === 0) notes.push('The operator term came out below zero and is set to 0.');
    if (n < 10) notes.push('The usual study uses 10 parts; with ' + n + ' the result is less certain.');
    var verdict = (pct < 10 ? 'Acceptable: %GRR is below 10 %.' : (pct <= 30 ?
      'May be acceptable: %GRR is between 10 and 30 %. It depends on the use of the gauge and the cost of a better ' +
      'one, and the customer often has to agree.' : 'Not acceptable: %GRR is above 30 %. Improve the measurement system.')) +
      (ndc < 5 ? ' Only ' + ndc + ' distinct categories: the gauge cannot tell the parts apart well enough (5 or more ' +
        'is the usual minimum).' : '');
    var tol = (inp.gtol === null || inp.gtol === undefined) ? null : inp.gtol;
    return out(e, {
      n: n, ev: ev, av: av, grr: grr, pv: pv, tv: tv, pct: pct, pctEV: ev / tv * 100, pctAV: av / tv * 100,
      pctPV: pv / tv * 100, ndc: ndc, pctTol: tol === null ? null : 600 * grr / tol,
      rbb: rbb, xdiff: xdiff, rp: rp, ucl: ucl, opRows: opRows, verdict: verdict, note: notes.join(' ')
    });
  }

  /* Tolerance stack-up ------------------------------------------------------- */
  // One line per dimension: optional direction (+ or -), nominal, then the tolerance as ±t, as one value t (read
  // as ±t) or as upper and lower deviation (+0.1 -0.05; a lower deviation without a sign is read as minus).
  // Words before the numbers, or everything after them, are the name. Commas are decimal commas inside a number.
  function stackLine(line) {
    var toks = line.replace(/−/g, '-').replace(/\+\/-|\+-(?=\s|\d|\.)/g, '±').trim().split(/[\s;]+/);
    var dir = 0, nums = [], words = [], symNext = false, dp = 0, rest = false, i;
    for (i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (t === '') continue;
      if (rest) { words.push(t); continue; }
      if ((t === '+' || t === '-') && nums.length === 0) {
        if (dir !== 0) return { err: 'two direction signs.' };
        dir = t === '+' ? 1 : -1; continue;
      }
      if (t === '±') { symNext = true; continue; }
      var sym = symNext, s = t;
      if (s.charAt(0) === '±') { sym = true; s = s.slice(1); }
      if (s.indexOf(',') >= 0 && s.indexOf('.') < 0) s = s.replace(',', '.');
      var v = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
      if (!isFinite(v)) {
        if (sym) return { err: '± must be followed by a number.' };
        words.push(t); rest = nums.length > 0; continue;
      }
      var dot = s.indexOf('.');
      if (dot >= 0) dp = Math.max(dp, s.length - dot - 1);
      nums.push({ v: v, sym: sym, signed: /^[+-]/.test(s) });
      symNext = false;
    }
    if (symNext) return { err: '± must be followed by a number.' };
    if (nums.length < 2) return { err: 'needs a nominal size and a tolerance.' };
    if (nums.length > 3) return { err: 'too many numbers: nominal, then one or two tolerance values.' };
    var nom = nums[0];
    if (nom.sym) return { err: 'the first number is the nominal size, without ±.' };
    if (nom.v < 0) {
      if (dir !== 0) return { err: 'two direction signs.' };
      dir = -1;
    }
    if (dir === 0) dir = 1;
    var up, lo;
    if (nums.length === 2) {
      var a = nums[1];
      if (a.signed && !a.sym) return { err: 'one signed deviation. Give both, for example +0 -0.12, or ±0.12.' };
      up = Math.abs(a.v); lo = -Math.abs(a.v);
    } else {
      if (nums[1].sym || nums[2].sym) return { err: 'use either ± or an upper and a lower deviation.' };
      up = nums[1].v;
      lo = nums[2].signed ? nums[2].v : -nums[2].v;
      if (up < lo) return { err: 'the upper deviation is below the lower one.' };
    }
    return { dir: dir, nom: Math.abs(nom.v), up: up, lo: lo, name: words.join(' '), dp: dp };
  }

  function fixed(v, d) {
    if (Math.abs(v) < 0.5 * Math.pow(10, -d)) v = 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  // inp: { tdata, tk: 3|4|5 (each tolerance is ±k sigma), tmin, tmax (gap limits, optional) }
  function toleranceStack(inp) {
    var e = {}, k = inp.tk, i;
    if ([3, 4, 5].indexOf(k) < 0) e.tk = 'Choose 3, 4 or 5.';
    var has = function (f) { return inp[f] !== null && inp[f] !== undefined; };
    if (has('tmin')) validate(inp, [['tmin', {}]], e);
    if (has('tmax')) validate(inp, [['tmax', {}]], e);
    if (!e.tmin && !e.tmax && has('tmin') && has('tmax') && !(inp.tmax > inp.tmin)) e.tmax = 'Must be more than the smallest gap.';
    if (hasErr(e)) return out(e);
    var lines = String(inp.tdata || '').split(/\r?\n/), dims = [];
    for (i = 0; i < lines.length; i++) {
      if (lines[i].trim() === '') continue;
      var p = stackLine(lines[i]);
      if (p.err) return out({ tdata: 'Line ' + (i + 1) + ': ' + p.err });
      dims.push(p);
    }
    if (dims.length < 2) return out({ tdata: 'Enter at least 2 dimensions, one per line.' });
    if (dims.length > 40) return out({ tdata: 'At most 40 dimensions.' });
    var dp = 0, nominal = 0, mean = 0, wc = 0, ss = 0;
    dims.forEach(function (q) {
      q.mid = q.nom + (q.up + q.lo) / 2; q.t = (q.up - q.lo) / 2;
      nominal += q.dir * q.nom; mean += q.dir * q.mid; wc += q.t; ss += q.t * q.t;
      dp = Math.max(dp, q.dp);
    });
    if (!(wc > 0)) return out({ tdata: 'Every tolerance is zero.' });
    var rss = Math.sqrt(ss), sigma = rss / k, d = Math.min(dp, 5) + 1;
    var tmin = has('tmin') ? inp.tmin : null, tmax = has('tmax') ? inp.tmax : null;
    var dev = function (v) { return v === 0 ? '0' : (v > 0 ? '+' : '-') + fixed(Math.abs(v), Math.min(dp, 6)); };
    var top = null, rows = dims.map(function (q, j) {
      var r = { name: q.name || 'Dimension ' + (j + 1), nomTxt: (q.dir > 0 ? '+' : '-') + fixed(q.nom, Math.min(dp, 6)),
        tolTxt: (q.up === -q.lo ? '±' + fixed(q.up, Math.min(dp, 6)) : dev(q.up) + ' / ' + dev(q.lo)),
        wcShare: q.t / wc * 100, rssShare: q.t * q.t / ss * 100 };
      if (!top || r.rssShare > top.rssShare) top = r;
      return r;
    });
    var res = { n: dims.length, nominal: nominal, mean: mean, wc: wc, wcMin: mean - wc, wcMax: mean + wc, rss: rss,
      rssMin: mean - rss, rssMax: mean + rss, sigma: sigma, rows: rows, pLow: null, pHigh: null, ppm: null, cpk: null };
    res.txt = { nominal: fixed(nominal, d), mean: fixed(mean, d), wc: '±' + fixed(wc, d), wcMin: fixed(res.wcMin, d),
      wcMax: fixed(res.wcMax, d), rss: '±' + fixed(rss, d), rssMin: fixed(res.rssMin, d), rssMax: fixed(res.rssMax, d),
      sigma: fixed(sigma, d + 1) };
    var eps = 1e-9 * Math.max(1, Math.abs(mean) + wc), verdict = '';
    if (tmin !== null || tmax !== null) {
      var cp = [];
      if (tmin !== null) { res.pLow = tail((mean - tmin) / sigma); cp.push(mean - tmin); }
      if (tmax !== null) { res.pHigh = tail((tmax - mean) / sigma); cp.push(tmax - mean); }
      res.ppm = ((res.pLow || 0) + (res.pHigh || 0)) * 1e6;
      res.cpk = Math.min.apply(null, cp) / (3 * sigma);
      var side = function (lo, hi) {
        var a = tmin !== null && lo < tmin - eps, b = tmax !== null && hi > tmax + eps;
        return a && b ? 'at both ends' : (a ? 'below the smallest gap' : (b ? 'above the largest gap' : ''));
      };
      var wcOut = side(res.wcMin, res.wcMax), rssOut = side(res.rssMin, res.rssMax);
      if (!wcOut) verdict = 'Worst case: inside the limits. Every assembly fits, even with all parts at their tolerance limits.';
      else if (!rssOut) verdict = 'Worst case: outside the limits, ' + wcOut + '. RSS: inside. The design works statistically ' +
        'if the parts are made centred and capable; the expected share outside is shown above.';
      else verdict = 'RSS: outside the limits too, ' + rssOut + '. Change the nominal, tighten the biggest contributors or ' +
        'widen the gap limits.';
    }
    res.verdict = verdict;
    var notes = [];
    if (res.wcMin < -eps) notes.push('A negative gap means the parts overlap (interference).');
    if (dims.length <= 3) notes.push('RSS assumes several independent dimensions from centred, capable processes. With only ' +
      dims.length + ' it is optimistic: rely on the worst case.');
    if (top.rssShare >= 50) notes.push(top.name + ' alone gives ' + Math.round(top.rssShare) + ' % of the RSS variation: ' +
      'tightening it helps most.');
    res.note = notes.join(' ');
    return out(e, res);
  }

  /* Reliability demonstration (success run) -------------------------------------- */
  // Smallest n with P(at most f failures | n parts, failure probability 1 - R) <= 1 - C.
  function successRunN(R, C, f) {
    var p = 1 - R, a = 1 - C, lo = f, hi = Math.max(f + 1, Math.ceil(Math.log(a) / Math.log(R)));
    while (binomCdf(f, hi, p) > a) { lo = hi; hi *= 2; }
    while (hi - lo > 1) {
      var m = Math.floor((lo + hi) / 2);
      if (binomCdf(f, m, p) > a) lo = m; else hi = m;
    }
    return hi;
  }

  // inp: { rrel (%), rconf (%), rfail (failures allowed) }
  function reliabilitySampleSize(inp) {
    var e = validate(inp, [['rrel', { gt: 0, le: 99.999 }], ['rconf', { gt: 0, lt: 100 }], ['rfail', { int: true, ge: 0, le: 20 }]]);
    if (hasErr(e)) return out(e);
    var R = inp.rrel / 100, C = inp.rconf / 100, f = inp.rfail, rows = [], k;
    for (k = 0; k <= Math.max(3, f); k++) rows.push({ f: k, n: successRunN(R, C, k) });
    var n = rows[f].n, n0 = rows[0].n, notes = [];
    if (f > 0) notes.push('Allowing ' + f + (f === 1 ? ' failure' : ' failures') + ' needs ' + (n - n0) + ' more parts than a ' +
      'zero-failure test, but one early failure does not end it.');
    else notes.push('One failure ends this test. If a failure is possible, plan the one-failure test (' + rows[1].n +
      ' parts) from the start; after a failure, find and fix the cause and start a new test.');
    return out(e, { n: n, n0: n0, rows: rows, note: notes.join(' ') });
  }

  // inp: { dn (parts tested), dfail (failures), dconf (%) }
  function reliabilityDemonstrated(inp) {
    var e = validate(inp, [['dn', { int: true, ge: 1, le: 1000000 }], ['dfail', { int: true, ge: 0 }], ['dconf', { gt: 0, lt: 100 }]]);
    if (!e.dn && !e.dfail && inp.dfail >= inp.dn) e.dfail = 'Must be fewer than the parts tested.';
    if (hasErr(e)) return out(e);
    var n = inp.dn, f = inp.dfail, a = 1 - inp.dconf / 100;
    var pU = f === 0 ? 1 - Math.pow(a, 1 / n) : solveDown(function (p) { return binomCdf(f, n, p); }, a, 0, 1);
    return out(e, { rel: (1 - pU) * 100, pfail: pU * 100, ppm: pU * 1e6, observed: f / n * 100 });
  }

  var fns = { oee: oee, taktTime: taktTime, processCapability: processCapability, parseValues: parseValues, erfc: erfc,
    actionPriority: actionPriority, apLookup: apLookup,
    normInv: normInv, sigmaLevel: sigmaLevel, controlLimits: controlLimits, aqlPlan: aqlPlan, binomCdf: binomCdf,
    poisCdf: poisCdf, gageRR: gageRR, toleranceStack: toleranceStack, stackLine: stackLine,
    reliabilitySampleSize: reliabilitySampleSize, reliabilityDemonstrated: reliabilityDemonstrated };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
