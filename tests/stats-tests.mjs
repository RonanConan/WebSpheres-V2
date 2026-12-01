import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = require(path.join(root, 'analysis-stats.js'));
const A = require(path.join(root, 'analysis-core.js'));

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ FAIL: ' + msg); } };
const near = (a, b, tol = 1e-9) => (a === null || b === null ? a === b : Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)));
const nearRel = (a, b, tol) => a !== null && Math.abs(a - b) <= tol * Math.abs(b);

console.log('DISTRIBUTIONS (R values)');
{
    const f = [[0.5, 1, 9, 0.497399024488608], [3.2, 10, 90, 0.00147186189100823], [1.1, 7.3, 65.8, 0.374040408344885], [25, 1, 12, 0.000309311211283889], [120, 10, 200, 7.72433185370669e-79], [0.01, 2, 5, 0.990069582298048], [4.5, 1, 1, 0.280437798007543], [800, 3, 40, 1.00222703065627e-35]];
    ok(f.every(([x, a, b, p]) => nearRel(S.fUpper(x, a, b), p, 1e-10)), 'F upper tail matches R pf() to 10 digits, including very small p values');
    const t = [[0.3, 4, 0.77912142827746], [2.1, 11, 0.059600319608066], [-3.7, 8, 0.0060426075049824], [12, 30, 5.58018541519926e-13], [1.96, 1000, 0.0502731849557487], [45, 5, 1.02316619033553e-07]];
    ok(t.every(([x, df, p]) => nearRel(S.tTwoSided(x, df), p, 1e-10)), 'two-sided t p values match R pt()');
    const q = [[1, 12.7062047361747], [2, 4.30265272974946], [3, 3.18244630528371], [5, 2.57058183563631], [8, 2.30600413520417], [11, 2.20098516009164], [29, 2.0452296421327], [100, 1.98397151852355], [1000, 1.96233908082641]];
    ok(q.every(([df, v]) => nearRel(S.tCritical(df), v, 1e-12)), 'the 97.5% t quantile for 95% confidence intervals matches R qt()');
    const holm = S.holm([0.04, 0.001, null, 0.2, 0.03, 0.5, 0.0005, null, 0.049, 0.9, 0.01]);
    ok([0.2, 0.008, null, 0.6, 0.18, 1, 0.0045, null, 0.2, 1, 0.07].every((v, i) => near(holm[i], v, 1e-12)), 'Holm correction matches R p.adjust(), skipping tests that could not be run');
}

