const fs = require('fs'), path = require('path');
const { ROOT, serve, launch, counter } = require('./harness.cjs');
const { ok, done } = counter('STATS BROWSER');
const Z = new Function(fs.readFileSync(path.join(ROOT, 'zip-writer.js'), 'utf8') + ';return WebSpheresZip;')();
const STAMP = '2026-11-10T10-00-00';
const PER = 6;

function share(centre, physical, hand, id) {
  const t = hand === 'LEFT' ? 12 - physical : physical;
  const jitter = ((+id * 7 + t * 3) % 5 - 2) * 0.4;
  return Math.min(PER, Math.max(0, Math.round(PER / (1 + Math.exp(-1.5 * (t - centre))) + jitter)));
}

async function sessionZip(id, hand, plan, day) {
  const files = [];
  const prefix = id + '_';
  const planText = plan.map((p, i) => `${i + 1}:${p.boost ? 'boost' : 'no-boost'}:headset-on`).join('|');
  plan.forEach((p, i) => {
    const n = i + 1;
    let csv = 'Trial,Timestamp,Target,Hand,Points,HitType,DecisionTime,TotalMovementTime,RecentreCount,ParticipantID,Block\n';
    let trial = 0;
    for (let physical = 1; physical <= 11; physical++) {
      const own = share(p.centre, physical, hand, id);
      for (let r = 0; r < PER; r++) {
        trial++;
        csv += `${trial},${trial * 1000},${physical},${r < own ? hand : hand === 'LEFT' ? 'RIGHT' : 'LEFT'},5,normal,400,800,0,${id},${n}\n`;
      }
    }
    files.push({ path: `block${n}/${prefix}block${n}_vr-session-data-${STAMP}.csv`, parts: [csv] });
    ['LEFT', 'RIGHT'].forEach(h => files.push({ path: `block${n}/${prefix}block${n}_kinematics-${h}-${STAMP}.csv`, parts: ['Timestamp,HandX\n1,0\n'] }));
    files.push({ path: `block${n}/${prefix}block${n}_session-info-${STAMP}.csv`, parts: [`Key,Value\nParticipantID,${id}\nDominantHand,${hand}\nSessionStartISO,2026-11-${day}T10:${10 + n}:00.000Z\nEndReason,finished\nCondition,${p.boost ? 2 : 1}\nMode,standard\nTotalTrials,${11 * PER}\nTrialsCompleted,${11 * PER}\nBlock,${n}\nPlan,${planText}\nGroup,Control\n`] });
  });
  return Buffer.from(await (await Z.make(files)).arrayBuffer()).toString('base64');
}

const PEOPLE = [
  ['301', 'RIGHT', [{ boost: false, centre: 5.6 }, { boost: true, centre: 7.0 }], 11],
  ['302', 'LEFT', [{ boost: false, centre: 6.0 }, { boost: true, centre: 7.3 }], 12],
  ['303', 'RIGHT', [{ boost: false, centre: 5.2 }, { boost: true, centre: 6.4 }], 13],
  ['304', 'RIGHT', [{ boost: true, centre: 6.9 }, { boost: false, centre: 6.1 }], 14],
  ['305', 'RIGHT', [{ boost: true, centre: 7.4 }, { boost: false, centre: 5.8 }], 15],
  ['306', 'RIGHT', [{ boost: false, centre: 6.3 }, { boost: true, centre: 7.6 }], 16]
];

