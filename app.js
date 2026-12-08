'use strict';
// grad_school_vs_job_checker MVP (BL-059). Vanilla JS, no CDN. All presets = 参考目安（2026年12月時点）
var STORAGE_KEY = 'grad_school_vs_job_checker_v1';
var BADGE = '参考目安（2026年12月時点）';
// 厚労省 令和7年賃金構造基本統計調査 第3表 所定内給与（月額・千円・男女計）: [from age, 大学卒, 大学院卒]
var WAGE = [[20, 263.9, 298.8], [25, 296.4, 335.0], [30, 340.3, 406.1], [35, 382.2, 466.6],
            [40, 425.3, 553.7], [45, 458.4, 617.8], [50, 494.9, 648.3], [55, 529.1, 676.2]];
var NATIONAL = { entrance: 282000, tuitionYear: 535800 };
var PRIVATE = { firstYear: 1090714, laterYear: 811006 };
var JASSO_DOC = { m_low: 50000, m_high: 88000, d_low: 80000, d_high: 122000 };
var SPRING_YEAR = 2160000, DC_YEAR = 2400000, REPAY_YEARS = 20, START_AGE = 22, END_AGE = 60;

var DEFAULTS = { univ: 'national', customMasterTuition: 0, customDoctorTuition: 0, waiverPct: 0, age: 21,
  masterJasso: 0, masterExempt: 'none', doctorRoute: 'none', doctorJasso: 80000, doctorJassoConcurrent: false,
  taMan: 60, bonusMonths: 4.0, takeHomePct: 78, rateOfReturnPct: 0, wageMultiplier: 1 };

function num(v, d) { var n = Number(v); return (v === '' || v === null || v === undefined || !isFinite(n) || n < 0) ? d : n; }
function monthlyWage(age, col) { // col 1 = 大学卒, 2 = 大学院卒 ; step function by age band
  var row = WAGE[0];
  for (var i = 0; i < WAGE.length; i++) if (age >= WAGE[i][0]) row = WAGE[i];
  return row[col] * 1000;
}
function normalize(input) {
  var i = input || {}, s = JSON.parse(JSON.stringify(DEFAULTS));
  s.univ = ['national', 'private', 'custom'].indexOf(i.univ) >= 0 ? i.univ : 'national';
  s.customMasterTuition = num(i.customMasterTuition, 0);
  s.customDoctorTuition = num(i.customDoctorTuition, 0);
  s.waiverPct = Math.min(100, num(i.waiverPct, 0));
  s.age = num(i.age, DEFAULTS.age);
  s.masterJasso = num(i.masterJasso, 0);
  s.masterExempt = ['none', 'half', 'full'].indexOf(i.masterExempt) >= 0 ? i.masterExempt : 'none';
  s.doctorRoute = ['none', 'jasso_only', 'spring', 'jsps_dc'].indexOf(i.doctorRoute) >= 0 ? i.doctorRoute : 'none';
  s.doctorJasso = num(i.doctorJasso, DEFAULTS.doctorJasso);
  s.doctorJassoConcurrent = i.doctorJassoConcurrent === true || i.doctorJassoConcurrent === 'true';
  s.taMan = num(i.taMan, DEFAULTS.taMan);
  s.bonusMonths = num(i.bonusMonths, DEFAULTS.bonusMonths);
  s.takeHomePct = Math.min(100, num(i.takeHomePct, DEFAULTS.takeHomePct));
  s.rateOfReturnPct = num(i.rateOfReturnPct, 0);
  s.wageMultiplier = num(i.wageMultiplier, 1) || 1;
  return s;
}
function exemptRate(k) { return k === 'full' ? 1 : (k === 'half' ? 0.5 : 0); }

function tuition(s) { // returns {master, doctor} self-pay after waiver
  var m, d;
  if (s.univ === 'national') { m = NATIONAL.entrance + NATIONAL.tuitionYear * 2; d = NATIONAL.tuitionYear * 3; }
  else if (s.univ === 'private') { m = PRIVATE.firstYear + PRIVATE.laterYear; d = PRIVATE.laterYear * 3; }
  else { m = s.customMasterTuition; d = s.customDoctorTuition; }
  var keep = 1 - s.waiverPct / 100;
  return { master: Math.round(m * keep), doctor: Math.round(d * keep) };
}