let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
const pct = (x) => Math.round(Math.min(100, Math.max(0, x)) / 3.125) * 3.125;
function subjectDhu(shift, orderShift) {
    const centre = 6 + normal() * 0.8 + orderShift;
    const slope = 1.2 + rand() * 0.8;
    const y = [];
    for (let t = 1; t <= 11; t++) for (let c = 0; c < 2; c++) y.push(pct(100 / (1 + Math.exp(-slope * (t - centre + c * shift))) + normal() * 6));
    return y;
}
const sets = {};
const make = (name, sizes, targets, shifts) => {
    const subjects = [];
    sizes.forEach((n, g) => {
        for (let i = 0; i < n; i++) subjects.push({ group: sizes.length > 1 ? `order${g + 1}` : '', y: targets === 11 ? subjectDhu(shifts[g], g * 0.4) : [50 + normal() * 12, 50 + shifts[g] * 8 + normal() * 12] });
    });
    sets[name] = subjects;
};
make('A', [10], 11, [0.7]); make('B', [6, 6], 11, [0.9, 0.2]); make('C', [7, 4], 11, [0.8, 0.1]); make('D', [4, 3, 5], 11, [0.6, 0.3, 1.0]); make('E', [5, 8], 1, [1.0, 0.2]); make('F', [9], 1, [0.7]);
const TWO = [{ name: 'Target', levels: 11 }, { name: 'Condition', levels: 2 }];
const ONE = [{ name: 'Condition', levels: 2 }];
const R = {
    A: [['Target', 181.681983542215, 10, 90, 3.72341456995643e-55, 0.179667733782318, 1.43389582873971e-11, 0.952800994447347], ['Condition', 101.467587672689, 1, 9, 3.36760975164397e-06, null, null, 0.918528138528139], ['Target × Condition', 6.56771300448431, 10, 90, 1.48179639278172e-07, 0.376355996120673, 0.000618129255618927, 0.421880400967854]],
    C: [['Order', 1.47207865808355, 1, 9, 0.255899093775143, null, null, 0.140571772438629], ['Target', 198.551389843233, 10, 90, 8.33764030465307e-57, 0.139724428508165, 1.18541733336172e-09, 0.956637245326096], ['Target × Order', 1.47579378225322, 10, 90, 0.161499530188846, 0.139724428508165, 0.258148808889825, 0.140876559135148], ['Condition', 57.4344409262581, 1, 9, 3.40170012512596e-05, null, null, 0.864528099062503], ['Condition × Order', 22.3257543966734, 1, 9, 0.00108144395161573, null, null, 0.712696464192552], ['Target × Condition', 2.13664310462485, 10, 90, 0.0292588936363825, 0.338023273032964, 0.10968916011378, 0.191857015130308], ['Target × Condition × Order', 2.88965160721003, 10, 90, 0.00356145661954529, 0.338023273032964, 0.0460108372930871, 0.24303921617499]],
    D: [['Order', 0.619826210788646, 2, 9, 0.559509963669436, null, null, 0.121063916092021], ['Target', 273.716677197516, 10, 90, 7.96567022526308e-63, 0.152629698448649, 2.71785584559753e-11, 0.968166009556938], ['Target × Order', 0.628493922675747, 20, 90, 0.881293238088674, 0.152629698448649, 0.611289314092764, 0.122549413561133], ['Condition', 47.7004474881818, 1, 9, 7.01552892733096e-05, null, null, 0.84127109399135], ['Condition × Order', 4.90970485242621, 2, 9, 0.0361713156510829, null, null, 0.52177033492823], ['Target × Condition', 9.30037048447222, 10, 90, 2.07832006934787e-10, 0.304342397263062, 0.000198159716973946, 0.508206677693413], ['Target × Condition × Order', 1.30474422271087, 20, 90, 0.197100427179292, 0.304342397263062, 0.288028466601821, 0.224772043806185]],
    E: [['Order', 0.0767751713793307, 1, 11, 0.786853878168209, null, null, 0.00693118440985475], ['Condition', 0.506802775826581, 1, 11, 0.491349081859595, null, null, 0.0440437527000349], ['Condition × Order', 3.71862391203345, 1, 11, 0.0800072638356276, null, null, 0.252647525628617]],
    F: [['Condition', 5.09911322191988, 1, 8, 0.0538800789437675, null, null, 0.389271635074281]]
};
const matches = (effects, expected) => effects.length === expected.length && expected.every(([name, F, df1, df2, p, eps, pGG, eta]) => {
    const e = effects.find(x => x.effect === name);
    return e && near(e.F, F, 1e-8) && e.df1 === df1 && e.df2 === df2 && nearRel(e.p, p, 1e-6) && near(e.epsilon, eps, 1e-8) && (pGG === null ? e.pGG === null : nearRel(e.pGG, pGG, 1e-6)) && near(e.eta, eta, 1e-9);
});

