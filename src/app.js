(function () {
'use strict';
const D = DATA;
const STEPS = D.steps;
const BYID = Object.fromEntries(STEPS.map(s => [s.id, s]));
const KEY = 'topicTool.v1';
const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- State ---------- */
let storageOK = true;
let saveTimer = null;
function fresh() { return { v: 1, cur: 'start', ctx: { time: '3 to 4 years' }, st: {}, papers: [], card: {}, opts: { ctx: true, tool: 'any' } }; }
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { return Object.assign(fresh(), JSON.parse(raw)); }
  } catch (e) { storageOK = false; }
  return fresh();
}
let S = load();
if (!BYID[S.cur]) S.cur = 'start';
function setSaved(t) { const n = $('#savedNote'); if (n) n.textContent = t; }
function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.setItem(KEY, JSON.stringify(S)); storageOK = true; setSaved('Saved in this browser'); }
  catch (e) { storageOK = false; setSaved('Not saved here. Use Save or load.'); }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 200);
}
window.addEventListener('pagehide', () => { if (saveTimer) flushSave(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flushSave(); });
function stOf(id) {
  const s = S.st[id] || (S.st[id] = {});
  s.in = s.in || {}; s.dec = s.dec || {}; s.checks = s.checks || {};
  s.cmp = s.cmp || { a: '', b: '' }; s.extra = s.extra || {};
  s.out = s.out || [];
  while (s.out.length < 2) s.out.push({ tool: '', text: '' });
  return s;
}

/* ---------- Carry-forward ---------- */
function resolve(path, depth) {
  depth = depth || 0;
  if (depth > 8) return '';
  if (Array.isArray(path)) { for (const p of path) { const v = resolve(p, depth); if (v) return v; } return ''; }
  const [a, b, c] = path.split('.');
  if (a === 'ctx') return String(S.ctx[b] || '').trim();
  if (!BYID[a]) return '';
  if (b === 'dec') return String(stOf(a).dec[c] || '').trim();
  if (b === 'in') return String(inputVal(a, c, depth + 1) || '').trim();
  return '';
}
function inputVal(sid, key, depth) {
  const step = BYID[sid];
  const inp = (step.inputs || []).find(i => i.key === key);
  if (!inp) return '';
  const o = stOf(sid).in[key];
  if (o !== undefined) return o;
  const a = inp.auto ? resolve(inp.auto, depth || 0) : '';
  return a || inp.default || '';
}
function autoVal(inp) { return inp.auto ? resolve(inp.auto) : ''; }
function autoSource(inp) {
  if (!inp.auto) return '';
  const paths = Array.isArray(inp.auto) ? inp.auto : [inp.auto];
  for (const p of paths) {
    if (resolve(p)) { const a = p.split('.')[0]; return a === 'ctx' ? 'Start' : BYID[a].num; }
  }
  return '';
}

/* ---------- Prompt builder ---------- */
function ctxBlock() {
  const lines = ['MY RESEARCH CONTEXT'];
  D.ctxFields.forEach(f => {
    if (f.inPrompt === false) return;
    const v = String(S.ctx[f.key] || '').trim();
    if (v) lines.push('- ' + f.line + ': ' + v);
  });
  lines.push('- ' + D.ctxConstantLine);
  return lines.join('\n');
}
function extraTokens(step) {
  const t = {};
  if (step.id === 'sB') {
    const which = inputVal('sB', 'which') || 's1';
    const o = stOf(which).out;
    t.tool1 = o[0].tool || 'Tool 1';
    t.tool2 = o[1].tool || 'Tool 2';
    t.answer1 = o[0].text.trim();
    t.answer2 = o[1].text.trim();
  }
  return t;
}
function labelFor(step, key) {
  const inp = (step.inputs || []).find(i => i.key === key);
  if (inp) return inp.label.replace(/\s*\(.*\)\s*$/, '');
  if (step.id === 'sB') {
    const which = inputVal('sB', 'which') || 's1';
    const n = key === 'answer1' ? 'tool 1' : 'tool 2';
    return 'paste ' + n + ' answer in ' + BYID[which].num;
  }
  return key;
}
function buildPrompt(step) {
  let tpl = D.prompts[step.id] || '';
  const vals = {};
  (step.inputs || []).forEach(i => { vals[i.key] = String(inputVal(step.id, i.key) || '').trim(); });
  Object.assign(vals, extraTokens(step));
  tpl = tpl.replace(/\{\{\?(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (m, k, b) => (vals[k] ? b : ''));
  const missing = [];
  let text = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (k === 'ctx') return S.opts.ctx ? ctxBlock() : '';
    const v = vals[k];
    if (v) return v;
    const lab = labelFor(step, k);
    missing.push(lab);
    return '\u0001[' + lab.toUpperCase() + ']\u0002';
  });
  if (S.opts.tool === 'perplexity') text += '\n\nUse web sources, show them, and I will open each one.';
  text = text.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n');
  const plain = text.replace(/[\u0001\u0002]/g, '');
  const html = esc(text).replace(/\u0001/g, '<mark class="miss">').replace(/\u0002/g, '</mark>');
  return { plain, html, missing };
}

/* ---------- Helpers ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;left:-999px';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e2) { return false; }
  }
}
function download(name, text, type) {
  try {
    const b = new Blob([text], { type: type || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 600);
  } catch (e) { toast('Download is not available here. Use Copy.'); }
}
function words(t) { const m = String(t).trim().match(/\S+/g); return m ? m.length : 0; }
function num(x) { const n = parseFloat(x); return isNaN(n) ? null : n; }
function today() { return new Date().toISOString().slice(0, 10); }
function safeName() { return (String(S.ctx.name || 'scholar').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_') || 'scholar'); }

/* ---------- Status ---------- */
function status(id) {
  const s = BYID[id];
  if (id === 'start') return String(S.ctx.area || '').trim() ? 'done' : (S.ctx.name || S.ctx.background ? 'wip' : 'new');
  if (id === 'card') { const k = Object.values(S.card).some(v => String(v).trim()); return S.card.guide && String(S.card.guide).trim() ? 'done' : (k ? 'wip' : 'new'); }
  const st = stOf(id);
  const decs = s.decisions || [];
  const req = decs.filter(d => d.required);
  const filled = d => String(st.dec[d.key] || '').trim();
  if (req.length ? req.every(filled) : decs.some(filled)) return 'done';
  const any = Object.keys(st.in).length || st.out.some(o => o.text.trim()) || decs.some(filled) ||
    Object.values(st.checks).some(Boolean) || st.cmp.a || st.cmp.b ||
    (id === 'sA' && S.papers.length);
  return any ? 'wip' : 'new';
}
function missingRequired(step) {
  const st = stOf(step.id);
  return (step.decisions || []).filter(d => d.required && !String(st.dec[d.key] || '').trim()).map(d => d.label.replace(/\s*\(.*\)\s*$/, ''));
}

/* ---------- Sidebar, trail, progress ---------- */
let navSig = '', trailSig = '';
function renderNav(force) {
  const sig = S.cur + '|' + STEPS.map(s => status(s.id)).join('');
  if (!force && sig === navSig) return;
  navSig = sig;
  let h = '';
  D.groups.forEach(g => {
    h += `<div class="grp">${esc(g.title)}</div>`;
    g.ids.forEach(id => {
      const s = BYID[id]; const stt = status(id);
      const tag = s.tag === 'optional' ? '<span class="pill">optional</span>' : s.tag === 'later' ? '<span class="pill later">later</span>' : '';
      const sub = s.minutes ? `${esc(s.num)} · about ${s.minutes} min` : esc(s.num);
      h += `<button type="button" class="nav-item${id === S.cur ? ' cur' : ''}" data-act="go" data-go="${id}" ${id === S.cur ? 'aria-current="step"' : ''}>
        <span class="dot ${stt}" title="${stt === 'done' ? 'Done' : stt === 'wip' ? 'In progress' : 'Not started'}"></span>
        <span class="t"><b>${esc(s.title)}</b><small>${sub}</small></span>${tag}</button>`;
    });
  });
  $('#side').innerHTML = h;
}
function renderTrail(force) {
  const items = D.trail.map(t => ({ t, v: resolve(t.path) }));
  const sig = items.map(i => i.v).join('|');
  if (!force && sig === trailSig) return;
  trailSig = sig;
  $('#trail').innerHTML = items.map((i, n) =>
    (n ? '<span class="crumb-arrow" aria-hidden="true">›</span>' : '') +
    `<button type="button" class="crumb ${i.v ? 'filled' : 'empty'}" data-act="go" data-go="${i.t.go}" title="${esc(i.v || 'Not chosen yet')}"><small>${esc(i.t.label)}</small><span>${esc(i.v || 'not chosen yet')}</span></button>`
  ).join('');
}
function updateProgress() {
  const done = D.core.filter(id => status(id) === 'done').length;
  $('#progressText').textContent = `${done} of ${D.core.length} core steps done`;
  $('#progressBar').style.width = Math.round(done / D.core.length * 100) + '%';
}

/* ---------- Navigation ---------- */
const PREV = {};
STEPS.forEach(s => { if (s.next && !PREV[s.next]) PREV[s.next] = s.id; });
PREV.ex = 's1'; PREV.sB = 's8'; PREV.sC = 's8'; PREV.s6 = 'card'; PREV.start = null;
function nextOf(s) { return s.next || (s.id === 'card' ? 's6' : null); }
function go(id) {
  if (!BYID[id]) return;
  S.cur = id; save();
  try { if (location.hash !== '#' + id) location.hash = id; } catch (e) { /* ignore */ }
  render(true);
  const m = $('#main'); m.scrollTop = 0; m.focus({ preventScroll: true });
  $('#side').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false');
}

/* ---------- Page HTML ---------- */
function headHTML(step) {
  const tag = step.tag === 'optional' ? '<span class="pill">optional</span>' : step.tag === 'later' ? '<span class="pill later">next session</span>' : '<span class="pill core">core</span>';
  const time = step.minutes ? `<span class="pill time">about ${step.minutes} min in class</span>` : '';
  let h = `<div class="phead"><span class="snum">${esc(step.num)}</span><div><h1>${esc(step.title)}</h1><div class="meta">${tag}${time}</div></div></div>`;
  h += `<p class="purpose">${esc(step.purpose)}</p>`;
  if (step.checkBefore) h += `<div class="callout"><b>Before you move on.</b> ${esc(step.checkBefore)}</div>`;
  return h;
}
function fieldHTML(kind, sid, f, value, labelExtra) {
  const id = `${kind}-${sid}-${f.key}`;
  const lbl = `<label class="lbl" for="${id}">${esc(f.label)}${f.required ? ' <span class="req" title="Required">*</span>' : ''}${labelExtra || ''}</label>`;
  let ctl;
  if (f.type === 'textarea') {
    ctl = `<textarea id="${id}" data-k="${kind}" data-key="${f.key}" rows="${f.rows || 3}">${esc(value)}</textarea>`;
  } else if (f.type === 'select') {
    const opts = (f.options || []).map(o => {
      const v = typeof o === 'string' ? o : o.v; const l = typeof o === 'string' ? (o || 'Choose...') : o.l;
      return `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`;
    }).join('');
    ctl = `<select id="${id}" data-k="${kind}" data-key="${f.key}">${opts}</select>`;
  } else {
    ctl = `<input type="text" id="${id}" data-k="${kind}" data-key="${f.key}" value="${esc(value)}" placeholder="${esc(f.placeholder || '')}" autocomplete="off">`;
  }
  return `<div class="field${f.type === 'textarea' ? ' span' : ''}">${lbl}${ctl}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
}
function inputsHTML(step) {
  return '<div class="fields two">' + step.inputs.map(i => {
    const badge = `<span class="badge" id="bd-${step.id}-${i.key}" hidden></span>`;
    return fieldHTML('in', step.id, Object.assign({}, i, i.short ? {} : {}), inputVal(step.id, i.key), badge);
  }).join('') + '</div>';
}
function promptHTML(step) {
  const hasCtx = (D.prompts[step.id] || '').includes('{{ctx}}');
  return `<div class="ptool">
    <button class="btn" type="button" data-act="copyprompt">Copy prompt</button>
    ${hasCtx ? `<label><input type="checkbox" data-k="opt" data-key="ctx" ${S.opts.ctx ? 'checked' : ''}> Include my context</label>` : ''}
    <label>Tool <select data-k="opt" data-key="tool" aria-label="Which tool will you paste into"><option value="any"${S.opts.tool === 'any' ? ' selected' : ''}>Any tool</option><option value="perplexity"${S.opts.tool === 'perplexity' ? ' selected' : ''}>Perplexity</option></select></label>
    <span class="miss-chip" id="missChip"></span>
    <button class="btn ghost sm" type="button" data-act="expand" id="expandBtn">Show all</button>
  </div><pre class="prompt" id="promptPre" tabindex="0" aria-label="Prompt text"></pre>
  <p class="hint">Paste it into two different AI tools. Red marks show things you still need to fill in above.</p>`;
}
function outputsHTML(step) {
  const n = step.outputs; const st = stOf(step.id);
  let h = `<div class="${n === 2 ? 'grid2' : ''}">`;
  for (let i = 0; i < n; i++) {
    const o = st.out[i];
    const opts = ['<option value="">Which tool?</option>'].concat(D.tools.map(t => `<option${o.tool === t ? ' selected' : ''}>${esc(t)}</option>`)).join('');
    h += `<div class="out"><div class="top-row"><label class="lbl" for="out-${step.id}-${i}">${n === 2 ? 'Tool ' + (i + 1) : esc(step.outputLabel || 'Paste the answer')}</label>
      <select data-k="tool" data-i="${i}" aria-label="Tool ${i + 1} name">${opts}</select><span class="count" id="cnt-${i}"></span></div>
      <textarea id="out-${step.id}-${i}" data-k="out" data-i="${i}" placeholder="Paste the full answer here">${esc(o.text)}</textarea></div>`;
  }
  return h + '</div>';
}
function compareHTML(step) {
  const c = step.compare; const st = stOf(step.id);
  return `<p class="hint">${esc(c.hint)}</p>
  <div class="grid2">
    <div class="field"><label class="lbl" for="cmpA">Tool 1: top items, one per line</label><textarea id="cmpA" data-k="cmp" data-key="a" rows="5">${esc(st.cmp.a)}</textarea></div>
    <div class="field"><label class="lbl" for="cmpB">Tool 2: top items, one per line</label><textarea id="cmpB" data-k="cmp" data-key="b" rows="5">${esc(st.cmp.b)}</textarea></div>
  </div><div id="cmpRes" aria-live="polite"></div>`;
}
function decisionsHTML(step) {
  const st = stOf(step.id);
  const fields = (step.decisions || []).map(d => fieldHTML('dec', step.id, d, st.dec[d.key] || '')).join('');
  const sA = step.id === 'sA' ? '<div id="coveredNote"></div>' : '';
  return `<div class="fields">${fields}</div>${sA}`;
}
function checksHTML(step) {
  const st = stOf(step.id);
  return (step.checks || []).map((c, i) => `<label class="chk"><input type="checkbox" data-k="chk" data-key="${i}" ${st.checks[i] ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('');
}
function navHTML(step) {
  const prev = PREV[step.id] === undefined ? 'start' : PREV[step.id];
  const next = nextOf(step);
  let h = '<div class="navrow"><div class="missing-note" id="missNote"></div>';
  if (prev) h += `<button class="btn secondary" type="button" data-act="go" data-go="${prev}">Back</button>`;
  h += '<span class="sp"></span>';
  if (step.skip) h += `<button class="btn ghost" type="button" data-act="go" data-go="${step.skip}">Skip to ${esc(BYID[step.skip].num)}</button>`;
  if (next) h += `<button class="btn" type="button" id="nextBtn" data-act="go" data-go="${next}" data-label="${esc(BYID[next].num === 'Submit' ? 'Topic Card' : BYID[next].num + ': ' + BYID[next].title)}">Continue</button>`;
  return h + '</div>';
}
function pageHTML(step) {
  if (step.module === 'start') return startHTML(step);
  if (step.module === 'card') return cardHTML(step);
  if (step.module === 'samples') return samplesHTML(step);
  let n = 0;
  const sec = (title, body, aside) => `<section class="card"><h2><span class="n">${++n}</span>${title}${aside ? `<span class="aside">${aside}</span>` : ''}</h2>${body}</section>`;
  let h = headHTML(step);
  if (step.inputs && step.inputs.length) h += sec('Fill in what the prompt needs', inputsHTML(step), 'Carried from earlier steps');
  if (D.prompts[step.id]) h += sec('Copy the prompt', promptHTML(step));
  if (step.outputs) h += sec(step.outputs === 2 ? 'Paste what each tool gave you' : 'Paste what the tool gave you', outputsHTML(step));
  if (step.compare) h += sec(esc(step.compare.title), compareHTML(step));
  if (step.module === 'papers') h += sec('Log the real papers you checked', papersHTML());
  if (step.module === 'scores') h += sec('Enter the scores each tool gave', scoresHTML());
  h += sec('Your choice, carried to the next step', decisionsHTML(step));
  if (step.checks) h += sec('Check before moving on', checksHTML(step));
  if (step.module === 'scores') h += `<section class="card"><h2><span class="n">${++n}</span>Are you ready to meet your guide?</h2><div id="ready"></div></section>`;
  return h + navHTML(step);
}


/* ---------- Sample topics ---------- */
const SM = D.samples || { weights: {}, samples: [] };
const SV = { area: '', q: '', min: 0, sort: 'score' };
const RLAB = { n: 'Novelty', f: 'Feasibility', d: 'Data access', t: 'Theory fit', j: 'Journal appetite' };
function ratingOf(x, k) { const o = S.sx && S.sx[x.id]; return o && o[k] ? +o[k] : x.r[k]; }
function scoreOf(x) {
  let a = 0; Object.keys(SM.weights).forEach(k => { a += SM.weights[k] * ratingOf(x, k); });
  return Math.round((a - 1) / 4 * 100);
}
function bandOf(sc) { return sc >= 70 ? 'High' : sc >= 50 ? 'Medium' : 'Low'; }
function doiLink(d) { return 'https://doi.org/' + d.replace(/\(/g, '%28').replace(/\)/g, '%29'); }
function sampleText(x) {
  const sc = scoreOf(x);
  return `Sample topic: ${x.topic}\nArea: ${x.area}\nInspired by: ${x.paper.cite}, ${x.paper.journal} (https://doi.org/${x.paper.doi}) (not read in full)\nGap type: ${x.gap}\nTheory: ${x.theory}\nMethod: ${x.method}\nData access: ${x.data}\nField maturity: ${x.maturity}; saturation risk: ${x.saturation}\nPlanning score: ${sc} of 100 (${bandOf(sc)}), a planning index, not a measured probability`;
}
function sampleCard(x) {
  const sc = scoreOf(x); const band = bandOf(sc).toLowerCase();
  const rs = Object.keys(RLAB).map(k => `<label class="rt"><span>${RLAB[k]}</span><select data-k="sr" data-id="${x.id}" data-key="${k}" aria-label="${RLAB[k]} for ${esc(x.topic)}">${[1, 2, 3, 4, 5].map(v => `<option value="${v}"${ratingOf(x, k) === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`).join('');
  return `<article class="smp" id="smp-${x.id}">
    <div class="smp-top"><div><span class="pill">${esc(x.area)}</span> <h3>${esc(x.topic)}</h3></div>
    <div class="score ${band}" title="Planning index from the five ratings below"><b>${sc}</b><small>${bandOf(sc)}</small></div></div>
    <p class="src">Inspired by <a href="${doiLink(x.paper.doi)}" target="_blank" rel="noopener noreferrer">${esc(x.paper.cite)}</a>, <i>${esc(x.paper.journal)}</i>${x.paper.ft50 ? ' <span class="pill core">FT50 journal</span>' : ''} <span class="nr">(not read in full)</span></p>
    <dl class="facts"><div><dt>Gap type</dt><dd>${esc(x.gap)}</dd></div><div><dt>Theory</dt><dd>${esc(x.theory)}</dd></div><div><dt>Method</dt><dd>${esc(x.method)}</dd></div>
    <div><dt>Data access</dt><dd>${esc(x.data)}</dd></div><div><dt>Field</dt><dd>${esc(x.maturity)}</dd></div><div><dt>Saturation risk</dt><dd>${esc(x.saturation)}</dd></div></dl>
    <p class="tip"><b>Note.</b> ${esc(x.tip)}</p>
    <div class="rates">${rs}</div>
    <div class="smp-act"><button class="btn small" type="button" data-act="usesample" data-id="${x.id}">Use as my subdomain in Step 2</button><button class="btn secondary small" type="button" data-act="copysample" data-id="${x.id}">Copy details</button></div>
  </article>`;
}
function sampleList() {
  const q = SV.q.trim().toLowerCase();
  const L = SM.samples.filter(x => (!SV.area || x.area === SV.area) && scoreOf(x) >= SV.min &&
    (!q || (x.topic + ' ' + x.theory + ' ' + x.method + ' ' + x.paper.cite + ' ' + x.paper.journal).toLowerCase().includes(q)));
  const ord = { Easy: 0, Medium: 1, Hard: 2 };
  if (SV.sort === 'score') L.sort((a, b) => scoreOf(b) - scoreOf(a));
  else if (SV.sort === 'data') L.sort((a, b) => ord[a.data] - ord[b.data] || scoreOf(b) - scoreOf(a));
  else L.sort((a, b) => a.area.localeCompare(b.area) || scoreOf(b) - scoreOf(a));
  return `<p class="count" id="smpCount" aria-live="polite">${L.length} of ${SM.samples.length} topics shown</p>` +
    (L.length ? L.map(sampleCard).join('') : '<p class="muted">No topic matches. Clear a filter.</p>');
}
function samplesHTML(step) {
  const areas = [...new Set(SM.samples.map(x => x.area))].sort();
  const W = SM.weights;
  return headHTML(step) + `
  <section class="card"><h2><span class="n">1</span>Read this before you use the list</h2>
    <ul class="plain">
      <li><b>The score is a planning index, not a measured probability.</b> It is a judgment on five ratings from 1 to 5. No one can compute a true chance of publication from five numbers.</li>
      <li>Index = (weighted average of the ratings minus 1) divided by 4, times 100. Weights: Novelty ${Math.round(W.n * 100)}%, Feasibility ${Math.round(W.f * 100)}%, Data access ${Math.round(W.d * 100)}%, Theory fit ${Math.round(W.t * 100)}%, Journal appetite ${Math.round(W.j * 100)}%. Bands: High 70 or more, Medium 50 to 69, Low below 50.</li>
      <li>Change any rating with the drop-down. The score updates. Your own view of your data access and skills is worth more than the default.</li>
      <li>Each paper is real; its DOI was checked against Crossref. The papers were sampled through Crossref, not through a full Scopus or Web of Science search, and were not read in full. Open the paper before you rely on it.</li>
      <li>Journal quartiles change each year. Only FT50 membership is shown. Check the quartile in Scopus or on the journal page.</li>
      <li>A sample topic is a starting point. Run it through Step 4 and the Reality check before you choose it.</li>
    </ul></section>
  <section class="card"><h2><span class="n">2</span>Browse and filter</h2>
    <div class="filters">
      <label class="lbl">Area<select data-k="sf" data-key="area"><option value="">All areas</option>${areas.map(a => `<option${SV.area === a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label class="lbl">Search<input type="search" data-k="sf" data-key="q" value="${esc(SV.q)}" placeholder="theory, method, journal"></label>
      <label class="lbl">Minimum score<select data-k="sf" data-key="min">${[0, 50, 60, 70].map(v => `<option value="${v}"${SV.min === v ? ' selected' : ''}>${v === 0 ? 'Any' : v + ' or more'}</option>`).join('')}</select></label>
      <label class="lbl">Sort by<select data-k="sf" data-key="sort"><option value="score"${SV.sort === 'score' ? ' selected' : ''}>Score, high to low</option><option value="data"${SV.sort === 'data' ? ' selected' : ''}>Easiest data first</option><option value="area"${SV.sort === 'area' ? ' selected' : ''}>Area</option></select></label>
    </div>
    <div id="smpList">${sampleList()}</div></section>` + navHTML(step);
}
function updateSamples() { const el = $('#smpList'); if (el) el.innerHTML = sampleList(); }

/* ---------- Start page ---------- */
function startHTML(step) {
  const f = D.ctxFields.map(c => fieldHTML('ctx', 'ctx', c, S.ctx[c.key] || '')).join('');
  const plan = [
    ['Opening: what is a good topic', 'Warm-up', 10], ['Candidate domains and PARTS', 'Before Step 1', 30],
    ['Step 1: Map the domain', 'Step 1', 30], ['Break', '', 10], ['Step 2: Narrow to emerging areas', 'Step 2', 20],
    ['Gap and research question', 'Steps 4 and 5', 30], ['Reality check with real papers', 'Check', 25],
    ['Score the topic', 'Step 8', 15], ['Close and homework', 'Topic Card', 10]
  ];
  return headHTML(step.id === 'start' ? Object.assign({}, step, { checkBefore: '' }) : step) + `
  <section class="card"><h2><span class="n">1</span>How this tool works</h2>
    <ol class="howto">
      <li><span>Each step builds a prompt for you. Copy it into <b>two different AI tools</b>.</span></li>
      <li><span>Paste each tool's answer into the boxes. The tool keeps them.</span></li>
      <li><span>Choose ONE item and write it in "Your choice". That choice appears in the next step by itself.</span></li>
      <li><span>Check against real papers, then score the topic. A score is not proof.</span></li>
      <li><span>At the end, copy your Topic Card for your guide.</span></li>
    </ol></section>
  <section class="card"><h2><span class="n">2</span>Your research context<span class="aside">Fill once. Used in every prompt.</span></h2>
    <div class="fields two">${f}</div>
    <p class="hint">The more real details you give (your job, your region, the data you can reach), the more useful the AI's advice on feasibility will be.</p></section>
  <section class="card"><h2><span class="n">3</span>Paste this once at the start of each new chat</h2>
    <div class="ptool"><button class="btn" type="button" data-act="copysetup">Copy setup rules</button><span class="hint">It tells the AI not to invent sources and to be critical.</span></div>
    <pre class="prompt" id="setupPre" tabindex="0">${esc(D.prompts.setup)}</pre></section>
  <section class="card"><h2><span class="n">4</span>Today's plan, 3 hours</h2>
    <div class="table-wrap"><table class="plan"><thead><tr><th>Block</th><th>Where</th><th>Minutes</th></tr></thead><tbody>${plan.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">Use two AI tools in every step. Free versions are enough. Keep one chat per tool for the whole session. Using Perplexity? Choose it in the prompt box so the tool asks for sources.</p></section>
  <div class="navrow"><div class="missing-note" id="missNote"></div><span class="sp"></span><button class="btn" type="button" data-act="go" data-go="s1">Continue to Step 1: Map the domain</button></div>`;
}

/* ---------- Papers ---------- */
function verified() { return S.papers.filter(p => p.exists === 'Yes' && String(p.why || '').trim()).length; }
function papersHTML() {
  return `<p class="hint">One card per paper. A paper counts as verified when you opened it, confirmed it exists, and wrote why it does not cover your gap.</p>
  <div class="meter"><b id="m5t"></b><span class="m-bar"><span id="m5"></span></span></div>
  <div class="meter"><b id="m15t"></b><span class="m-bar"><span id="m15"></span></span></div>
  <div id="paperList">${paperListHTML()}</div>
  <button class="btn secondary" type="button" data-act="addpaper">Add a paper</button>`;
}
function paperListHTML() {
  if (!S.papers.length) return '<p class="muted">No papers yet. Search in Google Scholar, Elicit or Scopus, then add each paper you open.</p>';
  return S.papers.map((p, i) => {
    const f = (key, label, cls, ph, tag) => `<div class="field ${cls || ''}"><label class="lbl" for="p${i}${key}">${label}</label>${tag === 'ta' ? `<textarea id="p${i}${key}" rows="2" data-k="paper" data-i="${i}" data-key="${key}">${esc(p[key] || '')}</textarea>` : `<input type="text" id="p${i}${key}" data-k="paper" data-i="${i}" data-key="${key}" value="${esc(p[key] || '')}" placeholder="${esc(ph || '')}">`}</div>`;
    const ok = p.exists === 'Yes' && String(p.why || '').trim();
    return `<div class="paper"><div class="ph"><b>Paper ${i + 1}</b><span class="pill${ok ? ' core' : ''} ok-tag" data-okpaper="${i}">${ok ? 'verified' : 'not verified yet'}</span><button type="button" class="btn danger sm" data-act="delpaper" data-i="${i}">Remove</button></div>
    <div class="pgrid">
      ${f('title', 'Title', '', 'Exact title from the paper')}${f('year', 'Year', '', '2024')}${f('journal', 'Journal', '', '')}
      <div class="field"><label class="lbl" for="p${i}exists">Did you open it and confirm it exists?</label><select id="p${i}exists" data-k="paper" data-i="${i}" data-key="exists">${['', 'Yes', 'No', 'Not yet'].map(o => `<option value="${o}"${p.exists === o ? ' selected' : ''}>${o || 'Choose...'}</option>`).join('')}</select></div>
      ${f('link', 'DOI or link', 'span2', 'https://doi.org/...')}
      ${f('closest', 'Closest claim to my gap', 'span2', '', 'ta')}
      ${f('why', 'Why it does NOT cover my gap', 'full', '', 'ta')}
    </div></div>`;
  }).join('');
}
function updateMeters() {
  const v = verified();
  const a = $('#m5'); if (!a) return;
  a.style.width = Math.min(100, v / 5 * 100) + '%';
  $('#m15').style.width = Math.min(100, v / 15 * 100) + '%';
  $('#m5t').textContent = `Class goal: ${Math.min(v, 5)} of 5`;
  $('#m15t').textContent = `Before your guide: ${Math.min(v, 15)} of 15`;
  $$('[data-okpaper]').forEach(el => {
    const p = S.papers[+el.dataset.okpaper]; const ok = p && p.exists === 'Yes' && String(p.why || '').trim();
    el.textContent = ok ? 'verified' : 'not verified yet'; el.classList.toggle('core', !!ok);
  });
}

/* ---------- Scores ---------- */
const CRIT = [['nov', 'Novelty'], ['fea', 'Feasibility'], ['dat', 'Data availability'], ['ind', 'Industry relevance'], ['pub', 'Publication potential'], ['all', 'Overall']];
function scoresHTML() {
  const sc = stOf('s8').extra.scores || {};
  const cell = (t, k) => `<td data-cell="${t}${k}"><input type="number" min="0" max="10" step="0.5" inputmode="decimal" id="sc-${t}-${k}" data-k="score" data-t="${t}" data-key="${k}" value="${esc(((sc['t' + t] || {})[k]) == null ? '' : sc['t' + t][k])}" aria-label="${t === 1 ? 'Tool 1' : 'Tool 2'} ${k}"></td>`;
  return `<p class="hint">Copy each tool's score out of 10 for each criterion. Leave blank what the tool did not give.</p>
  <div class="table-wrap"><table class="scores"><thead><tr><th>Criterion</th><th id="sh1">Tool 1</th><th id="sh2">Tool 2</th><th>Gap between tools</th></tr></thead><tbody>
  ${CRIT.map(([k, l]) => `<tr><td>${l}</td>${cell(1, k)}${cell(2, k)}<td class="diff" id="df-${k}">-</td></tr>`).join('')}
  </tbody></table></div><div id="scoreSum" aria-live="polite"></div>`;
}
function updateScores() {
  if (!$('#scoreSum')) return;
  const sc = stOf('s8').extra.scores || {};
  const t1 = sc.t1 || {}, t2 = sc.t2 || {};
  const o = stOf('s8').out;
  $('#sh1').textContent = 'Tool 1' + (o[0].tool ? ' (' + o[0].tool + ')' : '');
  $('#sh2').textContent = 'Tool 2' + (o[1].tool ? ' (' + o[1].tool + ')' : '');
  const far = [];
  CRIT.forEach(([k, l]) => {
    const a = num(t1[k]), b = num(t2[k]); const d = $('#df-' + k);
    ['1', '2'].forEach(t => { const c = $(`[data-cell="${t}${k}"]`); const v = num((sc['t' + t] || {})[k]); if (c) c.classList.toggle('hi', v != null && v >= 8); });
    if (a != null && b != null) { const diff = Math.abs(a - b); d.textContent = diff.toFixed(1).replace('.0', ''); d.classList.toggle('bad', diff > 2); if (diff > 2) far.push(l); }
    else { d.textContent = '-'; d.classList.remove('bad'); }
  });
  const lines = [];
  const hi = CRIT.filter(([k]) => [t1[k], t2[k]].some(v => num(v) != null && num(v) >= 8)).map(c => c[1]);
  if (hi.length) lines.push(['warn', 'A score of 8 or more (' + hi.join(', ') + ') is not a pass. It still needs real papers and your guide.']);
  if (far.length) lines.push(['warn', 'The tools differ by more than 2 points on: ' + far.join(', ') + '. Read both reasons and decide which one is right.']);
  const o1 = num(t1.all), o2 = num(t2.all);
  if (o1 != null && o2 != null) lines.push(['ok', `Overall: Tool 1 gave ${o1}, Tool 2 gave ${o2}. Average ${((o1 + o2) / 2).toFixed(1)}. Most first drafts deserve 4 to 6.`]);
  else lines.push(['todo', 'Enter the overall score from both tools.']);
  $('#scoreSum').innerHTML = lines.map(l => sumLine(l[0], l[1])).join('');
}
function sumLine(s, t) { return `<div class="sumline"><b class="g ${s}">${s === 'ok' ? '✓' : s === 'warn' ? '!' : '○'}</b><span>${esc(t)}</span></div>`; }

/* ---------- Readiness ---------- */
function readiness() {
  const L = [];
  const chosen = [resolve('s1.dec.domain'), resolve('s2.dec.subdomain'), resolve('s4.dec.gap'), resolve('s5.dec.rq')].filter(Boolean).length;
  L.push([chosen === 4 ? 'ok' : chosen ? 'warn' : 'todo', `Domain, subdomain, gap and question chosen (${chosen} of 4)`]);
  const v = verified();
  L.push([v >= 15 ? 'ok' : v ? 'warn' : 'todo', `Real papers verified: ${v} (class goal 5, guide meeting goal 15)`]);
  const vd = resolve('sA.dec.verdict');
  L.push([!vd ? 'todo' : vd === 'Gap is still open' ? 'ok' : 'warn', 'Reality check result: ' + (vd || 'not recorded yet')]);
  const sc = stOf('s8').extra.scores || {};
  const o1 = num((sc.t1 || {}).all), o2 = num((sc.t2 || {}).all);
  L.push([o1 != null && o2 != null ? 'ok' : (o1 != null || o2 != null) ? 'warn' : 'todo', 'Topic scored by two tools']);
  if (o1 != null && o2 != null) {
    const d = Math.abs(o1 - o2);
    L.push([d <= 2 ? 'ok' : 'warn', d <= 2 ? 'The two overall scores are within 2 points' : `The two overall scores differ by ${d} points. Read both reasons`]);
    if (Math.max(o1, o2) >= 8) L.push(['warn', 'A score of 8 or more is not a pass. Real papers and your guide decide.']);
  }
  const g = String(S.card.guide || '').trim();
  L.push([g ? 'ok' : 'todo', g ? 'Your guide has given a first reaction' : 'Your guide has not seen it yet. Until then it is a draft, not a chosen topic.']);
  return L;
}
function updateReady() { const r = $('#ready'); if (r) r.innerHTML = readiness().map(l => sumLine(l[0], l[1])).join(''); }

/* ---------- Compare lists ---------- */
const STOP = new Set('a an and the of in on for to with by at from as is are or vs'.split(' '));
function items(text) {
  return String(text || '').split(/\n+/).map(s => s.replace(/\*\*/g, '').replace(/^[\s>#\-*•\d.)(:]+/, '').trim()).filter(s => s.length > 2).slice(0, 10).map(s => s.length > 160 ? s.slice(0, 157) + '...' : s);
}
function toks(s) { return new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w))); }
function sim(a, b) {
  const A = toks(a), B = toks(b); if (!A.size || !B.size) return 0;
  let i = 0; A.forEach(w => { if (B.has(w)) i++; });
  const m = Math.min(A.size, B.size);
  if (m > 1 && i < 2) return 0;
  return i / m;
}
let chipVals = [];
function updateCompare() {
  const res = $('#cmpRes'); if (!res) return;
  const step = BYID[S.cur]; const st = stOf(step.id);
  const A = items(st.cmp.a), B = items(st.cmp.b);
  chipVals = [];
  if (!A.length && !B.length) { res.innerHTML = '<p class="hint">Paste the top items from each tool to see where they agree.</p>'; return; }
  const usedB = new Set(); const both = []; const onlyA = [];
  A.forEach(a => {
    let best = -1, bs = 0;
    B.forEach((b, j) => { if (usedB.has(j)) return; const s = sim(a, b); if (s > bs) { bs = s; best = j; } });
    if (best >= 0 && bs >= 0.6) { usedB.add(best); both.push(a); } else onlyA.push(a);
  });
  const onlyB = B.filter((b, j) => !usedB.has(j));
  const cur = String(st.dec[step.compare.target] || '').trim();
  const chip = (t, cls) => { const i = chipVals.push(t) - 1; return `<button type="button" class="chip ${cls}${t === cur ? ' sel' : ''}" data-act="pick" data-i="${i}">${esc(t)}</button>`; };
  let h = `<p><b>${both.length}</b> of ${Math.max(A.length, B.length)} items appear in both lists. Items in both are stronger leads. Click one to use it as your choice below. You can still edit it.</p>`;
  if (both.length) h += `<div class="chips">${both.map(t => chip(t, 'both')).join('')}</div>`;
  if (onlyA.length) h += `<div class="hint">Only tool 1</div><div class="chips">${onlyA.map(t => chip(t, '')).join('')}</div>`;
  if (onlyB.length) h += `<div class="hint">Only tool 2</div><div class="chips">${onlyB.map(t => chip(t, '')).join('')}</div>`;
  h += '<div class="legend"><span><i class="f"></i>in both lists</span><span><i></i>in one list only</span></div>';
  res.innerHTML = h;
}

/* ---------- Topic Card ---------- */
function papersText() {
  const ok = S.papers.filter(p => p.exists === 'Yes' && String(p.why || '').trim());
  if (!ok.length) return '';
  return ok.map((p, i) => `${i + 1}. ${p.title || '(no title)'}${p.year ? ' (' + p.year + ')' : ''}${p.journal ? ', ' + p.journal : ''}${p.link ? '. ' + p.link : ''}\n   Why it does not cover my gap: ${p.why}`).join('\n') + `\n(${ok.length} verified)`;
}
function cardBlocks() {
  const obj = [resolve('s6.dec.general') ? 'Objective: ' + resolve('s6.dec.general') : '', resolve('s6.dec.specific')].filter(Boolean).join('\n');
  const rq = [resolve('s5.dec.rq'), obj].filter(Boolean).join('\n\n');
  const fw = [resolve('s7.dec.framework'), resolve('s7.dec.hypotheses')].filter(Boolean).join('\n\n');
  const guide = [S.card.guideName ? 'Guide: ' + S.card.guideName : '', S.card.guideDate ? 'Date: ' + S.card.guideDate : '', String(S.card.guide || '').trim()].filter(Boolean).join('\n');
  return [
    ['1. Final topic title', resolve(['s8.dec.finalTitle', 's4.dec.title'])],
    ['2. Research gap statement', resolve('s4.dec.gap')],
    ['3. Primary research question and objectives', rq],
    ['4. Conceptual framework', fw],
    ['5. Methodology sketch', String(S.card.method || '').trim()],
    ['6. Verified papers', papersText()],
    ['7. Your guide\'s first reaction', guide]
  ];
}
function cardFullText() {
  const sc = stOf('s8').extra.scores || {};
  const o1 = num((sc.t1 || {}).all), o2 = num((sc.t2 || {}).all);
  const head = [`TOPIC CARD`, S.ctx.name ? 'Scholar: ' + S.ctx.name : '', 'Date: ' + today(),
    resolve('ctx.area') ? 'Broad area: ' + resolve('ctx.area') : '', resolve('s1.dec.domain') ? 'Domain: ' + resolve('s1.dec.domain') : '',
    resolve('s2.dec.subdomain') ? 'Subdomain: ' + resolve('s2.dec.subdomain') : ''].filter(Boolean).join('\n');
  const body = cardBlocks().map(b => `${b[0]}\n${b[1] || '(not filled yet)'}`).join('\n\n');
  const score = (o1 != null || o2 != null) ? `\n\nAI scores (estimates, not proof): tool 1 ${o1 == null ? '-' : o1}, tool 2 ${o2 == null ? '-' : o2}` : '';
  return head + '\n\n' + body + score + '\n';
}
function cardHTML(step) {
  const fact = (l, v) => `<div class="fact"><small>${l}</small>${esc(v || 'not chosen yet')}</div>`;
  return headHTML(step) + `
  <section class="card"><h2><span class="n">1</span>Your topic at a glance</h2>
    <div class="facts">${fact('Scholar', S.ctx.name)}${fact('Domain', resolve('s1.dec.domain'))}${fact('Subdomain', resolve('s2.dec.subdomain'))}${fact('Working title', resolve(['s8.dec.finalTitle', 's4.dec.title']))}</div></section>
  <section class="card"><h2><span class="n">2</span>Add the last details</h2><div class="fields">
    ${fieldHTML('card', 'card', { key: 'method', label: 'Methodology sketch (half a page): what data, from whom, is it feasible, does your guide know this method?', type: 'textarea', rows: 5 }, S.card.method || '')}
    <div class="fields two">${fieldHTML('card', 'card', { key: 'guideName', label: 'Guide name', type: 'text' }, S.card.guideName || '')}${fieldHTML('card', 'card', { key: 'guideDate', label: 'Date you met or wrote to your guide', type: 'text', placeholder: 'for example, 18 Dec' }, S.card.guideDate || '')}</div>
    ${fieldHTML('card', 'card', { key: 'guide', label: 'One line on your guide\'s first reaction', type: 'textarea', rows: 2 }, S.card.guide || '')}
  </div></section>
  <section class="card printme"><h2><span class="n">3</span>Copy each block into your submission<span class="aside">Blocks match your submission form</span></h2>
    <div class="row wrap"><button class="btn" type="button" data-act="copycard">Copy the whole card</button>
    ${framed ? '' : '<button class="btn secondary" type="button" data-act="dlcard">Download as text file</button><button class="btn secondary" type="button" data-act="print">Print or save as PDF</button>'}
    <button class="btn secondary" type="button" data-act="save">Save or load session</button></div>
    <div id="blocks"></div></section>
  <section class="card"><h2><span class="n">4</span>Are you ready to meet your guide?</h2><div id="ready"></div></section>
  <div class="navrow"><div class="missing-note"></div><button class="btn secondary" type="button" data-act="go" data-go="s8">Back</button><span class="sp"></span><button class="btn ghost" type="button" data-act="go" data-go="s6">Next session: Step 6</button></div>`;
}
function updateBlocks() {
  const b = $('#blocks'); if (!b) return;
  b.innerHTML = cardBlocks().map((x, i) => `<div class="blk"><div class="blk-h"><b>${esc(x[0])}</b><button class="btn sm" type="button" data-act="copyblk" data-i="${i}">Copy</button></div><pre class="${x[1] ? '' : 'empty'}">${esc(x[1] || 'Not filled yet')}</pre></div>`).join('');
}

/* ---------- Derived updates ---------- */
function updateBadges() {
  const step = BYID[S.cur];
  (step.inputs || []).forEach(inp => {
    const b = $(`#bd-${step.id}-${inp.key}`); if (!b) return;
    if (!inp.auto) { b.hidden = true; return; }
    const a = autoVal(inp), o = stOf(step.id).in[inp.key];
    if (!a) { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = (o === undefined || o === a) ? 'carried from ' + esc(autoSource(inp)) : 'edited <button type="button" data-act="usecarried" data-key="' + esc(inp.key) + '">use carried value</button>';
  });
}
function updatePrompt() {
  const step = BYID[S.cur]; const pre = $('#promptPre'); if (!pre || !D.prompts[step.id]) return;
  const p = buildPrompt(step); updatePrompt.last = p.plain;
  pre.innerHTML = p.html;
  const c = $('#missChip');
  if (c) { c.textContent = p.missing.length ? p.missing.length + ' to fill in' : 'ready to copy'; c.classList.toggle('ok', !p.missing.length); }
}
function updateCounts() {
  const step = BYID[S.cur]; const st = stOf(step.id);
  for (let i = 0; i < 2; i++) { const c = $('#cnt-' + i); if (c) c.textContent = words(st.out[i].text) ? words(st.out[i].text) + ' words' : ''; }
}
function updateNote() {
  const step = BYID[S.cur]; const note = $('#missNote'); const btn = $('#nextBtn');
  const miss = missingRequired(step);
  if (note) note.textContent = miss.length ? 'Still to fill in (marked *): ' + miss.join(', ') + '.' : '';
  if (btn) btn.textContent = (miss.length ? 'Continue anyway to ' : 'Continue to ') + btn.dataset.label;
  const cv = $('#coveredNote');
  if (cv) {
    const v = stOf('sA').dec.verdict;
    cv.innerHTML = v === 'Gap is already covered' ? '<div class="callout warn"><b>Your gap is already covered.</b> That is a useful result. Go back to Step 4 and pick another gap from the AI\'s list, or change the angle. <button class="btn sm" type="button" data-act="go" data-go="s4">Back to Step 4</button></div>' :
      v === 'Gap is partly covered' ? '<div class="callout"><b>Partly covered.</b> Name exactly which part is still open, and rewrite your gap to that part only.</div>' : '';
  }
}
function refresh() {
  updateBadges(); updatePrompt(); updateCounts(); updateCompare(); updateScores(); updateMeters(); updateReady(); updateBlocks(); updateNote();
  renderNav(); renderTrail(); updateProgress();
}
function render(force) {
  renderNav(true); renderTrail(true);
  $('#main').innerHTML = '<div class="page">' + pageHTML(BYID[S.cur]) + '</div>';
  refresh();
}

/* ---------- Events ---------- */
document.addEventListener('input', e => {
  const t = e.target; const k = t.dataset && t.dataset.k; if (!k) return;
  const st = stOf(S.cur);
  switch (k) {
    case 'ctx': S.ctx[t.dataset.key] = t.value; break;
    case 'in': st.in[t.dataset.key] = t.value; break;
    case 'dec': st.dec[t.dataset.key] = t.value; break;
    case 'tool': st.out[+t.dataset.i].tool = t.value; break;
    case 'out': st.out[+t.dataset.i].text = t.value; break;
    case 'cmp': st.cmp[t.dataset.key] = t.value; break;
    case 'sf': SV[t.dataset.key] = t.dataset.key === 'min' ? +t.value : t.value; updateSamples(); return;
    case 'sr': { S.sx = S.sx || {}; (S.sx[t.dataset.id] = S.sx[t.dataset.id] || {})[t.dataset.key] = +t.value; const card = t.closest('.smp'); const x = SM.samples.find(z => z.id === t.dataset.id); const sc = scoreOf(x); const box = $('.score', card); box.className = 'score ' + bandOf(sc).toLowerCase(); box.innerHTML = `<b>${sc}</b><small>${bandOf(sc)}</small>`; break; }
    case 'chk': st.checks[t.dataset.key] = t.checked; break;
    case 'score': { const sc = (st.extra.scores = st.extra.scores || {}); const tt = 't' + t.dataset.t; (sc[tt] = sc[tt] || {})[t.dataset.key] = t.value; break; }
    case 'paper': S.papers[+t.dataset.i][t.dataset.key] = t.value; break;
    case 'card': S.card[t.dataset.key] = t.value; break;
    case 'opt': if (t.dataset.key === 'ctx') S.opts.ctx = t.checked; else S.opts.tool = t.value; break;
  }
  save(); refresh();
});
function armed(btn, label) {
  if (btn.classList.contains('armed')) return true;
  btn.classList.add('armed'); btn._old = btn.textContent; btn.textContent = label;
  setTimeout(() => { btn.classList.remove('armed'); if (btn._old) btn.textContent = btn._old; }, 3000);
  return false;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act; const step = BYID[S.cur]; const st = stOf(S.cur);
  switch (a) {
    case 'go': go(b.dataset.go); break;
    case 'copyprompt': toast((await copyText(updatePrompt.last || '')) ? 'Prompt copied' : 'Copy failed. Select the text and copy it.'); break;
    case 'copysetup': toast((await copyText(D.prompts.setup)) ? 'Setup rules copied' : 'Copy failed. Select the text and copy it.'); break;
    case 'expand': { const p = $('#promptPre'); p.classList.toggle('open'); b.textContent = p.classList.contains('open') ? 'Show less' : 'Show all'; break; }
    case 'usecarried': { delete st.in[b.dataset.key]; const el = $(`#in-${S.cur}-${b.dataset.key}`); const inp = step.inputs.find(i => i.key === b.dataset.key); if (el) el.value = inputVal(S.cur, inp.key); save(); refresh(); break; }
    case 'pick': { const v = chipVals[+b.dataset.i]; const key = step.compare.target; st.dec[key] = v; const el = $(`#dec-${S.cur}-${key}`); if (el) el.value = v; save(); refresh(); toast('Added to your choice below'); break; }
    case 'addpaper': S.papers.push({ title: '', year: '', journal: '', exists: '', link: '', closest: '', why: '' }); $('#paperList').innerHTML = paperListHTML(); save(); refresh(); break;
    case 'delpaper': if (armed(b, 'Click again to remove')) { S.papers.splice(+b.dataset.i, 1); $('#paperList').innerHTML = paperListHTML(); save(); refresh(); } break;
    case 'copyblk': { const x = cardBlocks()[+b.dataset.i]; toast((await copyText(x[1] || '')) ? 'Copied: ' + x[0] : 'Copy failed'); break; }
    case 'copycard': toast((await copyText(cardFullText())) ? 'Topic Card copied' : 'Copy failed'); break;
    case 'dlcard': download(`Topic_Card_${safeName()}_${today()}.txt`, cardFullText()); break;
    case 'print': try { window.print(); } catch (err) { toast('Printing is not available here. Use Copy.'); } break;
    case 'usesample': { const x = SM.samples.find(z => z.id === b.dataset.id); stOf('s2').dec.subdomain = x.topic; save(); toast('Added as your subdomain in Step 2. You can edit it there.'); break; }
    case 'copysample': { const x = SM.samples.find(z => z.id === b.dataset.id); toast((await copyText(sampleText(x))) ? 'Topic details copied' : 'Copy failed. Select the text and copy it.'); break; }
    case 'save': openModal(); break;
  }
});

/* ---------- Save / load modal ---------- */
function openModal() {
  $('#sessionText').value = JSON.stringify(S, null, 1);
  $('#sessMsg').textContent = ''; $('#modal').hidden = false;
  $('#sessDownload').hidden = framed;
  $('#modalClose').focus();
}
function closeModal() { $('#modal').hidden = true; }
function loadFromText(txt) {
  try {
    const o = JSON.parse(txt);
    if (!o || typeof o !== 'object' || !o.st || !o.ctx) throw new Error('bad');
    S = Object.assign(fresh(), o); if (!BYID[S.cur]) S.cur = 'start';
    save(); render(true); $('#sessMsg').textContent = 'Session loaded.'; closeModal(); toast('Session loaded');
  } catch (err) { $('#sessMsg').textContent = 'That text is not a saved session. Paste the full text you copied earlier.'; }
}
$('#saveBtn').addEventListener('click', openModal);
$('#modalClose').addEventListener('click', closeModal);
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
$('#sessCopy').addEventListener('click', async () => { $('#sessMsg').textContent = (await copyText($('#sessionText').value)) ? 'Copied. Keep this text safe.' : 'Copy failed. Select the text and copy it.'; });
$('#sessDownload').addEventListener('click', () => download(`Topic_Session_${safeName()}_${today()}.json`, $('#sessionText').value, 'application/json'));
$('#sessLoad').addEventListener('click', () => loadFromText($('#sessionText').value));
$('#sessFile').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = () => loadFromText(String(r.result)); r.readAsText(f);
});
$('#sessReset').addEventListener('click', e => {
  if (armed(e.target, 'Click again to clear everything')) { S = fresh(); save(); render(true); $('#sessMsg').textContent = ''; closeModal(); toast('New session started'); }
});

/* ---------- Top bar ---------- */
$('#menuBtn').addEventListener('click', () => { const o = $('#side').classList.toggle('open'); $('#menuBtn').setAttribute('aria-expanded', String(o)); });
function fsLabel() { const on = !!document.fullscreenElement; $('#fsBtn').textContent = on ? 'Exit fullscreen' : 'Fullscreen'; $('#fsBtn').setAttribute('aria-pressed', String(on)); }
$('#fsBtn').addEventListener('click', () => {
  try {
    if (document.fullscreenElement) { document.exitFullscreen(); }
    else {
      const p = document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => toast('Fullscreen is blocked here. Press F11 in your browser.'));
    }
  } catch (err) { toast('Fullscreen is not available here. Press F11 in your browser.'); }
});
document.addEventListener('fullscreenchange', fsLabel);
window.addEventListener('hashchange', () => { const id = location.hash.replace('#', ''); if (BYID[id] && id !== S.cur) go(id); });

/* ---------- Start ---------- */
(function init() {
  const h = (location.hash || '').replace('#', '');
  if (BYID[h]) S.cur = h;
  setSaved(storageOK ? 'Autosave on' : 'Not saved here. Use Save or load.');
  render(true);
})();
})();
