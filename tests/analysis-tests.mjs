import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = require(path.join(root, 'analysis-core.js'));
const Z = new Function(fs.readFileSync(path.join(root, 'zip-writer.js'), 'utf8') + ';return WebSpheresZip;')();

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ FAIL: ' + msg); } };

const HEADER = 'Trial,Timestamp,Target,Hand,Points,HitType,DecisionTime,TotalMovementTime,RecentreCount,ParticipantID,Block\n';
const KIN = 'Timestamp,HandX\n1,0\n';
const STAMP = '2026-11-10T10-00-00';
const hands = ['LEFT', 'RIGHT'];

function trials(id, block, n, edit) {
    let out = HEADER;
    for (let i = 1; i <= n; i++) {
        const row = [i, 1000 * i, ((i - 1) % 11) + 1, hands[i % 2], 5, 'normal', 400 + i, 800 + i, 0, id, block];
        if (edit) edit(row, i);
        out += row.join(',') + '\n';
    }
    return out;
}

function info(values) {
    return 'Key,Value\n' + Object.entries(Object.assign({ DominantHand: 'RIGHT' }, values)).map(([k, v]) => `${k},${v}`).join('\n') + '\n';
}

const planText = (types) => types.map((t, i) => `${i + 1}:${t === 'B' ? 'boost' : 'no-boost'}:headset-on`).join('|');

async function zipOf(name, blocks, extra) {
    const files = [];
    for (const b of blocks) {
        const dir = `block${b.number}`;
        const id = b.id;
        const prefix = `${b.practice ? 'PRACTICE_' : ''}${id}_block${b.number}_`;
        files.push({ path: `${dir}/${prefix}vr-session-data-${STAMP}.csv`, parts: [b.csv || trials(id, b.number, b.n, b.edit)] });
        files.push({ path: `${dir}/${prefix}kinematics-LEFT-${STAMP}.csv`, parts: [KIN] });
        files.push({ path: `${dir}/${prefix}kinematics-RIGHT-${STAMP}.csv`, parts: [KIN] });
        files.push({ path: `${dir}/${prefix}session-info-${STAMP}.csv`, parts: [info(Object.assign({
            ParticipantID: id, AppVersion: '2.8.0', SessionStartISO: b.start, SessionEndISO: b.start, EndReason: b.end || 'finished',
            Condition: b.condition, Mode: b.mode || 'standard', TotalTrials: b.total || b.n, TrialsCompleted: b.n, Block: b.number,
            PlannedBlocks: b.plan.length, Plan: planText(b.plan), SetupChanges: b.changes || ''
        }, b.practice ? { Practice: 1 } : {}, b.info || {}))] });
    }
    (extra || []).forEach(f => files.push(f));
    const blob = await Z.make(files);
    return A.readExport(new File([await blob.arrayBuffer()], name));
}

function planBlocks(id, types, n, day, options) {
    return types.map((t, i) => Object.assign({ id, number: i + 1, n, condition: t === 'B' ? 2 : 1, start: `2026-11-${day}T10:${String(10 + i).padStart(2, '0')}:00.000Z`, plan: types }, options));
}

const labels = (r) => r.sessions.flatMap(s => s.items.map(i => i.name));
const phases = (r) => r.sessions.flatMap(s => s.items.map(i => i.phase));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('LAYOUTS');
{
    const r = A.build([await zipOf('a.zip', planBlocks('101', ['N', 'B'], 352, '10'))]);
    ok(r.rows.length === 704 && r.sessions.length === 1 && r.blocks.length === 2, 'one session of two 352-trial blocks gives 704 rows');
    ok(same(labels(r), ['baseline-1', 'boost-1']) && same(phases(r), ['pre-boost', 'boost']), 'two blocks are labelled from the plan');
    ok(r.rows.every(x => x.Session === 1) && r.rows[0].Condition === 'NM' && r.rows.at(-1).Condition === 'BT', 'session and condition columns are filled');
    ok(!r.warnings.length && !r.stops.length, 'a clean session produces no warnings');
}
{
    const r = A.build([await zipOf('a.zip', planBlocks('102', ['N', 'N', 'B', 'B', 'N', 'N'], 110, '10'))]);
    ok(same(labels(r), ['baseline-1', 'baseline-2', 'boost-1', 'boost-2', 'baseline-3', 'baseline-4']), 'six-block protocol matches the existing names');
    ok(same(phases(r), ['pre-boost', 'pre-boost', 'boost', 'boost', 'post-boost', 'post-boost']), 'six-block phases are correct');
    ok(same(r.blocks.map(b => b.BlockOrder), [1, 2, 3, 4, 5, 6]), 'block order comes from the game');
}
{
    const r = A.build([await zipOf('a.zip', planBlocks('103', ['N', 'B', 'B', 'N'], 44, '10', { mode: 'fmode' }))]);
    ok(same(labels(r), ['baseline-1', 'boost-1', 'boost-2', 'baseline-2']), 'a four-block plan is counted in order');
    ok(phases(r)[3] === 'post-boost', 'the baseline after boost is post-boost');
    ok(r.rows.every(x => x.Mode === 'fmode') && r.rows.every(x => x.BlockType !== 'fatigue'), 'mode is recorded and nothing is labelled fatigue');
}
{
    const r = A.build([await zipOf('a.zip', planBlocks('104', ['B', 'N'], 22, '10'))]);
    ok(same(labels(r), ['boost-1', 'baseline-1']) && same(phases(r), ['boost', 'post-boost']), 'boost first is handled');
    const n = A.build([await zipOf('a.zip', planBlocks('105', ['N', 'N'], 22, '10'))]);
    ok(same(phases(n), ['no-boost', 'no-boost']), 'a session with no boost blocks is marked no-boost');
    const one = A.build([await zipOf('a.zip', planBlocks('106', ['N'], 990, '10', { mode: 'custom' }))]);
    ok(one.rows.length === 990 && one.rows[0].Mode === 'custom', 'a single custom-length block works');
}

console.log('SESSIONS');
{
    const first = await zipOf('s1.zip', planBlocks('201', ['N', 'B'], 11, '10'));
    const second = await zipOf('s2.zip', planBlocks('201', ['N'], 11, '17'));
    const r = A.build([second, first]);
    ok(same(r.sessions.map(s => s.number), [1, 2]) && r.sessions[0].start < r.sessions[1].start, 'sessions are numbered in time order, whatever order the zips arrive');
    ok(r.rows.filter(x => x.Session === 2).length === 11, 'rows carry the right session');
    const day = planBlocks('202', ['N'], 11, '10');
    const later = planBlocks('202', ['B'], 11, '10').map(b => Object.assign(b, { start: '2026-11-10T15:00:00.000Z' }));
    const same_day = A.build([await zipOf('m.zip', day), await zipOf('p.zip', later)]);
    ok(same_day.sessions.length === 2, 'two separate plans on one day are two sessions');
    const resumed = planBlocks('204', ['N', 'B'], 11, '10');
    const parts = A.build([await zipOf('p1.zip', resumed.slice(0, 1)), await zipOf('p2.zip', resumed.slice(1))]);
    ok(parts.sessions.length === 1 && same(labels(parts), ['baseline-1', 'boost-1']) && !parts.warnings.length, 'later blocks of a resumed session stay in that session');
    const again = A.build([await zipOf('w1.zip', planBlocks('205', ['N', 'B'], 11, '10')), await zipOf('w2.zip', planBlocks('205', ['N', 'B'], 11, '17'))]);
    ok(again.sessions.length === 2, 'a later session with the same plan stays separate');
    const editedBreak = planBlocks('206', ['N', 'B'], 11, '10');
    editedBreak[1].info = { Plan: '1:no-boost:headset-off|2:boost:headset-on' };
    const editedParts = A.build([await zipOf('e1.zip', editedBreak.slice(0, 1)), await zipOf('e2.zip', editedBreak.slice(1))]);
    ok(editedParts.sessions.length === 1 && same(labels(editedParts), ['baseline-1', 'boost-1']) && editedParts.rows.every(row => row.Session === 1), 'a resumed session stays together when only a break was changed in the plan');
    const otherRuns = planBlocks('207', ['N', 'B'], 11, '10');
    otherRuns[1].info = { Plan: '1:boost:headset-on|2:boost:headset-on' };
    ok(A.build([await zipOf('o1.zip', otherRuns.slice(0, 1)), await zipOf('o2.zip', otherRuns.slice(1))]).sessions.length === 2, 'a later part whose plan disagrees about the blocks already run stays separate');
}
{
    const blocks = planBlocks('203', ['N', 'B'], 11, '10');
    const r = A.build([await zipOf('break.zip', blocks.slice(0, 1)), await zipOf('final.zip', blocks)]);
    ok(r.sessions.length === 1 && r.rows.length === 22, 'a cumulative zip counts each block once and joins one session');
    ok(r.notes.some(n => n.includes('most trials')), 'the duplicate is reported');
    const short = Object.assign({}, blocks[0], { n: 5 });
    const shortFirst = A.build([await zipOf('part.zip', [short]), await zipOf('final.zip', blocks)]);
    ok(shortFirst.rows.length === 22 && shortFirst.blocks[0].SourceZip === 'final.zip', 'the most complete copy wins');
    const changed = Object.assign({}, blocks[0], { edit: (row, i) => { if (i === 3) row[3] = 'LEFT'; if (i === 3) row[4] = 9; } });
    const clash = A.build([await zipOf('x.zip', [changed]), await zipOf('final.zip', blocks)]);
    ok(clash.stops.length === 1 && clash.stops[0].includes('different trial data'), 'copies that disagree stop the output');
}
{
    const a = await zipOf('a.zip', planBlocks('12', ['N'], 11, '10'));
    const b = await zipOf('b.zip', planBlocks('012', ['N'], 11, '11'));
    const r = A.build([a, b]);
    ok(same(r.sessions.map(s => s.id), ['012', '12']), 'IDs stay exactly as typed and are not merged');
    ok(r.warnings.some(w => w.includes('are similar')), 'similar IDs are warned about');
}