console.log('ANOVA (R values: lm with sum contrasts, aov, anova.mlm)');
{
    ok(matches(S.anova(sets.A, TWO), R.A), 'single order, Target × Condition: F, df, p, Greenhouse-Geisser ε and p, partial η² match R');
    ok(matches(S.anova(sets.C, TWO), R.C), 'two unequal order groups (7 and 4): the mixed ANOVA matches R with Type III sums of squares');
    ok(matches(S.anova(sets.D, TWO), R.D), 'three order groups: every effect matches R');
    ok(matches(S.anova(sets.E, ONE), R.E), 'Condition × Order with unequal groups matches R');
    ok(matches(S.anova(sets.F, ONE), R.F), 'a two-level repeated-measures ANOVA matches R');
    const balanced = S.anova(sets.B, TWO);
    ok(balanced.length === 7 && balanced.map(e => e.effect).join('|') === 'Order|Target|Target × Order|Condition|Condition × Order|Target × Condition|Target × Condition × Order', 'a mixed ANOVA lists Order and every within effect with its Order interaction');
    ok(balanced.filter(e => e.effect.includes('Target')).every(e => e.epsilon > 0 && e.epsilon <= 1) && balanced.filter(e => !e.effect.includes('Target')).every(e => e.epsilon === null), 'only effects that include Target get a Greenhouse-Geisser correction');
}

console.log('PAIRED T-TESTS (R t.test)');
{
    const t = S.pairedT(sets.F.map(s => s.y[0]), sets.F.map(s => s.y[1]));
    ok(near(t.t, 2.25812161362489) && t.df === 8 && nearRel(t.p, 0.0538800789437677, 1e-8) && near(t.lo, -0.220653883649781, 1e-8) && near(t.hi, 21.0325613340492, 1e-8) && near(t.dz, 0.752707204541629), 'paired t, df, p, 95% CI of the difference and d_z match R');
    const f = S.anova(sets.F, ONE)[0];
    ok(near(f.F, t.t * t.t) && nearRel(f.p, t.p, 1e-10), 'with two conditions the ANOVA F is t squared, with the same p');
    const tests = Array.from({ length: 11 }, (_, k) => S.pairedT(sets.A.map(s => s.y[k * 2]), sets.A.map(s => s.y[k * 2 + 1])));
    const holm = S.holm(tests.map(x => x.p));
    const rT = [1.96396101212393, -0.156173761888606, 0.943456353049726, 3.72104203767625, 4.16025147168922, 5.4679342611946, 2.68615771676081, 1.20482899335375, 0.245769576155712, 0.970494958830946, 0.70929936561519];
    const rHolm = [0.567883321920883, 1, 1, 0.042866510293265, 0.0244679837430783, 0.00435952731451301, 0.19962460716787, 1, 1, 1, 1];
    ok(tests.every((x, i) => near(x.t, rT[i])) && holm.every((x, i) => near(x, rHolm[i], 1e-8)), 'per-target follow-up t values and Holm-corrected p values match R');
    const flat = S.pairedT([10, 20, 30], [15, 25, 35]);
    ok(flat.t === null && flat.p === null && flat.difference === 5, 'a test where every difference is the same is reported as not testable');
    const base = [1 / 3, 2 / 3, 5 / 7, 9 / 11];
    const noisy = S.pairedT(base, base.map(v => v + 0.3));
    ok(noisy.t === null && S.anova(base.map(v => ({ group: '', y: [v, v + 0.3] })), ONE)[0].F === null, 'differences that are equal apart from rounding noise are not testable either, as R\'s t.test also refuses them');
    ok(S.pairedT([1, 2, 3, 4], [1.5, 2.6, 3.4, 4.7]).t !== null, 'ordinary data are still tested');
}