(async () => {
  const b = await launch();
  const ctx = await b.newContext({ viewport: { width: 1707, height: 960 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.__dir = async (parts) => { let dir = await navigator.storage.getDirectory(); for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true }); return dir; };
    window.showDirectoryPicker = async () => window.__dir(['STATS']);
  });
  await serve(p);
  await p.route('**/analysis-kinematics-worker.js', route => route.fulfill({ body: fs.readFileSync(path.join(__dirname, 'fake-kinematics-worker.js')), contentType: 'application/javascript' }));
  await p.goto('https://test.local/analysis.html');
  const put = (parts, name, b64) => p.evaluate(async ([parts, name, b64]) => {
    const w = await (await (await window.__dir(parts)).getFileHandle(name, { create: true })).createWritable();
    await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    await w.close();
  }, [parts, name, b64]);
  const list = (parts) => p.evaluate(async (parts) => { const out = []; for await (const [n] of (await window.__dir(parts)).entries()) out.push(n); return out.sort(); }, parts);
  const read = (parts, name) => p.evaluate(async ([parts, name]) => (await (await (await window.__dir(parts)).getFileHandle(name)).getFile()).text(), [parts, name]);
  const text = (sel) => p.locator(sel).innerText();
  const enabled = (n) => p.locator(`[data-next="${n}"]`).isEnabled();
  const waitStep = (n) => p.waitForFunction((x) => document.querySelector('.step.open').dataset.step === String(x), n);
  const waitMsg = (id, part) => p.waitForFunction(([i, t]) => document.getElementById(i).textContent.includes(t), [id, part]);
  const tickAll = async (n) => { for (const box of await p.locator(`.step[data-step="${n}"] .g-tick input`).all()) if (await box.isVisible()) await box.check(); };

  for (const g of ['controls', 'patients']) for (const sub of ['zips', 'history']) await p.evaluate(([g, sub]) => window.__dir(['STATS', g, sub]), [g, sub]);
  for (const [id, hand, plan, day] of PEOPLE) await put(['STATS', 'controls', 'zips'], `${id}.zip`, await sessionZip(id, hand, plan, day));

  await tickAll(1); await p.click('[data-next="1"]'); await waitStep(2);
  await p.click('#g2-choose'); await waitMsg('g2-msg', 'contains the patients and controls folders');
  await p.click('[data-next="2"]'); await waitStep(3);
  await p.click('[data-group="controls"]'); await p.click('[data-next="3"]'); await waitStep(4);
  await p.waitForFunction(() => document.getElementById('g4-msg').textContent !== '');
  await tickAll(4); await p.click('[data-next="4"]'); await waitStep(5);
  await tickAll(5); await p.click('[data-next="5"]'); await waitStep(6);
  await tickAll(6); await p.click('[data-next="6"]'); await waitStep(7);
  await p.click('#g7-run'); await waitMsg('g7-msg', 'Calculated');
  await tickAll(7); await p.click('[data-next="7"]'); await waitStep(8);
  await p.click('#g8-save'); await waitMsg('g8-msg', 'Saved handDB_controls.csv');
  await p.click('[data-next="8"]'); await waitStep(9);

  console.log('CHOOSING THE STATISTICS');
  ok(!(await enabled(9)) && (await p.locator('#g9-order').isHidden()), 'step 9 waits for a yes or no');
  await p.click('[data-stats="yes"]');
  await p.waitForSelector('#stats:not([hidden])');
  ok((await text('#stats-orders')) === 'Block orders: 4 participants did no-boost → boost, 2 participants did boost → no-boost.', 'the page reports how many participants did each block order');
  ok(await p.locator('#g9-order').isVisible() && (await p.locator('[data-order="factor"]').getAttribute('class')).includes('on') && (await text('#g9-order-note')).startsWith('Block order becomes a between-participant factor'), 'with mixed orders the order choice appears, with order as a factor chosen by default');
  ok(!(await enabled(9)) && await p.locator('#g9-save').isVisible(), 'the statistics must be saved before Next');
  const rules = await text('#stats-rules');
  ok(['Follow-up tests are shown only when the Target × Condition interaction', 'Greenhouse-Geisser corrected', 'mirrored', 'Analyses 2 and 3 are mixed ANOVAs', '95% confidence intervals', 'Participants did the blocks in different orders. Block order is included as a between-participant factor.'].every(part => rules.includes(part)), 'the page explains every rule that decides what is shown');
  ok((await p.locator('.stats-set').count()) === 1 && (await text('.stats-set h3')) === 'All participants (6 participants)', 'order as a factor gives one set of results');
  ok((await text('#stats-sets')).includes('Target × Condition × Order') && (await p.locator('.stats-set .stats-figures figure').count()) === 2, 'analysis 1 is a mixed ANOVA, with one figure per block order');
  const note = await p.locator('.stats-set .stats-note').allInnerTexts();
  ok(note.some(n => /^The Target × Condition interaction is (not )?significant \(p (=|<) ?\.?\d*/.test(n)), 'the page says whether follow-up tests are shown, and why');
  const svg = await p.locator('.stats-figures svg').first().innerHTML();
  ok(svg.includes('Dominant hand use (%)') && svg.includes('No-boost') && svg.includes('Boost') && svg.includes('#EE8B3A'), 'the figure has the hand-use axis and a line for each condition');
  const legend = await p.locator('.stats-figures svg').first().evaluate(el => {
    const texts = Array.from(el.querySelectorAll('text'));
    const y = (t) => +texts.find(n => n.textContent === t).getAttribute('y');
    return { legend: y('No-boost'), hundred: y('100') };
  });
  ok(legend.legend < legend.hundred - 6, 'the legend sits above the plot, so it cannot cover the data');

  console.log('ORDER CHOICES');
  await p.click('[data-order="split"]');
  ok((await p.locator('.stats-set').count()) === 2 && (await p.locator('.stats-set h3').allInnerTexts()).join('|') === 'Block order no-boost → boost (4 participants)|Block order boost → no-boost (2 participants)', 'split by order analyses each order on its own');
  ok((await p.locator('.stats-set').nth(0).locator('th', { hasText: 'd_z' }).count()) === 2 && !(await p.locator('.stats-set').nth(0).innerText()).includes('× Order') && (await text('#stats-rules')).includes('Each order is analysed on its own'), 'each order gets its own ANOVA and paired t-tests, and the rules say so');
  await p.click('[data-order="ignore"]');
  ok((await p.locator('.stats-set').count()) === 1 && !(await text('#stats-sets')).includes('× Order') && (await text('#stats-rules')).includes('Block order is ignored'), 'ignoring order analyses everyone together');
  ok((await p.locator('.stats-set th', { hasText: 'd_z' }).count()) === 2, 'analyses 2 and 3 are paired t-tests when order is not a factor');

  console.log('SAVING');
  await p.click('[data-order="factor"]');
  ok(await p.locator('#g9-save-note').isVisible() && (await text('#g9-save-note')).includes('Other files in the stats folder are left alone.'), 'step 9 says which files a save moves to history');
  await p.click('#g9-save'); await waitMsg('g9-msg', 'Saved');
  ok((await text('#g9-msg')) === 'Saved 9 files in the stats folder.', 'the first save reports the files it wrote');
  const files = await list(['STATS', 'controls', 'stats']);
  ok(files.join() === ['statsConditions_controls.csv', 'statsData_controls.csv', 'statsDescriptives_controls.csv', 'statsFigure_controls_boost-then-no-boost.png', 'statsFigure_controls_boost-then-no-boost.svg', 'statsFigure_controls_no-boost-then-boost.png', 'statsFigure_controls_no-boost-then-boost.svg', 'statsResults_controls.csv', 'statsSummary_controls.txt'].join(), `the data, results, descriptives, summary and figures are saved in the stats folder (${files.join(', ')})`);
  const data = await read(['STATS', 'controls', 'stats'], 'statsData_controls.csv');
  const leftRow = data.split('\n').find(line => line.startsWith('"302","no-boost then boost","no-boost","baseline-1",1,1,'));
  ok(!!leftRow && leftRow.endsWith('"LEFT","yes"') && data.trim().split('\n').length === 1 + 6 * 2 * 11, 'the data file has every participant, condition and target, with the left-handed participant mirrored');
  const results = await read(['STATS', 'controls', 'stats'], 'statsResults_controls.csv');
  ok(results.includes('"order as a factor"') && results.includes('"mixed ANOVA"') && results.includes('"Target x Condition x Order"') && /^[\x00-\x7f]*$/.test(results + data), 'the results file records the order handling and the tests, in plain ASCII');
  const summary = await read(['STATS', 'controls', 'stats'], 'statsSummary_controls.txt');
  ok(summary.includes('How these results were made:') && summary.includes('Order handling: order as a factor') && summary.includes('Analysis 3: PSE by condition'), 'the summary repeats the rules and the results');
  const png = await p.evaluate(async () => { const f = await (await (await window.__dir(['STATS', 'controls', 'stats'])).getFileHandle('statsFigure_controls_no-boost-then-boost.png')).getFile(); const b = new Uint8Array(await f.slice(0, 8).arrayBuffer()); return Array.from(b).join(); });
  ok(png === '137,80,78,71,13,10,26,10', 'the PNG figure is a real PNG file');
  ok(await enabled(9) && (await p.locator('#g9-save').isDisabled()), 'after saving, Next is allowed');
  await p.click('[data-order="ignore"]');
  ok(!(await enabled(9)), 'changing the order choice needs a new save');
  await p.evaluate(async () => { const w = await (await (await window.__dir(['STATS', 'controls', 'stats'])).getFileHandle('my-analysis.R', { create: true })).createWritable(); await w.write('summary(1)'); await w.close(); });
  await p.click('#g9-save'); await waitMsg('g9-msg', 'Saved');
  ok(/^Saved \d+ files in the stats folder, and moved 4 earlier statistics files to the history folder\.$/.test(await text('#g9-msg')), `saving again reports what it wrote and what it moved (${await text('#g9-msg')})`);
  const after = await list(['STATS', 'controls', 'stats']);
  const history = await list(['STATS', 'controls', 'history']);
  ok(after.includes('statsFigure_controls.svg') && !after.some(n => n.includes('then')) && history.some(n => n.startsWith('stats-statsFigure_controls_no-boost-then-boost-')) && history.some(n => n.startsWith('stats-statsResults_controls-')), 'saving again moves the earlier files to history');
  ok(after.includes('my-analysis.R') && !history.some(n => n.includes('my-analysis')), 'a researcher\'s own file in the stats folder is left alone');
  await p.click('[data-stats="no"]');
  ok(await p.locator('#g9-old').isHidden() && await enabled(9), 'switching to No after saving in this run gives no warning about earlier statistics');
  await p.click('[data-next="9"]'); await waitStep(10);
  ok((await text('.step[data-step="9"] .step-val')) === 'Saved', 'the step shows that the statistics were saved, even after switching to No');

  console.log('EARLIER STATISTICS');
  await tickAll(10); await p.click('[data-next="10"]'); await waitMsg('g10-msg', 'All steps are complete');
  await p.click('#g10-restart');
  await tickAll(1); await p.click('[data-next="1"]'); await waitStep(2);
  await p.click('#g2-choose'); await waitMsg('g2-msg', 'contains the patients and controls folders');
  await p.click('[data-next="2"]'); await waitStep(3);
  await p.click('[data-group="controls"]'); await p.click('[data-next="3"]'); await waitStep(4);
  await p.waitForFunction(() => document.getElementById('g4-msg').textContent !== '');
  await tickAll(4); await p.click('[data-next="4"]'); await waitStep(5);
  await tickAll(5); await p.click('[data-next="5"]'); await waitStep(6);
  await tickAll(6); await p.click('[data-next="6"]'); await waitStep(7);
  await p.click('#g7-run'); await waitMsg('g7-msg', 'Calculated');
  await tickAll(7); await p.click('[data-next="7"]'); await waitStep(8);
  await p.click('[data-next="8"]'); await waitStep(9);
  ok(await p.locator('#g9-old').isHidden(), 'no warning before a choice is made');
  await p.click('[data-stats="no"]');
  ok(await p.locator('#g9-old').isVisible() && (await text('#g9-old-note')).startsWith('The stats folder holds 7 statistics files from an earlier save.') && !(await enabled(9)), 'skipping the statistics warns that the stats folder holds earlier results, and Next waits');
  await p.check('#g9-keep input');
  ok(await enabled(9), 'keeping the earlier statistics is allowed once confirmed');
  await p.uncheck('#g9-keep input');
  await p.click('#g9-move'); await waitMsg('g9-msg', 'Moved 7 earlier statistics files to the history folder.');
  const moved = await list(['STATS', 'controls', 'stats']);
  ok(moved.join() === 'my-analysis.R' && await p.locator('#g9-old').isHidden() && await enabled(9), 'moving them leaves only the researcher\'s file, and Next is allowed');
  await p.click('[data-next="9"]'); await waitStep(10);
  ok((await text('.step[data-step="9"] .step-val')) === 'Skipped', 'a skipped step says so');
  ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);

  console.log('WITHOUT THE STATISTICS FILE');
  const q = await ctx.newPage();
  const qErrs = [];
  q.on('pageerror', e => qErrs.push(e.message));
  await serve(q);
  await q.route('**/analysis-stats.js', route => route.fulfill({ status: 404, body: '' }));
  await q.goto('https://test.local/analysis.html');
  await q.waitForSelector('.step.open');
  ok(qErrs.length === 0 && await q.locator('#steps').isVisible() && await q.locator('.step[data-step="1"] .g-tick input').first().isEnabled(), 'the Analysis page still works if analysis-stats.js is missing');
  ok(await q.locator('[data-stats="yes"]').isDisabled() && await q.locator('[data-stats="no"]').isEnabled() && (await q.locator('#g9-missing').textContent()).startsWith('The statistics program did not load'), 'only No is offered in step 9, with the reason');
  await b.close();
  done();
})().catch(e => { console.error(e); process.exit(1); });