console.log('TRIAL VALUES');
{
    const edit = (row, i) => { if (i === 2) { row[3] = 'NA'; row[4] = 0; row[5] = 'SKIP'; row[6] = 0; } if (i === 3) { row[3] = 'left '; row[5] = 'CRITICAL'; } };
    const r = A.build([await zipOf('a.zip', planBlocks('301', ['N'], 5, '10', { edit }))]);
    const rows = r.rows;
    ok(rows.length === 5, 'skipped trials are kept');
    ok(rows[1].Hand === null && rows[1].HitType === 'skip', 'a skipped trial has no hand and hit type skip');
    ok(rows[2].Hand === 'LEFT' && rows[2].HitType === 'critical', 'hand and hit type are tidied as in pt_pipeline.R');
    ok(rows[0].MovementTime === 801 && rows[0].DecisionTime === 401, 'MovementTime is the game TotalMovementTime');
    const csv = A.toCsv(A.COLUMNS, rows).split('\n');
    ok(csv[0] === '"ID","Session","Block","BlockType","BlockNum","Trial","Target","Hand","Points","HitType","DecisionTime","MovementTime","BlockOrder","Phase","Condition","Mode","Group","DominantHand","LessAffectedHand","Experiment"', 'handDB columns are in the agreed order');
    ok(csv[1].startsWith('"301",1,"baseline-1","baseline",1,1,1,"RIGHT",5,"normal",401,801,1,"no-boost","NM","standard"'), 'a CSV row is written as expected');
    ok(csv[2].includes(',NA,0,"skip",'), 'a missing hand is written as NA without quotes');
}
{
    const csv = 'HitType,Target,Trial,Hand,TotalMovementTime,Points,DecisionTime,Extra\nnormal,4,1,LEFT,900,3,450,z\n';
    const r = A.build([await zipOf('a.zip', [Object.assign(planBlocks('302', ['N'], 1, '10')[0], { csv })])]);
    const row = r.rows[0];
    ok(row.Trial === 1 && row.Target === 4 && row.Points === 3 && row.DecisionTime === 450 && row.MovementTime === 900, 'columns are found by name, in any order, with extras ignored');
}
{
    const csv = 'Trial,Target,Hand,Points\n1,4,LEFT,3\n';
    const r = A.build([await zipOf('a.zip', [Object.assign(planBlocks('303', ['N'], 1, '10')[0], { csv })])]);
    ok(r.rows.length === 0 && r.setAside[0].reason.includes('HitType'), 'a block missing required columns is set aside and named');
    const bad = 'Trial,Target,Hand,Points,HitType,DecisionTime,TotalMovementTime\n1,4,LEFT,3,normal,1\n';
    const b = A.build([await zipOf('a.zip', [Object.assign(planBlocks('304', ['N'], 1, '10')[0], { csv: bad })])]);
    ok(b.rows.length === 0 && b.setAside[0].reason.includes('unexpected number of columns'), 'a damaged trial file is set aside');
}
{
    const old = HEADER.replace('Block', 'Run');
    const x = await zipOf('a.zip', [Object.assign(planBlocks('305', ['N'], 1, '10')[0], { csv: old + '1,1000,4,LEFT,3,normal,1,2,0,305,1\n' })]);
    ok(A.build([x]).rows.length === 1, 'the older Run column name is accepted');
}

console.log('PLANS AND NOTES');
{
    const blocks = planBlocks('401', ['N', 'B'], 11, '10');
    const r = A.build([await zipOf('a.zip', blocks.slice(0, 1))]);
    ok(r.sessions[0].items.length === 2 && r.warnings.some(w => w.includes('no data')), 'a planned block with no data is reported');
    ok(r.rows.length === 11, 'blocks that exist are still used');
    const partial = A.build([await zipOf('a.zip', planBlocks('402', ['N'], 39, '10', { end: 'ended-early', total: 352 }))]);
    ok(partial.rows.length === 39 && partial.notes.some(n => n.includes('ended early')), 'a block ended early is kept and noted');
    const wrong = Object.assign(planBlocks('403', ['N'], 3, '10')[0], { condition: 2 });
    const mis = A.build([await zipOf('a.zip', [wrong])]);
    ok(mis.rows[0].BlockType === 'boost' && mis.warnings.some(w => w.includes('plan specified')), 'what actually ran is used when it differs from the plan');
    const during = A.build([await zipOf('a.zip', planBlocks('404', ['N'], 3, '10', { changes: '123|2|Condition|1|2' }))]);
    ok(during.warnings.some(w => w.includes('Condition changed')), 'a condition change during a block is warned about');
}
{
    const practice = await zipOf('PRACTICE.zip', planBlocks('501', ['N'], 11, '10', { practice: true }));
    const left = A.build([practice]);
    ok(left.rows.length === 0 && left.practiceLeftOut === 1, 'practice data is left out by default');
    const included = A.build([practice], { includePractice: true });
    ok(included.rows.length === 11 && included.blocks[0].Practice === 'yes', 'practice data can be included for testing');
}
{
    const figures = await Z.make([{ path: 'figure.svg', parts: ['<svg/>'] }]);
    const a = await A.readExport(new File([await figures.arrayBuffer()], 'figures.zip'));
    const lean = await A.readExport(new File([await (await Z.make([{ path: `block1/9_vr-session-data-${STAMP}.csv`, parts: ['a'] }, { path: `block1/9_session-info-${STAMP}.csv`, parts: ['Key,Value\nParticipantID,9\n'] }])).arrayBuffer()], 'lean.zip'), { infoOnly: true });
    ok(lean.blocks[0].info.ParticipantID === '9' && lean.blocks[0].table === undefined, 'reading session-info only skips the trial table');
    const b = await A.readExport(new File(['not a zip at all'], 'broken.zip'));
    const r = A.build([a, b]);
    ok(r.setAside.length === 2 && r.setAside[0].reason.includes('no WebSpheres') && r.setAside[1].reason.includes('could not be read'), 'zips that are not sessions are listed, not used');
}

console.log('OUTPUT FILES');
{
    const zip = await zipOf('a.zip', planBlocks('601', ['N', 'B'], 11, '10'));
    const r = A.build([zip], { group: 'patients' });
    ok(r.rows.every(x => x.Group === 'Patient') && r.blocks[0].Group === 'Patient', 'the group is recorded on every row');
    await A.addChecksums([zip]);
    const files = A.outputFiles([zip], r, '2026-11-10T12:00:00.000Z', 'patients');
    ok(same(files.map(f => f.path), ['handDB_patients.csv', 'propDB_patients.csv', 'pseDB_patients.csv', 'questDB_patients.csv', 'questScoresDB_patients.csv', 'blocks_patients.csv', 'report_patients.txt']), 'output has the master, the proportions, PSE and questionnaire masters, the block summary and a report');
    ok(files[5].parts[0].split('\n').length === 4 && files[5].parts[0].includes('"a.zip"'), 'the block summary has one row per block with its source');
    const report = files[6].parts[0];
    ok(report.includes('Proportions and PSE\nBlocks: 2'), 'the report counts the PSE blocks');
    ok(report.includes('Trials: 22') && /a\.zip: [0-9a-f]{64}/.test(report), 'the report has totals and a checksum for each zip');
}

console.log('STUDY FOLDER');
{
    const check = (name, dirs, files, groups) => A.checkStudyFolder({ name, dirs, files, groups: groups || {} });
    const full = { patients: ['zips', 'history'], controls: ['zips'] };
    ok(check('EXP027', ['patients', 'controls', '.git'], [], full).status === 'ok', 'a complete experiment folder is accepted');
    const inside = check('patients', ['zips'], []);
    ok(inside.status === 'wrong' && inside.message.includes('experiment folder containing it'), 'selecting patients says to go up a level');
    ok(check('zips', [], ['a.zip']).message.includes('two levels above'), 'selecting zips says to go up two levels');
    ok(check('EXP027', ['.git'], ['README.md', '.gitignore']).status === 'setup', 'a new repository can be set up');
    ok(check('EXP027', ['patients'], [], { patients: ['zips'] }).status === 'setup', 'missing folders can be added');
    const wrong = check('exp026', ['Data', '.git'], ['script.R']);
    ok(wrong.status === 'wrong' && wrong.message.includes('neither a patients nor'), 'an unrelated folder is refused and cannot be set up');
    ok(check('constructor', [], []).status === 'setup', 'a folder named after a built-in property is not mistaken for a group');
    const cased = check('EXP027', ['Patients', 'controls'], [], { controls: ['zips'] });
    ok(cased.status === 'wrong' && cased.message.includes('Rename the Patients folder to patients'), 'a capitalised group folder gets a specific fix');
    const casedZips = check('EXP027', ['patients', 'controls'], [], { patients: ['Zips', 'history'], controls: ['zips'] });
    ok(casedZips.status === 'wrong' && casedZips.message === 'Rename the Zips folder inside patients to zips, all in lower case, then select EXP027 again.', 'a capitalised zips folder gets a specific fix');
}