console.log('PREPARING THE DATA');
const blocksOf = [];
function person(id, hand, plan, options = {}) {
    const rows = [], blocks = [], pse = [];
    plan.forEach(([condition, shares, psePoint], i) => {
        const order = options.sameNumber ? 1 : i + 1, session = options.session || 1;
        const name = `${condition === 'BT' ? 'boost' : 'baseline'}-${plan.slice(0, i + 1).filter(p => p[0] === condition).length}`;
        blocks.push({ ID: id, Session: session, BlockOrder: order, Condition: condition, Block: name });
        for (let physical = 1; physical <= 11; physical++) {
            const t = hand === 'LEFT' ? 12 - physical : physical;
            const per = options.per || 10;
            const own = Math.round(shares[t - 1] / 100 * per);
            for (let r = 0; r < per; r++) rows.push({ ID: id, Session: session, BlockOrder: order, Block: name, Target: physical, Hand: options.skipAt === physical && r === 0 && condition === 'NM' ? null : r < own ? hand : (hand === 'LEFT' ? 'RIGHT' : 'LEFT') });
        }
        pse.push({ ID: id, Session: session, BlockOrder: order, Block: name, PSE: psePoint === undefined ? 6 : psePoint, PSE_bounded: false });
    });
    return { rows, blocks, pse, hand };
}
const curve = (centre, jitter) => Array.from({ length: 11 }, (_, t) => Math.round(Math.min(100, Math.max(0, 100 / (1 + Math.exp(-1.4 * (t + 1 - centre))) + jitter * ((t * 7) % 5 - 2))) / 10) * 10);
function build(people) {
    const result = { rows: [], blocks: [] };
    const tables = { counted: {}, pse: [] };
    Object.entries(people).forEach(([id, p]) => { result.rows.push(...p.rows); result.blocks.push(...p.blocks); tables.pse.push(...p.pse); tables.counted[id] = p.hand || ''; });
    return { result, tables };
}
{
    const people = {
        201: person('201', 'RIGHT', [['NM', curve(6, 3), 6.1], ['BT', curve(7, 3), 7.0]]),
        202: person('202', 'LEFT', [['NM', curve(5.5, 2), 5.6], ['BT', curve(6.8, 2), 6.6]]),
        203: person('203', 'RIGHT', [['BT', curve(6.6, 4), 6.8], ['NM', curve(6.2, 1), 6.0]]),
        204: person('204', 'RIGHT', [['NM', curve(6, 1), 6.0]]),
        205: person('205', '', [['NM', curve(6, 1)], ['BT', curve(7, 1)]]),
        206: person('206', 'RIGHT', [['NM', curve(5.8, 2), null], ['BT', curve(7.2, 2), 7.1]], { skipAt: 3 })
    };
    const { result, tables } = build(people);
    const prep = S.prepare(result, tables, 'controls');
    ok(prep.participants.map(p => p.ID).join() === '201,202,203,206', 'participants with a known hand and one block of each condition are used');
    ok(prep.left.length === 2 && prep.left[0] === 'Participant 204: each participant needs exactly one no-boost block and one boost block, but this participant has 1 no-boost and 0 boost.' && prep.left[1] === 'Participant 205: the dominant hand is not known.', 'everyone else is listed with the reason');
    const left = prep.participants.find(p => p.ID === '202');
    ok(left.mirrored && left.noBoost.byTarget.join() === curve(5.5, 2).join() && left.boost.byTarget.join() === curve(6.8, 2).join(), 'a left-handed participant is mirrored, so target 1 is their non-dominant side');
    ok(prep.participants.find(p => p.ID === '201').noBoost.byTarget.join() === curve(6, 3).join(), 'a right-handed participant keeps the recorded targets');
    const skipped = prep.participants.find(p => p.ID === '206').noBoost;
    ok(skipped.known[2] === 9 && skipped.byTarget[2] === 100 * skipped.dominant[2] / 9, 'a reach with an unknown hand is left out of the percentage, not counted against the target');
    ok(prep.participants.find(p => p.ID === '203').order === 'boost → no-boost' && prep.mixed && prep.orders.map(o => `${o.label}:${o.n}`).join() === 'no-boost → boost:3,boost → no-boost:1', 'each person\'s block order is read from the recorded block order');
    const p201 = prep.participants.find(p => p.ID === '201');
    ok(p201.noBoost.dhu === 100 * p201.noBoost.dominantAll / p201.noBoost.knownAll && p201.noBoost.knownAll === 110, 'overall hand use pools every reach with a known hand');
    ok(S.prepare(result, tables, 'patients').left[1] === 'Participant 205: the less affected hand is not known.', 'patients are described by their less affected hand');

    const factor = S.analyse(prep, 'factor');
    ok(factor.handling === 'factor' && factor.sets.length === 1 && factor.sets[0].factor && factor.sets[0].target.effects.some(e => e.effect === 'Target × Condition × Order') && factor.sets[0].dhu.kind === 'anova', 'with mixed orders, order as a factor gives mixed ANOVAs for all three analyses');
    ok(factor.sets[0].pse.n === 3 && factor.sets[0].pse.left.join() === '206', 'a participant without a PSE in a block is left out of analysis 3 only');
    ok(factor.sets[0].target.figures.length === 2 && factor.sets[0].target.figures.every(f => f.lines.length === 2), 'with order as a factor there is one figure per order, each with a boost and a no-boost line');
    const split = S.analyse(prep, 'split');
    ok(split.sets.map(s => s.label).join('|') === 'no-boost → boost|boost → no-boost' && split.sets.every(s => !s.factor) && split.sets[0].dhu.kind === 'paired', 'split by order runs the single-order tests once per order');
    ok(S.tooFew('target', split.sets[1].target) === 'Analysis 1 was not run. It needs at least 2 participants with reaches at every target in both blocks, and there is 1.', 'an order with one participant explains why it was not run');
    const ignore = S.analyse(prep, 'ignore');
    ok(ignore.sets.length === 1 && !ignore.sets[0].factor && ignore.sets[0].dhu.kind === 'paired' && ignore.sets[0].dhu.n === 4, 'ignoring order analyses everyone together with paired t-tests');
    const one = S.analyse(S.prepare(build({ 201: people[201], 202: people[202], 206: people[206] }).result, build({ 201: people[201], 202: people[202], 206: people[206] }).tables, 'controls'), 'factor');
    ok(one.handling === 'single' && one.sets[0].dhu.kind === 'paired', 'when everyone has the same order the order choice does not apply');
}