function simulate(s, route) { // route: 'A' | 'B' | 'C'; returns yearly net wealth array indexed by age (end of year), 22..59
  var r = s.rateOfReturnPct / 100, t = tuition(s), flows = {}, age;
  for (age = START_AGE; age < END_AGE; age++) flows[age] = 0;
  var workStart = route === 'A' ? 22 : (route === 'B' ? 24 : 27);
  var wageCol = route === 'A' ? 1 : 2;
  var take = s.takeHomePct / 100, bonus = s.bonusMonths;
  for (age = workStart; age < END_AGE; age++) {
    flows[age] += monthlyWage(age, wageCol) * s.wageMultiplier * (12 + bonus) * take;
  }
  var ta = s.taMan * 10000, loanTotals = [];
  if (route !== 'A') {
    for (age = 22; age < 24; age++) { flows[age] += ta - t.master / 2 + (s.masterJasso * 12); }
    var mLoan = s.masterJasso * 24;
    loanTotals.push({ amount: mLoan * (1 - exemptRate(s.masterExempt)), start: workStart });
  }
  if (route === 'C') {
    var dRoute = s.doctorRoute, sup = 0, dLoanMonthly = 0, dEx = exemptRate(s.masterExempt);
    if (dRoute === 'spring') sup = SPRING_YEAR; else if (dRoute === 'jsps_dc') sup = DC_YEAR;
    if (dRoute === 'jasso_only' || s.doctorJassoConcurrent) dLoanMonthly = s.doctorJasso;
    if (dRoute === 'spring' && s.doctorJassoConcurrent) dEx = 0; // 重複禁止ルール: 業績免除対象外
    for (age = 24; age < 27; age++) { flows[age] += ta + sup - t.doctor / 3 + dLoanMonthly * 12; }
    loanTotals.push({ amount: dLoanMonthly * 36 * (1 - dEx), start: workStart });
  }
  loanTotals.forEach(function (l) {
    for (var k = 0; k < REPAY_YEARS; k++) { var a = l.start + k; if (a < END_AGE) flows[a] -= l.amount / REPAY_YEARS; }
    // repayments beyond END_AGE are counted as a lump at the end so the comparison is not flattered
    var beyond = Math.max(0, l.start + REPAY_YEARS - END_AGE);
    if (beyond > 0) flows[END_AGE - 1] -= l.amount * beyond / REPAY_YEARS;
  });
  var w = 0, out = {};
  for (age = START_AGE; age < END_AGE; age++) { w = w * (1 + r) + flows[age]; out[age] = Math.round(w); }
  return out;
}

function calculate(input) {
  var s = normalize(input), t = tuition(s);
  var A = simulate(s, 'A'), B = simulate(s, 'B'), C = simulate(s, 'C');
  var last = END_AGE - 1, wealth = { A: A[last], B: B[last], C: C[last] };
  var best = 'A'; if (wealth.B > wealth[best]) best = 'B'; if (wealth.C > wealth[best]) best = 'C';
  function crossing(X) { var age; for (age = 24; age <= last; age++) { if (X[age] >= A[age]) return age; } return null; }
  var breakevenB = crossing(B), breakevenC = crossing(C);
  var opp = { aheadAt24: A[23] - B[23], tuitionMaster: t.master, tuitionDoctor: t.doctor,
    masterLoanTotal: s.masterJasso * 24, masterLoanRepay: Math.round(s.masterJasso * 24 * (1 - exemptRate(s.masterExempt))) };

  var alerts = [], doctorSupport = s.doctorRoute === 'spring' ? SPRING_YEAR : (s.doctorRoute === 'jsps_dc' ? DC_YEAR : 0);
  var income = s.taMan * 10000 + doctorSupport;
  var effAge = s.doctorRoute !== 'none' ? Math.max(s.age, 24) : s.age;
  alerts.push({ id: 'initial_salary_illusion', text: '初任給は院卒が約+3.7万円/月高いが、学部卒は先に2年分の手取りを得ます（24歳時点で学部卒が約' + Math.round(opp.aheadAt24 / 10000) + '万円先行）。' + (breakevenB ? '修士は' + breakevenB + '歳で逆転する試算。' : '60歳時点でも修士は逆転しない試算。') });
  if (s.doctorRoute === 'spring' && s.doctorJassoConcurrent) alerts.push({ id: 'spring_jasso_overlap', text: 'JASSO第一種（博士）とJST SPRING等の併用は、期間が重複しなくても業績免除の対象外・採用取消・遡及取消のリスク（最大439.2万円の免除機会喪失）。' });
  if (s.doctorRoute === 'spring' || s.doctorRoute === 'jsps_dc' || income > 1300000) alerts.push({ id: 'dependent_130', text: '年収130万円超で親の健康保険の扶養から外れ、国民健康保険料が発生する可能性（SPRINGは雑所得、学振DCは給与所得）。' });
  if (effAge >= 23 && income > 1360000) alerts.push({ id: 'specific_relative_excluded', text: '23歳以上は特定親族特別控除（19〜22歳対象）の対象外。合計所得62万円（給与収入136万円）超で親の扶養控除（38万円）が消滅する可能性。' });
  if (s.masterJasso > 0 && s.masterExempt !== 'full') alerts.push({ id: 'repay_burden', text: '業績免除が全額でない場合の修士JASSO返還額: 約' + Math.round(opp.masterLoanRepay / 10000) + '万円。免除は対象者の約3割で確実ではありません。' });
  if (s.univ === 'private' && (s.masterExempt === 'full' || s.waiverPct >= 50)) alerts.push({ id: 'private_exempt_overtrust', text: '私立院の学費と業績免除（約3割枠）・授業料免除の前提を過信していませんか。免除なしの場合の試算も確認を。' });
  return { state: s, wealth: wealth, best: best, breakevenB: breakevenB, breakevenC: breakevenC, opp: opp, tuition: t, alerts: alerts, series: { A: A, B: B, C: C } };
}

