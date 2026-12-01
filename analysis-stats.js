const WebSpheresStats = (() => {
    const ALPHA = 0.05;
    const TARGETS = 11;
    const MIRROR = 12;
    const CONDITIONS = [{ code: 'NM', key: 'noBoost', label: 'no-boost' }, { code: 'BT', key: 'boost', label: 'boost' }];
    const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    const TINY = 1e-300;
    const NOISE = 1e-12;
    const DOUBLE_EPSILON = 2.220446049250313e-16;

    function logGamma(x) {
        if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
        const z = x - 1;
        let a = LANCZOS[0];
        for (let i = 1; i < LANCZOS.length; i++) a += LANCZOS[i] / (z + i);
        const t = z + 7.5;
        return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
    }

    function betaFraction(a, b, x) {
        const guard = (value) => (Math.abs(value) < TINY ? TINY : value);
        let c = 1, d = 1 / guard(1 - (a + b) * x / (a + 1)), h = d;
        for (let m = 1; m <= 10000; m++) {
            const m2 = 2 * m;
            let step = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
            d = 1 / guard(1 + step * d);
            c = guard(1 + step / c);
            h *= d * c;
            step = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
            d = 1 / guard(1 + step * d);
            c = guard(1 + step / c);
            const delta = d * c;
            h *= delta;
            if (Math.abs(delta - 1) < 1e-16) break;
        }
        return h;
    }

    function incompleteBeta(x, a, b) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
        return x < (a + 1) / (a + b + 2) ? front * betaFraction(a, b, x) / a : 1 - front * betaFraction(b, a, 1 - x) / b;
    }

    function fUpper(f, df1, df2) {
        if (!(f >= 0) || !(df1 > 0) || !(df2 > 0)) return null;
        if (f === Infinity) return 0;
        return incompleteBeta(df2 / (df2 + df1 * f), df2 / 2, df1 / 2);
    }

    function tTwoSided(t, df) {
        if (!Number.isFinite(t) || !(df > 0)) return null;
        return incompleteBeta(df / (df + t * t), df / 2, 0.5);
    }

    function tCritical(df) {
        if (!(df > 0)) return null;
        let lo = 0, hi = 1;
        while (tTwoSided(hi, df) > ALPHA) hi *= 2;
        for (let i = 0; i < 200; i++) {
            const mid = (lo + hi) / 2;
            if (tTwoSided(mid, df) > ALPHA) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    }

    const sum = (values) => values.reduce((total, value) => total + value, 0);
    const mean = (values) => sum(values) / values.length;

    function sd(values) {
        if (values.length < 2) return null;
        const m = mean(values);
        return Math.sqrt(sum(values.map(v => (v - m) * (v - m))) / (values.length - 1));
    }

    function describe(values) {
        const n = values.length;
        const m = n ? mean(values) : null;
        const s = sd(values);
        const half = s === null ? null : tCritical(n - 1) * s / Math.sqrt(n);
        return { n, mean: m, sd: s, lo: half === null ? null : m - half, hi: half === null ? null : m + half };
    }

    function helmert(k) {
        return Array.from({ length: k }, (_, row) => Array.from({ length: k - 1 }, (_, col) => {
            const j = col + 1;
            const scale = Math.sqrt(j * (j + 1));
            return row < j ? 1 / scale : row === j ? -j / scale : 0;
        }));
    }

    const unit = (k) => Array.from({ length: k }, () => [1 / Math.sqrt(k)]);

    function kron(a, b) {
        const out = [];
        a.forEach(rowA => b.forEach(rowB => out.push(rowA.flatMap(x => rowB.map(y => x * y)))));
        return out;
    }

    const project = (y, c) => c[0].map((_, col) => y.reduce((total, value, row) => total + value * c[row][col], 0));

    function subsetsOf(k) {
        const all = [];
        for (let mask = 0; mask < (1 << k); mask++) all.push(Array.from({ length: k }, (_, i) => i).filter(i => mask & (1 << i)));
        return all.sort((a, b) => a.length - b.length || a.join().localeCompare(b.join()));
    }

    function test(name, ss, df1, sse, df2, epsilon, floor) {
        const testable = sse > floor && sse > NOISE * (ss + sse);
        const effect = ss > floor ? ss : 0;
        const f = testable ? (effect / df1) / (sse / df2) : null;
        const eps = f === null ? null : epsilon;
        return {
            effect: name, ss: effect, df1, df2, sse, F: f, p: f === null ? null : fUpper(f, df1, df2),
            epsilon: eps, df1GG: eps === null ? null : df1 * eps, df2GG: eps === null ? null : df2 * eps,
            pGG: eps === null ? null : fUpper(f, df1 * eps, df2 * eps),
            eta: f === null ? null : effect / (effect + sse)
        };
    }

    function anova(subjects, within) {
        const groups = Array.from(new Set(subjects.map(s => s.group)));
        const g = groups.length, n = subjects.length;
        const floor = NOISE * sum(subjects.map(s => sum(s.y.map(v => v * v))));
        const members = groups.map(label => subjects.filter(s => s.group === label));
        const effects = [];
        subsetsOf(within.length).forEach(subset => {
            const c = within.reduce((m, factor, i) => kron(m, subset.includes(i) ? helmert(factor.levels) : unit(factor.levels)), [[1]]);
            const scores = members.map(list => list.map(s => project(s.y, c)));
            const width = c[0].length;
            const groupMeans = scores.map(list => Array.from({ length: width }, (_, k) => mean(list.map(z => z[k]))));
            const sizes = scores.map(list => list.length);
            const weighted = Array.from({ length: width }, (_, k) => sum(groupMeans.map((m, j) => m[k] * sizes[j])) / n);
            const error = Array.from({ length: width }, () => Array(width).fill(0));
            scores.forEach((list, j) => list.forEach(z => {
                for (let r = 0; r < width; r++) for (let s = 0; s < width; s++) error[r][s] += (z[r] - groupMeans[j][r]) * (z[s] - groupMeans[j][s]);
            }));
            const sse = sum(error.map((row, r) => row[r]));
            const df2 = (n - g) * width;
            const spread = sum(groupMeans.map((m, j) => sizes[j] * sum(m.map((v, k) => (v - weighted[k]) * (v - weighted[k])))));
            const name = subset.map(i => within[i].name).join(' × ');
            if (!subset.length) {
                if (g > 1) effects.push(test('Order', spread, g - 1, sse, n - g, null, floor));
                return;
            }
            const square = sum(error.flatMap(row => row.map(v => v * v)));
            const epsilon = width > 1 ? (square > 0 ? sse * sse / (width * square) : null) : null;
            const unweighted = Array.from({ length: width }, (_, k) => mean(groupMeans.map(m => m[k])));
            const factor = sum(sizes.map(size => 1 / size)) / (g * g);
            effects.push(test(name, sum(unweighted.map(v => v * v)) / factor, width, sse, df2, epsilon, floor));
            if (g > 1) effects.push(test(`${name} × Order`, spread, (g - 1) * width, sse, df2, epsilon, floor));
        });
        return effects;
    }

    function pairedT(first, second) {
        const n = first.length;
        const diff = second.map((v, i) => v - first[i]);
        const a = describe(first), b = describe(second);
        const d = mean(diff), s = sd(diff);
        const out = { n, meanFirst: a.mean, sdFirst: a.sd, meanSecond: b.mean, sdSecond: b.sd, difference: n ? d : null, t: null, df: n - 1, p: null, lo: null, hi: null, dz: null };
        if (s === null || !(s > 0)) return out;
        const se = s / Math.sqrt(n);
        if (se < 10 * DOUBLE_EPSILON * Math.abs(d)) return out;
        const half = tCritical(n - 1) * se;
        return Object.assign(out, { t: d / se, p: tTwoSided(d / se, n - 1), lo: d - half, hi: d + half, dz: d / s });
    }

    function holm(ps) {
        const index = ps.map((p, i) => [p, i]).filter(([p]) => p !== null).sort((x, y) => x[0] - y[0]);
        const m = index.length;
        const out = ps.map(() => null);
        let running = 0;
        index.forEach(([p, i], rank) => {
            running = Math.max(running, (m - rank) * p);
            out[i] = Math.min(1, running);
        });
        return out;
    }

    const compareIds = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
    const blockKey = (row) => `${row.ID}|${row.Session}|${row.BlockOrder}|${row.Block}`;

    function prepare(result, tables, group) {
        const handWord = group === 'patients' ? 'less affected hand' : 'dominant hand';
        const counted = tables.counted;
        const pseByBlock = new Map(tables.pse.map(row => [blockKey(row), row]));
        const reaches = new Map();
        result.rows.forEach(row => {
            if (!reaches.has(blockKey(row))) reaches.set(blockKey(row), []);
            reaches.get(blockKey(row)).push(row);
        });
        const people = new Map();
        result.blocks.forEach(block => {
            if (!people.has(block.ID)) people.set(block.ID, []);
            people.get(block.ID).push(block);
        });
        const participants = [], left = [];
        Array.from(people.keys()).sort(compareIds).forEach(id => {
            const label = `Participant ${id || '(no ID)'}`;
            const hand = counted[id] || '';
            if (!hand) { left.push(`${label}: the ${handWord} is not known.`); return; }
            const blocks = people.get(id).filter(b => reaches.has(blockKey(b)) && CONDITIONS.some(c => c.code === b.Condition)).sort((a, b) => a.Session - b.Session || a.BlockOrder - b.BlockOrder);
            const of = (code) => blocks.filter(b => b.Condition === code);
            const noBoost = of('NM'), boost = of('BT');
            if (noBoost.length !== 1 || boost.length !== 1) {
                left.push(`${label}: each participant needs exactly one no-boost block and one boost block, but this participant has ${noBoost.length} no-boost and ${boost.length} boost.`);
                return;
            }
            const summary = (block) => {
                const dominant = Array(TARGETS).fill(0), known = Array(TARGETS).fill(0);
                reaches.get(blockKey(block)).forEach(row => {
                    if ((row.Hand !== 'LEFT' && row.Hand !== 'RIGHT') || !(row.Target >= 1 && row.Target <= TARGETS)) return;
                    const t = hand === 'LEFT' ? MIRROR - row.Target : row.Target;
                    known[t - 1]++;
                    if (row.Hand === hand) dominant[t - 1]++;
                });
                const pse = pseByBlock.get(blockKey(block));
                const allKnown = sum(known), allDominant = sum(dominant);
                return {
                    block: block.Block, session: block.Session, dominant, known,
                    byTarget: known.map((k, i) => (k ? 100 * dominant[i] / k : null)),
                    dominantAll: allDominant, knownAll: allKnown, dhu: allKnown ? 100 * allDominant / allKnown : null,
                    pse: pse && pse.PSE !== null ? pse.PSE : null, pseBounded: pse ? pse.PSE_bounded : null
                };
            };
            participants.push({
                ID: id, hand, mirrored: hand === 'LEFT',
                order: blocks.map(b => CONDITIONS.find(c => c.code === b.Condition).label).join(' → '),
                noBoost: summary(noBoost[0]), boost: summary(boost[0])
            });
        });
        const counts = new Map();
        participants.forEach(p => counts.set(p.order, (counts.get(p.order) || 0) + 1));
        const orders = Array.from(counts, ([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
        return { group, participants, left, orders, mixed: orders.length > 1 };
    }

    function anovaFor(list, within, valueOf, byOrder) {
        const groups = new Set(list.map(p => p.order));
        const factor = byOrder && groups.size > 1;
        const needed = factor ? groups.size + 1 : 2;
        if (list.length < needed) return { n: list.length, effects: null, factor };
        return { n: list.length, factor, effects: anova(list.map(p => ({ group: factor ? p.order : '', y: valueOf(p) })), within) };
    }

    function conditionDescriptives(list, valueOf, split) {
        const orders = split ? Array.from(new Set(list.map(p => p.order))) : [''];
        return orders.flatMap(order => CONDITIONS.map(c => Object.assign({ order, condition: c.label }, describe(list.filter(p => !order || p.order === order).map(p => valueOf(p[c.key]))))));
    }

    function analyseSet(list, byOrder) {
        const complete = list.filter(p => CONDITIONS.every(c => p[c.key].byTarget.every(v => v !== null)));
        const missingTarget = list.filter(p => !complete.includes(p)).map(p => p.ID);
        const targetAnova = anovaFor(complete, [{ name: 'Target', levels: TARGETS }, { name: 'Condition', levels: 2 }], p => Array.from({ length: TARGETS }, (_, t) => CONDITIONS.map(c => p[c.key].byTarget[t])).flat(), byOrder);
        const interaction = targetAnova.effects ? targetAnova.effects.find(e => e.effect === 'Target × Condition') : null;
        const significant = !!interaction && interaction.pGG !== null && interaction.pGG < ALPHA;
        let followUps = null;
        if (significant) {
            const tests = Array.from({ length: TARGETS }, (_, t) => Object.assign({ target: t + 1 }, pairedT(complete.map(p => p.noBoost.byTarget[t]), complete.map(p => p.boost.byTarget[t]))));
            const adjusted = holm(tests.map(x => x.p));
            followUps = tests.map((x, i) => Object.assign(x, { pHolm: adjusted[i] }));
        }
        const groupsForFigures = targetAnova.factor ? Array.from(new Set(complete.map(p => p.order))) : [''];
        const figures = groupsForFigures.map(order => {
            const members = complete.filter(p => !order || p.order === order);
            return { order, n: members.length, lines: CONDITIONS.map(c => ({ condition: c.label, points: Array.from({ length: TARGETS }, (_, t) => Object.assign({ target: t + 1 }, describe(members.map(p => p[c.key].byTarget[t])))) })) };
        });
        const second = (valueOf, usable) => {
            const people = list.filter(usable);
            const left = list.filter(p => !usable(p)).map(p => p.ID);
            const factor = byOrder && new Set(people.map(p => p.order)).size > 1;
            const descriptives = conditionDescriptives(people, valueOf, factor);
            if (factor) return Object.assign({ kind: 'anova', left, descriptives }, anovaFor(people, [{ name: 'Condition', levels: 2 }], p => CONDITIONS.map(c => valueOf(p[c.key])), true));
            if (people.length < 2) return { kind: 'paired', factor: false, n: people.length, left, descriptives, test: null };
            return { kind: 'paired', factor: false, n: people.length, left, descriptives, test: pairedT(people.map(p => valueOf(p.noBoost)), people.map(p => valueOf(p.boost))) };
        };
        return {
            factor: byOrder && new Set(list.map(p => p.order)).size > 1,
            target: Object.assign(targetAnova, { left: missingTarget, interaction, significant, followUps, figures }),
            dhu: second(s => s.dhu, p => CONDITIONS.every(c => p[c.key].dhu !== null)),
            pse: second(s => s.pse, p => CONDITIONS.every(c => p[c.key].pse !== null))
        };
    }

    function analyse(prep, mode) {
        const handling = prep.mixed ? mode : 'single';
        const sets = handling === 'split'
            ? prep.orders.map(o => ({ label: o.label, people: prep.participants.filter(p => p.order === o.label), byOrder: false }))
            : [{ label: '', people: prep.participants, byOrder: handling === 'factor' }];
        return { handling, sets: sets.map(set => Object.assign({ label: set.label }, analyseSet(set.people, set.byOrder))) };
    }

    const HANDLING_TEXT = { single: 'single order', factor: 'order as a factor', split: 'split by order', ignore: 'order ignored' };

    const ascii = (text) => (typeof text === 'string' ? text.replace(/ → /g, ' then ').replace(/×/g, 'x') : text);

    function dataRows(prep) {
        return prep.participants.flatMap(p => CONDITIONS.flatMap(c => Array.from({ length: TARGETS }, (_, t) => ({
            ID: p.ID, Order: ascii(p.order), Condition: c.label, Block: p[c.key].block, Session: p[c.key].session, Target: t + 1,
            counted_reaches: p[c.key].dominant[t], known_reaches: p[c.key].known[t], HandUse: p[c.key].byTarget[t], CountedHand: p.hand, Mirrored: p.mirrored ? 'yes' : 'no'
        }))));
    }

    function conditionRows(prep) {
        return prep.participants.flatMap(p => CONDITIONS.map(c => ({
            ID: p.ID, Order: ascii(p.order), Condition: c.label, Block: p[c.key].block, Session: p[c.key].session,
            counted_reaches: p[c.key].dominantAll, known_reaches: p[c.key].knownAll, HandUse: p[c.key].dhu, PSE: p[c.key].pse, PSE_bounded: p[c.key].pseBounded,
            CountedHand: p.hand, Mirrored: p.mirrored ? 'yes' : 'no'
        })));
    }

    const ANALYSIS = { target: '1: hand use x Target x Condition', dhu: '2: hand use x Condition', pse: '3: PSE x Condition' };

    function resultRows(analysis) {
        const rows = [];
        const base = (set, key) => ({ OrderHandling: HANDLING_TEXT[analysis.handling], Subset: ascii(set.label) || 'all', Analysis: ANALYSIS[key] });
        const effectRow = (set, key, part, e) => Object.assign(base(set, key), {
            Test: part.factor ? 'mixed ANOVA' : 'repeated-measures ANOVA', Effect: ascii(e.effect), N: part.n, df1: e.df1, df2: e.df2, F: e.F, p: e.p,
            GG_epsilon: e.epsilon, df1_GG: e.df1GG, df2_GG: e.df2GG, p_GG: e.pGG, partial_eta_sq: e.eta
        });
        const pairedRow = (set, key, test, extra) => Object.assign(base(set, key), {
            N: test.n, df2: test.df, t: test.t, p: test.p, mean_no_boost: test.meanFirst, sd_no_boost: test.sdFirst, mean_boost: test.meanSecond, sd_boost: test.sdSecond,
            mean_difference: test.difference, CI_low: test.lo, CI_high: test.hi, d_z: test.dz
        }, extra);
        analysis.sets.forEach(set => {
            if (set.target.effects) set.target.effects.forEach(e => rows.push(effectRow(set, 'target', set.target, e)));
            (set.target.followUps || []).forEach(f => rows.push(pairedRow(set, 'target', f, { Test: 'follow-up paired t-test', Effect: 'boost minus no-boost', Target: f.target, p_Holm: f.pHolm })));
            ['dhu', 'pse'].forEach(key => {
                const part = set[key];
                if (part.kind === 'anova' && part.effects) part.effects.forEach(e => rows.push(effectRow(set, key, part, e)));
                if (part.kind === 'paired' && part.test) rows.push(pairedRow(set, key, part.test, { Test: 'paired t-test', Effect: 'boost minus no-boost' }));
            });
        });
        return rows;
    }

    function descriptiveRows(analysis) {
        const rows = [];
        analysis.sets.forEach(set => {
            set.target.figures.forEach(figure => figure.lines.forEach(line => line.points.forEach(point => rows.push({
                OrderHandling: HANDLING_TEXT[analysis.handling], Subset: ascii(set.label) || 'all', Analysis: ANALYSIS.target, Order: ascii(figure.order) || 'all', Condition: line.condition, Target: point.target,
                N: point.n, Mean: point.mean, SD: point.sd, CI_low: point.lo, CI_high: point.hi
            }))));
            ['dhu', 'pse'].forEach(key => set[key].descriptives.forEach(d => rows.push({
                OrderHandling: HANDLING_TEXT[analysis.handling], Subset: ascii(set.label) || 'all', Analysis: ANALYSIS[key], Order: ascii(d.order) || 'all', Condition: d.condition, Target: null,
                N: d.n, Mean: d.mean, SD: d.sd, CI_low: d.lo, CI_high: d.hi
            })));
        });
        return rows;
    }

    function words(group) {
        const patients = group === 'patients';
        return { hand: patients ? 'less affected hand' : 'dominant hand', use: patients ? 'Less affected hand use' : 'Dominant hand use', far: patients ? 'more affected' : 'non-dominant', near: patients ? 'less affected' : 'dominant' };
    }

    const bare = (text) => text.replace(/^(-?)0\./, '$1.');
    const fixed = (v, digits) => (v === null || v === undefined ? '–' : v.toFixed(digits));
    const formatP = (p) => (p === null || p === undefined ? '–' : p < 0.001 ? '< .001' : bare(p.toFixed(3)));
    const pIs = (p) => (p === null || p === undefined ? 'not available' : p < 0.001 ? '< .001' : `= ${formatP(p)}`);
    const formatDf = (v) => (v === null || v === undefined ? '–' : Number.isInteger(v) ? String(v) : v.toFixed(2));
    const formatSmall = (v) => (v === null || v === undefined ? '–' : bare(v.toFixed(3)));

    function orderRule(prep, handling) {
        if (!prep.orders.length) return null;
        if (handling === 'single') return `All participants did the blocks in the same order (${prep.orders[0].label}), so block order is not part of the analysis. The choice of how to handle block order appears only when participants did the blocks in different orders.`;
        const start = 'Participants did the blocks in different orders.';
        if (handling === 'factor') return `${start} Block order is included as a between-participant factor.`;
        if (handling === 'split') return `${start} Each order is analysed on its own, with the tests used for a single order.`;
        return `${start} Block order is ignored, and all participants are analysed together.`;
    }

    const listOf = (numbers) => (numbers.length === 1 ? `analysis ${numbers[0]}` : `analyses ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`);

    function orderDropped(key, part, handling) {
        return handling === 'factor' && !part.factor && part.n > 0;
    }

    function orderNote(key, part, handling) {
        return orderDropped(key, part, handling) ? 'Block order is left out of this analysis, because the participants included in it all did the blocks in the same order.' : '';
    }

    function secondRule(sets) {
        const mixed = ['dhu', 'pse'].map(key => sets.some(s => s[key].kind === 'anova'));
        if (mixed[0] && mixed[1]) return 'Analyses 2 and 3 are mixed ANOVAs with Condition and block order, because a t-test cannot include block order.';
        if (!mixed[0] && !mixed[1]) return 'Analyses 2 and 3 compare boost with no-boost with paired t-tests. With only two conditions, this gives exactly the same p value as a repeated-measures ANOVA.';
        const [anovaOne, pairedOne] = mixed[0] ? [2, 3] : [3, 2];
        return `Analysis ${anovaOne} is a mixed ANOVA with Condition and block order, because a t-test cannot include block order. Analysis ${pairedOne} compares boost with no-boost with a paired t-test.`;
    }

    function rules(prep, analysis, w) {
        const mixedTarget = analysis.sets.some(s => s.target.factor);
        const dropped = [['target', 1], ['dhu', 2], ['pse', 3]].filter(([key]) => analysis.sets.some(s => orderDropped(key, s[key], analysis.handling))).map(([, n]) => n);
        return [
            `Hand use is the percentage of reaches made with the ${w.hand}, out of the reaches where the hand is known. Targets run from the ${w.far} side (1) to the ${w.near} side (11). For participants whose ${w.hand} is the left, the targets are mirrored, as in the proportions.`,
            'Each participant needs exactly one no-boost block and exactly one boost block. The blocks are matched by their recorded condition, not by their position in the session. Anyone else is left out and listed below with the reason.',
            orderRule(prep, analysis.handling),
            dropped.length ? `Block order was left out of ${listOf(dropped)}, because the participants with usable data for ${dropped.length === 1 ? 'it' : 'each of them'} all did the blocks in the same order.` : null,
            `Analysis 1 is a repeated-measures ANOVA with Target (11 levels) and Condition (no-boost, boost)${mixedTarget ? ', with block order as a between-participant factor, which makes it a mixed ANOVA' : ''}. Effects that include Target are Greenhouse-Geisser corrected, because Target has more than two levels. Effects with only two levels need no correction.`,
            `Follow-up tests are shown only when the Target × Condition interaction in analysis 1 is significant (p < .05 after the Greenhouse-Geisser correction). They compare boost with no-boost at each target with paired t-tests, Holm-corrected across the targets that can be tested. A target where every participant has the same difference cannot be tested.${mixedTarget ? ' With block order as a factor, the follow-up tests include every participant, whatever their order.' : ''}`,
            secondRule(analysis.sets),
            'Analysis 3 uses each block\'s PSE from the PSE master, including PSEs set to 1 or 11. Participants without a PSE in either block are left out of analysis 3.',
            'Differences are boost minus no-boost. All tests are two-tailed with α = .05. The ANOVAs use Type III sums of squares, as SPSS does.',
            'The figures show the mean hand use at each target, with 95% confidence intervals.',
            'A dash (–) means a value could not be calculated, for example because every participant had exactly the same difference between boost and no-boost.'
        ].filter(Boolean);
    }

    function followUpNote(part) {
        if (!part.interaction) return '';
        if (part.interaction.F === null) return 'The Target × Condition interaction cannot be tested, because the differences between boost and no-boost do not vary between participants, so no follow-up tests are shown.';
        if (part.significant) return `The Target × Condition interaction is significant (p ${pIs(part.interaction.pGG)} after the Greenhouse-Geisser correction), so follow-up tests are shown.`;
        return `The Target × Condition interaction is not significant (p ${pIs(part.interaction.pGG)} after the Greenhouse-Geisser correction), so no follow-up tests are shown.`;
    }

    function tooFew(key, part) {
        if (key === 'target') return part.effects ? '' : `Analysis 1 was not run. It needs at least ${part.factor ? 'one more participant than there are block orders' : '2 participants'} with reaches at every target in both blocks, and there ${part.n === 1 ? 'is' : 'are'} ${part.n}.`;
        const ready = part.kind === 'anova' ? !!part.effects : !!(part.test && part.test.t !== null);
        if (ready) return '';
        if (part.kind === 'paired' && part.test && part.n >= 2) return `Analysis ${key === 'dhu' ? 2 : 3} could not be tested, because every participant has the same difference between boost and no-boost.`;
        return `Analysis ${key === 'dhu' ? 2 : 3} was not run. It needs at least ${part.kind === 'anova' && part.factor ? 'one more participant than there are block orders' : '2 participants'}${key === 'pse' ? ' with a PSE in both blocks' : ''}, and there ${part.n === 1 ? 'is' : 'are'} ${part.n}.`;
    }

    function effectText(e) {
        const base = `${e.effect}: F(${formatDf(e.df1)}, ${formatDf(e.df2)}) = ${fixed(e.F, 2)}, p ${pIs(e.p)}, partial η² = ${formatSmall(e.eta)}`;
        return e.epsilon === null ? base : `${base}; Greenhouse-Geisser ε = ${formatSmall(e.epsilon)}, F(${formatDf(e.df1GG)}, ${formatDf(e.df2GG)}), p ${pIs(e.pGG)}`;
    }

    function pairedText(t, digits) {
        return `N = ${t.n}; no-boost M = ${fixed(t.meanFirst, digits)} (SD ${fixed(t.sdFirst, digits)}), boost M = ${fixed(t.meanSecond, digits)} (SD ${fixed(t.sdSecond, digits)}); difference = ${fixed(t.difference, digits)}, 95% CI [${fixed(t.lo, digits)}, ${fixed(t.hi, digits)}]; t(${t.df}) = ${fixed(t.t, 2)}, p ${pIs(t.p)}, d_z = ${fixed(t.dz, 2)}`;
    }

    function summaryText(prep, analysis, w, head) {
        const lines = ['WebSpheres statistics', ...head, `Order handling: ${HANDLING_TEXT[analysis.handling]}`, `Orders: ${prep.orders.map(o => `${o.n} did ${o.label}`).join('; ') || 'none'}`, '', 'How these results were made:'];
        rules(prep, analysis, w).forEach(rule => lines.push(`- ${rule}`));
        lines.push('', 'Participants left out of all analyses:', ...(prep.left.length ? prep.left.map(item => `- ${item}`) : ['- None']));
        const titles = { target: `Analysis 1: ${w.use.toLowerCase()} by target and condition`, dhu: `Analysis 2: ${w.use.toLowerCase()} by condition`, pse: 'Analysis 3: PSE by condition' };
        analysis.sets.forEach(set => {
            lines.push('', set.label ? `Block order ${set.label}` : 'All participants', '');
            ['target', 'dhu', 'pse'].forEach(key => {
                const part = set[key];
                lines.push(`${titles[key]} (N = ${part.n})`);
                if (part.left.length) lines.push(`  Left out: ${part.left.join(', ')}`);
                const dropped = orderNote(key, part, analysis.handling);
                if (dropped) lines.push(`  ${dropped}`);
                const missing = tooFew(key, part);
                if (missing) { lines.push(`  ${missing}`, ''); return; }
                if (part.effects) part.effects.forEach(e => lines.push(`  ${effectText(e)}`));
                if (key === 'target') {
                    lines.push(`  ${followUpNote(part)}`);
                    (part.followUps || []).forEach(f => lines.push(`  Target ${f.target}: ${pairedText(f, 1)}, Holm p ${pIs(f.pHolm)}`));
                } else if (part.kind === 'paired') {
                    lines.push(`  Paired t-test: ${pairedText(part.test, key === 'pse' ? 2 : 1)}`);
                } else {
                    part.descriptives.forEach(d => lines.push(`  ${d.order}, ${d.condition}: N = ${d.n}, M = ${fixed(d.mean, key === 'pse' ? 2 : 1)} (SD ${fixed(d.sd, key === 'pse' ? 2 : 1)})`));
                }
                lines.push('');
            });
        });
        return lines.join('\n');
    }

    const DATA_COLUMNS =['ID', 'Order', 'Condition', 'Block', 'Session', 'Target', 'counted_reaches', 'known_reaches', 'HandUse', 'CountedHand', 'Mirrored'];
    const CONDITION_COLUMNS = ['ID', 'Order', 'Condition', 'Block', 'Session', 'counted_reaches', 'known_reaches', 'HandUse', 'PSE', 'PSE_bounded', 'CountedHand', 'Mirrored'];
    const RESULT_COLUMNS = ['OrderHandling', 'Subset', 'Analysis', 'Test', 'Effect', 'Target', 'N', 'df1', 'df2', 'F', 't', 'p', 'GG_epsilon', 'df1_GG', 'df2_GG', 'p_GG', 'partial_eta_sq', 'mean_no_boost', 'sd_no_boost', 'mean_boost', 'sd_boost', 'mean_difference', 'CI_low', 'CI_high', 'd_z', 'p_Holm'];
    const DESCRIPTIVE_COLUMNS = ['OrderHandling', 'Subset', 'Analysis', 'Order', 'Condition', 'Target', 'N', 'Mean', 'SD', 'CI_low', 'CI_high'];

    return { ALPHA, TARGETS, logGamma, incompleteBeta, fUpper, tTwoSided, tCritical, describe, helmert, anova, pairedT, holm, prepare, analyse, dataRows, conditionRows, resultRows, descriptiveRows, DATA_COLUMNS, CONDITION_COLUMNS, RESULT_COLUMNS, DESCRIPTIVE_COLUMNS, HANDLING_TEXT, words, rules, followUpNote, orderNote, tooFew, effectText, pairedText, summaryText, formatP, formatDf, formatSmall, fixed };
})();

if (typeof module !== 'undefined') module.exports = WebSpheresStats;