console.log('FOLLOW-UP TESTS AND RULES');
{
    const strong = {}, none = {};
    for (let i = 0; i < 8; i++) {
        const c = 5.5 + (i % 4) * 0.3;
        strong[`S${i}`] = person(`S${i}`, 'RIGHT', [['NM', curve(c, i % 3)], ['BT', curve(c + 2, (i + 1) % 3)]]);
        none[`N${i}`] = person(`N${i}`, 'RIGHT', [['NM', curve(c, i % 3)], ['BT', curve(c, (i + 2) % 3)]]);
    }
    const run = (people) => { const b = build(people); const prep = S.prepare(b.result, b.tables, 'controls'); return { prep, analysis: S.analyse(prep, 'factor') }; };
    const yes = run(strong), no = run(none);
    const part = yes.analysis.sets[0].target;
    ok(part.significant && part.followUps.length === 11 && part.followUps.every(f => 'pHolm' in f) && S.followUpNote(part).startsWith('The Target × Condition interaction is significant (p '), 'a significant interaction shows Holm-corrected follow-up tests, and says why');
    const quiet = no.analysis.sets[0].target;
    ok(!quiet.significant && quiet.followUps === null && /^The Target × Condition interaction is not significant \(p = \.\d{3} after the Greenhouse-Geisser correction\), so no follow-up tests are shown\.$/.test(S.followUpNote(quiet)), 'without a significant interaction no follow-up tests are run, and the note says why');
    const conditionF = yes.analysis.sets[0].target.effects.find(e => e.effect === 'Condition');
    const pairedOverall = yes.analysis.sets[0].dhu.test;
    ok(near(conditionF.F, pairedOverall.t * pairedOverall.t, 1e-9), 'with equal reaches at every target, analysis 2 gives the same result as the Condition effect in analysis 1');
    const rules = S.rules(yes.prep, yes.analysis, S.words('controls'));
    ok(rules.some(r => r.startsWith('Follow-up tests are shown only when')) && rules.some(r => r.includes('Greenhouse-Geisser corrected, because Target has more than two levels')) && rules.some(r => r.includes('same order (no-boost → boost)')) && rules.some(r => r.includes('95% confidence intervals')) && rules.some(r => r.includes('Type III')), 'the rules explain every choice that decides what is shown');
    const summary = S.summaryText(yes.prep, yes.analysis, S.words('controls'), ['Created: x']);
    ok(summary.includes('How these results were made:') && summary.includes('Analysis 1: dominant hand use by target and condition (N = 8)') && summary.includes('Target × Condition: F(10, 70) = ') && summary.includes('Paired t-test: N = 8;') && summary.includes('Target 6: N = 8;'), 'the text summary has the rules, every result and the follow-up tests');
    const rows = S.resultRows(yes.analysis);
    ok(rows.filter(r => r.Test === 'repeated-measures ANOVA').length === 3 && rows.filter(r => r.Test === 'follow-up paired t-test').length === 11 && rows.filter(r => r.Test === 'paired t-test').length === 2 && rows.every(r => r.OrderHandling === 'single order'), 'the results file has every ANOVA effect, follow-up and t-test');
    const csv = A.toCsv(S.RESULT_COLUMNS, rows);
    ok(csv.split('\n')[0].split(',').length === S.RESULT_COLUMNS.length && !csv.includes('NaN') && !csv.includes('undefined'), 'the results file is a clean CSV');
    ok(A.toCsv(S.DATA_COLUMNS, S.dataRows(yes.prep)).trim().split('\n').length === 1 + 8 * 2 * 11 && A.toCsv(S.CONDITION_COLUMNS, S.conditionRows(yes.prep)).trim().split('\n').length === 1 + 16 && S.descriptiveRows(yes.analysis).length === 2 * 11 + 2 + 2, 'the data and descriptive files have one row per participant, condition and target');
    ok(A.fileNames('controls', false).stats === 'stats' && A.fileNames('controls', true).stats === 'PRACTICE_stats', 'the statistics folder is kept apart in practice mode');
}