console.log('MASTER COMPARISON');
{
    const zip = await zipOf('a.zip', planBlocks('701', ['N', 'B'], 11, '10'));
    const first = A.build([zip], { group: 'patients' });
    const oldText = A.toCsv(A.COLUMNS, first.rows);
    const same_ = A.compareMaster(oldText, first.rows);
    ok(same_.comparable && same_.added === 0 && same_.changed === 0 && same_.missing === 0, 'a rebuild with nothing new changes nothing');
    const more = A.build([zip, await zipOf('b.zip', planBlocks('702', ['N'], 11, '11'))], { group: 'patients' });
    const grown = A.compareMaster(oldText, more.rows);
    ok(grown.added === 11 && grown.addedParticipants === 1 && grown.changed === 0 && grown.missing === 0, 'a new participant only adds rows');
    const edited = oldText.replace('"001"', '"001"').split('\n');
    edited[1] = edited[1].replace(',5,"normal",', ',8,"normal",');
    const changed = A.compareMaster(edited.join('\n'), first.rows);
    ok(changed.changed === 1 && changed.examples[0].includes('Points changed from 8 to 5'), 'a changed row is found and described');
    const fewer = A.build([await zipOf('c.zip', planBlocks('701', ['N'], 11, '10'))], { group: 'patients' });
    ok(A.compareMaster(oldText, fewer.rows).missing === 11, 'rows that disappear are counted');
    ok(A.compareMaster('"Other"\n"x"\n', first.rows).comparable === false, 'a master with other columns is reported as not comparable');
    const twice = planBlocks('704', ['N', 'N'], 3, '10').map(b => Object.assign(b, { number: 1 }));
    const clash = A.build([await zipOf('d.zip', [twice[0]]), await zipOf('e.zip', [Object.assign({}, twice[1])])], { group: 'patients' });
    clash.rows.forEach(r => { r.Session = 1; });
    const stable = A.compareMaster(A.toCsv(A.COLUMNS, clash.rows), clash.rows);
    ok(stable.changed === 0 && stable.missing === 0 && stable.added === 0, 'repeated block numbers compare cleanly');
    const a = await zipOf('a.zip', planBlocks('703', ['N'], 3, '10'));
    const b = await zipOf('b.zip', planBlocks('703', ['N'], 3, '10'));
    const c = await zipOf('c.zip', planBlocks('703', ['N'], 3, '12'));
    ok(A.crossGroupStops('patients', [a], 'controls', [b]).length === 1, 'the same session in both groups is stopped');
    ok(A.crossGroupStops('patients', [a], 'controls', [c]).length === 0, 'the same ID with a different session is allowed in both groups');
}

console.log('REPACKED AND MAC ZIPS');
{
    const twoBlocks = planBlocks('901', ['N', 'B'], 5, '10');
    const raw = async (name, list) => {
        const blob = await Z.make(list);
        return A.readExport(new File([await blob.arrayBuffer()], name));
    };
    const filesFor = (b, dir) => [
        { path: `${dir}901_block${b.number}_vr-session-data-${STAMP}.csv`, parts: [trials('901', b.number, b.n)] },
        { path: `${dir}901_block${b.number}_session-info-${STAMP}.csv`, parts: [info({ ParticipantID: '901', SessionStartISO: b.start, Condition: b.condition, TrialsCompleted: b.n, Block: b.number, Plan: planText(b.plan) })] }
    ];
    const flat = A.build([await raw('flat.zip', twoBlocks.flatMap(b => filesFor(b, '')))]);
    ok(flat.rows.length === 10 && flat.blocks.length === 2 && !flat.warnings.length, 'two blocks in one folder are both read');
    const back = A.build([await raw('back.zip', twoBlocks.flatMap(b => filesFor(b, `block${b.number}\\`)))]);
    ok(back.rows.length === 10 && back.blocks.length === 2, 'backslash paths are read');
    const twin = await raw('twin.zip', [...filesFor(twoBlocks[0], ''), ...filesFor(twoBlocks[0], '')]);
    const twinResult = A.build([twin]);
    ok(!twinResult.rows.length && twinResult.setAside[0].reason.includes('more than one file of the same type'), 'the same file twice in one folder is refused, not overwritten');
    const mac = await raw('mac.zip', [...twoBlocks.flatMap(b => filesFor(b, `101 session/block${b.number}/`)), { path: `__MACOSX/101 session/block1/._901_block1_vr-session-data-${STAMP}.csv`, parts: ['junk'] }, { path: '101 session/.DS_Store', parts: ['junk'] }, { path: `101 session/block1/._901_block1_session-info-${STAMP}.csv`, parts: ['junk'] }]);
    const macResult = A.build([mac]);
    ok(macResult.rows.length === 10 && !macResult.setAside.length && !macResult.warnings.length, 'Finder extras in a Mac-made zip are ignored');
    const bytes = new Uint8Array(await (await Z.make(filesFor(twoBlocks[0], 'block1/'))).arrayBuffer());
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 16, 12345, true); break; }
    const damaged = A.build([await A.readExport(new File([bytes], 'bad.zip'))]);
    ok(!damaged.rows.length && damaged.setAside[0].reason.includes('may be damaged'), 'a checksum mismatch is caught');
    class Unreadable extends File { slice() { return { arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) }; } }
    const offline = A.build([await A.readExport(new Unreadable(['x'], 'cloud.zip'))]);
    ok(offline.stops.length === 1 && offline.stops[0].startsWith('cloud.zip: This file could not be read. If it is stored in iCloud Drive or OneDrive') && !offline.setAside.length, 'a ZIP file that cannot be read from the disk stops the analysis');
    const firstWeek = planBlocks('902', ['N', 'B'], 3, '10').slice(0, 1);
    const nextWeek = planBlocks('902', ['N', 'B'], 3, '17').slice(1);
    ok(A.build([await zipOf('w1.zip', firstWeek), await zipOf('w2.zip', nextWeek)]).sessions.length === 2, 'zips a week apart are not joined as a resume');
    const noCondition = A.build([await zipOf('c.zip', planBlocks('903', ['B'], 3, '10', { condition: 7 }))]);
    ok(noCondition.rows[0].BlockType === 'boost' && noCondition.warnings.some(w => w.includes('Its label, boost, comes from the plan')), 'a label taken from the plan is warned about');
}

console.log('RECORDED GROUP');
{
    const withGroup = async (name, id, group, day) => {
        const blob = await Z.make([
            { path: `block1/${id}_vr-session-data-${STAMP}.csv`, parts: [trials(id, 1, 3)] },
            { path: `block1/${id}_session-info-${STAMP}.csv`, parts: [info(Object.assign({ ParticipantID: id, SessionStartISO: `2026-11-${day}T10:00:00.000Z`, Condition: 1, TrialsCompleted: 3, Block: 1 }, group ? { Group: group } : {}))] }
        ]);
        return A.readExport(new File([await blob.arrayBuffer()], name));
    };
    const right = A.build([await withGroup('a.zip', '801', 'Patient', '10')], { group: 'patients' });
    ok(!right.groupMismatches.length && !right.warnings.length, 'a session in its recorded group passes');
    const wrong = A.build([await withGroup('b.zip', '802', 'Control', '10')], { group: 'patients' });
    ok(wrong.groupMismatches.length === 1 && wrong.groupMismatches[0] === 'b.zip was recorded as Control, but it is in the patients folder.', 'a session in the other group is named');
    ok(A.reportText([], wrong, 'x').includes('b.zip was recorded as Control'), 'a confirmed mismatch stays in the report');
    const none = A.build([await withGroup('c.zip', '803', '', '10')], { group: 'controls' });
    ok(!none.groupMismatches.length && none.warnings.some(w => w.includes('do not specify a group')), 'a zip with no group gets a warning');
}

console.log('SINGULAR COUNTS');
{
    const shortRow = HEADER + '1,1000,4,LEFT\n2,2000,4,LEFT,5,normal,400,800,0,911,1\n';
    const one = A.build([await zipOf('a.zip', [Object.assign(planBlocks('911', ['N'], 2, '10')[0], { csv: shortRow })])]);
    ok(one.setAside[0].reason === '1 row in the trial file has an unexpected number of columns.', 'one damaged row reads correctly');
    const value = A.build([await zipOf('b.zip', planBlocks('912', ['N'], 2, '10', { edit: (row, i) => { if (i === 1) row[4] = 'x'; } }))]);
    ok(value.warnings.some(w => w.includes('1 value could not be read as a whole number and is recorded as NA.')), 'one unreadable value reads correctly');
    const mismatch = A.build([await zipOf('c.zip', [Object.assign(planBlocks('913', ['N'], 1, '10')[0], { csv: trials('913', 1, 2) })])]);
    ok(mismatch.warnings.some(w => w.includes('reports 1 trial, but the trial file contains 2.')), 'one reported trial reads correctly');
}

