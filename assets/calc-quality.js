/* Shopfloor Tools: production and quality calculators (OEE, takt time, process capability).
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

  var fns = { oee: oee, taktTime: taktTime, processCapability: processCapability, parseValues: parseValues, erfc: erfc,
    actionPriority: actionPriority, apLookup: apLookup };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