console.log('REVIEW FIXES');
{
    const people = {};
    for (let i = 0; i < 5; i++) people[`A${i}`] = person(`A${i}`, 'RIGHT', [['NM', curve(5.6 + i * 0.2, i % 3), 5.8 + i * 0.1], ['BT', curve(6.8 + i * 0.15, (i + 1) % 3), 6.9 + i * 0.12]]);
    for (let i = 0; i < 3; i++) people[`B${i}`] = person(`B${i}`, 'RIGHT', [['BT', curve(6.9 + i * 0.2, i % 3), 7.0], ['NM', curve(5.9 + i * 0.1, (i + 2) % 3), null]]);
    const b = build(people);
    const prep = S.prepare(b.result, b.tables, 'controls');
    const factor = S.analyse(prep, 'factor');
    const set = factor.sets[0];
    ok(set.target.factor && set.dhu.factor && set.dhu.kind === 'anova' && !set.pse.factor && set.pse.kind === 'paired' && set.pse.n === 5, 'when only one order has PSEs, analysis 3 falls back to a paired t-test without block order');
    const rules = S.rules(prep, factor, S.words('controls'));
    ok(rules.includes('Block order was left out of analysis 3, because the participants with usable data for it all did the blocks in the same order.') && rules.includes('Analysis 2 is a mixed ANOVA with Condition and block order, because a t-test cannot include block order. Analysis 3 compares boost with no-boost with a paired t-test.') && !rules.some(r => r.startsWith('Analyses 2 and 3 are mixed')), 'the rules describe the tests that actually ran');
    ok(S.orderNote('pse', set.pse, 'factor') === 'Block order is left out of this analysis, because the participants included in it all did the blocks in the same order.' && S.orderNote('dhu', set.dhu, 'factor') === '' && S.summaryText(prep, factor, S.words('controls'), []).includes('  Block order is left out of this analysis'), 'the analysis without block order says so on the page and in the summary');
    ok(S.resultRows(factor).filter(r => r.Analysis === '3: PSE x Condition').every(r => r.Test === 'paired t-test'), 'the results file names the test that ran');

    const shift = [0, 10, 20, 30, 40, 50, 40, 30, 20, 10, 0];
    const same = [0, 1, 2].map(k => ({ group: '', y: Array.from({ length: 11 }, (_, t) => [20 + k * 7 + t * 3, 20 + k * 7 + t * 3 + shift[t]]).flat() }));
    const untestable = S.anova(same, TWO).find(e => e.effect === 'Target × Condition');
    ok(untestable.F === null && untestable.epsilon === null && untestable.eta === null && untestable.pGG === null, 'an effect that cannot be tested gets no F, ε or partial η²');
    ok(S.followUpNote({ interaction: untestable, significant: false }) === 'The Target × Condition interaction cannot be tested, because the differences between boost and no-boost do not vary between participants, so no follow-up tests are shown.', 'an untestable interaction is not called "not significant"');
    const flat = [100, 100, 100, 0].map(level => ({ group: '', y: Array(22).fill(level) }));
    ok(S.anova(flat, TWO).every(e => e.F === null), 'participants who are flat at every target in both blocks give no F values from rounding noise');
    const constant = [0, 1, 2, 3].map(k => ({ group: '', y: Array.from({ length: 11 }, (_, t) => [10 + t * 7 + k * 3, 10 + t * 7 + k * 3 + 5 + k]).flat() }));
    const tc = S.anova(constant, TWO).find(e => e.effect === 'Target × Condition');
    ok(tc.F === null, 'boost equal to no-boost plus a constant gives no Target × Condition F from rounding noise');
    ok(matches(S.anova(sets.A, TWO), R.A) && matches(S.anova(sets.C, TWO), R.C), 'ordinary data still match R after the rounding-noise guard');

    const twin = person('T1', 'RIGHT', [['NM', curve(5.5, 1), 5.4], ['BT', curve(7.5, 1), 7.4]], { sameNumber: true });
    const twinPrep = S.prepare(build({ T1: twin }).result, build({ T1: twin }).tables, 'controls');
    const t1 = twinPrep.participants[0];
    ok(t1 && t1.noBoost.byTarget.join() === curve(5.5, 1).join() && t1.boost.byTarget.join() === curve(7.5, 1).join() && t1.noBoost.pse === 5.4 && t1.boost.pse === 7.4, 'a no-boost and a boost block with the same block number are kept apart');
    const props = A.proportionRows(twin.rows, { T1: 'RIGHT' });
    ok(props.length === 22 && A.pseRows(props).length === 2, 'the proportions and PSE masters also keep two blocks with the same number apart');

    ok(S.rules(prep, factor, S.words('controls'))[1] === 'Each participant needs exactly one no-boost block and exactly one boost block. The blocks are matched by their recorded condition, not by their position in the session. Anyone else is left out and listed below with the reason.', 'the inclusion rule says exactly one of each');
    const csv = [A.toCsv(S.DATA_COLUMNS, S.dataRows(prep)), A.toCsv(S.CONDITION_COLUMNS, S.conditionRows(prep)), A.toCsv(S.RESULT_COLUMNS, S.resultRows(factor)), A.toCsv(S.DESCRIPTIVE_COLUMNS, S.descriptiveRows(factor)), A.toCsv(S.RESULT_COLUMNS, S.resultRows(S.analyse(prep, 'split'))), A.toCsv(S.DESCRIPTIVE_COLUMNS, S.descriptiveRows(S.analyse(prep, 'split')))].join('');
    ok(/^[\x00-\x7f]*$/.test(csv) && csv.includes('"no-boost then boost"') && csv.includes('"Target x Condition x Order"'), 'the statistics CSV files are plain ASCII, so Excel shows them correctly');
}

console.log(`\nSTATS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