console.log('HANDEDNESS');
{
    const r = A.build([await zipOf('a.zip', planBlocks('920', ['N'], 3, '10', { info: { DominantHand: 'left' } }))]);
    ok(r.rows.every(x => x.DominantHand === 'LEFT') && r.blocks[0].DominantHand === 'LEFT', 'the recorded dominant hand is on every row and block');
    ok(A.COLUMNS.at(-2) === 'LessAffectedHand' && A.BLOCK_COLUMNS.at(-2) === 'LessAffectedHand' && A.COLUMNS.at(-3) === 'DominantHand', 'the hand columns follow the earlier columns');
    ok([A.COLUMNS, A.BLOCK_COLUMNS, A.PROP_COLUMNS, A.PSE_COLUMNS, A.QUEST_COLUMNS, A.QSCORE_COLUMNS].every(columns => columns.at(-1) === 'Experiment'), 'the Experiment column is added at the end of every master');
    const patient = A.build([await zipOf('a.zip', planBlocks('924', ['N'], 3, '10', { info: { DominantHand: 'LEFT', Group: 'Patient' } }))], { group: 'patients' });
    ok(patient.rows.every(x => x.LessAffectedHand === 'LEFT' && x.DominantHand === '') && patient.blocks[0].LessAffectedHand === 'LEFT' && patient.blocks[0].DominantHand === '', 'for patients the recorded hand is the less affected hand, not the dominant hand');
    const control = A.build([await zipOf('a.zip', planBlocks('925', ['N'], 3, '10', { info: { DominantHand: 'LEFT', Group: 'Control' } }))], { group: 'controls' });
    ok(control.rows.every(x => x.DominantHand === 'LEFT' && x.LessAffectedHand === ''), 'for controls the recorded hand is the dominant hand');
    const patientMixed = A.build([await zipOf('a.zip', planBlocks('926', ['N'], 3, '10', { info: { DominantHand: 'LEFT', Group: 'Patient' } })), await zipOf('b.zip', planBlocks('926', ['N'], 3, '11', { info: { DominantHand: 'RIGHT', Group: 'Patient' } }))], { group: 'patients' });
    ok(patientMixed.warnings.includes('Participant 926 is recorded with more than one less affected hand: LEFT and RIGHT. Check which hand is correct.'), 'a patient recorded with both hands uses the patient wording');
    const patientChanged = A.build([await zipOf('a.zip', planBlocks('927', ['N'], 3, '10', { changes: '1000|2|DominantHand|LEFT|RIGHT', info: { Group: 'Patient' } }))], { group: 'patients' });
    ok(patientChanged.warnings.some(w => w.includes('Less affected hand changed from LEFT to RIGHT after trial 2')), 'a patient hand change uses the patient wording');
    const patientNone = A.build([await zipOf('a.zip', planBlocks('928', ['N'], 3, '10', { info: { DominantHand: '', Group: 'Patient' } }))], { group: 'patients' });
    ok(patientNone.warnings.includes('Participant 928 has no recorded less affected hand.'), 'a patient with no recorded hand uses the patient wording');
    ok(!r.warnings.length, 'one recorded hand gives no warning');
    const mixed = A.build([await zipOf('a.zip', planBlocks('921', ['N'], 3, '10', { info: { DominantHand: 'LEFT' } })), await zipOf('b.zip', planBlocks('921', ['N'], 3, '11', { info: { DominantHand: 'RIGHT' } }))]);
    ok(mixed.warnings.some(w => w === 'Participant 921 is recorded with more than one dominant hand: LEFT and RIGHT. Their handedness will be treated as not known.'), 'a participant with both hands recorded is flagged');
    ok(A.kinematicsPlan(mixed).dominant['921'] === '', 'conflicting handedness is passed on as not known');
    const proto = A.build([await zipOf('a.zip', planBlocks('__proto__', ['N'], 3, '10', { info: { DominantHand: 'LEFT' } }))]);
    ok(JSON.stringify(A.kinematicsPlan(proto).dominant) === '{"__proto__":"LEFT"}', 'every participant ID reaches the kinematics, whatever it is called');
    const none = A.build([await zipOf('a.zip', planBlocks('922', ['N'], 3, '10', { info: { DominantHand: '' } }))]);
    ok(none.warnings.includes('Participant 922 has no recorded dominant hand.') && none.rows[0].DominantHand === '', 'no recorded hand is flagged and left blank');
    const changed = A.build([await zipOf('a.zip', planBlocks('923', ['N'], 3, '10', { changes: '1000|2|DominantHand|LEFT|RIGHT' }))]);
    ok(changed.warnings.some(w => w.includes('DominantHand changed from LEFT to RIGHT after trial 2')), 'a mid-block handedness change is flagged');
}

console.log('KINEMATICS INPUT AND OUTPUT');
{
    const whole = await zipOf('a.zip', planBlocks('930', ['N', 'B'], 3, '10'));
    const plan = A.kinematicsPlan(A.build([whole]));
    ok(same(plan.blocks.map(b => b.blockId), ['930/s1/baseline-1', '930/s1/boost-1']) && plan.blocks[0].session === 's1' && plan.dominant['930'] === 'RIGHT', 'blocks are identified the same way as in handDB');
    const signature = async (file, offset) => new DataView(await file.slice(offset, offset + 4).arrayBuffer()).getUint32(0, true);
    ok(plan.blocks[0].file === whole.file && !plan.blocks[0].missing && (await Promise.all(Object.values(plan.blocks[0].offsets).map(offset => signature(whole.file, offset)))).every(value => value === 0x04034b50) && new Set(Object.values(plan.blocks[0].offsets)).size === 3, 'each block points at its three files inside the chosen ZIP file');
    const noLeft = await zipOf('b.zip', planBlocks('931', ['N'], 3, '10'));
    noLeft.blocks[0].entries.left = undefined;
    noLeft.blocks[0].hasLeft = false;
    const partial = A.kinematicsPlan(A.build([noLeft])).blocks[0];
    ok(partial.missing === 'kinematics-LEFT' && partial.offsets === null, 'a missing kinematics file is named and not read');
    const withoutKinematics = await zipOf('a.zip', planBlocks('933', ['N'], 3, '10'));
    Object.assign(withoutKinematics.blocks[0], { hasLeft: false, hasRight: false });
    Object.assign(withoutKinematics.blocks[0].entries, { left: undefined, right: undefined });
    const fullCopy = await zipOf('b.zip', planBlocks('933', ['N'], 3, '10'));
    const preferred = A.build([withoutKinematics, fullCopy]);
    ok(preferred.blocks[0].SourceZip === 'b.zip' && preferred.blocks[0].KinematicsFiles === 'both' && A.kinematicsPlan(preferred).blocks[0].missing === '' && preferred.notes.some(n => n.includes('The copy with the most trials, then the most kinematics data, was used.')), 'of two copies with the same trials, the one with kinematics files is used');
    const shortCopy = await zipOf('a.zip', planBlocks('934', ['N'], 3, '10'));
    shortCopy.blocks[0].entries.left = Object.assign({}, shortCopy.blocks[0].entries.left, { size: 1 });
    const longer = A.build([shortCopy, await zipOf('b.zip', planBlocks('934', ['N'], 3, '10'))]);
    ok(longer.blocks[0].SourceZip === 'b.zip', 'of two copies with the same trials and files, the one with more kinematics data is used');

    const old = 'block_id,trial,value\nA,1,1\nA,2,2\nB,1,3\n';
    const c = A.compareKinematics(old, 'block_id,trial,value\nA,1,1\nA,2,9\nC,1,3\n');
    ok(c.comparable && c.added === 1 && c.changed === 1 && c.missing === 1 && c.examples.includes('A, trial 2: value changed.'), 'kinematics changes are counted by block and trial');
    ok(A.compareKinematics(old, old).added === 0 && A.compareKinematics(old, old).changed === 0, 'identical kinematics masters show no change');
    ok(!A.compareKinematics(old, 'block_id,trial\nA,1\n').comparable, 'different kinematics columns cannot be compared');
    const floats = A.compareKinematics('block_id,trial,count,flag\nA,1,73,True\nA,2,48,False\n', 'block_id,trial,count,flag\nA,1,73.0,True\nA,2,48.0,False\nB,1,,False\n');
    ok(floats.changed === 0 && floats.missing === 0 && floats.added === 1, 'a whole number written as 73.0 is not reported as a change');
    const repeated = 'block_id,trial,value\nA,1,1\nA,1,2\n';
    ok(A.compareKinematics(repeated, repeated).changed === 0 && A.compareKinematics(repeated, repeated).added === 0, 'a repeated block and trial is matched row by row');
    const dropped = A.compareKinematics(repeated, 'block_id,trial,value\nA,1,1\n');
    ok(dropped.missing === 1 && dropped.changed === 0, 'losing one of two repeated rows is reported');

    const run = { checksums: { 'x.py': 'abc' }, versions: { pyodide: '1' }, files: [
        { name: 'batch_summary.json', text: '{"pipeline_version":"v","configuration":{"resample_hz":90,"filter_cutoff_hz":6},"processed_blocks":1,"trials_total":2,"trials_valid_core":1,"analysis_master_rows":1,"maximum":NaN,"minimum":-Infinity,"note":"NaN stays, \\"Infinity\\" too","handedness_not_known":["2"],"less_affected_hand_not_known":["2"]}' },
        { name: 'kinematics_all_valid_reaches_master.csv', text: 'block_id,trial\nA,1\n' },
        { name: 'all_trial_metrics.csv', text: 'block_id,trial\nA,1\nA,2\n' },
        { name: 'processing_errors.csv', text: 'block_id,error_type,error\nB,ValueError,bad\n' },
        { name: 'incomplete_file_triplets.csv', text: 'block_id,missing_files\nC,kinematics-LEFT\n' },
        { name: 'qc_reason_counts.csv', text: 'qc_reason,trials\nvalid,1\nonset_not_detected,1\n' }
    ] };
    const k = A.readKinematics(run, 'controls');
    ok(k.summary.minimum === null && k.summary.note === 'NaN stays, "Infinity" too', 'NaN and Infinity become null, but not inside text');
    ok(k.masterRows === 1 && k.summary.maximum === null && k.reasons.length === 1 && k.reasons[0].qc_reason === 'onset_not_detected', 'the script results are read, including a NaN in the summary');
    const problems = A.kinematicsProblems(k);
    ok(problems.length === 3 && problems[0].includes('B: this block could not be processed') && problems[1].includes('Missing: kinematics-LEFT') && problems[2].startsWith('Participant 2: handedness is not known'), 'every kinematics problem is listed');
    const patientProblems = A.kinematicsProblems(A.readKinematics(run, 'patients'));
    ok(patientProblems.length === 3 && patientProblems[2] === 'Participant 2: the less affected hand is not known, so the less affected and more affected hand columns are blank.' && !patientProblems.some(p => p.includes('handedness')), 'a patient with no known less affected hand is listed in the patient wording');
    const result = A.build([whole], { group: 'patients' });
    const out = A.outputFiles([whole], result, '2026-11-10T00:00:00Z', 'patients', false, k);
    ok(same(out.slice(0, 2).map(f => f.path), ['handDB_patients.csv', 'kinematicsDB_patients.csv']) && out[1].parts[0] === 'block_id,trial,Experiment\nA,1,\n', 'the two masters are saved first');
    ok(out.filter(f => f.folder === 'kinematics_details').length === 5 && !out.some(f => f.path === 'kinematics_all_valid_reaches_master.csv'), 'the supporting files go in their own folder');
    ok(out.find(f => f.path === 'report_patients.txt').parts[0].includes('Trials that passed the quality checks: 1'), 'the report includes the kinematics');
    const alone = A.outputFiles([whole], result, '2026-11-10T00:00:00Z', 'patients', false);
    ok(alone.length === 7 && alone[6].parts[0].includes('Kinematics: not calculated in this run'), 'the handDB files can still be made alone, and the report says so');
    ok(A.fileNames('controls', true).kinematics === 'PRACTICE_kinematicsDB_controls.csv' && A.fileNames('controls', true).details === 'PRACTICE_kinematics_details', 'practice mode has separate kinematics files');
}

