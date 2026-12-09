/* Shopfloor Tools: ISO 9001:2026 transition readiness check.
   Same rules as calc.js: pure functions returning { errors, result }. Loaded after calc.js.
   Dates and audit rules: Global ACI transition requirements for ISO 9001:2026 (end of transition 30 Sep 2029). */
(function (root) {
  'use strict';
  var B = (typeof module !== 'undefined' && module.exports) ? require('./calc.js') : root.ST.calc;
  var validate = B._h.validate, out = B._h.out;

  // [input id, open item, clause, start (weeks before the audit)]
  var ITEMS = [
    ['q1', 'Buy ISO 9001:2026, ideally the version with the changes marked', 'All', 26],
    ['q2', 'Brief top management on the changes and name a sponsor', '5.1', 26],
    ['q3', 'Agree the audit route, date and any extra audit time with the certification body, in writing', 'Audit', 26],
    ['q4', 'Gap analysis against the 2026 edition, starting with the changed clauses', 'All', 24],
    ['q5', 'Decide which interested-party requirements the QMS addresses, and record why', '4.2', 20],
    ['q6', 'Check that the climate change decision is still valid', '4.1', 20],
    ['q7', 'Quality policy linked to context and strategy; leadership evidence for quality culture and ethical behavior', '5.1.1, 5.2', 20],
    ['q8', 'Separate risks from opportunities; analyze, evaluate and check the effectiveness of each action', '6.1', 20],
    ['q9', 'Change planning that covers effectiveness, communication and a review of the results', '6.3', 20],
    ['q10', 'Update clause references and wording in your documents (10.3 no longer exists)', '7.5, 10.1', 16],
    ['q11', 'Brief all staff on quality culture, ethical behavior and their own contribution', '7.3', 12],
    ['q12', 'Update the internal auditors on the changes', '9.2', 12],
    ['q13', 'Internal audit of at least the changed clauses, findings closed or planned', '9.2', 8],
    ['q14', 'Management review with the new inputs and a readiness decision', '9.3', 4]
  ];
  var WEEKS_PER_MONTH = 52 / 12;
  var ROUTE = {
    surv: 'At a surveillance audit the certification body decides whether extra audit time is needed and must ' +
      'justify it. Ask for the figure in writing.',
    recert: 'A recertification audit already covers the whole system, so extra transition time may not be needed. ' +
      'If your recertification falls in 2027, ask whether it will be done to 2015 or 2026.',
    special: 'A separate special audit needs its own date and fee. Book it early: audit capacity will be tightest in ' +
      'the last year of the transition.',
    none: 'Agree the route first: surveillance, recertification or a separate special audit. The other dates follow ' +
      'from it.'
  };

  function isoTransition(inp) {
    var rules = [['tmon', { ge: 0, le: 60 }]];
    for (var i = 0; i < ITEMS.length; i++) rules.push([ITEMS[i][0], { ge: 0, le: 2, int: true }]);
    var e = validate(inp, rules);
    if (!ROUTE[inp.route]) e.route = 'Pick a route.';
    if (Object.keys(e).length) return out(e);

    var weeks = inp.tmon * WEEKS_PER_MONTH, pts = 0, done = 0, part = 0, need = 0, steps = [];
    for (var j = 0; j < ITEMS.length; j++) {
      var it = ITEMS[j], v = inp[it[0]];
      pts += v;
      if (v === 2) { done++; continue; }
      if (v === 1) part++;
      need = Math.max(need, it[3]);
      var late = weeks < it[3];
      steps.push({
        when: late ? 'Now (' + it[3] + ' weeks before)' : it[3] + ' weeks before',
        item: (v === 1 ? 'Finish: ' : '') + it[1], clause: it[2], late: late, start: it[3]
      });
    }
    steps.sort(function (a, b) { return b.start - a.start; });
    var open = ITEMS.length - done, score = pts / (2 * ITEMS.length) * 100;
    var status;
    if (open === 0) status = 'Ready: every item is done. Keep the evidence where the auditor can see it.';
    else if (weeks >= need) status = 'On track: ' + Math.floor(weeks) + ' weeks left and the open items usually need ' +
      need + '. Start with the first row below.';
    else if (weeks >= need * 0.6) status = 'Tight: ' + Math.floor(weeks) + ' weeks left for work that usually takes ' +
      need + '. Run the rows marked Now in parallel, or ask the certification body for a later date.';
    else status = 'Behind: ' + Math.floor(weeks) + ' weeks left for work that usually takes ' + need + '. Move the ' +
      'audit date if you can. The transition must be finished, certificate included, before 30 September 2029.';
    var notes = [];
    if (inp.q3 !== 2) notes.push('Without a date agreed with the certification body, the plan has no fixed end.');
    if (inp.q4 === 0 && open > 1) notes.push('Do the gap analysis first: it shows which of the other rows matter most for you.');
    return out(e, {
      score: score, done: done, part: part, open: open, weeks: weeks, need: need, status: status,
      route: ROUTE[inp.route], note: notes.join(' '), steps: steps.length ? steps : [{ when: '-', item: 'Nothing open', clause: '-' }]
    });
  }

  var fns = { isoTransition: isoTransition, ISO_ITEMS: ITEMS };
  if (typeof module !== 'undefined' && module.exports) module.exports = fns;
  else { for (var k in fns) root.ST.calc[k] = fns[k]; }
})(this);