function buildChecklist(r) {
  var out = ['【院進 vs 就職 確認チェックリスト（' + BADGE + '）】',
    '60歳時点の累積純資産: 学部卒 ' + r.wealth.A + '円 / 修士卒 ' + r.wealth.B + '円 / 博士卒 ' + r.wealth.C + '円'];
  r.alerts.forEach(function (a) { out.push('□ ' + a.text); });
  out.push('□ 志望研究科の学費・授業料免除制度・JASSO予約採用の条件を公式情報で確認する');
  out.push('□ 博士進学時はJASSO第一種とSPRING/BOOST等の併用可否を事前に確認する');
  out.push('□ 扶養・健康保険・特定親族特別控除の扱いは国税庁・保険者の公式情報で確認する');
  out.push('※統計は過去調査の平均値で、実際の生涯賃金は業界・企業規模・キャリアにより異なります。');
  return out.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { calculate: calculate, buildChecklist: buildChecklist, normalize: normalize, DEFAULTS: DEFAULTS, STORAGE_KEY: STORAGE_KEY, JASSO_DOC: JASSO_DOC };
}

if (typeof document !== 'undefined') {
  (function () {
    var $ = function (id) { return document.getElementById(id); };
    var FIELDS = ['univ', 'customMasterTuition', 'customDoctorTuition', 'waiverPct', 'age', 'masterJasso', 'masterExempt', 'doctorRoute', 'doctorJasso', 'taMan', 'bonusMonths', 'takeHomePct', 'rateOfReturnPct', 'wageMultiplier'];
    function load() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { return {}; } }
    function save(s) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) {} }
    function read() { var st = {}; FIELDS.forEach(function (f) { st[f] = $(f).value; }); st.doctorJassoConcurrent = $('doctorJassoConcurrent').checked; return st; }
    function yen(n) { return Number(n).toLocaleString('ja-JP') + '円'; }
    function render() {
      var st = read(); save(st); var r = calculate(st);
      $('wA').textContent = yen(r.wealth.A); $('wB').textContent = yen(r.wealth.B); $('wC').textContent = yen(r.wealth.C);
      $('best').textContent = { A: '学部卒就職', B: '修士卒就職', C: '博士卒就職' }[r.best] + 'が最有利（試算）';
      $('breakeven').textContent = r.breakevenB ? r.breakevenB + '歳で修士が学部卒を逆転' : '60歳時点で未逆転';
      $('opp').textContent = '24歳時点の学部卒先行額 ' + yen(r.opp.aheadAt24) + ' ／ 修士学費自己負担 ' + yen(r.tuition.master) + ' ／ 修士奨学金返還額（免除後） ' + yen(r.opp.masterLoanRepay);
      var ul = $('alerts'); ul.innerHTML = '';
      r.alerts.forEach(function (a) { var li = document.createElement('li'); li.className = 'alert'; li.textContent = a.text; ul.appendChild(li); });
      window.__lastChecklist = buildChecklist(r);
    }
    function init() {
      var saved = load(), n = normalize(saved);
      FIELDS.forEach(function (f) { $(f).value = n[f]; });
      $('doctorJassoConcurrent').checked = n.doctorJassoConcurrent;
      var ins = document.querySelectorAll('input,select'); for (var i = 0; i < ins.length; i++) { ins[i].addEventListener('input', render); ins[i].addEventListener('change', render); }
      $('copyBtn').addEventListener('click', function () {
        var t = window.__lastChecklist || '';
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { $('copyMsg').textContent = 'コピーしました'; }, function () { $('copyMsg').textContent = 'コピーに失敗しました'; });
        else { $('copyOut').value = t; $('copyOut').hidden = false; $('copyMsg').textContent = '下の欄から手動でコピーしてください'; }
      });
      render();
    }
    document.addEventListener('DOMContentLoaded', init);
  })();
}