console.log('PROPORTIONS AND PSE');
{
    const block = (id, session, order, name, counts, hand) => counts.flatMap(([target, hits, total, skipped]) => Array.from({ length: total }, (_, i) => ({
        ID: id, Session: session, Block: name, BlockType: name.replace(/-\d+$/, ''), BlockNum: +name.slice(-1), BlockOrder: order, Target: target,
        Hand: skipped && i === 0 ? null : i < hits ? hand : hand === 'LEFT' ? 'RIGHT' : 'LEFT'
    })));
    const r008 = block('008', 2, 5, 'baseline-3', [[1, 10, 10], [2, 10, 10], [3, 10, 10], [4, 8, 10], [5, 5, 10], [6, 1, 10], [7, 0, 10], [8, 0, 10], [9, 0, 10], [10, 0, 10], [11, 1, 10]], 'LEFT');
    const r001 = block('001', 1, 1, 'baseline-1', [[1, 2, 3], [2, 0, 6], [3, 3, 5], [4, 1, 8], [5, 5, 8], [6, 1, 3], [7, 6, 10], [8, 1, 3], [9, 1, 2], [10, 3, 8], [11, 2, 6]], 'LEFT');
    const flat = block('006', 1, 1, 'baseline-1', Array.from({ length: 11 }, (_, i) => [i + 1, 0, 10]), 'LEFT');
    const proportions = A.proportionRows([...r001, ...flat, ...r008], { '001': 'RIGHT', '006': 'RIGHT', '008': 'RIGHT' });
    ok(proportions.length === 33 && proportions[0].Proportion === 33.3333333333333 && proportions[3].Proportion === 87.5 && proportions[0].counted_hits === 1 && proportions[0].total_trials === 3, 'each proportion is 100 minus the R script\'s, because the other hand is counted');
    ok(proportions.every(row => row.CountedHand === 'RIGHT' && row.Mirrored === 'no') && proportions.slice(0, 11).map(row => row.Target).join() === '1,2,3,4,5,6,7,8,9,10,11', 'a right-sided participant keeps the recorded targets and is not mirrored');
    const pse = A.pseRows(proportions);
    const byId = Object.fromEntries(pse.map(row => [row.ID, row]));
    ok(Math.abs(byId['008'].PSE - 4.99792409586191) < 1e-12 && byId['008'].PSE_bounded === false, 'counting the other hand leaves the PSE as in the R script (4.99792409586191)');
    ok(Math.abs(byId['001'].PSE_raw - -125.412358976724) < 1e-9 && byId['001'].PSE === 1 && byId['001'].PSE_bounded === true, 'a PSE outside targets 1 to 11 is set to 1 and flagged, as in the R script');
    ok(Math.abs(byId['006'].PSE_raw) > 1000 && byId['006'].PSE === null && byId['006'].PSE_bounded === null, 'a curve too flat to fit gives no PSE, as in the R script');
    const swap = { LEFT: 'RIGHT', RIGHT: 'LEFT' };
    const flipped = (rows) => rows.map(row => ({ ...row, Target: 12 - row.Target, Hand: row.Hand === null ? null : swap[row.Hand] }));
    const mirrored = A.proportionRows(flipped([...r001, ...flat, ...r008]), { '001': 'LEFT', '006': 'LEFT', '008': 'LEFT' });
    ok(mirrored.length === 33 && mirrored.every((row, i) => row.Target === proportions[i].Target && row.Proportion === proportions[i].Proportion && row.counted_hits === proportions[i].counted_hits && row.total_trials === proportions[i].total_trials && row.CountedHand === 'LEFT' && row.Mirrored === 'yes'), 'a left-sided participant mirrored back gives exactly the proportions of the right-sided original');
    const mirroredPse = Object.fromEntries(A.pseRows(mirrored).map(row => [row.ID, row]));
    ok(['001', '006', '008'].every(id => mirroredPse[id].Mirrored === 'yes' && mirroredPse[id].PSE === byId[id].PSE && mirroredPse[id].PSE_bounded === byId[id].PSE_bounded && (byId[id].PSE_raw === null ? mirroredPse[id].PSE_raw === null : Math.abs(mirroredPse[id].PSE_raw - byId[id].PSE_raw) < 1e-9)), 'and the same PSE, bounds and flags');
    const asLeft = Object.fromEntries(A.pseRows(A.proportionRows(r008, { '008': 'LEFT' })).map(row => [row.ID, row]));
    ok(Math.abs(asLeft['008'].PSE - (12 - 4.99792409586191)) < 1e-12 && asLeft['008'].Mirrored === 'yes', 'the same reaches counted for a left-sided participant give 12 minus the PSE');
    const leftHander = A.proportionRows(block('012', 1, 1, 'baseline-1', [[1, 9, 10], [6, 5, 10], [11, 1, 10]], 'LEFT'), { '012': 'LEFT' });
    ok(leftHander.map(row => `${row.Target}:${row.Proportion}`).join() === '1:10,6:50,11:90', 'for a left-sided participant, recorded target 11 (far right) becomes target 1, and the curve rises towards the dominant side');
    const skipped = A.proportionRows(block('009', 1, 1, 'baseline-1', [[1, 0, 3], [2, 1, 3, true], [3, 3, 3]], 'RIGHT'), { '009': 'RIGHT' });
    ok(skipped[1].counted_hits === null && skipped[1].Proportion === null && skipped[1].total_trials === 3 && A.pseRows(skipped)[0].points.filter(p => p.share !== null).length === 2, 'a target with a skipped trial is left out of the fit, as in the R script');
    ok(A.pseRows(A.proportionRows(block('010', 1, 1, 'baseline-1', [[4, 1, 2]], 'LEFT'), { '010': 'LEFT' }))[0].PSE_raw === null, 'one target alone gives no PSE');
    const unknown = { pse: A.pseRows(A.proportionRows(block('011', 1, 1, 'baseline-1', [[1, 1, 2], [2, 1, 2]], 'LEFT'), { '011': '' })) };
    ok(unknown.pse[0].PSE === null && unknown.pse[0].Mirrored === '' && unknown.pse[0].points.every(p => p.Target <= 2) && A.pseProblems(unknown, 'patients')[0] === 'Participant 011: the less affected hand is not known, so their proportions and PSE are blank.' && A.pseProblems(unknown, 'controls')[0] === 'Participant 011: the dominant hand is not known, so their proportions and PSE are blank.', 'an unknown hand is listed as a problem, and the targets are not mirrored');
    const recorded = A.build([await zipOf('a.zip', planBlocks('950', ['N'], 11, '10', { info: { DominantHand: 'LEFT' } }))], { group: 'controls' });
    const before = A.toCsv(A.COLUMNS, recorded.rows);
    const tables = A.pseTables(recorded);
    const physical = recorded.rows.filter(row => row.Target !== null);
    ok(tables.counted['950'] === 'LEFT' && tables.proportions.every(row => row.CountedHand === 'LEFT' && row.Mirrored === 'yes') && tables.pse.every(row => row.Mirrored === 'yes'), 'the hand counted is the one recorded, and a left hand is mirrored');
    ok(tables.proportions.every((row, i, all) => i === 0 || all[i - 1].Target < row.Target) && tables.proportions.every(row => physical.filter(r => r.Target === 12 - row.Target).length === row.total_trials && physical.filter(r => r.Target === 12 - row.Target && r.Hand === 'LEFT').length === row.counted_hits), 'each mirrored target counts the reaches recorded at 12 minus it, in order');
    ok(A.toCsv(A.COLUMNS, recorded.rows) === before && A.reportText([], recorded, 'x', null, 'controls') && A.toCsv(A.COLUMNS, recorded.rows) === before, 'handDB keeps the recorded targets and hands');
    const right = A.pseTables(A.build([await zipOf('r.zip', planBlocks('952', ['N'], 11, '10', { info: { DominantHand: 'RIGHT' } }))], { group: 'controls' }));
    ok(right.counted['952'] === 'RIGHT' && right.proportions.every(row => row.Mirrored === 'no'), 'a right hand is not mirrored');
    const report = A.reportText([], recorded, 'x', null, 'controls');
    ok(report.includes('Proportion: the percentage of reaches made with the dominant hand.') && report.includes('Participants with mirrored targets: 950') && A.reportText([], A.build([await zipOf('r.zip', planBlocks('952', ['N'], 11, '10', { info: { DominantHand: 'RIGHT' } }))], { group: 'controls' }), 'x', null, 'controls').includes('Participants with mirrored targets: none'), 'the report says which hand is counted and who is mirrored');
    const csv = A.toCsv(A.PSE_COLUMNS, tables.pse);
    ok(csv.split('\n')[0] === '"ID","Session","Block","BlockType","BlockNum","CountedHand","PSE_raw","PSE","PSE_bounded","Mirrored","Experiment"' && /,(TRUE|FALSE|NA),"yes",""\n$/.test(csv), 'the PSE master has the R columns with the hand counted, then Mirrored and Experiment');
    ok(A.toCsv(A.PROP_COLUMNS, tables.proportions).split('\n')[0] === '"ID","Session","Block","BlockType","BlockNum","Target","total_trials","counted_hits","CountedHand","Proportion","Mirrored","Experiment"', 'the proportions master has the hand counted, then Mirrored and Experiment');
    ok(A.comparePse(csv, tables.pse).changed === 0 && A.comparePse(csv, tables.pse).added === 0 && A.compareProportions(A.toCsv(A.PROP_COLUMNS, tables.proportions), tables.proportions).changed === 0, 'an unchanged PSE master and proportions master compare as unchanged');
    const grown = A.pseTables(A.build([await zipOf('a.zip', planBlocks('950', ['N'], 11, '10', { info: { DominantHand: 'LEFT' } })), await zipOf('b.zip', planBlocks('951', ['N', 'B'], 11, '11'))], { group: 'controls' }));
    const added = A.comparePse(csv, grown.pse);
    ok(added.added === 2 && added.addedRows.every(row => row.ID === '951'), 'the blocks added in this run are found');
}

console.log('EXPERIMENT');
{
    const tagged = A.build([await zipOf('x.zip', planBlocks('960', ['N', 'B'], 3, '10', { info: { ExperimentID: 'exp027' } }))], { group: 'controls' });
    const tables = A.pseTables(tagged);
    ok(!tagged.stops.length && tagged.rows.every(row => row.Experiment === 'exp027') && tagged.blocks.every(block => block.Experiment === 'exp027') && tables.proportions.every(row => row.Experiment === 'exp027') && tables.pse.every(row => row.Experiment === 'exp027'), 'the experiment ID is on every handDB, block, proportions and PSE row');
    ok(A.reportText([], tagged, 'x', null, 'controls').includes('Experiment: exp027'), 'the report names the experiment');
    const older = await zipOf('old.zip', planBlocks('961', ['N'], 3, '11'));
    const mixedBlank = A.build([await zipOf('x.zip', planBlocks('960', ['N'], 3, '10', { info: { ExperimentID: 'exp027' } })), older]);
    ok(!mixedBlank.stops.length && mixedBlank.rows.some(row => row.ID === '961' && row.Experiment === ''), 'sessions recorded before the experiment ID existed are kept, with a blank Experiment');
    const other = await zipOf('y.zip', planBlocks('962', ['N'], 3, '12', { info: { ExperimentID: 'exp026' } }));
    const mixed = A.build([await zipOf('x.zip', planBlocks('960', ['N'], 3, '10', { info: { ExperimentID: 'exp027' } })), other]);
    ok(mixed.stops.some(t => t.includes('come from more than one experiment: exp026 (y.zip); exp027 (x.zip)')), 'ZIP files from two experiments stop the run');
    const here = [await zipOf('x.zip', planBlocks('960', ['N'], 3, '10', { info: { ExperimentID: 'exp027' } }))];
    ok(A.crossGroupStops('controls', here, 'patients', [other]).some(t => t.includes('exp026 (y.zip in patients); exp027 (x.zip in controls)')) && !A.crossGroupStops('controls', here, 'patients', [older]).length, 'the other group is checked too');
    const oldMaster = A.toCsv(A.COLUMNS.slice(0, -1), tagged.rows);
    const grown = A.compareMaster(oldMaster, tagged.rows);
    ok(grown.comparable && grown.changed === 0 && grown.missing === 0 && grown.newColumns.join() === 'Experiment', 'a master without the Experiment column is compared on its own columns');
    const kin = A.compareKinematics('block_id,trial\nA,1\n', 'block_id,trial,Experiment\nA,1,exp027\n');
    ok(kin.comparable && kin.changed === 0 && kin.newColumns.join() === 'Experiment', 'a kinematics master without the Experiment column is compared on its own columns');
    const run = { checksums: {}, versions: {}, files: [
        { name: 'batch_summary.json', text: '{"analysis_master_rows":2}' },
        { name: 'kinematics_all_valid_reaches_master.csv', text: 'block_id,trial,note\r\n960/s1/baseline-1,1,"a,b"\r\n961/s1/baseline-1,2,x\r\n' }
    ] };
    const blocks = [{ ID: '960', Session: 1, Block: 'baseline-1', Experiment: 'exp027' }, { ID: '961', Session: 1, Block: 'baseline-1', Experiment: '' }];
    ok(A.readKinematics(run, 'controls', blocks).master === 'block_id,trial,note,Experiment\r\n960/s1/baseline-1,1,"a,b",exp027\r\n961/s1/baseline-1,2,x,\r\n', 'the kinematics master gets the Experiment column without changing the script output');
}

console.log('QUESTIONNAIRES');
{
    const Qc = require(path.join(root, 'questionnaire-core.js'));
    globalThis.WebSpheresQuestionnaires = Qc;
    ['game', 'sus', 'imi-teq', 'study'].forEach(f => require(path.join(root, 'questionnaires', f + '.js')));
    const defs = Qc.study().defs;
    const SUS = [4, 2, 4, 2, 4, 1, 5, 2, 4, 2];
    const TEQ = [5, 6, 6, 4, 6, 2, 4, 6, 6, 6, 2, 4, 2, 2, 5, 4, 6, 2, 3, 6, 1, 5];
    const answers = (edit) => {
        const a = { GQ1: { value: 'Yes', text: 'The targets, I think, moved.' }, GQ2: { value: 'Left', text: 'It felt easier.' }, GQ3: { value: 'No', text: 'Points did not matter.' } };
        SUS.forEach((v, i) => { a['SUS' + String(i + 1).padStart(2, '0')] = { value: v }; });
        TEQ.forEach((v, i) => { a['TEQ' + String(i + 1).padStart(2, '0')] = { value: v }; });
        if (edit) edit(a);
        return a;
    };
    const questFiles = (id, lastStart, status, a, opts) => {
        const o = opts || {};
        const prefix = `${o.practice ? 'PRACTICE_' : ''}${id}_`;
        const meta = { id, sessionId: 's-' + id, lastBlockStart: lastStart, practice: !!o.practice, appVersion: '2.10.1', afterBlock: o.afterBlock || 2, status, submittedAt: o.submittedAt || '2026-11-12T11:00:00.000Z' };
        return [{ path: `questionnaires/${prefix}questionnaire-${STAMP}.csv`, parts: [Qc.toCsv(Qc.COLUMNS, Qc.rawRows(defs, a || {}, meta))] }]
            .concat(o.noDefs ? [] : [{ path: `questionnaires/${prefix}questionnaire-definitions-${STAMP}.json`, parts: [JSON.stringify(Qc.snapshot(o.defs || defs))] }]);
    };
    const blocks = (id, day, extra) => planBlocks(id, ['N', 'B'], 22, day, extra);
    const last = (id, day) => blocks(id, day)[1].start;
    const scoreOf = (r, id, score) => (r.questScores.find(x => x.ID === id && x.Score === score) || {}).Value;

    const a = await zipOf('201-final.zip', blocks('201', '12', { info: { Group: 'Control' } }), questFiles('201', last('201', '12'), 'submitted', answers()));
    const r = A.build([a], { group: 'controls' });
    ok(a.questionnaires.length === 1 && r.questSessions.length === 1 && r.questSessions[0].status === 'submitted', 'a final ZIP gives one session with questionnaire answers');
    ok(r.questRows.length === 35 && r.questRows.every(x => x.ID === '201' && x.Session === 1 && x.Group === 'Control' && x.DominantHand === 'RIGHT' && x.AfterBlock === 2 && x.SourceZip === '201-final.zip'), 'questDB has one row per question, labelled like handDB');
    const qrow = (id) => r.questRows.find(x => x.ItemID === id);
    ok(qrow('SUS02').Response === 2 && qrow('SUS02').Reverse === true && qrow('SUS02').ScoredResponse === 4, 'a reversed SUS item keeps the raw answer and adds the reversed score');
    ok(qrow('TEQ02').Response === 6 && qrow('TEQ02').ScoredResponse === 2 && qrow('TEQ01').ScoredResponse === 5 && qrow('TEQ01').Reverse === false, 'TEQ items are reversed as 8 minus the answer');
    ok(qrow('GQ1').Response === 'Yes' && qrow('GQ1').FollowUpText === 'The targets, I think, moved.' && qrow('GQ1').ScoredResponse === null, 'game answers keep their text and are not scored');
    ok(qrow('GQ2').HandRelative === 'Non-dominant' && qrow('GQ1').HandRelative === '', 'the hand question is related to the dominant hand');
    ok(scoreOf(r, '201', 'SUS_Total') === 80, 'questScoresDB: SUS 80 for the worked example');
    ok(scoreOf(r, '201', 'TEQ_InterestEnjoyment') === Number((41 / 7).toFixed(4)) && scoreOf(r, '201', 'TEQ_PerceivedCompetence') === 4.2 && scoreOf(r, '201', 'TEQ_PerceivedChoice') === 5.8 && scoreOf(r, '201', 'TEQ_PressureTension') === 2, 'questScoresDB: the four TEQ subscales');
    ok(r.questScores.length === 5 && r.questScores.every(x => x.ItemsUsed === x.ItemsExpected), 'five scores, each from all of its items');
    ok(!r.warnings.length && !r.stops.length && !r.questMissing.length, 'no warnings for a clean questionnaire' + (r.warnings.length ? ': ' + r.warnings.join(' | ') : ''));
    const out = A.outputFiles([a], r, '2026-11-12T12:00:00Z', 'controls', false, null);
    const questOut = out.find(f => f.path === 'questDB_controls.csv'), scoresOut = out.find(f => f.path === 'questScoresDB_controls.csv');
    ok(questOut && scoresOut && questOut.parts[0].startsWith(A.QUEST_COLUMNS.map(c => `"${c}"`).join(',')) && A.parseCsv(questOut.parts[0]).length === 36, 'the questionnaire masters are among the files to save');
    ok(A.parseCsv(questOut.parts[0]).some(row => row.includes('The targets, I think, moved.')), 'free text with commas survives the master CSV');
    const report = A.reportText([a], r, '2026-11-12T12:00:00Z', null, 'controls');
    ok(report.includes('Questionnaires\nSessions with answers: 1\nSessions where the questionnaires were skipped: 0'), 'the report counts questionnaire sessions');
    const same = A.compareQuest(questOut.parts[0], r.questRows), sameScores = A.compareQuestScores(scoresOut.parts[0], r.questScores);
    ok(same.comparable && same.changed === 0 && same.added === 0 && sameScores.changed === 0, 'comparing with an identical master finds no changes');
    const edited = A.build([await zipOf('201-final.zip', blocks('201', '12'), questFiles('201', last('201', '12'), 'submitted', answers(x => { x.SUS01 = { value: 5 }; })))], { group: 'controls' });
    const moved = A.compareQuestScores(scoresOut.parts[0], edited.questScores);
    ok(A.compareQuest(questOut.parts[0], edited.questRows).changed === 1 && moved.changed === 1, 'a changed answer shows as a changed row in both masters');

    const patient = A.build([await zipOf('p.zip', blocks('202', '12'), questFiles('202', last('202', '12'), 'submitted', answers()))], { group: 'patients' });
    ok(patient.questRows.find(x => x.ItemID === 'GQ2').HandRelative === 'More affected' && patient.questRows[0].LessAffectedHand === 'RIGHT', 'for patients the hand question is related to the less affected hand');

    const dataOnly = await zipOf('203.zip', blocks('203', '13'));
    const final1 = await zipOf('203-final.zip', blocks('203', '13'), questFiles('203', last('203', '13'), 'submitted', answers()));
    const final2 = await zipOf('203-later-final.zip', blocks('203', '13'), questFiles('203', last('203', '13'), 'submitted', answers()));
    const copies = A.build([dataOnly, final1, final2]);
    ok(copies.questRows.length === 35 && copies.questSessions.length === 1 && !copies.stops.length && copies.notes.some(n => n.includes('were also found in 203-later-final.zip')), 'the same answers in two ZIP files are used once');
    const clash = A.build([final1, await zipOf('203-other.zip', blocks('203', '13'), questFiles('203', last('203', '13'), 'submitted', answers(x => { x.GQ3.text = 'Different.'; })))]);
    ok(clash.stops.some(t => t.includes('contain different questionnaire answers for the same session')), 'different answers for the same session stop the run');
    const partial = A.build([await zipOf('204-recovered.zip', blocks('204', '13'), questFiles('204', last('204', '13'), 'in-progress', { SUS01: { value: 3 } }))]);
    ok(!partial.questRows.length && partial.warnings.some(t => t.includes('had not finished the questionnaires')) && partial.questMissing.length === 1, 'unfinished answers are left out with a warning');
    const both = A.build([await zipOf('204-recovered.zip', blocks('204', '13'), questFiles('204', last('204', '13'), 'in-progress', { SUS01: { value: 3 } })), await zipOf('204-final.zip', blocks('204', '13'), questFiles('204', last('204', '13'), 'submitted', answers()))]);
    ok(both.questRows.length === 35 && !both.stops.length, 'a finished copy is used over an unfinished one');
    const skipped = A.build([await zipOf('205-final.zip', blocks('205', '14', { end: 'ended-early' }), questFiles('205', last('205', '14'), 'skipped'))]);
    ok(skipped.questSessions.length === 1 && skipped.questSessions[0].status === 'skipped' && !skipped.questRows.length && !skipped.questScores.length && !skipped.questMissing.length, 'a skipped questionnaire is recorded, with no rows');
    ok(A.reportText([], skipped, 'x', null, 'controls').includes('Sessions where the questionnaires were skipped: 1'), 'the report counts skipped questionnaires');
    const stray = A.build([await zipOf('206.zip', blocks('206', '14'), questFiles('206', '2026-01-01T00:00:00.000Z', 'submitted', answers()))]);
    ok(!stray.questRows.length && stray.warnings.some(t => t.includes('do not match any session')), 'answers that match no session are left out with a warning');
    const practiceFiles = questFiles('207', last('207', '14'), 'submitted', answers(), { practice: true });
    const practiceZip = await zipOf('207.zip', blocks('207', '14', { practice: true }), practiceFiles);
    ok(!A.build([practiceZip]).questRows.length && A.build([practiceZip], { includePractice: true }).questRows.length === 35, 'practice answers are used only in practice mode');
    const fallback = A.build([await zipOf('208.zip', blocks('208', '15'), questFiles('208', last('208', '15'), 'submitted', answers(), { noDefs: true }))]);
    ok(scoreOf(fallback, '208', 'SUS_Total') === 80 && !fallback.warnings.length, 'without a definitions copy, the questionnaires/ files are used');
    const changedDefs = JSON.parse(JSON.stringify(defs));
    changedDefs[1].items[0].text = 'Edited wording.';
    const differs = A.build([await zipOf('209.zip', blocks('209', '15'), questFiles('209', last('209', '15'), 'submitted', answers(), { defs: changedDefs }))]);
    ok(scoreOf(differs, '209', 'SUS_Total') === 80 && differs.warnings.some(t => t.includes('SUS version 1') && t.includes('differs from the copy in questionnaires/')), 'a changed definition with the same version is used, with a warning');
    const old = A.build([await zipOf('old.zip', blocks('210', '16'))]);
    ok(old.questMissing.length === 1 && old.questMissing[0] === 'Participant 210, session 1' && !old.warnings.length, 'older sessions without questionnaires are listed as without answers');

    const zeroBlocks = blocks('211', '17');
    const zeroStart = zeroBlocks[1].start;
    const zeroInfo = info({ ParticipantID: '211', AppVersion: '2.10.1', SessionStartISO: zeroStart, SessionEndISO: zeroStart, EndReason: 'ended-early', Condition: 2, Mode: 'standard', TotalTrials: 22, TrialsCompleted: 0, Block: 2, PlannedBlocks: 2, Plan: planText(['N', 'B']) });
    const zeroZip = await zipOf('211-final.zip', zeroBlocks.slice(0, 1), [
        { path: `block2/211_block2_session-info-${STAMP}.csv`, parts: [zeroInfo] },
        { path: `block2/211_block2_kinematics-LEFT-${STAMP}.csv`, parts: [KIN] },
        { path: `block2/211_block2_kinematics-RIGHT-${STAMP}.csv`, parts: [KIN] }
    ].concat(questFiles('211', zeroStart, 'submitted', answers())));
    const zero = A.build([zeroZip]);
    ok(zero.questRows.length === 35 && zero.questSessions.length === 1 && !zero.warnings.some(t => t.includes('do not match')), 'answers after a block with no trials are matched to the session through its other blocks');

    const dataZip = await zipOf('212.zip', blocks('212', '18'));
    const answersOnly = await zipOf('212-questionnaire.zip', [], questFiles('212', last('212', '18'), 'submitted', answers()));
    const split = A.build([dataZip, answersOnly]);
    ok(split.questRows.length === 35 && split.questRows.every(x => x.SourceZip === '212-questionnaire.zip') && !split.setAside.some(x => x.name === '212-questionnaire.zip'), 'a ZIP file with only answers is used and not listed as unused');
    const strayOnly = await zipOf('213-questionnaire.zip', [], questFiles('213', '2026-01-01T00:00:00.000Z', 'submitted', answers()));
    const strayBuilt = A.build([dataZip, strayOnly]);
    ok(strayBuilt.setAside.some(x => x.name === '213-questionnaire.zip' && x.reason.includes('do not match any session')), 'a ZIP file with only unused answers is listed as unused, with the reason');
    const practiceOnly = await zipOf('214-questionnaire.zip', [], questFiles('214', last('214', '18'), 'submitted', answers(), { practice: true }));
    ok(A.build([dataZip, practiceOnly]).setAside.some(x => x.name === '214-questionnaire.zip' && x.reason.includes('practice')), 'a practice ZIP file with only answers is left out as practice');

    const handBlocks = blocks('215', '19');
    handBlocks[0].info = { DominantHand: 'LEFT' };
    handBlocks[1].info = { DominantHand: 'RIGHT' };
    const handBuilt = A.build([await zipOf('215.zip', handBlocks, questFiles('215', handBlocks[1].start, 'submitted', answers()))], { group: 'controls' });
    const gq2 = handBuilt.questRows.find(x => x.ItemID === 'GQ2');
    ok(gq2.DominantHand === 'RIGHT' && gq2.HandRelative === '', 'hand labels come from the block the questionnaire followed, and HandRelative is blank when the recorded hands disagree');
    const bothRow = A.build([await zipOf('215b.zip', handBlocks, questFiles('215', handBlocks[1].start, 'submitted', answers(x => { x.GQ2 = { value: 'Both about equally', text: 'x' }; })))], { group: 'controls' }).questRows.find(x => x.ItemID === 'GQ2');
    ok(bothRow.HandRelative === 'Both', '"Both about equally" is still recorded when the hand is unknown');

    const threeBlocks = planBlocks('216', ['N', 'B', 'N'], 22, '20');
    const skippedFirst = await zipOf('216-a.zip', threeBlocks.slice(0, 2), questFiles('216', threeBlocks[1].start, 'skipped', {}, { afterBlock: 2 }));
    const answeredLater = await zipOf('216-b.zip', threeBlocks, questFiles('216', threeBlocks[2].start, 'submitted', answers(), { afterBlock: 3 }));
    const later = A.build([skippedFirst, answeredLater]);
    ok(later.questSessions.length === 1 && later.questSessions[0].status === 'submitted' && later.questRows.length === 35 && later.questRows[0].AfterBlock === 3 && !later.stops.length, 'answers given after an added block replace an earlier skip');
    ok(later.notes.some(t => t.includes('skipped after block 2, then answered after block 3')), 'the replaced skip is noted');
    ok(later.setAside.every(x => x.name !== '216-a.zip'), 'the ZIP file with the earlier skip still counts as used for its blocks');

    const sameStart = await zipOf('219.zip', blocks('219', '23'));
    const skipZip = await zipOf('219-skip-questionnaires.zip', [], questFiles('219', last('219', '23'), 'skipped', {}));
    const answerZip = await zipOf('219-questionnaires.zip', [], questFiles('219', last('219', '23'), 'submitted', answers(), { submittedAt: '2026-11-12T12:00:00.000Z' }));
    const sameKey = A.build([sameStart, skipZip, answerZip]);
    ok(!sameKey.stops.length && sameKey.questSessions[0].status === 'submitted' && sameKey.questRows.length === 35 && sameKey.notes.some(t => t.includes('skipped after block 2, then answered')), 'a skip and then answers after the same block use the answers without stopping');

    const partSkip = A.build([await zipOf('220-final.zip', blocks('220', '24'), questFiles('220', last('220', '24'), 'skipped', answers(x => { Object.keys(x).filter(k => !k.startsWith('SUS')).forEach(k => { delete x[k]; }); delete x.SUS10; x.SUS10 = { value: 2 }; })))]);
    ok(partSkip.questSessions[0].status === 'skipped' && partSkip.questRows.length === 10 && partSkip.questRows.every(x => x.QuestionnaireID === 'SUS') && scoreOf(partSkip, '220', 'SUS_Total') === 80, 'answers given before a skip are kept and scored');

    const zeroSplitBlocks = blocks('221', '25');
    const zeroSplitStart = zeroSplitBlocks[1].start;
    const zeroSplitInfo = info({ ParticipantID: '221', AppVersion: '2.10.1', SessionStartISO: zeroSplitStart, SessionEndISO: zeroSplitStart, EndReason: 'ended-early', Condition: 2, Mode: 'standard', TotalTrials: 22, TrialsCompleted: 0, Block: 2, PlannedBlocks: 2, Plan: planText(['N', 'B']) });
    const zeroData = await zipOf('221.zip', zeroSplitBlocks.slice(0, 1), [{ path: `block2/221_block2_session-info-${STAMP}.csv`, parts: [zeroSplitInfo] }]);
    const zeroAnswers = await zipOf('221-questionnaires.zip', [], questFiles('221', zeroSplitStart, 'submitted', answers()));
    const zeroSplit = A.build([zeroData, zeroAnswers]);
    ok(zeroSplit.questRows.length === 35 && !zeroSplit.questMissing.length, 'answers saved apart after a block with no trials are matched through the data ZIP');

    const holeDefs = JSON.parse(JSON.stringify(defs));
    holeDefs[1].items[3] = null;
    const holed = A.build([await zipOf('222.zip', blocks('222', '26'), questFiles('222', last('222', '26'), 'submitted', answers(), { defs: holeDefs }))]);
    ok(scoreOf(holed, '222', 'SUS_Total') === 80 && holed.warnings.some(t => t.includes('the saved definition of SUS version 1 has mistakes')), 'a saved definition with a gap in its items does not stop the run');

    const copyB = await zipOf('217-b.zip', blocks('217', '21'), questFiles('217', last('217', '21'), 'submitted', answers()));
    const copyA = await zipOf('217-a.zip', blocks('217', '21'), questFiles('217', last('217', '21'), 'submitted', answers()));
    const savedOnce = A.build([copyB]);
    const masterText = A.toCsv(A.QUEST_COLUMNS, savedOnce.questRows), scoresText = A.toCsv(A.QSCORE_COLUMNS, savedOnce.questScores);
    const twoCopies = A.build([copyA, copyB]);
    ok(twoCopies.questRows[0].SourceZip === '217-a.zip' && A.compareQuest(masterText, twoCopies.questRows).changed === 0 && A.compareQuestScores(scoresText, twoCopies.questScores).changed === 0, 'a different source ZIP alone is not counted as a changed row');

    const formula = A.build([await zipOf('218.zip', blocks('218', '22'), questFiles('218', last('218', '22'), 'submitted', answers(x => { x.GQ1.text = '=SUM(A1:A2)'; })))]);
    const formulaRow = formula.questRows.find(x => x.ItemID === 'GQ1');
    ok(formulaRow.FollowUpText === "'=SUM(A1:A2)" && A.toCsv(A.QUEST_COLUMNS, formula.questRows).includes(`"'=SUM(A1:A2)"`), 'questDB shows formula-like text as text');
}

console.log('BROWSER CHECK');
{
    const B = require(path.join(root, 'browser-check.js'));
    const brands = (...names) => names.map(brand => ({ brand, version: '1' }));
    ok(B.supported(brands('Not?A_Brand', 'Chromium', 'Google Chrome')), 'Chrome is supported');
    ok(B.supported(brands('Not:A-Brand', 'Chromium', 'Microsoft Edge')), 'Edge is supported');
    ok(!B.supported(brands('Not A;Brand', 'Chromium', 'Brave')) && !B.supported(brands('Chromium', 'Opera')), 'other Chromium browsers are not');
    ok(!B.supported([]), 'a browser with no brand information is not');
    ok(!B.supported(brands('Chromium', 'HeadlessChrome')), 'the test browser is not treated as a supported browser');
    ok(A.fileNames('patients', true).master === 'PRACTICE_handDB_patients.csv' && A.fileNames('patients').master === 'handDB_patients.csv', 'practice output has its own file names');
    ok(B.embedded('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/4.23118.0 Chrome/152.0.7977.167 Safari/537.36 MSIX'), 'an app window that cannot edit folders is detected');
    ok(!B.embedded('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'), 'normal Chrome is not treated as an app window');
}

console.log(`\nANALYSIS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
