(() => {
const D = window.DATA;
D.quick = D.quick.map((x, i) => ({ ...x, id: 'q' + i }));
const EX = window.EXTRA || {};
if (EX.radar) D.radar.push(...EX.radar);
if (EX.shadow) D.shadow.push(...EX.shadow);
// 偵探案件：第 1 案在 data.js，其他案件在 extra.js；S.episode 是「全部集數」的累計進度
const CASES = [{ id: 'case1', title: D.caseTitle, intro: D.caseIntro, map: { ...D.cast }, episodes: D.episodes },
  ...(EX.cases || []).map(cs => {
    const map = {}, voice = {}; cs.cast.forEach(x => { map[x.name] = x.img; voice[x.name] = x.voice; });
    return { ...cs, map, episodes: cs.episodes.map(e => ({ ...e, lines: e.lines.map(l => ({ ...l, voice: l.voice || voice[l.who] || (l.who === 'Detective' ? 'glassy' : 'rounded') })) })) };
  })];
const EPIS = CASES.flatMap((cs, ci) => cs.episodes.map((e, ei) => ({ ...e, ci, ei, cs })));
const app = document.getElementById('app');
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dstr = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => dstr(new Date());
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return dstr(d); };
const between = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const icon = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const otterSvg = (cls = 'mini', happy = true) => `<svg class="${cls}" viewBox="0 0 220 220" aria-hidden="true"><use href="#otter${happy ? '-happy' : ''}"/></svg>`;
const LV = ['', '初級', '中級', '高級'];
const pic = (name, cls = '', alt = '') => `<img class="${cls}" src="img/${name}.webp" alt="${esc(alt)}" loading="lazy" decoding="async">`;
const castImg = (who, map = D.cast) => map[who] ? pic(map[who], 'av' + ('md'.includes(map[who][0]) ? ' wide' : ''), who) : `<svg class="av" viewBox="0 0 220 220" role="img" aria-label="${esc(who)}"><use href="#otter"/></svg>`;

// ───────── 海獺的名字（自己取，沒取就叫 Otto）─────────
const petName = () => S.pet || 'Otto', PN = () => esc(petName());
function setPet(v) { S.pet = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 12); save(); applyPet(); }
function applyPet() {
  document.querySelectorAll('.pname').forEach(x => x.textContent = petName());
  $('svg.otter')?.setAttribute('aria-label', '海獺偵探 ' + petName());
}

// ───────── 計時器（離開遊戲時全部清掉）─────────
let timers = [];
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const every = (fn, ms) => { const t = setInterval(fn, ms); timers.push(t); return t; };
let gen = 0; // 每換一個畫面 +1，非同步回來時用來判斷畫面還在不在
const clearAll = () => { gen++; timers.forEach(t => { clearTimeout(t); clearInterval(t); }); timers = []; };

// ───────── 進度（存在這台裝置；有 Claude 帳號時也同步到雲端）─────────
const KEY = 'otterEars.v1';
const blank = () => ({ v: 1, updated: 0, placed: false, lv: { L: 1, S: 1 }, xp: 0, streak: 0, lastDone: '', start: '', days: {}, hist: { L: [], S: [] }, book: {}, journal: [], vocab: {}, lessonN: 1, episode: 0, speed: 0.8, speedBest: 0.8, seen: {}, picIx: 0, picBest: 0, missionIx: 0, tests: [], retest: {}, boost1: 0, farthest: 1, pet: '' });
// 使用者反映太簡單：已經做過健檢的進度，一次性升到高級（之後表現吃力仍會自動降級）
function boost(x) { if (x.placed && !x.boost1) { x.boost1 = 1; x.lv = { L: 3, S: 3 }; x.hist = { L: [], S: [] }; x.speed = Math.max(x.speed || 0, 1.1); } return x; }
const RATE = lv => [0, 1, 1.15, 1.3][lv] || 1;
let S = blank();
let bootUpdated = 0; // 開頁時這台裝置上的進度時間（雲端要跟這個比，不能跟開頁後才存的比）
try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && j.v === 1) { S = Object.assign(blank(), j); bootUpdated = S.updated || 0; } } catch (e) {}
boost(S);
let dbRef = null, writing = false, again = false, onHome = false;
function save() {
  S.updated = Date.now();
  S.farthest = Math.max(S.farthest || 1, S.lessonN || 1); // 走到最遠的地方；跳回前面練習時，後面的島不會鎖回去
  const ks = Object.keys(S.days).sort(); while (ks.length > 120) delete S.days[ks.shift()];
  if (S.journal.length > 150) S.journal = S.journal.slice(-150);
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  cloudSave();
}
// ── 合併兩台裝置的進度：跟「上次同步的版本」比，哪邊改過就用哪邊，兩邊都改就盡量都留下 ──
const copy = x => x === undefined ? x : JSON.parse(JSON.stringify(x));
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => same(a[k], b[k])));
const MAXKEYS = ['updated', 'xp', 'speedBest', 'picBest', 'episode', 'missionIx', 'picIx', 'boost1', 'farthest'], UNION = ['done', 'journal', 'tests'];
// 直接改 mine（遊戲進行中拿著的物件不會換掉）
function merge3(mine, theirs, base, preferTheirs) {
  new Set([...Object.keys(mine), ...Object.keys(theirs)]).forEach(k => {
    const a = mine[k], b = theirs[k], o = base?.[k];
    if (same(a, b)) return;
    if (isObj(a) && isObj(b)) return merge3(a, b, base ? o || {} : null, preferTheirs);
    if (same(a, o)) { if (b === undefined) delete mine[k]; else mine[k] = copy(b); return; }
    if (same(b, o)) return;
    if (UNION.includes(k) && Array.isArray(a) && Array.isArray(b)) {
      a.push(...copy(b.filter(y => !a.some(x => same(x, y)))));
      if (k !== 'done') a.sort((x, y) => String(x.d).localeCompare(String(y.d))); // tests[0] 要維持是最早那次
    } else if (k === 'xp' && base) mine[k] = (a || 0) + (b || 0) - (o || 0); // 兩邊各自賺的分數相加
    else if (MAXKEYS.includes(k)) mine[k] = Math.max(a || 0, b || 0);
    else if (preferTheirs) mine[k] = copy(b);
  });
}
function mergeProgress(mine, theirs, base, preferTheirs) {
  const mr = mine.resetAt || 0, tr = theirs.resetAt || 0;
  if (mr !== tr) { // 有一邊按過「全部重來」：以比較新的那次重來為準
    if (tr > mr) { Object.keys(mine).forEach(k => delete mine[k]); Object.assign(mine, copy(theirs)); }
    return;
  }
  const md = mine.lastDone || '', td = theirs.lastDone || '';
  const last = td > md ? td : md, streak = td > md ? theirs.streak : md > td ? mine.streak : Math.max(mine.streak || 0, theirs.streak || 0);
  const start = [mine.start, theirs.start].filter(Boolean).sort()[0] || '';
  const pet = !base && !mine.pet ? theirs.pet : null;
  merge3(mine, theirs, base, preferTheirs);
  if (pet) mine.pet = pet;
  Object.assign(mine, { lastDone: last, streak, start });
}
// ── 合併結束 ──
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
let syncBase = null, synced = false;
try { syncBase = JSON.parse(localStorage.getItem(KEY + '.base') || 'null'); } catch (e) {}
// 每次寫雲端前先讀一次、合併，才不會蓋掉另一台裝置剛存的進度
async function cloudSave() {
  if (!dbRef) return;
  if (writing) { again = true; return; }
  writing = true;
  try {
    const snap = await Promise.race([dbRef.get(), new Promise((r, no) => setTimeout(no, 15000))]);
    if (!snap.exists && snap.metadata?.fromCache) throw 0; // 還不確定雲端有沒有資料，先不寫
    const c = snap.exists ? snap.data() : null;
    const remote = c && c.v === 1 ? boost(Object.assign(blank(), copy(c))) : null;
    let changed = false;
    if (remote) {
      const before = copy(S);
      mergeProgress(S, remote, syncBase, (remote.updated || 0) > (synced ? S.updated || 0 : bootUpdated));
      changed = !same({ ...before, updated: 0 }, { ...S, updated: 0 });
      if (changed) persist();
    }
    const out = copy(S);
    if (out.updated && (!c || !same(out, c))) await dbRef.set(out);
    syncBase = out; synced = true;
    try { localStorage.setItem(KEY + '.base', JSON.stringify(out)); } catch (e) {}
    if (changed && onHome) home();
  } catch (e) {}
  writing = false;
  if (again) { again = false; cloudSave(); }
}

// ───────── 平台功能：念英文、聽你說、問 Claude ─────────
const use = n => { try { return window.claude?.use ? Promise.resolve(window.claude.use(n)).catch(() => null) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); } };
let tts = null, dict = null, ai = null;
const IN_ART = !!window.claude?.use; // 在 Claude 的成品頁面裡，還是放在一般網站上
use('tts').then(t => {
  tts = t;
  const slot = $('#sndslot');
  if (!t) { slot?.remove(); return; }
  try { t.onLine?.(x => lineCb?.(Number(x?.id))); t.onState?.(x => { DIAG.ttsState = String(x?.state || '') + (x?.reason ? ':' + x.reason : ''); if (x?.state === 'speaking') { DIAG.ttsSpoke++; ttsProven = true; onSpoke?.(); soundOk(); } }); } catch (e) {}
  // 手機 App、Safari、Firefox：平台自己畫一個喇叭按鈕，聲音每次開網頁都是關的，要使用者點開
  try {
    t.onSound?.(e => {
      const was = sndOn; sndOn = !!e?.on; DIAG.sndOn = sndOn; DIAG.sndDrawn = !!e?.drawn;
      if (!sndOn) return;
      sndHint(false);
      if (!was && pendingSay && Date.now() - pendingAt < 90000) { const f = pendingSay; pendingSay = null; f(); }
    });
    const p = t.soundButton ? t.soundButton(slot, { tone: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' }) : null;
    if (!p) slot?.remove();
    else Promise.resolve(p).then(own => { sndOwned = !!own; DIAG.sndOwned = sndOwned; if (!own) slot?.remove(); }, () => slot?.remove());
  } catch (e) { slot?.remove(); }
});
// 網頁版（不在 Claude 裡）：透過自己的中繼站問 Claude（金鑰藏在中繼站），要先在設定輸入通關密語
const RELAY_URL = 'https://otter-ask.lisa0717607.workers.dev';
const PASS_KEY = 'otterEars.askPass';
const getPass = () => { try { return localStorage.getItem(PASS_KEY) || ''; } catch (e) { return ''; } };
function relayAI() {
  const call = async (prompt, json, signal) => {
    let r;
    try { r = await fetch(RELAY_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, pass: getPass(), json: !!json }), signal }); }
    catch (e) { if (e?.name === 'AbortError') throw e; throw Object.assign(new Error('network'), { code: 'network' }); }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) {
      try { localStorage.removeItem(PASS_KEY); } catch (e) {}
      toast('通關密語不對，請到設定重新輸入');
      throw Object.assign(new Error('pass'), { code: 'not_granted' });
    }
    if (!r.ok) throw Object.assign(new Error(d.error || 'relay'), { code: d.error || 'relay' });
    if (d.refusal) throw Object.assign(new Error('refusal'), { code: 'refusal' });
    return d.text || '';
  };
  const f = async (prompt, o = {}) => { const text = await call(prompt, false, o.signal); o.onText?.({ text }); return { text }; };
  f.json = async (prompt, o = {}) => JSON.parse((await call(prompt, true, o.signal)).trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  f.relay = true;
  return f;
}
const relayOn = () => !IN_ART && !!RELAY_URL && !!getPass();
let flipAt = 0;
use('sample').then(s => {
  ai = s || (relayOn() ? relayAI() : null);
  // 首頁先畫好時還不知道能不能用 Otto，拿到後重畫一次，任務卡片才會是當天的情境
  if (ai && onHome && S.placed) { if (Date.now() - flipAt < 3000) plan().shown = false; home(); }
});
// 平台的聽寫只有電腦版 Chrome 等少數環境有；沒有的話試試瀏覽器自己的語音辨識（手機 Chrome、Safari 常常可以）
function makeWebDict(SR) {
  let rec = null, listening = false, lastReason = '', whole = '', alts = new Set();
  const cbs = { p: [], f: [], s: [] };
  const emit = (k, v) => cbs[k].forEach(f => { try { f(v); } catch (e) {} });
  const droid = /Android/i.test(navigator.userAgent);
  // 把目前聽到的全部接成一句。Android 的 Chrome 有時會把「到目前為止的整句」一再重複送來，
  // 所以後一段如果是前面的延伸就取代，不是才接在後面
  const join = results => {
    let acc = '';
    for (let i = 0; i < results.length; i++) {
      const t = String(results[i][0]?.transcript || '').trim(); if (!t) continue;
      const a = acc.toLowerCase(), x = t.toLowerCase();
      if (!acc || x.startsWith(a)) acc = t; else if (!a.endsWith(x)) acc += ' ' + t;
    }
    return acc;
  };
  return {
    web: true,
    onPartial: f => cbs.p.push(f), onFinal: f => cbs.f.push(f), onState: f => cbs.s.push(f),
    start() {
      return new Promise((resolve, reject) => {
        let started = false; lastReason = ''; whole = '';
        try { rec = new SR(); } catch (e) { return reject({ code: 'unavailable' }); }
        // Android 用「一句一停」比較穩（連續模式會重複字）；電腦用連續模式，講完自己按停
        rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = !droid; rec.maxAlternatives = 5; alts = new Set();
        rec.onstart = () => { started = true; listening = true; DIAG.webMic = (DIAG.webMic || 0) + 1; emit('s', { state: 'listening' }); resolve(); };
        rec.onresult = ev => {
          whole = join(ev.results); if (whole) emit('p', { text: whole });
          // 系統自己列出的「也可能是這樣」的其他聽法，留著比對哪些字它其實不確定
          try { for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) for (let k = 1; k < r.length; k++) { const t = String(r[k]?.transcript || '').trim(); if (t) alts.add(t); } } } catch (e) {}
        };
        rec.onerror = ev => {
          const c = ev.error, reason = (c === 'not-allowed' || c === 'service-not-allowed') ? 'not_granted' : (c === 'no-speech' || c === 'aborted') ? 'stopped' : 'unavailable';
          DIAG.webMicErr = String(c).slice(0, 24);
          lastReason = reason; if (!started) reject({ code: reason });
        };
        // 結束時才把整句交出去一次，避免重複
        rec.onend = () => { listening = false; if (whole) { emit('f', { text: whole, alts: [...alts].slice(0, 12) }); lastReason = ''; } emit('s', { state: 'idle', reason: lastReason || 'stopped' }); };
        try { rec.start(); } catch (e) { reject({ code: 'unavailable' }); }
      });
    },
    stop() {
      return new Promise(res => {
        if (!rec || !listening) return res();
        const t = setTimeout(res, 1500), prev = rec.onend;
        rec.onend = () => { try { prev?.(); } catch (e) {} clearTimeout(t); res(); };
        try { rec.stop(); } catch (e) { clearTimeout(t); res(); }
      });
    }
  };
}
use('dictation').then(d => {
  // 瀏覽器內建辨識會多給「也可能是這樣」的聽法，才標得出念不清楚的字，所以有就優先用。
  // Claude 頁面裡（宣告了 speech）也先用它；不能用時（例如在 Claude App 裡）再換成 Claude 的聽寫。
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hook = x => { x.onPartial(p => Mic.partial(p.text)); x.onFinal(f => Mic.final(f.text, f.alts)); x.onState(s => Mic.state(s)); };
  const w = SR ? makeWebDict(SR) : null;
  if (w) { hook(w); if (d) { hook(d); w.backup = d; } dict = w; }
  else { dict = d; if (d) hook(d); }
});
Promise.all([use('user'), use('db')]).then(async ([u, db]) => {
  if (!u || !db) return;
  try {
    const id = await u.id();
    dbRef = db.doc('data/users/' + id + '/progress');
    if (id === OWNER) { diagRef = db.doc('data/users/' + id + '/diag'); setTimeout(diagSave, 12000); }
    cloudSave();
  } catch (e) {}
});

let voices = [];
const loadVoices = () => { try { voices = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang)); } catch (e) {} };
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
// 聲音檢查表：手機上聽不到聲音時，用來看是卡在哪一步（只記功能通不通，不記任何內容）
const VER = '1228a';
const DIAG = { fileTry: 0, filePlay: 0, fileMiss: 0, fileErr: '', micTry: 0, micHeard: 0, micOk: 0, micEmpty: 0, micErr: '', micState: '', ttsTry: 0, ttsSpoke: 0, ttsDone: 0, ttsQuiet: 0, ttsHang: 0, ttsErr: '', ttsState: '', webTry: 0, webStart: 0, webSilent: 0, webErr: '' };
let diagRef = null, onSpoke = null, diagT = 0;
let sndOwned = false, sndOn = false, pendingSay = null, pendingAt = 0, ttsDenied = false;
// 提示使用者去點平台的喇叭按鈕。own：確定按鈕在左下角；不確定時只說「角落」
function sndHint(show, own) {
  const el = $('#sndhint'); if (!el) return;
  if (!show) { el.hidden = true; return; }
  el.textContent = own ? '👇 聲音現在是關的。先點左下角的喇叭按鈕打開聲音，再按一次播放。' : '🔈 還沒有聲音？畫面角落如果有喇叭按鈕，點它打開聲音，再按一次播放。';
  el.hidden = false; DIAG.sndHint = (DIAG.sndHint || 0) + 1; diagSave();
}
const OWNER = ''; // 只存網頁主人自己的檢查結果，不收其他人的
function diagSave() { clearTimeout(diagT); diagT = setTimeout(() => { try { diagRef?.set(diagNow())?.catch?.(() => {}); } catch (e) {} }, 1500); }
function diagNow() {
  const ua = navigator.userAgent, pick = re => (ua.match(re) || [''])[0];
  let nv = -1; try { nv = speechSynthesis.getVoices().length; } catch (e) {}
  return { ...DIAG, ver: VER, coarse: COARSE, forceFile, tts: !!tts, ss: 'speechSynthesis' in window, voices: nv, dict: dict ? (dict.web ? 'web' : 'claude') : 'none', micLang: dictLang || 'auto', ai: !!ai, idx: FA.idx ? 1 : FA.idx === null ? 0 : -1, unlocked: FA.unlocked, useWA: FA.useWA, ac: WA.ac ? WA.ac.state : 'none', sndOwned, sndOn,
    env: [pick(/Android [\d.]+/), /; wv\)/.test(ua) ? 'webview' : '', pick(/Chrome\/\d+/), pick(/iPhone|iPad|Windows|Macintosh/)].filter(Boolean).join(' '), at: new Date().toISOString() };
}
// 一行檢查碼：手機上存不了雲端紀錄時，截圖這行就知道卡在哪
function diagCode(d = diagNow()) {
  return `${d.ver} T${+d.tts}${d.ttsTry}/${d.ttsSpoke}/${d.ttsDone}/${d.ttsHang}${d.ttsErr ? '(' + d.ttsErr + ')' : ''} W${+d.ss}${d.webTry}/${d.webStart}/${d.webSilent}${d.webErr ? '(' + d.webErr + ')' : ''} F${d.fileTry}/${d.filePlay}/${d.fileMiss}${d.fileErr ? '(' + d.fileErr + ')' : ''} I${d.idx}${d.idxErr ? '(' + d.idxErr + ')' : ''} U${+d.unlocked}${+d.useWA} A${d.ac}${d.waPlay ? d.waPlay : ''}${d.beep ? 'b' + d.beep : ''} V${d.voices} B${+!!d.sndOwned}${+!!d.sndOn} P${+d.coarse}${+d.forceFile} M${d.dict[0]}${d.micTry}/${d.micHeard}/${d.micOk}/${d.micEmpty}${d.micErr ? '(' + d.micErr + ')' : ''}${d.webMicErr ? '{' + d.webMicErr + '}' : ''} [${d.env}]`;
}
// 回傳 'ok'（念完）｜'stop'（被停掉或被新的取代）｜'fail'（要換瀏覽器的聲音）
async function ttsTry(arg, opt) {
  let spoke = false; const mark = onSpoke = () => { spoke = true; };
  DIAG.ttsTry++;
  if (sndOwned && !sndOn) sndHint(true, true);
  const p = Promise.resolve().then(() => opt ? tts.speak(arg, opt) : tts.speak(arg)).then(() => 'ok', e => ({ e }));
  const r = await Promise.race([p, new Promise(res => setTimeout(() => {
    if (spoke) return res(p);
    if (onSpoke !== mark) return res('stop');
    // 平台正在等使用者點喇叭（最多等 30 秒）：提示他，不要取消
    if ((sndOwned && !sndOn) || /^starting/.test(DIAG.ttsState)) { sndHint(true, sndOwned); return res(Promise.race([p, new Promise(r2 => setTimeout(() => r2(spoke ? p : 'hang'), 30000))])); }
    res('hang');
  }, 6000))]);
  if (r === 'ok') { DIAG.ttsDone++; if (!spoke) DIAG.ttsQuiet++; return 'ok'; }
  if (r === 'stop') return 'stop';
  if (r === 'hang') { DIAG.ttsHang++; if (++ttsFails >= 2) tts = null; return 'fail'; }
  const c = r.e?.code; DIAG.ttsErr = String(c || r.e?.message || r.e).slice(0, 40) + (r.e?.reason ? ':' + r.e.reason : '');
  if (c === 'stopped' || c === 'busy') { if (sndOwned && !sndOn) sndHint(true, true); return 'stop'; }
  if (c === 'no_gesture') { if (!(sndOwned && !sndOn)) toast('請再按一次播放'); return 'stop'; }
  if (c === 'not_granted') { // 使用者把這個網頁的朗讀關掉了：照平台規定不改用別的聲音，只告訴他怎麼打開
    tts = null; ttsDenied = true; diagSave();
    toast('這個網頁的朗讀被關掉了。請到網頁右上角選單的「權限」打開朗讀，再重新整理。');
    return 'stop';
  }
  if (c !== 'rate_limited' && ++ttsFails >= 2) tts = null;
  return 'fail';
}
// 按了播放卻沒有聲音時（常見於手機 App 裡的內嵌畫面），在畫面上方說明怎麼辦
const PAGE_URL = '';
let heardOnce = false, sndShown = false, ttsFails = 0;
const SOUND_HELP = IN_ART
  ? `<ol><li>畫面角落如果有<b>喇叭按鈕</b>，點它打開聲音（在手機 App 裡，聲音每次打開都是關的）。</li><li>按手機側邊的音量鍵，把<b>「媒體」音量</b>調大（靜音模式只關鈴聲，媒體音量要另外開）。</li><li>都沒有用：把 Claude App 更新到最新版，或改用 <b>Chrome</b> 開。按「複製網址」，再到 Chrome 貼上。</li></ol><code>${PAGE_URL}</code>`
  : `<ol><li>按手機側邊的音量鍵，把<b>「媒體」音量</b>調大（靜音模式只關鈴聲，媒體音量要另外開）。</li><li>有連藍牙耳機或喇叭的話，聲音會從那邊出來。</li><li>還是沒有：把這一頁重新整理，再按一次播放。</li></ol>`;
function soundOk() { heardOnce = true; $('#snd')?.remove(); sndHint(false); }
function soundFail(force) {
  if ((heardOnce || sndShown) && !force) return;
  sndShown = true; $('#snd')?.remove(); diagSave();
  const d = document.createElement('div'); d.id = 'snd'; d.setAttribute('role', 'alert');
  d.innerHTML = `<b>🔇 好像沒有播出聲音</b>${SOUND_HELP}<p class="muted" style="font-size:12px;word-break:break-all;margin:6px 0">檢查碼：${esc(diagCode())}</p><div class="row">${IN_ART ? '<button class="pri" data-cp>複製網址</button>' : ''}<button class="ghost" data-x>知道了</button></div>`;
  document.body.appendChild(d);
  d.querySelector('[data-x]').onclick = () => d.remove();
  const cpb = d.querySelector('[data-cp]'); if (cpb) cpb.onclick = async () => { try { await navigator.clipboard.writeText(PAGE_URL); toast('複製好了，到 Chrome 貼上'); } catch (e) { toast('複製不了，請長按上面的網址自己複製'); } };
}
// ───────── 預錄的聲音檔：手機 App 這類沒辦法即時念的地方，直接播錄好的 ─────────
// audio/index.json 記每一句在哪一包（MP3）、第幾毫秒開始、多長；句子用內容算出的代碼去查
const COARSE = (() => { try { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } })();
let ttsProven = false;
const FA = { idx: undefined, loading: null, el: null, urls: new Map(), unlocked: false, useWA: false };
const WA = { ac: null, bufs: new Map(), src: null };
const fnv = (b, h) => { for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); };
const akey = t => { const b = new TextEncoder().encode(String(t).trim()); return fnv(b, 2166136261) + fnv(b, 3339675911); };
const etag = x => String(x?.name && x.name !== 'Error' ? x.name : x?.message || x).slice(0, 22);
const withT = (p, ms, tag) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(tag)), ms))]);
const faEl = () => { if (!FA.el) { FA.el = new Audio(); FA.el.preload = 'auto'; } return FA.el; };
// 索引抓不到（例如網路剛好斷）就記下原因，過幾秒後下次播放時再抓一次
const faIndex = () => FA.loading || (FA.loading = fetch('audio/index.json').then(r => { if (!r.ok) throw new Error('http' + r.status); return r.json(); })
  .then(j => (FA.idx = j && j.m ? j : null), e => { DIAG.idxErr = etag(e); FA.idx = null; setTimeout(() => { FA.loading = null; }, 8000); return null; }));
faIndex();
const faHas = t => !!FA.idx?.m[akey(t)];
// 手機要先由使用者的「點擊」解鎖播放器，之後才能在點擊以外的時機播聲音。
// 手指按下（pointerdown）不算數，要放開或點擊才算，所以每次點擊都試，直到解鎖成功為止
const SIL = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';
const acGet = make => { if (!WA.ac && make) { const K = window.AudioContext || window.webkitAudioContext; if (K) try { WA.ac = new K(); } catch (e) {} } return WA.ac; };
function faPrime() {
  try { const ac = acGet(COARSE || FA.useWA); if (ac && ac.state !== 'running') ac.resume()?.catch?.(() => {}); } catch (e) {}
  if (FA.unlocked) return;
  try {
    const a = faEl(); if (!a.paused && a.src && !a.src.startsWith('data:')) return; // 正在播就不打斷
    a.src = SIL; const p = a.play();
    if (p?.then) p.then(() => { FA.unlocked = true; }, err => { if (err?.name === 'AbortError') FA.unlocked = true; }); // 被接下來真正的播放取代也算解鎖了
  } catch (e) {}
}
for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, faPrime, true);
async function faUrl(name) {
  if (FA.urls.has(name)) return FA.urls.get(name);
  const r = await withT(fetch('audio/' + name), 15000, 'fetchwait'); if (!r.ok) throw new Error('http' + r.status);
  const u = URL.createObjectURL(await r.blob());
  FA.urls.set(name, u);
  if (FA.urls.size > 8) { const [k, v] = FA.urls.entries().next().value; FA.urls.delete(k); if (faEl().src !== v) URL.revokeObjectURL(v); }
  return u;
}
// 方法一：一般的播放器。回傳 'ok'｜'stop'；播不出來就丟出原因（卡住不動也算）
async function elPlay(e, name, rate, my) {
  const url = await faUrl(name);
  if (my !== sayGen) return 'stop';
  const a = faEl(); a.pause();
  if (a.src !== url) await withT(new Promise((res, rej) => { a.onloadedmetadata = res; a.onerror = () => rej(new Error('media' + (a.error?.code || ''))); a.src = url; }), 6000, 'loadwait');
  if (my !== sayGen) return 'stop';
  const start = Math.max(0, e[1] / 1000 - 0.03), end = (e[1] + e[2]) / 1000 + 0.05;
  a.currentTime = start; a.playbackRate = rate;
  await withT(a.play(), 4000, 'playwait');
  FA.unlocked = true;
  const r = await new Promise(res => {
    let last = -1, still = 0, moved = false;
    const iv = setInterval(() => {
      const fin = v => { clearInterval(iv); res(v); };
      if (my !== sayGen) return fin('stop');
      const t = a.currentTime;
      if (t !== last) { if (last >= 0 && !moved) { moved = true; if (++DIAG.filePlay === 1) diagSave(); soundOk(); } last = t; still = 0; }
      if (t >= end || a.ended) { a.pause(); return fin('ok'); }
      if (a.paused) return fin(moved ? 'ok' : 'paused');
      if (++still > 100) { a.pause(); return fin(moved ? 'ok' : 'stall'); } // 2.5 秒都沒前進
    }, 25);
  });
  if (r === 'stall' || r === 'paused') throw new Error(r);
  return r;
}
// 方法二：改用另一套聲音引擎（Web Audio）。只要使用者點過畫面一次，之後任何時候都能播
async function waBuf(ac, name) {
  if (WA.bufs.has(name)) return WA.bufs.get(name);
  const r = await withT(fetch('audio/' + name), 15000, 'fetchwait'); if (!r.ok) throw new Error('http' + r.status);
  const ab = await r.arrayBuffer();
  const buf = await withT(new Promise((res, rej) => { try { const p = ac.decodeAudioData(ab, res, rej); p?.catch?.(rej); } catch (x) { rej(x); } }), 8000, 'decodewait');
  WA.bufs.set(name, buf); if (WA.bufs.size > 3) WA.bufs.delete(WA.bufs.keys().next().value);
  return buf;
}
function waStop() { const s = WA.src; WA.src = null; if (s) try { s.onended = null; s.stop(); } catch (e) {} }
async function waPlay(e, name, rate, my) {
  const ac = acGet(true); if (!ac) throw new Error('noac');
  if (ac.state !== 'running') try { await withT(ac.resume(), 1000, 'resumewait'); } catch (x) {}
  if (ac.state !== 'running') throw new Error('ac-' + ac.state);
  const buf = await waBuf(ac, name);
  if (my !== sayGen) return 'stop';
  waStop();
  const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.connect(ac.destination);
  const dur = e[2] / 1000 + 0.08; WA.src = s;
  s.start(0, Math.max(0, e[1] / 1000 - 0.03), dur);
  DIAG.waPlay = (DIAG.waPlay || 0) + 1; if (++DIAG.filePlay === 1) diagSave(); soundOk();
  await new Promise(res => {
    const iv = setInterval(() => { if (my !== sayGen || WA.src !== s) fin(); }, 40), to = setTimeout(() => fin(), dur / rate * 1000 + 1500);
    function fin() { clearInterval(iv); clearTimeout(to); if (WA.src === s) waStop(); res(); }
    s.onended = fin;
  });
  return my === sayGen ? 'ok' : 'stop';
}
// 回傳 'ok'（播完）｜'stop'（被新的取代或被停掉）｜'miss'（沒有這句的錄音，或兩種方法都播不出來）
async function fileSay(text, rate, my) {
  const idx = FA.idx || await faIndex();
  const e = idx?.m[akey(text)];
  if (!e) { DIAG.fileMiss++; return 'miss'; }
  DIAG.fileTry++;
  const name = idx.p[e[0]]; let err = '';
  if (!FA.useWA) {
    try { return await elPlay(e, name, rate, my); }
    catch (x) { err = 'el:' + etag(x); try { FA.el?.pause(); } catch (_) {} if (my !== sayGen) return 'stop'; }
  }
  try {
    const r = await waPlay(e, name, rate, my);
    if (err) { DIAG.fileErr = (err + '>wa').slice(0, 60); if (!/NotAllowed/.test(err)) FA.useWA = true; diagSave(); } // 播放器不行但這套可以：之後直接用這套
    return r;
  } catch (x) { err += (err ? '|' : '') + 'wa:' + etag(x); }
  DIAG.fileErr = err.slice(0, 60); diagSave();
  if (my !== sayGen) return 'stop';
  if (/NotAllowed|ac-susp/.test(err)) { toast('請再按一次播放'); return 'stop'; }
  return 'miss';
}
// 嗶一聲：不靠任何檔案，直接讓喇叭出聲，用來分辨「整個畫面都沒聲音」還是「只有英文念不出來」
function beep() {
  const ac = acGet(true); if (!ac) return 'noac';
  try { ac.resume()?.catch?.(() => {}); const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.5); DIAG.beep = (DIAG.beep || 0) + 1; return ac.state; } catch (e) { return etag(e); }
}
// 整段找不到錄音時，拆成一句一句找（例如幾句接起來的小故事）
async function fileSayAny(text, rate, my) {
  let r = await fileSay(text, rate, my);
  if (r !== 'miss') return r;
  const parts = String(text).match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)?.map(x => x.trim()).filter(Boolean);
  if (!parts || parts.length < 2 || !parts.every(faHas)) return 'miss';
  for (const p of parts) { r = await fileSay(p, rate, my); if (r !== 'ok') return r === 'miss' ? 'stop' : r; }
  return 'ok';
}
let webSeq = 0; // 有更新的朗讀或停止，排隊中的舊句子就不念了
function webHush() { webSeq++; try { FA.el?.pause(); } catch (e) {} waStop(); try { if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); return true; } } catch (e) {} return false; }
function webSay(text, rate = 1, vi = 0) {
  return new Promise(res => {
    DIAG.webTry++;
    if (!('speechSynthesis' in window)) { DIAG.webSilent++; soundFail(); return res(); }
    try {
      const wait = webHush() ? 150 : 0, my = webSeq;
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = rate;
      const pref = voices.filter(v => /en-US|en-GB/i.test(v.lang)); const list = pref.length ? pref : voices;
      if (list.length) u.voice = list[vi % list.length];
      let done = false; const fin = () => { if (!done) { done = true; res(); } };
      let started = false; u.onstart = () => { started = true; DIAG.webStart++; soundOk(); };
      u.onend = fin; u.onerror = ev => { DIAG.webErr = String(ev?.error || 'error').slice(0, 30); fin(); };
      const go = () => { if (my !== webSeq) return fin(); try { speechSynthesis.resume(); speechSynthesis.speak(u); } catch (e) { fin(); } };
      if (wait) setTimeout(go, wait); else go();
      setTimeout(() => { if (!started && !done && my === webSeq) { DIAG.webSilent++; soundFail(); fin(); } }, 3000 + wait); // 3 秒都沒開始念＝這裡沒有聲音
      setTimeout(fin, text.length * 110 / rate + 3000 + wait);
    } catch (e) { res(); }
  });
}
const VOICES = ['buttery', 'airy', 'glassy', 'rounded'];
const clampR = r => Math.max(0.7, Math.min(1.5, r));
// 同一時間只能有一個聲音：任何新的播放或停止都會讓 sayGen +1，舊的那句（整段）就不再念、也不補念
let sayGen = 0;
// 還沒確認 Claude 語音真的出得了聲音，而且是手機（或平台要使用者自己開聲音、或根本沒有 Claude 語音）→ 先用錄好的
// 也可以在設定裡指定「一律用錄好的聲音」（只記在這台裝置）
let forceFile = false; try { forceFile = localStorage.getItem('otterEars.voice') === 'file'; } catch (e) {}
const fileFirst = () => forceFile || (!ttsProven && (COARSE || sndOwned || !tts));
async function say(text, rate = 1, voice) {
  const my = ++sayGen; rate = clampR(rate); lineCb = null;
  webHush();
  const ff = fileFirst();
  if (ff) { const f = await fileSayAny(text, rate, my); if (f !== 'miss' || my !== sayGen) return; }
  if (ttsDenied) return;
  if (tts) {
    pendingSay = () => say(text, rate, voice); pendingAt = Date.now();
    const t0 = tts, r = await ttsTry(text, voice ? { rate, language: 'en', voice } : { rate, language: 'en' });
    if (r === 'ok') pendingSay = null;
    if (r !== 'fail' || my !== sayGen) return; // stop：不要再用別的聲音重念
    try { t0.stop()?.catch?.(() => {}); } catch (e) {}
  }
  if (!ff) { const f = await fileSayAny(text, rate, my); if (f !== 'miss' || my !== sayGen) return; }
  await webSay(text, rate, Math.max(0, VOICES.indexOf(voice)));
}
let lineCb = null;
async function sayLines(lines, rate, onLine) {
  const my = ++sayGen; rate = clampR(rate); lineCb = onLine || null;
  webHush();
  try {
    const ff = fileFirst();
    if (ff && (await faIndex(), lines.length && lines.every(l => faHas(l.text)))) {
      for (let i = 0; i < lines.length && my === sayGen; i++) { onLine?.(i); if (await fileSay(lines[i].text, rate, my) !== 'ok') break; }
      return;
    }
    if (my !== sayGen || ttsDenied) return;
    if (tts) {
      pendingSay = () => sayLines(lines, rate, onLine); pendingAt = Date.now();
      const t0 = tts, r = await ttsTry(lines.map((l, i) => ({ text: l.text, voice: l.voice, language: 'en', rate, id: String(i) })));
      if (r !== 'fail' || my !== sayGen) return;
      try { t0.stop()?.catch?.(() => {}); } catch (e) {}
    }
    for (let i = 0; i < lines.length && my === sayGen; i++) { onLine?.(i); await webSay(lines[i].text, rate, Math.max(0, VOICES.indexOf(lines[i].voice))); }
  } finally { if (my === sayGen) lineCb = null; onLine?.(-1); }
}
function stopAudio() { sayGen++; lineCb = null; webSeq++; pendingSay = null; try { FA.el?.pause(); } catch (e) {} waStop(); try { tts?.stop()?.catch?.(() => {}); } catch (e) {} try { speechSynthesis.cancel(); } catch (e) {} }

// ───────── 抓出「系統猶豫過」的字 ─────────
// 語音辨識會照上下文把聽不清楚的字「猜成對的」，所以光看最後的文字，念錯也常常全對。
// 能用的線索有兩個：① 辨識過程中，某個字一開始被聽成別的字、後來才改掉；② 系統列出的其他可能聽法裡，那個位置是別的字。
// 這兩種都算「不確定」，回傳 Map：最後的字 → 一開始聽成的字
let DOUBT = null; // { text: 這次辨識的整句, map }
function alignSubs(a, b) { // a（較早或其他的聽法）對到 b（最後結果）的某一段，回傳被換掉的字 [[b 的字, a 的字]]
  const n = a.length, m = b.length; if (!n || !m) return [];
  const D = Array.from({ length: n + 1 }, (_, i) => { const r = new Array(m + 1).fill(0); r[0] = i; return r; });
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
  let j = 0; for (let k = 1; k <= m; k++) if (D[n][k] <= D[n][j]) j = k; // 一樣近時取後面的，才會算成「換了字」而不是「少了字」
  if (D[n][j] > Math.max(1, n * 0.4)) return []; // 差太多＝系統整句重來，不拿來比
  const out = []; let i = n;
  while (i > 0 && j > 0) {
    if (D[i][j] === D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) { if (a[i - 1] !== b[j - 1]) out.push([b[j - 1], a[i - 1]]); i--; j--; }
    else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
  }
  return out;
}
function doubtOf(finalText, hist, alts) {
  const map = new Map(), f = toks(finalText); if (!f.length) return map;
  const add = (w, was) => { if (w === was || map.has(w)) return; if (w.startsWith(was) || was.startsWith(w)) return; map.set(w, was); }; // 字還沒說完（for → forgive）不算
  for (const h of hist || []) { const a = toks(h).slice(0, -1); if (a.length) alignSubs(a, f).forEach(([w, was]) => add(w, was)); } // 最後一個字常常還沒說完，不比
  for (const x of alts || []) { const a = toks(x); if (a.length) alignSubs(a, f).forEach(([w, was]) => add(w, was)); }
  return map;
}
let dictLang = 'en'; // 平台聽寫沒指定語言時，會用使用者介面的語言（中文）去聽
const Mic = {
  on: false, buf: '', part: '', cb: null, hist: [], alts: [],
  begin(cb) {
    if (!dict) { cb.onErr?.({ code: 'not_granted' }); return false; }
    this.buf = ''; this.part = ''; this.hist = []; this.alts = []; DOUBT = null; this.cb = cb; this.on = true; stopAudio(); DIAG.micTry++;
    let p; try { p = dictLang ? dict.start({ language: dictLang }) : dict.start(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).catch(e => { DIAG.micErr = String(errCode(e)).slice(0, 40); diagSave(); if (this.cb !== cb) return; this.on = false; this.cb = null; cb.onErr?.(e); });
    return true;
  },
  partial(t) { if (!this.on) return; DIAG.micHeard++; this.part = t || ''; const now = (this.buf + ' ' + this.part).trim(); if (now && this.hist[this.hist.length - 1] !== now && this.hist.length < 200) this.hist.push(now); this.cb?.onText?.(now); },
  final(t, alts) { if (!this.on) return; DIAG.micHeard++; this.buf = (this.buf + ' ' + (t || '')).trim(); this.part = ''; if (Array.isArray(alts)) this.alts.push(...alts); this.cb?.onText?.(this.buf); },
  state(s) {
    DIAG.micState = String(s?.state || '') + (s?.reason ? ':' + s.reason : '');
    if (s?.state !== 'idle' || !this.on) return;
    // 麥克風出錯結束（而且什麼都沒聽到）要走「出錯」那條路，才會換成打字或自己念
    if (['not_granted', 'unavailable', 'dismissed', 'rate_limited', 'upstream_error'].includes(s.reason) && !(this.buf || this.part)) {
      const cb = this.cb; this.on = false; this.cb = null; DIAG.micErr = String(s.reason); diagSave(); cb?.onErr?.({ code: s.reason });
    } else this.finish();
  },
  finish() { this.on = false; const cb = this.cb; this.cb = null; const t = (this.buf + ' ' + this.part).trim(); if (t) DIAG.micOk++; else { DIAG.micEmpty++; diagSave(); } DOUBT = t ? { text: t, map: doubtOf(t, this.hist, this.alts) } : null; if (DOUBT?.map.size) DIAG.micDoubt = (DIAG.micDoubt || 0) + 1; cb?.onEnd?.(t); },
  async end() { if (!this.on) return; try { await dict.stop(); } catch (e) {} if (this.on) this.finish(); },
  cancel() { if (this.on) { this.cb = null; this.on = false; try { dict?.stop(); } catch (e) {} } }
};
const errCode = e => e?.code || e?.message || String(e);

// 麥克風區塊：有語音辨識就用麥克風；沒有就請你大聲說，或改用打字
function speakBox(el, o = {}) {
  Mic.cancel(); // 換題時丟掉上一題還在錄的聲音
  if (dict && !o.noMic) {
    el.innerHTML = `<button class="mic" aria-label="開始說">${icon('mic')}</button><p class="muted" style="text-align:center" data-h>${o.label || '按一下開始說，說完再按一下'}</p><p class="heard" aria-live="polite"></p>`;
    const b = $('.mic', el), h = $('.heard', el), lab = $('[data-h]', el); let tm = null, miss = 0;
    const fallback = () => speakBox(el, { ...o, noMic: true }); // 麥克風連續兩次沒反應：這一題改用打字或自己念，才不會卡住
    b.onclick = () => {
      if (Mic.on) { Mic.end(); return; }
      const cb = {
        onText: t => { h.textContent = t; o.onText?.(t); },
        onEnd: t => { clearTimeout(tm); b.classList.remove('on'); lab.innerHTML = t ? '想重說的話，再按一次麥克風' : '<b>沒有收到聲音。</b>麥克風有打開，但沒聽到你說話。請檢查：電腦「設定 → 系統 → 音效 → 輸入」選的是不是你的麥克風、對著它說話時音量條有沒有在動；網址列如果有麥克風圖示，點它確認是「允許」。然後再按一次麥克風。'; o.onDone?.(t); if (t) miss = 0; else if (++miss >= 2) fallback(); },
        onErr: e => {
          clearTimeout(tm); b.classList.remove('on'); o.onFail?.();
          const code = errCode(e);
          if (code === 'unavailable' && dictLang) { dictLang = ''; lab.textContent = '麥克風剛才沒啟動，請再按一次'; return; } // 指定英文不行的話，下一次不指定語言再試
          if ((code === 'not_granted' || code === 'unavailable') && dict?.backup) { dict = dict.backup; dictLang = 'en'; DIAG.micBackup = 1; lab.textContent = '換另一種方式聽，請再按一次麥克風'; return; }
          if (code === 'not_granted' || code === 'unavailable') { dict = null; toast(code === 'not_granted' ? '麥克風沒有被允許，改用語音輸入的框' : IN_ART ? 'Claude App 裡不能用麥克風，用手機的 Chrome 開這個網址就可以' : '這裡不能直接用麥克風，改用語音輸入的框'); speakBox(el, o); }
          else if (code !== 'stopped' && ++miss >= 2) fallback();
          else lab.textContent = '麥克風沒有啟動，再按一次試試看';
        }
      };
      if (!Mic.begin(cb)) return;
      b.classList.add('on'); lab.textContent = '我在聽…說完再按一下'; h.textContent = ''; o.onStart?.();
      if (o.max) tm = later(() => { if (Mic.cb === cb) Mic.end(); }, o.max);
    };
    return;
  }
  if (o.kbd || !o.type) {
    const pc = !matchMedia('(pointer:coarse)').matches; // 電腦沒有「鍵盤上的麥克風」，要用系統的語音輸入
    const steps = pc
      ? `<li>點一下下面的框。</li><li>按鍵盤的 <b>Windows 鍵 + H</b>（Mac 按兩下 Fn），開啟電腦的語音輸入，再用英文念。</li><li>字出現在框裡後，按「檢查」。也可以直接用打的。</li>`
      : `<li>點一下下面的框，鍵盤會跳出來。</li><li>先按<b>鍵盤上的 🎤</b>，再用英文念（只對著手機念，手機聽不到）。</li><li>字出現在框裡後，按「檢查」。</li>`;
    const help = pc
      ? `<li>這個網頁不能直接用麥克風，所以要借用電腦自己的語音輸入。</li><li><b>出現的是中文</b>：電腦的語音輸入只聽「目前輸入法」的語言。要先在 Windows 加英文：設定 → 時間與語言 → 語言與地區 → 新增語言 → English (United States)。加好後按 <b>Windows 鍵 + 空白鍵</b>切到英文，再按 Windows 鍵 + H。</li><li>第一次用，Windows 會問能不能用麥克風，請按「是」。</li><li>還是不行：這一題先直接用打的，或按「只大聲念，不檢查」。</li>`
      : `<li><b>三星鍵盤</b>：🎤 在鍵盤最上面那一排小圖示裡。沒有那一排的話，長按空白鍵左邊的按鍵找找看。</li><li><b>Gboard（Google 鍵盤）</b>：🎤 在鍵盤右上角。</li><li>第一次按 🎤，手機會問能不能用麥克風，請按「允許」。</li><li>出現的是中文或亂碼：先把鍵盤切到英文，再按 🎤。</li><li>還是不行：這一題先直接用打的，或按「只大聲念，不檢查」。</li>`;
    el.innerHTML = `<ol class="muted" style="margin:0 0 8px;padding-left:22px;text-align:start">${steps}</ol><textarea id="kb" rows="2" lang="en" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="你念的話會出現在這裡"></textarea><div class="row" style="justify-content:center;margin-top:8px"><button class="pri" data-ok>檢查</button><button class="ghost" data-said>只大聲念，不檢查</button></div>
      <details style="text-align:start"><summary>${pc ? '念了沒有字，或出現中文？' : '找不到 🎤，或念了沒有字？'}</summary><ul class="muted" style="padding-left:20px;margin:0">${help}</ul></details>`;
    const inp = $('textarea', el);
    $('[data-ok]', el).onclick = () => { const v = inp.value.trim(); if (!v) { $('details', el).open = true; return toast(pc ? '框框裡還沒有字，先按 Windows 鍵 + H 再念' : '框框裡還沒有字，要先按鍵盤上的 🎤 再念'); } o.onDone?.(v); inp.value = ''; };
    $('[data-said]', el).onclick = () => o.onDone?.(null);
    return;
  }
  if (o.type) {
    el.innerHTML = `<p class="muted">這個裝置不能直接聽你念。可以點框框，用<b>鍵盤上的麥克風</b>念（或直接打字，打完也要大聲念一次喔）。</p><div class="row"><input id="tf${o.uid ?? ''}" autocomplete="off" placeholder="打英文…"><button class="pri" data-ok>送出</button></div>`;
    const inp = $('input', el);
    const go = () => { const v = inp.value.trim(); if (v) { o.onDone?.(v); inp.value = ''; } };
    $('[data-ok]', el).onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    return;
  }
  el.innerHTML = `<p class="muted" style="text-align:center">這個裝置不能把聲音轉成文字。請<b>大聲說出來</b>，說完按下面的按鈕。</p><div class="row" style="justify-content:center"><button class="pri" data-said>${o.startLabel || '我說完了'}</button></div>`;
  $('[data-said]', el).onclick = () => { o.onStart?.(); o.onDone?.(null); };
}
function selfRate(el, cb) {
  el.innerHTML = `<p style="text-align:center">你覺得自己念得怎麼樣？</p><div class="row" style="justify-content:center"><button data-v="1">很順</button><button data-v=".7">還可以</button><button data-v=".4">卡卡的</button></div>`;
  el.querySelectorAll('button').forEach(b => b.onclick = () => { el.innerHTML = `<p class="zh">好，記下來了</p>`; cb(+b.dataset.v); });
}

// 比對念的句子（縮寫、gonna 之類都先展開再比）
// 語音辨識常把數字寫成 15、$50、4:30，換成英文單字才比得起來
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const numWords = n => n < 20 ? ONES[n] : n < 100 ? TENS[n / 10 | 0] + (n % 10 ? ' ' + ONES[n % 10] : '') : n < 1000 ? ONES[n / 100 | 0] + ' hundred' + (n % 100 ? ' ' + numWords(n % 100) : '') : n < 1e6 ? numWords(n / 1000 | 0) + ' thousand' + (n % 1000 ? ' ' + numWords(n % 1000) : '') : String(n);
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const ordWords = n => numWords(n).replace(/[a-z]+$/, w => ORD[w] || (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'));
const spell = s => s.replace(/(\d),(?=\d{3}\b)/g, '$1')
  .replace(/\b([ap])\.m\.?/g, '$1m')
  .replace(/[$£€](\d+)\.(\d\d)\b/g, (_, a, b) => numWords(+a) + ' ' + numWords(+b))
  .replace(/[$£€](\d+)/g, (_, a) => numWords(+a) + (a === '1' ? ' dollar' : ' dollars'))
  .replace(/\b(\d{1,2}):(\d\d)/g, (_, h, m) => numWords(+h) + (m === '00' ? " o'clock" : (m[0] === '0' ? ' oh ' : ' ') + numWords(+m)))
  .replace(/\b(\d+)(st|nd|rd|th)\b/g, (_, n) => ordWords(+n))
  .replace(/%/g, ' percent').replace(/\d+/g, d => ' ' + numWords(+d) + ' ')
  .replace(/\ba (hundred|thousand)\b/g, 'one $1').replace(/\b(hundred|thousand) and\b/g, '$1');
const expand = s => spell(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()).replace(/[’`]/g, "'")
  .replace(/\bgonna\b/g, 'going to').replace(/\bwanna\b/g, 'want to').replace(/\bgotta\b/g, 'got to')
  .replace(/\bcan't\b/g, 'can not').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not').replace(/'re\b/g, ' are').replace(/'m\b/g, ' am')
  .replace(/'ll\b/g, ' will').replace(/'ve\b/g, ' have').replace(/'d\b/g, ' would').replace(/'s\b/g, ' is');
const toks = s => expand(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
// 看圖說的提示字：waving、waved、boxes 這類變化也算說到（詞組只變化第一個或最後一個字）
function wordForms(w) {
  const forms = x => {
    const out = [x, x + 's', x + 'es', x + 'ed', x + 'ing'];
    if (x.endsWith('e')) out.push(x + 'd', x.slice(0, -1) + 'ing');
    if (/[^aeiou]y$/.test(x)) out.push(x.slice(0, -1) + 'ies', x.slice(0, -1) + 'ied');
    if (/[^aeiou][aeiou][^aeiouwxy]$/.test(x)) out.push(x + x.slice(-1) + 'ing', x + x.slice(-1) + 'ed');
    return out;
  };
  const p = toks(w), last = p.length - 1; if (last < 0) return [];
  return [...new Set([0, last].flatMap(i => forms(p[i]).map(f => p.map((t, j) => j === i ? f : t).join(' '))))];
}
// 打字時少打撇號（dont、Im）也算對
const sameTyped = (a, b) => toks(a).join(' ') === toks(b).join(' ') || [a, b].map(s => String(s).toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()).reduce((x, y) => x === y);
function match(target, said) {
  const pool = {}; toks(said).forEach(w => pool[w] = (pool[w] || 0) + 1);
  const doubt = DOUBT && DOUBT.text === said ? DOUBT.map : null; // 只有「這次麥克風聽到的那一句」才套用
  let hit = 0, total = 0;
  const marks = String(target).split(/\s+/).map(orig => {
    const sub = toks(orig); if (!sub.length) return [orig, 1];
    total += sub.length; let ok = true, was;
    sub.forEach(w => { if (pool[w] > 0) { pool[w]--; if (doubt?.has(w)) { hit += 0.5; was = doubt.get(w); } else hit++; } else ok = false; });
    return ok && was !== undefined ? [orig, ok, was] : [orig, ok];
  });
  return { score: total ? hit / total : 0, marks };
}
// 綠色＝聽得很清楚；橘色＝系統猶豫過（一開始聽成別的字，後來才猜成對的）；紅色刪除線＝沒聽到
const markHtml = m => m.marks.map(([w, ok, was]) => `<span class="${!ok ? 'w-miss' : was !== undefined ? 'w-doubt' : 'w-ok'}"${was ? ` title="一開始聽成 ${esc(was)}"` : ''}>${esc(w)}</span>`).join(' ');
const wc = s => toks(s).length;

function pickFresh(pool, n, ns = '') {
  let fresh = pool.filter(x => !S.seen[ns + x.id]);
  if (fresh.length < n) { pool.forEach(x => delete S.seen[ns + x.id]); fresh = pool; }
  const out = shuffle(fresh).slice(0, n); out.forEach(x => S.seen[ns + x.id] = 1); return out;
}
const BOX = [1, 3, 7, 14, 30];
function addBook(en, zh) { if (!en) return; S.book[en] = { zh: zh || S.book[en]?.zh || '', box: 0, due: addDays(today(), 1) }; }
const dueList = () => Object.entries(S.book).filter(([, v]) => v.due <= today());

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 2600); }
function modal(html) { $('#modalbox').innerHTML = html; $('#modal').style.display = 'grid'; }
const closeModal = () => { $('#modal').style.display = 'none'; };
// 點背景或按 Esc 關視窗，跟按「關閉」一樣要更新首頁（不然跳週後首頁還是舊的）
const dismiss = () => { if ($('#modal').style.display !== 'grid') return; closeModal(); if (onHome) home(); };
$('#modal').onclick = e => { if (e.target.id === 'modal') dismiss(); };
addEventListener('keydown', e => { if (e.key === 'Escape') dismiss(); });

async function askJSON(prompt) {
  if (!ai) return null;
  try { return await ai.json(prompt, { modelTier: 'quick' }); }
  catch (e) { if (e?.code === 'not_granted') ai = null; return null; }
}
const TW = '所有中文一律用台灣正體中文與台灣慣用語。';
const STYLE = lv => lv >= 3 ? 'Speak at natural native speed with everyday idioms and contractions, like a real local would. After the learner\'s first or second line, introduce ONE realistic unexpected problem (for example: the room is overbooked, the train is cancelled, the item is out of stock, the card is declined) that the learner has to handle politely; resolve it only after they deal with it.' : lv === 2 ? 'Speak naturally like a real person, not like a textbook, with normal contractions.' : 'Use simple, short, clear sentences.';

// ───────── 課程：12 週主題、每天一個小場景（內容在 course.js）─────────
const C = (window.COURSE || []).filter(Boolean);
const WMAP = {};
C.forEach((W, wi) => W.days.forEach((dd, di) => [...dd.words, ...(dd.advWords || []), ...(dd.midWords || [])].forEach(x => { if (!WMAP[x.w]) WMAP[x.w] = { ...x, wk: wi + 1, dn: di + 1 }; })));
// 句子的中文意思對照（句子本、單字本用）：課程裡有的句子都查得到
const ZHMAP = new Map();
const ZHEN = new Map(); // 小寫 → 原本的大小寫
const zhAdd = (en, zh) => { if (en && zh) { const k = String(en).trim().toLowerCase(); ZHMAP.set(k, zh); ZHEN.set(k, String(en).trim()); } };
C.forEach(W => W.days.forEach(d => {
  [d.words, d.advWords, d.midWords].forEach(l => (l || []).forEach(x => zhAdd(x.ex, x.exzh)));
  [d.phrases, d.advPhrases].forEach(l => (l || []).forEach(x => zhAdd(x.en, x.zh)));
}));
(D.shadow || []).forEach(x => zhAdd(x.en, x.zh));
// 聽力或口說到高級時，整週換成進階單字和說法
const advOn = () => S.lv.L === 3 || S.lv.S === 3;
// 每天有 6 句說法。初級：6 句基本款、7 個基本單字；中級：2 句較完整的基本款＋4 句進階款、3 個基本單字＋4 個 B1 新單字（不再是 Hi, I'm Lisa）；高級：整組進階款
const levelWeek = W => {
  const lvl = Math.max(S.lv.L, S.lv.S), adv = advOn();
  return { ...W, days: W.days.map(d => {
    const useAdv = adv && d.advWords;
    const ph = useAdv ? d.advPhrases || d.phrases : lvl === 2 && d.advPhrases?.length >= 6 ? [d.phrases[4], d.phrases[5], ...d.advPhrases.slice(2, 6)] : d.phrases;
    const words = useAdv ? d.advWords : lvl === 2 && d.midWords?.length === 7 ? d.midWords : d.words;
    return { ...d, words, phrases: ph.filter(Boolean) };
  }) };
};
function lessonOf(n) {
  if (!C.length) return null;
  const L = Math.min(Math.max(1, n), C.length * 7), wn = Math.ceil(L / 7), di = ((L - 1) % 7) + 1, W = C[wn - 1] && levelWeek(C[wn - 1]);
  return W ? { n: L, wn, di, W, day: di <= 6 ? W.days[di - 1] : null, boss: di === 7 } : null;
}
const lesson = () => { const d = plan(); return d.lesson ? lessonOf(d.lesson) : null; };
function wordsUpTo(n, back) { const out = []; for (let i = Math.max(1, n - back); i <= n; i++) { const l = lessonOf(i); if (l && l.day) out.push(...l.day.words); } return out; }
const WPICS = { 1: ['p20', 'p12', 'p7'], 2: ['p6', 'p24'], 3: ['p9', 'p3', 'p22'], 4: ['p17', 'p21', 'p13'], 5: ['p1', 'p7', 'p8'], 6: ['p5', 'p14', 'p16'], 7: ['p15', 'p24', 'p3'], 8: ['p4', 'p8', 'p11', 'p21'], 9: ['p10', 'p19', 'p18', 'p23'], 10: ['p12', 'p23', 'p19'], 11: ['p4', 'p20'], 12: ['p2', 'p22', 'p10', 'p14'] };
const WMIMG = { 1: ['m10_neighbor', 'm5_coworker'], 2: ['m8_airport'], 3: ['m3_street', 'm9_taxi'], 4: ['m2_hotel'], 5: ['m1_barista', 'm6_restaurant'], 6: ['m4_store'], 7: ['m7_doctor', 'm11_phone_shop', 'm3_street'], 8: ['m5_coworker', 'm10_neighbor'], 9: ['m5_coworker', 'm10_neighbor'], 10: ['m10_neighbor', 'm5_coworker'], 11: ['m5_coworker'], 12: ['m10_neighbor', 'm6_restaurant'] };
// 12 週每天一張專屬照片（img/d週_天.webp）；看圖說的單字和示範說法在 extra.js
const wk2 = n => String(n).padStart(2, '0');
const dayImg = ls => ls && ls.day && ls.wn <= 12 ? `d${wk2(ls.wn)}_${ls.di}` : '';
function todayPic() {
  const dk = dayImg(lesson()), dp = dk && EX.daypics?.[dk];
  if (dp) return { id: dk, img: dk, title: dp.title, words: dp.words, model: dp.model };
  const ls = lesson();
  if (ls && WPICS[ls.wn]) { const ids = WPICS[ls.wn]; const id = ids[(ls.di - 1) % ids.length]; const p = D.pics.find(x => x.id === id); if (p) return p; }
  return D.pics[S.picIx % D.pics.length];
}
function todayMission() {
  const ls = lesson();
  if (ls && ai) {
    const imgs = WMIMG[ls.wn] || ['m5_coworker'], img = dayImg(ls) || (ls.boss && ls.wn <= 12 ? `d${wk2(ls.wn)}_${1 + ls.n % 6}` : imgs[(ls.di - 1) % imgs.length]);
    if (ls.boss) return { title: `${ls.W.title}大魔王`, boss: true, img, role: 'each person the learner meets in this situation, one after another (say who you are when you switch)', goal: `一次走完這週的場景：${ls.W.days.map(d => d.scene).join('、')}`, goalEn: `A review role-play covering, in order: ${ls.W.days.map(d => d.mission.goalEn).join(' ')}` };
    return { title: ls.day.scene, img, ...ls.day.mission };
  }
  const l = missionList(); return l[S.missionIx % l.length];
}
function addVocab(w) { if (!S.vocab[w]) S.vocab[w] = { box: 0, due: addDays(today(), 1) }; }
function hl(text, w) { const i = text.toLowerCase().indexOf(w.toLowerCase()); return i < 0 ? esc(text) : esc(text.slice(0, i)) + `<span class="hl">${esc(text.slice(i, i + w.length))}</span>` + esc(text.slice(i + w.length)); }

// ───────── 遊戲清單 ─────────
const G = {
  vocab: { name: '單字暖身', ic: 'vocab', min: 2, desc: '今天的新單字：先聽、再說' },
  radar: { name: '耳朵雷達', ic: 'radar', skill: 'L', min: 3, desc: '聽出黏在一起的音' },
  shadow: { name: '影子模仿', ic: 'shadow', skill: 'S', min: 4, desc: '跟著念今天的常用說法' },
  catch: { name: '抓字', ic: 'catch', skill: 'L', min: 3, desc: '在整句話裡聽出學過的單字' },
  ladder: { name: '速度階梯', ic: 'ladder', skill: 'L', min: 4, desc: '聽懂就加速，挑戰你的最快紀錄' },
  case: { name: '偵探聽線索', ic: 'case', skill: 'L', min: 5, desc: '聽線索、抓重點，追案件' },
  blind: { name: '盲聽揭曉', ic: 'blind', skill: 'L', min: 4, desc: '旅途中真的會聽到的內容' },
  pic: { name: '30 秒看圖說', ic: 'pic', skill: 'S', min: 3, desc: '看圖盡量多說，破自己的紀錄' },
  journal: { name: '三句話日記', ic: 'journal', skill: 'S', min: 5, desc: '用三句英文說說自己' },
  quick: { name: '5 秒快問快答', ic: 'quick', skill: 'S', min: 3, desc: '不翻譯，直接回答' },
  mission: { name: '任務對話', ic: 'mission', skill: 'S', min: 8, desc: '角色扮演，用說的完成任務' },
  typo: { name: '抓錯字', ic: 'typo', skill: 'L', min: 3, desc: '畫面有一個字跟聽到的不一樣，抓出來' },
  dub: { name: '配音員', ic: 'dub', skill: 'S', min: 4, desc: '對方說完，換你接上台詞' },
  relay: { name: '傳話筒', ic: 'relay', skill: 'S', min: 4, desc: '聽小故事，用自己的話講一遍' },
  morph: { name: '句型變身', ic: 'morph', skill: 'S', min: 3, desc: '照指示立刻改句子' },
  review: { name: '結算＋複習', ic: 'review', min: 2, desc: '複習單字和卡住的句子' }
};
const NEWGAMES = ['typo', 'dub', 'relay', 'morph'].filter(id => EX[id]?.length); // 有題目才出現
const LPOOL = ['ladder', 'case', 'blind', 'catch', ...NEWGAMES.filter(x => x === 'typo')], SPOOL = ['pic', 'journal', 'quick', 'mission', ...NEWGAMES.filter(x => x !== 'typo')];
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
let practice = null; // 回小島複習時用的臨時清單，不動今天的任務和課程進度
function plan() {
  if (practice) return practice;
  const t = today(); let d = S.days[t];
  if (!d || (C.length && !d.lesson && !(d.done || []).length)) {
    const h = hash(t), n = S.lessonN || 1, ls = lessonOf(n);
    let L = LPOOL[h % LPOOL.length]; if (L === 'case' && S.episode >= EPIS.length) L = 'blind';
    const Sp = SPOOL[(h >>> 4) % SPOOL.length];
    const p = !ls ? ['radar', 'shadow', L === 'catch' ? 'ladder' : L, Sp, 'review'] : ls.boss ? ['catch', 'radar', 'quick', 'mission', 'review'] : ['vocab', 'radar', 'shadow', L, Sp, 'review'];
    d = S.days[t] = { plan: p, done: [], xp: 0, reroll: false, shown: false, lesson: ls ? n : 0 };
  }
  return d;
}
const fixedN = d => d.plan.length - 3;
function tagOf(d, i) {
  const g = d.plan[i], ls = d.lesson ? lessonOf(d.lesson) : null;
  if (g === 'review') return '最後';
  if (ls && ls.boss) return g === 'radar' ? '每天固定' : '本週大魔王';
  return i < fixedN(d) ? '每天固定' : i === fixedN(d) ? '抽到的聽力' : '抽到的口說';
}

// ───────── 首頁 ─────────
const liveStreak = () => S.lastDone && S.lastDone >= addDays(today(), -1) ? S.streak : 0; // 中斷超過一天就歸零
function renderStats() {
  $('#stats').innerHTML = [
    [liveStreak(), '天連續'], [Object.keys(S.vocab).length, '個單字'], [LV[S.lv.L], '聽力'], [LV[S.lv.S], '口說']
  ].map(([a, b]) => `<span class="stat"><b>${esc(a)}</b>${b}</span>`).join('');
  const n = S.start ? Math.min(90, between(S.start, today()) + 1) : 0;
  $('#daybar i').style.width = (n / 90 * 100) + '%';
  $('#daytxt').textContent = S.start ? `第 ${n} 天／共 90 天` : '90 天計畫從第一次完成今日關卡開始';
}
function weekBand(d) {
  const ls = d.lesson ? lessonOf(d.lesson) : null; if (!ls) return '';
  const ph = ls.day ? ls.day.phrases : [], finished = d.lesson > C.length * 7;
  return `<div class="card weekband">${dayImg(ls) ? pic(dayImg(ls), 'daypic', ls.day.scene) : ''}<div class="row" style="justify-content:space-between;align-items:flex-start"><div><p class="tag" style="margin:0">第 ${ls.wn} 週「${esc(ls.W.title)}」・第 ${ls.di} 天</p>
    <h3 style="font-size:22px;margin:2px 0 4px">${finished ? `${C.length} 週完成！` : ls.boss ? '本週大魔王：把這週學的串起來' : esc(ls.day.scene)}</h3><p class="muted" style="margin:0">${finished ? '整套課程都走完了。之後每天是最後一週的大魔王複習，想重練哪一週可以到「設定」跳週。' : `這週學完：${esc(ls.W.can)}`}</p></div></div>
    ${ph.length ? `<div class="phr">${ph.map(x => `<button class="chip ph" data-say="${esc(x.en)}"><span class="en">${esc(x.en)}</span><small>${esc(x.zh)}</small></button>`).join('')}</div>` : ''}
    <div class="road" aria-label="12 週進度">${C.map((w, i) => `<span class="${finished || i + 1 < ls.wn ? 'past' : i + 1 === ls.wn ? 'now' : ''}" title="第 ${i + 1} 週：${esc(w.title)}">${i + 1}</span>`).join('')}</div></div>`;
}
let homeDay = '';
// 手機分頁放到隔天再回來，要換成新一天的任務（不然還停在「今天全部完成」）
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (onHome && homeDay !== today()) home(); cloudSave(); });
// ───────── 頁面切換：小島地圖（首頁）→ 某一週的島 → 某個場景；或今天的任務 ─────────
let view = { name: 'map' };
function home() {
  applyPet();
  practice = view.name === 'scene' ? view.practice : null;
  homeDay = today(); onHome = true; document.body.classList.remove('ingame'); clearAll(); stopAudio(); Mic.cancel(); renderStats();
  if (!S.placed) return placementIntro();
  if (!C.length) return todayPage();
  ({ map: mapPage, island: islandPage, scene: scenePage, today: todayPage })[view.name]();
}
function go(v) { view = v; home(); window.scrollTo({ top: v.name === 'map' ? 0 : $('#app').offsetTop - 8 }); }
const reached = () => Math.max(S.lessonN || 1, S.farthest || 1); // 實際走到第幾個場景（85 代表全部走完）
const openUpTo = () => C.length * 7; // 使用者要求：所有週、所有場景一律打開，不上鎖（進度標記仍照 reached()）
const lockSvg = `<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>`;
function retestCard() {
  const day = S.start ? between(S.start, today()) + 1 : 1;
  const due3 = [90, 60, 30].find(x => day >= x), k = due3 && !S.retest[due3] ? due3 : 0;
  return k ? `<div class="card" style="border-color:var(--coral);margin-bottom:16px"><div class="row" style="justify-content:space-between"><div><h3>第 ${k} 天能力複測</h3><p class="muted" style="margin:0">跟第一天比一比，看看你進步多少（約 4 分鐘）</p></div><button class="pri" id="retest" data-k="${k}">開始複測</button></div></div>` : '';
}
function bindRetest() { $('#retest') && ($('#retest').onclick = e => placement(+e.currentTarget.dataset.k)); }
// 海上小島：島排成左右交錯的航線，海獺游到要去的那一座
const isle = (wn, k) => `isle${wk2(wn)}_${k}`;
const weekIsle = wn => isle(wn, wn === 1 ? 7 : 8), dayIsle = (wn, k) => isle(wn, k < 6 ? k + 1 : wn === 1 ? 8 : 7);
const ROW = 140, otterSpot = i => ({ left: i % 2 ? 30 : 44, top: 20 + i * ROW + 56 });
const otterWas = {}; // 每張海圖上，海獺上次停在第幾座
let swimming = false;
function seaHtml(isles) {
  return `<div class="sea" style="height:${isles.length * ROW + 90}px">${isles.map((x, i) =>
    `<button class="isle ${x.open ? '' : 'locked'} ${x.now ? 'now' : ''}" style="top:${16 + i * ROW}px;${i % 2 ? 'right' : 'left'}:3%" data-i="${i}" ${x.open ? '' : 'aria-disabled="true"'}>
      <span class="land">${pic(x.img)}${x.open ? '' : lockSvg}</span><b>${esc(x.name)}</b>${x.tag ? `<small>${x.tag}</small>` : ''}</button>`).join('')}
    <span class="swimmer" aria-hidden="true"><img src="img/otter_swim.webp" alt=""></span></div>`;
}
function moveOtter(i, from) {
  const o = $('.swimmer'), to = otterSpot(i);
  o.style.left = to.left + '%'; o.style.top = to.top + 'px';
  o.classList.toggle('west', from !== undefined && from !== i ? to.left < otterSpot(from).left : i % 2 === 0);
}
// 放好海獺：如果上次停在別座島，就從那裡游過來
function placeOtter(key, cur) {
  swimming = false;
  const o = $('.swimmer'), was = otterWas[key];
  const from = was === undefined || was === cur ? cur : Math.max(cur - 2, Math.min(cur + 2, was));
  o.style.transition = 'none'; moveOtter(from); o.offsetWidth; o.style.transition = '';
  if (from !== cur) later(() => moveOtter(cur, from), 120);
  otterWas[key] = cur;
}
function swimTo(key, i, then) {
  if (swimming) return;
  const was = otterWas[key]; otterWas[key] = i;
  if (was === i || matchMedia('(prefers-reduced-motion: reduce)').matches) return then();
  swimming = true;
  // 離太遠就先移到附近，才看得到牠游過來
  if (Math.abs(was - i) > 2) { const near = i + (was > i ? 2 : -2), o = $('.swimmer'); o.style.transition = 'none'; moveOtter(near); o.offsetWidth; o.style.transition = ''; moveOtter(i, near); }
  else moveOtter(i, was);
  later(then, 1350);
}
function mapPage() {
  const max = reached(), d = plan(), ls = lessonOf(d.lesson || 1), nowW = lessonOf(Math.min(max, C.length * 7))?.wn || 1;
  app.innerHTML = `<div class="wrap"><div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="ghost" id="cfg">⚙️ 設定（改名、健檢）</button></div>${retestCard()}
    <div class="card"><div class="row" style="justify-content:space-between"><div><h3 style="margin:0">今天的任務</h3><p class="muted" style="margin:0">第 ${ls.wn} 週・${esc(ls.boss ? '本週大魔王' : ls.day.scene)}</p></div><button class="pri" id="today">${d.done.length ? '繼續' : '出發'}</button></div></div>
    ${seaHtml(C.map((w, i) => {
      const open = i * 7 + 1 <= openUpTo(), done = Math.max(0, Math.min(7, max - 1 - i * 7));
      return { img: weekIsle(i + 1), name: `${i + 1}. ${w.title}`, open, now: i + 1 === nowW, tag: !open ? '' : done >= 7 ? '★ 走完了' : `${done}／7` };
    }))}
    <div class="row" style="justify-content:center;margin-top:12px"><button class="ghost" id="all">單字本和句子本</button></div></div>`;
  bindRetest();
  $('#today').onclick = () => go({ name: 'today' });
  $('#all').onclick = () => { go({ name: 'today' }); $('#vb')?.scrollIntoView({ block: 'center' }); };
  $('#cfg').onclick = settings;
  placeOtter('map', nowW - 1);
  app.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
    const i = +b.dataset.i;
    if (i * 7 + 1 > openUpTo()) return toast(`先走完第 ${i} 週的島，這座就會打開`);
    swimTo('map', i, () => go({ name: 'island', wn: i + 1 }));
  });
}
const backBtn = txt => `<button class="ghost" id="back" style="margin-bottom:12px">${icon('back')} ${txt}</button>`;
function islandPage() {
  const wn = view.wn, W = levelWeek(C[wn - 1]), max = reached(), todayL = plan().lesson, first = (wn - 1) * 7 + 1, key = 'w' + wn;
  const inWeek = L => Math.max(0, Math.min(6, L - first));
  app.innerHTML = `<div class="wrap">${backBtn('小島地圖')}
    <h2 style="margin:0 0 10px">第 ${wn} 週「${esc(W.title)}」</h2>
    ${seaHtml(Array.from({ length: 7 }, (_, k) => {
      const L = first + k, open = L <= openUpTo() || L === todayL;
      return { img: dayIsle(wn, k), name: k === 6 ? '本週大魔王' : W.days[k].scene, open, now: L === todayL, tag: L === todayL ? '今天' : open && L < max ? '✓ 走過了' : '' };
    }))}</div>`;
  $('#back').onclick = () => go({ name: 'map' });
  const cur = otterWas[key] ?? inWeek(todayL >= first && todayL < first + 7 ? todayL : max);
  placeOtter(key, cur);
  app.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, L = first + i;
    if (L !== todayL && L > openUpTo()) return toast('先完成前一站，這裡就會打開');
    swimTo(key, i, () => {
      if (L === todayL) return go({ name: 'today' });
      const boss = lessonOf(L).boss;
      const games = ['vocab', 'shadow', 'catch', 'blind', 'ladder', ...NEWGAMES, 'pic', 'quick', 'mission'].filter(g => !(boss && g === 'vocab'));
      go({ name: 'scene', wn, practice: { plan: games, done: [], xp: 0, reroll: true, shown: true, lesson: L } });
    });
  });
}
function scenePage() {
  const d = plan(), ls = lessonOf(d.lesson), name = ls.boss ? '本週大魔王' : ls.day.scene;
  app.innerHTML = `<div class="wrap">${backBtn(`第 ${ls.wn} 週的島`)}
    <h2 style="margin:0">${esc(name)}</h2><p class="muted">自由練習：想玩哪一關就點哪一關，不會影響今天的任務。</p>
    ${ls.day ? `<div class="phr">${ls.day.phrases.map(x => `<button class="chip ph" data-say="${esc(x.en)}"><span class="en">${esc(x.en)}</span><small>${esc(x.zh)}</small></button>`).join('')}</div>` : ''}
    <div class="grid sec">${d.plan.map(g => { const m = G[g], done = d.done.includes(g);
      return `<button class="game ${done ? 'done' : ''}" data-g="${g}"><span class="cov">${cover(g)}${done ? '<span class="donebadge">完成</span>' : ''}</span><span class="body"><span class="ic">${icon(m.ic)}</span><span><span class="tag">約 ${m.min} 分</span><br><b>${m.name}</b><small>${esc(m.desc)}</small></span></span></button>`; }).join('')}</div></div>`;
  $('#back').onclick = () => go({ name: 'island', wn: view.wn });
  app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => start(b.dataset.g));
  app.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say, 0.9));
}
function todayPage() {
  const d = plan();
  const next = d.plan.find(g => !d.done.includes(g));
  const minDone = d.plan.slice(0, 2).every(g => d.done.includes(g));
  const flip = !d.shown; d.shown = true; const fx = fixedN(d); if (flip) flipAt = Date.now();
  const day = S.start ? between(S.start, today()) + 1 : 1;
  const due3 = [90, 60, 30].find(x => day >= x), k = due3 && !S.retest[due3] ? due3 : 0;
  const due = dueList().length + Object.keys(S.vocab).filter(w => WMAP[w] && S.vocab[w].due <= today()).length;
  const nv = Object.keys(S.vocab).length, sure = Object.values(S.vocab).filter(v => v.box >= 2).length;
  const ls = d.lesson ? lessonOf(d.lesson) : null;
  app.innerHTML = `<div class="wrap">${C.length ? backBtn('小島地圖') : ''}
    ${k ? `<div class="card" style="border-color:var(--coral);margin-bottom:16px"><div class="row" style="justify-content:space-between"><div><h3>第 ${k} 天能力複測</h3><p class="muted" style="margin:0">跟第一天比一比，看看你進步多少（約 4 分鐘）</p></div><button class="pri" id="retest">開始複測</button></div></div>` : ''}
    ${weekBand(d)}
    <div class="row" style="justify-content:space-between;margin:16px 0 12px">
      <div><h2 style="margin:0">今天的任務</h2><p class="muted" style="margin:0">${minDone ? '今天已經算完成了！想多練就繼續。' : '很累的話，玩完前兩關就算今天有完成。'}</p></div>
      ${next ? `<button class="pri" id="go">${d.done.length ? '繼續下一關' : '開始今天'}</button>` : `<span class="stat" style="background:var(--ok);color:#fff">今天全部完成</span>`}
    </div>
    <div class="grid">${d.plan.map((g, i) => {
      const m = G[g], done = d.done.includes(g);
      let desc = m.desc;
      if (g === 'case') { const e = EPIS[Math.min(S.episode, EPIS.length - 1)]; desc = `${e.cs.title}：第 ${e.ei + 1} 集`; }
      if (g === 'mission') desc = `今天的情境：${todayMission().title}`;
      if (g === 'vocab' && ls?.day) desc = `${ls.day.scene}：7 個新單字`;
      const fl = flip && !(ls && ls.boss) && (i === fx || i === fx + 1);
      return `<button class="game ${done ? 'done' : ''} ${g === next ? 'next' : ''} ${fl ? 'flip' : ''}" data-g="${g}" style="animation-delay:${(i - fx) * 0.25}s">
        <span class="cov">${cover(g)}${done ? '<span class="donebadge">完成</span>' : ''}</span>
        <span class="body"><span class="ic">${icon(m.ic)}</span><span><span class="tag">${tagOf(d, i)} · 約 ${m.min} 分</span><br><b>${m.name}</b><small>${esc(desc)}</small></span></span></button>`;
    }).join('')}</div>
    ${!(ls && ls.boss) && !d.reroll && !d.done.includes(d.plan[fx]) && !d.done.includes(d.plan[fx + 1]) ? `<p class="muted" style="margin-top:10px">不喜歡今天抽到的？<button class="ghost" id="reroll" style="min-height:36px;padding:4px 12px">重抽一次</button>（每天一次）</p>` : ''}
    ${NEWGAMES.length ? `<div class="sec"><h2 style="margin:0">新玩法</h2><p class="muted" style="margin:0 0 10px">想玩隨時點，之後也會出現在每天抽到的關卡。</p><div class="grid">${NEWGAMES.map(g => `<button class="game" data-g="${g}"><span class="cov">${cover(g)}</span><span class="body"><span class="ic">${icon(G[g].ic)}</span><span><span class="tag">約 ${G[g].min} 分</span><br><b>${G[g].name}</b><small>${G[g].desc}</small></span></span></button>`).join('')}</div></div>` : ''}
    <div class="card sec"><h3>聊天題目卡</h3><p class="muted">想真的開口聊天：複製今天的題目，貼到 ChatGPT 的語音模式。手機也能用。</p><button class="pri" id="topic">打開今天的題目卡</button></div>
    <div class="grid sec">
      <div class="card"><h3>單字本</h3><p class="muted">學過的單字會在隔天、3 天後、一週後再考你一次。</p><p><b class="big" style="font-size:28px">${nv}</b> 個字，已經記熟 <b>${sure}</b> 個</p><button id="vb">打開單字本</button></div>
      <div class="card"><h3>句子本</h3><p class="muted">卡住過的句子會存在這裡。</p><p><b class="big" style="font-size:28px">${Object.keys(S.book).length}</b> 句・今天要複習 <b>${due}</b> 項</p><button id="book">打開句子本</button></div>
      <div class="card"><h3>我的紀錄</h3><p class="muted" style="margin:0">偵探案件：<b>已破 ${CASES.filter((cs, ci) => S.episode >= EPIS.findIndex(e => e.ci === ci) + cs.episodes.length).length}／${CASES.length} 案</b><br>最快聽懂速度：<b>${S.speedBest.toFixed(1)} 倍</b><br>看圖說最多：<b>${S.picBest} 個字</b><br>日記：<b>${S.journal.length} 篇</b></p><div class="row" style="margin-top:8px"><button id="jr">看日記</button><button id="set">設定</button></div></div>
    </div></div>`;
  app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => start(b.dataset.g));
  app.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say, 0.9));
  $('#go') && ($('#go').onclick = () => start(next));
  $('#reroll') && ($('#reroll').onclick = () => {
    const L = d.plan[fx], Sp = d.plan[fx + 1];
    d.plan[fx] = shuffle(LPOOL.filter(x => x !== L && !(x === 'case' && S.episode >= EPIS.length) && !(x === 'catch' && !C.length)))[0];
    d.plan[fx + 1] = shuffle(SPOOL.filter(x => x !== Sp))[0];
    d.reroll = true; d.shown = false; save(); home();
  });
  $('#retest') && ($('#retest').onclick = () => placement(k));
  $('#back') && ($('#back').onclick = () => go({ name: 'map' }));
  $('#topic').onclick = showTopic; $('#book').onclick = showBook; $('#vb').onclick = showVocab; $('#jr').onclick = showJournal; $('#set').onclick = settings;
}

function missionList() { return ai ? D.missions : D.missions.filter(m => m.script); }
function cover(g) {
  if (g === 'case') { const cs = EPIS[Math.min(S.episode, EPIS.length - 1)].cs; return `<span class="collage">${Object.values(cs.map).slice(0, 3).map(n => pic(n)).join('')}</span>`; }
  const map = { vocab: 's13_library', catch: 's23_concert', radar: 's01_cafe', shadow: 'm5_coworker', ladder: 's09_train', blind: 's19_camping', journal: 's08_kitchen', quick: 'm3_street', review: 's12_party', typo: 's20_classroom', dub: 's16_hair_salon', relay: 's24_lost_and_found', morph: 's22_bike' };
  if (g === 'vocab' && dayImg(lesson())) return pic(dayImg(lesson()));
  if (g === 'pic') return pic(todayPic().img);
  if (g === 'mission') return pic(todayMission().img);
  return pic(map[g]);
}

// ───────── 遊戲框架 ─────────
let cur = null;
let playDay = '';
function start(id) {
  playDay = today();
  onHome = false; document.body.classList.add('ingame'); clearAll(); stopAudio(); Mic.cancel(); cur = id;
  const m = G[id];
  app.innerHTML = `<div class="stage"><div id="top"><button class="ghost" id="quit" aria-label="回首頁">${icon('back')}</button><div class="prog"><i style="width:0"></i></div><span class="muted" id="cnt"></span><svg class="tiny" viewBox="0 0 220 220" aria-hidden="true"><use href="#otter"/></svg></div><h2>${m.name}</h2><div id="g"></div></div>`;
  $('#quit').onclick = home;
  const ctx = {
    el: $('#g'),
    prog: (i, n) => { $('#top .prog i').style.width = (i / n * 100) + '%'; $('#cnt').textContent = `${i + 1}／${n}`; },
    done: (score, note) => finish(id, score, note)
  };
  ({ vocab: gVocab, catch: gCatch, radar: gRadar, shadow: gShadow, ladder: gLadder, case: gCase, blind: gBlind, pic: gPic, journal: gJournal, quick: gQuick, mission: gMission, review: gReview, typo: gTypo, dub: gDub, relay: gRelay, morph: gMorph })[id](ctx);
  window.scrollTo({ top: $('#app').offsetTop - 8 });
}
function finish(id, score, note = '') {
  clearAll(); stopAudio(); Mic.cancel();
  score = Math.max(0, Math.min(1, score || 0));
  const t = playDay || today(), d = practice || S.days[t] || plan(), m = G[id];
  if (!S.start) S.start = t;
  if (!d.done.includes(id)) d.done.push(id);
  const xp = 10 + Math.round(score * 20); S.xp += xp; d.xp += xp;
  let msgs = [];
  if (practice ? d.done.length >= 2 : d.plan.slice(0, 2).every(g => d.done.includes(g))) {
    if (S.lastDone !== t) { S.streak = S.lastDone === addDays(t, -1) ? S.streak + 1 : 1; S.lastDone = t; msgs.push(`今天的最低目標完成！連續 ${S.streak} 天`); }
    if (!practice && d.lesson && !d.adv) { d.adv = true; S.lessonN = Math.min(d.lesson + 1, C.length * 7 + 1); }
  }
  if (m.skill) {
    const h = S.hist[m.skill]; h.push(score); while (h.length > 6) h.shift();
    if (h.length >= 3) {
      const avg = h.slice(-3).reduce((a, b) => a + b, 0) / 3;
      const nm = m.skill === 'L' ? '聽力' : '口說';
      if (avg >= 0.85 && S.lv[m.skill] < 3) { S.lv[m.skill]++; S.hist[m.skill] = []; msgs.push(`${nm}升級到「${LV[S.lv[m.skill]]}」了！題目會變難一點。`); }
      else if (avg <= 0.45 && S.lv[m.skill] > 1) { S.lv[m.skill]--; S.hist[m.skill] = []; msgs.push(`${nm}先調回「${LV[S.lv[m.skill]]}」，穩穩來比較快。`); }
    }
  }
  save(); renderStats(); document.body.classList.remove('ingame');
  const stars = score >= 0.85 ? 3 : score >= 0.6 ? 2 : 1;
  const next = practice ? null : d.plan.find(g => !d.done.includes(g));
  const cheer = ['做得好！', '很棒，繼續保持！', `${PN()} 為你拍手！`, '耳朵越來越靈了！'][Math.floor(Math.random() * 4)];
  app.innerHTML = `<div class="stage" style="text-align:center">${otterSvg('mini')}<h2>${stars === 3 ? '太厲害了！' : cheer}</h2>
    <p class="stars" aria-label="${stars} 顆星">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</p>
    <p class="big" style="font-size:24px">＋${xp} 經驗值</p>
    ${note ? `<p>${note}</p>` : ''}${msgs.map(x => `<div class="tip">${esc(x)}</div>`).join('')}
    <div class="row" style="justify-content:center;margin-top:18px">${next ? `<button class="pri" id="nx">下一關：${G[next].name}</button>` : ''}<button class="${practice ? 'pri' : 'ghost'}" id="hm">${practice ? '回到小島' : '回今天的任務'}</button></div></div>`;
  $('#nx') && ($('#nx').onclick = () => start(next));
  $('#hm').onclick = home;
}
const nextBtn = (txt = '下一題') => `<div class="row" style="justify-content:center;margin-top:14px"><button class="pri" id="nx">${txt}</button></div>`;

// ───────── 1. 耳朵雷達 ─────────
function gRadar(c) {
  const lv = S.lv.L, items = pickFresh(D.radar.filter(x => x.lv === lv), 6, 'r'), rate = RATE(lv);
  let i = 0, right = 0;
  const step = () => {
    if (i >= items.length) return c.done(right / items.length, `${items.length} 題拿到 ${Math.round(right * 10) / 10} 分`);
    const it = items[i]; c.prog(i, items.length); let tries = 0;
    const [a, ...rest] = it.en.split(it.blank); const b = rest.join(it.blank);
    c.el.innerHTML = `<p class="zh">聽聽看，空格裡是什麼？</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button>
      <p class="sentence" id="sn">${esc(a)}<span class="blank">${esc(it.blank)}</span>${esc(b)}</p>
      <div class="row" style="justify-content:center;margin-top:8px"><button class="ghost" id="again">再聽一次</button></div>
      ${lv >= 2 ? '<div class="row" id="dic"><input id="dt" autocomplete="off" autocapitalize="off" placeholder="聽到什麼就打什麼" style="flex:1;width:auto"><button class="pri" id="dok">送出</button></div><button class="ghost" id="help" style="margin-top:6px">聽不出來，給我選項（算一半分）</button>' : ''}
      <div class="opts" id="op"${lv >= 2 ? ' hidden' : ''}>${shuffle(it.opts).map(o => `<button data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="fb"></div>`;
    const pl = $('#pl'), fb = $('#fb');
    let helped = false;
    const play = r => { pl.classList.add('on'); say(it.en, r).finally(() => pl.classList.remove('on')); };
    pl.onclick = $('#again').onclick = () => play(rate); play(rate);
    const solved = score => {
      right += score;
      c.el.querySelectorAll('#op button, #dt, #dok, #help').forEach(x => x.disabled = true);
      $('#sn').innerHTML = `${esc(a)}<span class="hl">${esc(it.blank)}</span>${esc(b)}`;
      fb.innerHTML = `<div class="tip"><b>${esc(it.blank)}</b> 說快的時候，聽起來像「<b>${esc(it.sound)}</b>」<br>${esc(it.zh)}</div>${nextBtn()}`;
      $('#nx').onclick = () => { i++; step(); };
    };
    if (lv >= 2) {
      const check = () => {
        const v = $('#dt').value.trim(); if (!v) return;
        tries++;
        if (sameTyped(v, it.blank)) return solved(tries === 1 && !helped ? 1 : 0.5);
        if (tries === 1) addBook(it.en, it.zh);
        if (tries >= 3) { fb.innerHTML = ''; return solved(0); }
        fb.innerHTML = `<div class="tip">還不對，再聽一次。提示：共 ${it.blank.split(' ').length} 個字，第一個字母是「${esc(it.blank[0])}」。</div>`;
        play(1);
      };
      $('#dok').onclick = check; $('#dt').onkeydown = e => { if (e.key === 'Enter') check(); };
      $('#help').onclick = () => { helped = true; tries = 0; $('#op').hidden = false; $('#help').remove(); $('#dic').remove(); };
    }
    c.el.querySelectorAll('#op button').forEach(btn => btn.onclick = () => {
      tries++;
      if (btn.dataset.o === it.blank) {
        btn.classList.add('right'); solved(tries === 1 ? (helped ? 0.5 : 1) : 0);
      } else {
        btn.classList.add('wrong'); btn.disabled = true;
        if (tries === 1) addBook(it.en, it.zh);
        fb.innerHTML = `<div class="tip">放慢再播一次，仔細聽空格那裡，再選一次。</div>`;
        play(0.75);
      }
    });
  };
  step();
}

// ───────── 2. 影子模仿 ─────────
function gShadow(c) {
  const lv = S.lv.S, rate = RATE(lv), ls = lesson();
  let themed = [];
  if (ls) {
    if (ls.boss) themed = shuffle(ls.W.days.flatMap(d => d.phrases)).slice(0, 4);
    else { themed = shuffle([...ls.day.phrases]).slice(0, 4); const ew = ls.W.days.slice(0, ls.di - 1).flatMap(d => d.phrases); if (ew.length) themed.push(shuffle(ew)[0]); const pw = C.slice(0, ls.wn - 1).map(levelWeek).flatMap(W => W.days.flatMap(d => d.phrases)); if (pw.length) themed.push(shuffle(pw)[0]); }
  }
  const items = [...themed, ...pickFresh(D.shadow.filter(x => x.lv === lv), 5, 's')].slice(0, 6);
  let i = 0, sum = 0;
  const step = () => {
    if (i >= items.length) return c.done(sum / items.length);
    const it = items[i]; c.prog(i, items.length); let best = 0;
    c.el.innerHTML = `<p class="zh">先聽，再跟著念。連語氣、快慢都一起模仿。</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button>
      <div class="${lv >= 2 ? 'veil' : ''}" id="sv"><p class="sentence">${esc(it.en)}</p><p class="zh">${esc(it.zh)}</p></div>${lv >= 2 ? '<p class="zh" id="svh">中級以上先只用聽的跟著念，念完才會顯示字幕</p>' : ''}<div id="sp"></div><div id="res" style="text-align:center"></div>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="ghost" id="again">再聽一次</button><button class="ghost" id="slow">慢速聽</button>${lv >= 2 ? '<button class="ghost" id="sub">看字幕</button>' : ''}<button class="pri" id="nx" disabled>下一句</button></div>`;
    const unveil = () => { $('#sv')?.classList.remove('veil'); $('#svh')?.remove(); $('#sub')?.remove(); };
    $('#sub') && ($('#sub').onclick = unveil);
    const pl = $('#pl'), res = $('#res'), nx = $('#nx');
    const play = r => { pl.classList.add('on'); say(it.en, r).finally(() => pl.classList.remove('on')); };
    pl.onclick = $('#again').onclick = () => play(rate); $('#slow').onclick = () => play(0.7); play(rate);
    speakBox($('#sp'), {
      label: '聽完後按麥克風，跟著念',
      kbd: true,
      onDone: t => {
        unveil();
        if (t === null) { selfRate(res, v => { best = v; nx.disabled = false; }); return; }
        if (!t) { res.innerHTML = `<p class="muted">沒聽到聲音，再試一次？</p>`; return; }
        const m = match(it.en, t); best = Math.max(best, m.score);
        const s = Math.round(m.score * 100);
        res.innerHTML = `<p class="sentence" style="font-size:20px">${markHtml(m)}</p><p class="big" style="font-size:26px;color:var(--coral2)">${s} 分</p><div id="coach"></div>`;
        coach($('#coach'), it.en, t, m);
        if (m.score < 0.5) addBook(it.en, it.zh);
        nx.disabled = false;
      }
    });
    nx.onclick = () => { sum += best; i++; step(); };
  };
  step();
}

// ───────── 念完給建議 ─────────
// 只能從「電腦聽成什麼字」推測哪裡沒念清楚，聽不到真正的口音和語調
const SOUND_TIPS = [
  [/th/i, 'th：舌尖輕輕放在上下牙齒中間送氣'],
  [/v/i, 'v：上排牙齒輕碰下唇，要有震動'],
  [/ed$/i, '字尾 ed：輕輕帶出來，不要吃掉'],
  [/^w?r|[bcdfgkpt]r/i, 'r：舌頭往後縮，不要碰到上顎'],
  [/l/i, 'l：舌尖頂住上排牙齒後面'],
  [/s$/i, '字尾 s：要發出聲音'],
  [/[tdkpg]$/i, '字尾子音：輕輕收出來'],
];
function coach(el, target, said, m, free) { // free：不是照著念，可能是換了說法
  const clean = w => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  const seen = new Set(), rows = [];
  m.marks.forEach(([w, ok, was]) => { const c = clean(w); if (!c || seen.has(c.toLowerCase()) || (ok && was === undefined)) return; seen.add(c.toLowerCase()); rows.push({ w: c, was: ok ? was : null, miss: !ok }); });
  rows.sort((a, b) => b.miss - a.miss); rows.splice(5);
  const missed = rows.map(r => r.w);
  const tipOf = w => SOUND_TIPS.find(([re]) => re.test(w))?.[1] || '慢慢念，每個音節都念出來';
  const hasDoubt = rows.some(r => !r.miss), hasMiss = rows.some(r => r.miss);
  const head = free ? '範例裡這幾個字沒聽到或不夠清楚，點一下聽慢速：' : hasMiss && hasDoubt ? '紅色的字沒聽到，橘色的字不夠清楚（系統是用猜的）。點一下聽慢速：' : hasDoubt ? '橘色的字不夠清楚（系統一開始聽成別的字，是用猜的才對）。點一下聽慢速：' : '這幾個字電腦沒聽清楚，點一下聽慢速：';
  el.innerHTML = `${rows.length ? `<div class="tip" style="text-align:start"><b>${head}</b>${rows.map((r, k) => `<div class="row" style="margin-top:8px;align-items:center"><button class="ghost" data-w="${k}" style="flex:none">🔊 ${esc(r.w)}</button>${dict ? `<button class="ghost" data-one="${k}" style="flex:none" aria-label="單獨念 ${esc(r.w)}">🎤</button>` : ''}<span class="muted" style="flex:1 1 100%">${r.was ? `<b class="w-doubt" style="text-decoration:none">聽起來像「${esc(r.was)}」</b>・` : ''}${esc(tipOf(r.w))}<span data-oneres="${k}"></span></span></div>`).join('')}${dict ? '<p class="muted" style="margin:8px 0 0">按 🎤 只念那一個字：單獨一個字時系統沒辦法靠前後文猜，最能看出有沒有念對。</p>' : ''}</div>`
    : `<p class="muted">每個字都聽得懂！下一步：模仿原音的快慢和高低起伏。</p>`}
    ${ai && missed.length ? `<button class="ghost" data-more>請 ${PN()} 給更細的建議</button><div class="tip" data-adv style="white-space:pre-wrap;text-align:start" hidden></div>` : ''}`;
  // 單獨念一個字：沒有前後文可以猜，聽成什麼就是什麼
  el.querySelectorAll('[data-one]').forEach(b => b.onclick = () => {
    const k = +b.dataset.one, w = rows[k].w, out = $(`[data-oneres="${k}"]`, el); let tm = null;
    if (Mic.on) { Mic.end(); return; }
    const done = html => { clearTimeout(tm); b.classList.remove('pri'); if (out) out.innerHTML = html; };
    const ok = Mic.begin({
      onText: t => { if (out) out.textContent = `　${t}`; },
      onEnd: t => {
        if (!t) return done('<br><span class="muted">沒聽到，再按一次 🎤</span>');
        const got = toks(t), want = toks(w);
        const hit = want.every(x => got.includes(x)), sure = hit && !(DOUBT?.text === t && want.some(x => DOUBT.map.has(x)));
        done(hit ? (sure ? '<br><b class="w-ok">✓ 單獨念也聽得出來</b>' : `<br><b class="w-doubt" style="text-decoration:none">△ 聽得出來，但系統猶豫了一下</b>`) : `<br><b class="w-miss" style="text-decoration:none">✗ 系統聽成「${esc(t)}」</b>，聽一次慢速再試`);
      },
      onErr: () => done('<br><span class="muted">麥克風沒啟動，再按一次</span>')
    });
    if (ok) { b.classList.add('pri'); if (out) out.innerHTML = '<br><span class="muted">請念這個字…</span>'; tm = setTimeout(() => Mic.end(), 5000); }
  });
  el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => say(missed[+b.dataset.w], 0.7));
  const more = $('[data-more]', el);
  if (more) more.onclick = async () => {
    const out = $('[data-adv]', el); more.disabled = true; out.hidden = false; out.textContent = `${petName()} 想一下…`;
    try {
      const r = await ai(`一位台灣的成人學英文，${free ? '照中文提示自己說英文，參考句是' : '跟讀這句'}："${target}"。語音辨識聽成："${said}"（辨識本身也可能出錯）。請根據兩者的差異，給最多 3 點發音建議，每點說哪個字、嘴巴怎麼擺、給一個好記的小撇步，最後一句鼓勵。簡短、少用音標和術語、只用純文字不要星號。${TW}`, { modelTier: 'quick', onText: x => { out.textContent = x.text; } });
      out.textContent = r.text;
    } catch (e) {
      if (e?.code === 'not_granted') { ai = null; out.textContent = '沒有開放問 Claude，先照上面的提示練。'; return; }
      out.textContent = '現在問不到，等一下再按一次。'; more.disabled = false;
    }
  };
}

// ───────── 3. 速度階梯 ─────────
const RUNGS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5];
function gLadder(c) {
  const lv = S.lv.L, ls = lesson();
  const tpool = ls ? wordsUpTo(ls.n, 4).map(x => ({ id: 'w:' + x.w, en: x.ex, zh: x.exzh })) : [];
  const pool = tpool.length >= 6 ? tpool : D.shadow.filter(x => x.lv === lv), items = tpool.length >= 6 ? shuffle(tpool).slice(0, 6) : pickFresh(pool, 6, 'L');
  let r = Math.max(0, RUNGS.findIndex(x => x >= S.speed - 0.001) - 1), best = S.speedBest, i = 0, right = 0;
  const lad = () => `<div class="ladder">${RUNGS.map((x, k) => `<i class="${k <= r ? 'lit' : ''} ${Math.abs(x - best) < 0.01 ? 'best' : ''}" style="height:${(k + 1) / RUNGS.length * 100}%"></i>`).join('')}</div><div class="ladlbl">${RUNGS.map(x => `<span>${x.toFixed(1)}</span>`).join('')}</div>`;
  const step = () => {
    if (i >= items.length) {
      S.speed = RUNGS[r]; S.speedBest = Math.max(S.speedBest, best);
      return c.done(right / items.length, `這次爬到 <b>${RUNGS[r].toFixed(1)} 倍速</b>，最高紀錄 ${S.speedBest.toFixed(1)} 倍`);
    }
    const it = items[i]; c.prog(i, items.length);
    const others = shuffle(pool.filter(x => x.id !== it.id && x.zh !== it.zh)).slice(0, 2).map(x => x.zh);
    const opts = shuffle([it.zh, ...others]);
    c.el.innerHTML = `${lad()}<p class="zh" style="margin-top:8px">現在速度 <b style="color:var(--coral2)">${RUNGS[r].toFixed(1)} 倍</b>：聽懂了嗎？選出意思。</p>
      <button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><div class="opts" id="op">${opts.map(o => `<button data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="fb"></div>`;
    const pl = $('#pl'), sp = RUNGS[r];
    const play = rr => { pl.classList.add('on'); say(it.en, rr).finally(() => pl.classList.remove('on')); };
    pl.onclick = () => play(sp); play(sp);
    c.el.querySelectorAll('#op button').forEach(btn => btn.onclick = () => {
      c.el.querySelectorAll('#op button').forEach(x => x.disabled = true);
      if (btn.dataset.o === it.zh) {
        btn.classList.add('right'); right++;
        if (r < RUNGS.length - 1) r++; best = Math.max(best, sp);
        $('#fb').innerHTML = `<div class="tip">答對！下一句升到 <b>${RUNGS[r].toFixed(1)} 倍速</b><br><span class="en">${esc(it.en)}</span></div>${nextBtn()}`;
      } else {
        btn.classList.add('wrong'); c.el.querySelector(`#op button[data-o="${CSS.escape(it.zh)}"]`)?.classList.add('right');
        if (r > 0) r--; addBook(it.en, it.zh);
        $('#fb').innerHTML = `<div class="tip">沒關係，看著句子慢慢再聽一次：<br><span class="sentence" style="font-size:20px">${esc(it.en)}</span></div>${nextBtn()}`;
        play(0.7);
      }
      $('#nx').onclick = () => { i++; step(); };
    });
  };
  step();
}

// ───────── 4. 偵探聽線索 ─────────
function gCase(c) {
  const ix = Math.min(S.episode, EPIS.length - 1), ep = EPIS[ix], cs = ep.cs, n = cs.episodes.length, rate = RATE(S.lv.L);
  let peek = false, answered = 0, right = 0, auto = false;
  c.prog(ep.ei, n); $('#cnt').textContent = `第 ${ep.ci + 1} 案・第 ${ep.ei + 1}／${n} 集`;
  const who = [...new Set(ep.lines.map(l => l.who))];
  const role = w => (cs.cast || []).find(x => x.name === w)?.zh || '';
  c.el.innerHTML = `<div class="card"><p class="muted" style="margin:0">第 ${ep.ci + 1} 案：${esc(cs.title)}</p><h3>${esc(ep.title)}</h3>${ep.ei === 0 ? `<p style="margin:6px 0 0">${esc(cs.intro)}</p>` : ''}</div>
    <div class="cast">${who.map(w => `<figure data-who="${esc(w)}">${castImg(w, cs.map)}<figcaption>${esc(w === 'Detective' ? '你（偵探）' : w)}${role(w) ? `<br><small>${esc(role(w))}</small>` : ''}</figcaption></figure>`).join('')}</div>
    <button class="playbtn" id="pl" aria-label="播放線索">${icon('play')}</button><p class="zh">按播放聽線索，誰在說話，誰的照片就會亮起來。不用每個字都懂，抓「誰、幾點、在哪」就好。</p>
    <div id="qs"></div>
    <details id="tr"><summary>偷看字幕（會少一顆星）</summary><div class="lines">${ep.lines.map(l => `<div class="ln">${castImg(l.who, cs.map)}<div><span class="who">${esc(l.who)}</span>${esc(l.text)}</div></div>`).join('')}</div></details><div id="fb"></div>`;
  const pl = $('#pl');
  const lit = i => c.el.querySelectorAll('.cast figure').forEach(f => f.classList.toggle('on', i >= 0 && f.dataset.who === ep.lines[i]?.who));
  const play = () => { pl.classList.add('on'); sayLines(ep.lines, rate, lit).finally(() => pl.classList.remove('on')); showQs(); };
  pl.onclick = play; play();
  $('#tr').ontoggle = () => { if ($('#tr').open && !auto) peek = true; };
  function showQs() {
    if ($('#qs').innerHTML) return;
    $('#qs').innerHTML = ep.qs.map((q, k) => {
      const opts = shuffle(q.opts.map((o, j) => ({ o, ok: j === (q.a ?? 0) })));
      return `<div class="card" style="margin-top:10px"><b>${k + 1}. ${esc(q.q)}</b><div class="opts">${opts.map(x => `<button data-q="${k}" data-ok="${x.ok ? 1 : 0}">${esc(x.o)}</button>`).join('')}</div></div>`;
    }).join('');
    c.el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => {
      c.el.querySelectorAll(`[data-q="${b.dataset.q}"]`).forEach(x => { x.disabled = true; if (x.dataset.ok === '1') x.classList.add('right'); });
      if (b.dataset.ok === '1') right++; else b.classList.add('wrong');
      if (++answered === ep.qs.length) {
        S.episode = Math.max(S.episode, ix + 1);
        auto = true; $('#tr').open = true;
        const last = ep.final || ep.ei === n - 1, nextE = EPIS[ix + 1];
        $('#fb').innerHTML = `<div class="tip">${last ? `<b>結案！</b>「${esc(cs.title)}」破案了。字幕已經打開，可以再聽一次真相。${nextE ? `<br>下一個案件：${esc(nextE.cs.title)}` : ''}` : `答對 ${right}／${ep.qs.length} 題。字幕已經打開，可以邊看邊再聽一次。`}</div>${nextBtn(last ? '完成結案' : '完成這一集')}`;
        $('#nx').onclick = () => c.done(right / ep.qs.length * (peek ? 0.75 : 1), last ? `你破了第 ${ep.ci + 1} 個案子！` : `下一集：${esc(nextE?.title || '')}`);
      }
    });
  }
}

// ───────── 5. 盲聽揭曉 ─────────
function gBlind(c) {
  const lv = S.lv.L, ls = lesson(), rate = RATE(lv);
  const wl = ls?.W.listen || [], wk = wl.length ? (ls.boss ? shuffle(wl)[0] : wl[ls.di <= 3 ? 0 : wl.length - 1]) : null;
  const it = wk ? { ...wk, a: 0 } : pickFresh(D.blind.filter(x => x.lv === lv), 1, 'b')[0];
  let plays = 0;
  c.prog(0, 2);
  c.el.innerHTML = `<p class="zh">先<b>不看字幕</b>聽一段，猜猜它在講什麼。可以重複聽。</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><div id="q"></div>`;
  const pl = $('#pl');
  pl.onclick = () => {
    plays++;
    pl.classList.add('on'); say(it.en, rate).finally(() => pl.classList.remove('on')); ask();
  };
  pl.onclick();
  function ask() {
    if ($('#q').innerHTML) return;
    const opts = shuffle(it.opts.map((o, j) => ({ o, ok: j === it.a })));
    $('#q').innerHTML = `<div class="card"><b>${esc(it.q)}</b><div class="opts">${opts.map(x => `<button data-ok="${x.ok ? 1 : 0}">${esc(x.o)}</button>`).join('')}</div></div>`;
    $('#q').querySelectorAll('button').forEach(b => b.onclick = () => {
      const ok = b.dataset.ok === '1';
      $('#q').querySelectorAll('button').forEach(x => { x.disabled = true; if (x.dataset.ok === '1') x.classList.add('right'); });
      if (!ok) b.classList.add('wrong');
      c.prog(1, 2); stopAudio();
      c.el.innerHTML = `<div class="tip" style="text-align:center">${ok ? '抓到大意了！' : '大意不太對，沒關係，現在看字幕再聽一次。'}</div>
        <div class="card" style="margin-top:12px"><h3>${esc(it.title)}</h3><p class="en" style="font-size:19px;line-height:1.5">${esc(it.en)}</p><p class="muted">${esc(it.zh)}</p></div>
        <div class="row" style="justify-content:center;margin-top:12px"><button class="blue" id="re">看著字幕再聽一次</button><button class="ghost" id="sl">慢速聽</button><button class="pri" id="nx">完成</button></div>`;
      $('#re').onclick = () => say(it.en, rate); $('#sl').onclick = () => say(it.en, 0.75);
      $('#nx').onclick = () => c.done(ok ? (plays === 1 ? 1 : 0.85) : 0.4);
    });
  }
}

// ───────── 6. 30 秒看圖說 ─────────
function gPic(c) {
  const lv = S.lv.S, p = todayPic();
  let left = 30, ticking = null, used = new Set();
  c.el.innerHTML = `<div id="sc">${pic(p.img, 'scene', p.title)}</div><p class="zh" style="margin-top:8px">按麥克風開始，30 秒內盡量用英文描述這張圖。說錯沒關係，多說就對了！</p>
    <div class="ring" id="tm">30</div><div class="chips" id="ch">${p.words.map(w => `<span class="chip" data-w="${esc(w)}">${esc(w)}</span>`).join('')}</div>
    <details style="margin-top:6px"><summary>好用的句型</summary><ul>${D.picFrames[lv].map(f => `<li class="en">${esc(f)}</li>`).join('')}</ul></details>
    <div id="sp"></div><div id="res"></div>`;
  const tm = $('#tm');
  const mark = t => { const low = ' ' + toks(t).join(' ') + ' '; p.words.forEach(w => { if (wordForms(w).some(f => low.includes(' ' + f + ' '))) used.add(w); }); c.el.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('used', used.has(x.dataset.w))); };
  const tick = () => { left = 30; tm.textContent = left; clearInterval(ticking); ticking = every(() => { left = Math.max(0, left - 1); tm.textContent = left; if (left <= 0) { clearInterval(ticking); if (Mic.on) Mic.end(); } }, 1000); };
  speakBox($('#sp'), {
    max: 31000, startLabel: '開始 30 秒', label: '按麥克風開始計時',
    onStart: tick, onText: mark, onFail: () => { clearInterval(ticking); left = 30; tm.textContent = left; },
    onDone: t => {
      clearInterval(ticking);
      if (t === null) {
        tick();
        $('#sp').innerHTML = `<p class="zh">計時中，大聲描述吧！</p><div class="row" style="justify-content:center"><button class="pri" id="fin">我說完了</button></div>`;
        $('#fin').onclick = () => { clearInterval(ticking); selfRate($('#sp'), v => result(null, v)); };
        return;
      }
      if (!t) { toast('沒聽到聲音，再按一次麥克風試試'); return; }
      mark(t); result(t);
    }
  });
  function result(t, self) {
    const n = t ? wc(t) : 0; const target = lv * 16 + 10;
    if (t && n > S.picBest) { S.picBest = n; toast(`新紀錄：${n} 個字！`); }
    const score = t ? Math.min(1, n / target + used.size * 0.03) : self;
    $('#res').innerHTML = `${t ? `<div class="card" style="margin-top:12px"><p class="big" style="font-size:24px;margin:0">你說了 ${n} 個字，用到 ${used.size} 個提示單字</p><p class="muted">目標：${target} 個字</p><p class="en">${esc(t)}</p></div>` : ''}
      <div class="tip"><b>示範說法</b><br><span class="en">${esc(p.model)}</span></div><div id="aif"></div>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="blue" id="hm">聽示範</button>${ai && t ? `<button class="ghost" id="fix">請 ${PN()} 幫我改得更好</button>` : ''}<button class="pri" id="nx">完成</button></div>`;
    $('#hm').onclick = () => say(p.model, 0.95);
    $('#fix') && ($('#fix').onclick = async () => {
      $('#fix').disabled = true; $('#aif').innerHTML = `<p class="muted">${PN()} 在想…</p>`; const g = gen;
      const r = await askJSON(`You are a kind English speaking coach for a Taiwanese adult learner (level ${LV[lv]}, roughly CEFR ${['', 'A2', 'B1', 'B2'][lv]}). The learner described a picture of: "${p.model}". Their speech-to-text transcript (may contain recognition errors) is: "${t}". Return JSON {"better":["2 natural sentences that improve what they tried to say, at their level"],"tip_zh":"一句溫暖具體的建議"}. ${TW}`);
      if (g !== gen) return;
      if (!r) { $('#aif').innerHTML = `<p class="muted">${PN()} 現在連不上，等一下再試。</p>`; $('#fix') && ($('#fix').disabled = false); return; }
      $('#aif').innerHTML = `<div class="tip"><b>可以這樣說</b><br>${(r.better || []).map(x => `<span class="en">${esc(x)}</span>`).join('<br>')}<br><span class="muted">${esc(r.tip_zh || '')}</span></div>`;
      (r.better || []).forEach(x => addBook(x, '看圖說：' + p.title));
    });
    $('#nx').onclick = () => { S.picIx++; c.done(score, t ? `說了 ${n} 個字` : ''); };
  }
}

// ───────── 7. 三句話日記 ─────────
const JFR = { 1: ["Today I ___.", "It was ___.", "Tomorrow I'm going to ___."], 2: ["Today I ___ because ___.", "The best part was ___.", "Tomorrow I want to ___."], 3: ["Something that happened today was ___.", "It made me feel ___ because ___.", "Next time, I'd like to ___."] };
function gJournal(c) {
  const lv = S.lv.S, fr = JFR[lv], lines = ['', '', ''];
  c.prog(0, 3);
  const jl = lesson();
  c.el.innerHTML = `<p class="zh">用三句英文說說你的今天。照著句型填空就好，簡單也沒關係。${jl?.day ? `<br>也可以聊聊今天的主題：<b>${esc(jl.day.scene)}</b>（真實經驗或想像都可以）` : ""}</p>
    ${fr.map((f, k) => `<div class="card" style="margin-top:10px"><b class="en">${k + 1}. ${esc(f)}</b><div id="j${k}"></div><input id="jt${k}" placeholder="說完會出現在這裡，可以修改" style="margin-top:6px"></div>`).join('')}
    <div class="card" style="margin-top:10px"><b>不會講？</b><p class="muted" style="margin:4px 0">${ai ? `用中文打你想說的，${PN()} 給你簡單的英文說法，聽完再自己念一次。` : '先試著用簡單的字繞個彎說，或用下面的救命句。'}</p>
      ${ai ? `<div class="row"><input id="zhq" placeholder="例如：今天主管臨時叫我加班"><button class="blue" id="zhgo">問 ${PN()}</button></div><div id="zha"></div>` : rescueHtml()}</div>
    <div id="fbk"></div><div class="row" style="justify-content:center;margin-top:12px">${ai ? `<button class="ghost" id="chk">請 ${PN()} 幫我檢查</button>` : ''}<button class="pri" id="nx">存進日記</button></div>`;
  fr.forEach((f, k) => {
    const inp = $('#jt' + k);
    inp.oninput = () => { lines[k] = inp.value.trim(); c.prog(Math.max(0, lines.filter(Boolean).length - 1), 3); };
    speakBox($('#j' + k), { type: true, uid: k, label: '按麥克風說這一句', onDone: t => { if (t) { inp.value = t; lines[k] = t; c.prog(Math.max(0, lines.filter(Boolean).length - 1), 3); } } });
  });
  $('#zhgo') && ($('#zhgo').onclick = async () => {
    const q = $('#zhq').value.trim(); if (!q) return;
    $('#zha').innerHTML = `<p class="muted">${PN()} 在想…</p>`; const g = gen;
    const r = await askJSON(`A Taiwanese adult learning English (level ${LV[lv]}, roughly CEFR ${['', 'A2', 'B1', 'B2'][lv]}) wants to say this in English for a spoken diary: "${q}". Return JSON {"en":"one natural, simple spoken English sentence at their level","note_zh":"一句簡短說明重點單字或句型"}. ${TW}`);
    if (g !== gen) return;
    if (!r?.en) { $('#zha').innerHTML = `<p class="muted">${PN()} 現在連不上，等一下再試。</p>`; return; }
    $('#zha').innerHTML = `<div class="tip"><span class="en" style="font-size:19px">${esc(r.en)}</span><br><span class="muted">${esc(r.note_zh || '')}</span><div class="row" style="margin-top:6px"><button class="blue" id="zhp">聽一次</button></div></div>`;
    $('#zhp').onclick = () => say(r.en, 0.9); say(r.en, 0.9); addBook(r.en, q);
  });
  $('#chk') && ($('#chk').onclick = async () => {
    const txt = lines.filter(Boolean); if (!txt.length) return toast('先說至少一句喔');
    $('#chk').disabled = true; $('#fbk').innerHTML = `<p class="muted">${PN()} 在看…</p>`; const g = gen;
    const r = await askJSON(`You are a warm English coach for a Taiwanese adult learner (level ${LV[lv]}). These are speech-to-text lines from their spoken diary (may contain recognition errors): ${JSON.stringify(txt)}. Return JSON {"fixed":["each line corrected to natural spoken English, keep their meaning"],"praise_zh":"一句具體的鼓勵","tip_zh":"一個最值得注意的小重點"}. ${TW}`);
    if (g !== gen) return;
    if (!r) { $('#fbk').innerHTML = `<p class="muted">${PN()} 現在連不上，等一下再試。</p>`; $('#chk').disabled = false; return; }
    $('#fbk').innerHTML = `<div class="tip"><b>${esc(r.praise_zh || '')}</b><br>${(r.fixed || []).map(x => `<span class="en">${esc(x)}</span>`).join('<br>')}<br><span class="muted">${esc(r.tip_zh || '')}</span></div>`;
    (r.fixed || []).forEach((x, k) => { if (x && txt[k] && match(x, txt[k]).score < 0.8) addBook(x, '日記修正'); });
  });
  $('#nx').onclick = () => {
    const txt = lines.filter(Boolean);
    if (!txt.length) return toast('先說至少一句喔');
    S.journal.push({ d: today(), lines: txt });
    c.done(txt.length / 3, `日記存好了（${txt.length} 句）`);
  };
}
const rescueHtml = () => `<ul style="margin:6px 0 0;padding-left:18px">${D.rescue.map(r => `<li><span class="en">${esc(r.en)}</span> <span class="muted">${esc(r.zh)}</span></li>`).join('')}</ul>`;

// ───────── 8. 5 秒快問快答 ─────────
function gQuick(c) {
  const lv = S.lv.S, rate = RATE(lv), ql = lesson(), secs = [0, 5, 4, 3][lv];
  const prevQ = ql ? C.slice(0, ql.wn - 1).flatMap(W => W.quick) : [];
  const items = ql?.W.quick?.length ? [...shuffle(ql.W.quick).slice(0, prevQ.length ? 5 : 6), ...shuffle(prevQ).slice(0, 1)] : pickFresh(D.quick.filter(x => x.lv === lv), 6, 'q');
  let i = 0, ok = 0;
  const step = () => {
    if (i >= items.length) return c.done(ok / items.length, `${items.length} 題有 ${ok} 題在 ${secs} 秒內開口並講完整`);
    const it = items[i]; c.prog(i, items.length);
    c.el.innerHTML = `<p class="zh">按「出題」聽問題，聽完後 <b>${secs} 秒內</b>按麥克風開口回答。${lv >= 2 ? '至少講 3 個字才算過。' : '不用完美，先開口！'}</p>
      <div class="row" style="justify-content:center"><button class="pri" id="ask">出題</button></div><div id="qa"></div>`;
    $('#ask').onclick = async () => {
      $('#ask').disabled = true; $('#qa').innerHTML = `<p class="ring">…</p>`;
      const g = gen;
      await say(it.q, rate);
      if (g !== gen) return;
      let left = secs, started = false, t = null;
      $('#qa').innerHTML = `<p class="ring" id="cd">${secs}</p>${lv === 1 ? `<p class="sentence">${esc(it.q)}</p>` : ''}<div id="sp"></div><div id="res"></div>`;
      const count = () => { clearInterval(t); t = every(() => { if (started) return; left--; $('#cd') && ($('#cd').textContent = left); if (left <= 0) { clearInterval(t); timeout(); } }, 1000); };
      count();
      const retry = () => { if (!started) return; started = false; left = secs; $('#cd') && ($('#cd').textContent = left); count(); };
      speakBox($('#sp'), {
        max: 10000, startLabel: '我回答了',
        onStart: () => { if (left > 0) { started = true; clearInterval(t); $('#cd').textContent = '說吧！'; } },
        onFail: retry,
        onDone: txt => {
          if (!started && left <= 0) return;
          if (txt === '') { toast('沒聽到聲音，再按一次麥克風試試'); return retry(); } // 沒出聲不能算答到
          reveal(true, txt);
        }
      });
      function timeout() { Mic.cancel(); addBook(it.a.includes('___') ? it.q : it.a, '回答：' + it.q); reveal(false); }
      function reveal(inTime, txt) {
        const short = inTime && lv >= 2 && txt && wc(txt) < 3;
        if (inTime && !short) ok++;
        $('#qa').innerHTML = `<div class="tip" style="text-align:center">${short ? '開口了！但太短，下次講完整一句。' : inTime ? `有在 ${secs} 秒內開口，很好！` : '時間到！沒關係，看一下可以怎麼答。'}</div>
          <div class="card" style="margin-top:10px"><p class="muted" style="margin:0">問題</p><p class="en" style="font-size:20px">${esc(it.q)}</p>
          ${txt ? `<p class="muted" style="margin:0">你說</p><p class="en">${esc(txt)}</p>` : ''}<p class="muted" style="margin:0">可以這樣答</p><p class="en" style="font-size:20px;color:var(--coral2)">${esc(it.a)}</p>
          <button class="blue" id="hear">聽示範，跟著念</button></div>${nextBtn()}`;
        $('#hear').onclick = () => say(it.a.split(' / ')[0].replace('___', 'Lisa'), 0.9);
        $('#nx').onclick = () => { i++; step(); };
      }
    };
  };
  step();
}

// ───────── 9. 任務對話 ─────────
function gMission(c) {
  const lv = S.lv.S;
  let m = todayMission(), scripted = !ai, fails = 0;
  let turn = 0, hintLv = 0, scores = [], hints = null, hist = [], busy = false, idle = null;
  const maxTurns = m.boss ? 14 : 8;
  c.el.innerHTML = `<div class="card"><b>任務：</b><span id="goal">${esc(m.goal)}</span><p class="muted" style="margin:4px 0 0">卡住就按「救命」，提示會一層一層出現。</p></div>
    <div class="mstage">${pic(m.img, '', m.title)}<p class="say" id="say" aria-live="polite">…</p></div>
    <details class="log"><summary>對話紀錄</summary><div id="chat"></div></details><div id="hint" class="hints"></div>
    <div class="row" style="justify-content:center;margin-top:8px"><button class="ghost" id="sos">救命（提示）</button><button class="ghost" id="rep">再聽一次</button></div>
    <div id="sp"></div><details><summary>救命句</summary>${rescueHtml()}</details>`;
  const chat = $('#chat');
  const bubble = (who, txt, fb) => { const d = document.createElement('div'); d.className = 'bubble ' + who; d.textContent = txt; if (fb) { const s = document.createElement('span'); s.className = 'fb'; s.textContent = fb; d.appendChild(s); } chat.appendChild(d); d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return d; };
  let lastNpc = '';
  const npc = txt => { lastNpc = txt; hist.push({ who: 'npc', text: txt }); bubble('npc', txt); $('#say').textContent = txt; const g = gen; say(txt, [0, 0.9, 1, 1.15][lv]).finally(() => { if (g !== gen) return; clearTimeout(idle); idle = later(() => { if (hintLv === 0 && !Mic.on) showHint(1); }, 7000); }); };
  $('#rep').onclick = () => lastNpc && say(lastNpc, 0.8);
  $('#sos').onclick = () => showHint(Math.min(3, hintLv + 1));
  function showHint(n) {
    if (!hints) return; hintLv = Math.max(hintLv, n);
    const h = [];
    if (hintLv >= 1) h.push(`<div class="tip"><b>關鍵字</b> ${(hints.keys || []).map(k => `<span class="chip">${esc(k)}</span>`).join(' ')}</div>`);
    if (hintLv >= 2) h.push(`<div class="tip"><b>句子開頭</b> <span class="en">${esc(hints.starter || '')}</span></div>`);
    if (hintLv >= 3) h.push(`<div class="tip"><b>完整句子</b> <span class="en">${esc(hints.full || '')}</span>（聽一次，再自己說）</div>`);
    $('#hint').innerHTML = h.join('');
    if (n === 3 && hints.full) say(hints.full, 0.85);
  }
  const setHints = h => { hints = h; hintLv = 0; $('#hint').innerHTML = ''; };
  // 連不上 Otto 時，改用寫好的劇本，任務才走得完
  function toScript() {
    const list = D.missions.filter(x => x.script); if (!list.length) return false;
    m = list[S.missionIx % list.length]; scripted = true; turn = 0;
    $('#goal').textContent = m.goal; const im = c.el.querySelector('.mstage img'); if (im) { im.src = `img/${m.img}.webp`; im.alt = m.title; }
    toast(`現在連不上 ${petName()}，改用練習劇本`);
    setHints(scriptHints(m.script[0])); npc(m.script[0].npc); return true;
  }
  const mic = () => speakBox($('#sp'), { type: true, uid: 'm', label: '按麥克風回答', onStart: () => clearTimeout(idle), onDone: reply });
  async function reply(txt) {
    if (busy) { toast(`${petName()} 還在想，等他回完再說一次`); return; }
    if (txt === null) txt = hints?.full || '(spoke aloud)';
    if (!txt || !txt.trim()) { toast('沒聽到聲音，再說一次'); return; }
    clearTimeout(idle);
    const meB = bubble('me', txt); hist.push({ who: 'me', text: txt });
    const ts = [1, 0.85, 0.7, 0.5][hintLv];
    if (scripted) {
      const st = m.script[turn]; const low = ' ' + toks(txt).join(' ') + ' ';
      const pass = st.need.some(w => low.includes(' ' + toks(w).join(' ') + ' ')) || wc(txt) >= 4;
      if (!pass) { npc('Sorry, could you say that again?'); showHint(Math.min(3, hintLv + 1)); return; }
      scores.push(ts); turn++;
      if (turn >= m.script.length) return end(m.end);
      setHints(scriptHints(m.script[turn])); npc(m.script[turn].npc); return;
    }
    busy = true; const wait = bubble('npc', '…'); $('#say').textContent = '…'; const g = gen;
    const r = await askJSON(`You are role-playing as ${m.role} in an English speaking practice game for a Taiwanese adult learner (level ${LV[lv]}, roughly CEFR ${['', 'A2', 'B1', 'B2'][lv]}).
Scenario goal for the learner: ${m.goalEn}
Conversation so far (learner lines are speech-to-text and may contain recognition errors; be forgiving):
${hist.map(h => (h.who === 'npc' ? 'You: ' : 'Learner: ') + h.text).join('\n')}
Reply in character with 1–2 short, natural sentences at the learner's level, keep the conversation moving toward the goal, and never switch to Chinese in "reply". ${STYLE(lv)}
Return JSON {"reply":"...","goal_done":true or false,"feedback_zh":"如果學習者最後一句有明顯錯誤，用一句溫和的話說明；沒有就空字串","better_en":"學習者最後一句更自然的說法；已經很好就空字串","hints":{"keys":["2-3 English keywords for the learner's next line"],"starter":"the first half of a possible next line","full":"one complete natural next line for the learner"}}. ${TW}`);
    if (g !== gen) return;
    wait.remove(); busy = false;
    if (!r?.reply) {
      hist.pop(); meB.remove(); $('#say').textContent = lastNpc;
      if ((!ai || ++fails >= 2) && toScript()) return;
      toast(`${petName()} 現在連不上，再說一次試試`); return;
    }
    fails = 0;
    scores.push(ts); turn++;
    if (r.feedback_zh || r.better_en) { const s = document.createElement('span'); s.className = 'fb'; s.textContent = [r.feedback_zh, r.better_en ? '→ ' + r.better_en : ''].filter(Boolean).join(' '); meB.appendChild(s); if (r.better_en) addBook(r.better_en, '任務對話：' + m.title); }
    if (r.goal_done || turn >= maxTurns) return end(r.reply, !r.goal_done);
    setHints(r.hints); npc(r.reply);
  }
  const scriptHints = st => ({ keys: st.keys, starter: st.starter, full: st.full });
  function end(last, unfinished) {
    clearTimeout(idle); Mic.cancel(); hints = null; bubble('npc', last); $('#say').textContent = last; say(last, 0.95);
    $('#sp').innerHTML = `<div class="tip" style="text-align:center">${unfinished ? '時間到，今天先練到這裡！' : '<b>任務完成！</b>'}</div>${nextBtn('結束任務')}`;
    $('#hint').innerHTML = '';
    $('#nx').onclick = () => { S.missionIx++; c.done(scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length * (unfinished ? 0.8 : 1) : 0.5, `完成「${esc(m.title)}」`); };
  }
  (async () => {
    mic();
    if (scripted || m.script) { setHints(scriptHints(m.script[0])); npc(m.script[0].npc); return; }
    const wait = bubble('npc', '…'), g = gen;
    const r = await askJSON(`You are role-playing as ${m.role} in an English speaking practice game for a Taiwanese adult learner (level ${LV[lv]}). Scenario goal for the learner: ${m.goalEn} ${STYLE(lv)} Start the conversation with one short, natural opening line in character. Return JSON {"reply":"your opening line","hints":{"keys":["2-3 English keywords for the learner's first line"],"starter":"the first half of a possible first line","full":"one complete natural first line for the learner"}}. ${TW}`);
    if (g !== gen) return;
    wait.remove();
    if (!r?.reply) { if (!toScript()) $('#sp').innerHTML = `<p class="muted">${PN()} 現在連不上，等一下再回來試試。</p>`; return; }
    setHints(r.hints); npc(r.reply);
  })();
}

// ───────── 單字暖身 ─────────
function gVocab(c) {
  const ls = lesson(), words = ls?.day?.words || [];
  if (!words.length) { c.el.innerHTML = '<p class="zh">今天沒有新單字。</p>'; return later(() => c.done(1), 600); }
  const N = words.length + 3, lvL = S.lv.L, exRate = [0, 0.9, 1, 1.1][lvL], known = new Set(); let i = 0;
  const step = () => {
    if (i >= words.length) return quiz();
    const x = words[i]; c.prog(i, N);
    c.el.innerHTML = `${dayImg(ls) ? pic(dayImg(ls), 'daypic small', ls.day.scene) : ''}<p class="zh">今天的場景：<b>${esc(ls.day.scene)}</b>　先聽，再跟著說</p>
      <div class="wcard"><p class="word en">${esc(x.w)}</p><p class="zh${lvL >= 3 ? ' veil' : ''}" id="wzh" style="font-size:19px;margin:0 0 8px">${esc(x.zh)}</p><button class="ghost" id="pw">再聽一次</button></div>
      <div class="tip"><span class="${lvL >= 2 ? 'veil' : ''}" id="exv"><span class="en" style="font-size:19px">${hl(x.ex, x.w)}</span><br><span class="muted">${esc(x.exzh)}</span></span><br><button class="ghost" id="pe" style="margin-top:6px;min-height:38px">聽例句</button>${lvL >= 2 ? '<button class="ghost" id="sub" style="margin:6px 0 0 6px;min-height:38px">看字幕</button>' : ''}</div>
      <div id="sp"></div><div id="res" style="text-align:center"></div>
      <div class="row" style="justify-content:center;margin-top:14px"><button class="ghost" id="know">我已經會了，跳過</button><button class="pri" id="nx">${i === words.length - 1 ? '小測驗' : '下一個字'}</button></div>`;
    const unveil = () => { $('#wzh')?.classList.remove('veil'); $('#exv')?.classList.remove('veil'); $('#sub')?.remove(); };
    let tapped = false; // 自己按了播放，就不要再自動接著念例句蓋掉
    $('#pw').onclick = () => { tapped = true; say(x.w, 0.8); }; $('#pe').onclick = () => { tapped = true; say(x.ex, exRate); }; $('#sub') && ($('#sub').onclick = unveil);
    $('#know').onclick = () => { known.add(x.w); S.vocab[x.w] = { box: 2, due: addDays(today(), BOX[2]) }; save(); i++; step(); };
    (async () => { const first = say(x.w, 0.85), g = sayGen; await first; if (!tapped && g === sayGen && words[i] === x && $('#exv')) await say(x.ex, exRate); })(); // 按了麥克風或離開就不念例句
    speakBox($('#sp'), { label: '按麥克風，說出這個字或整句例句', onDone: t => {
      unveil();
      if (t === null) { $('#res').innerHTML = '<p class="zh">好，記下來了</p>'; return; }
      if (!t) { $('#res').innerHTML = '<p class="muted">沒聽到聲音，再試一次？</p>'; return; }
      const ok = (' ' + toks(t).join(' ') + ' ').includes(' ' + toks(x.w).join(' ') + ' ');
      $('#res').innerHTML = ok ? '<p class="w-ok" style="font-size:18px">說得很清楚！</p>' : `<p class="muted">電腦聽到「${esc(t)}」，再聽一次、再說一次看看？</p>`;
    } });
    $('#nx').onclick = () => { addVocab(x.w); save(); i++; step(); };
  };
  const quiz = () => {
    const qs = shuffle(words.filter(y => !known.has(y.w))).slice(0, 3); let k = 0, right = 0;
    const note = `今天學了 ${words.length - known.size} 個新單字${known.size ? `，另外 ${known.size} 個你已經會了` : ''}`;
    if (!qs.length) { save(); return c.done(1, note); }
    const q = () => {
      if (k >= qs.length) { save(); return c.done(right / qs.length, note + '，明天會再考你一次'); }
      const x = qs[k]; c.prog(words.length + k, N);
      const opts = shuffle([x.zh, ...shuffle(words.filter(y => y !== x && y.zh !== x.zh)).slice(0, 3).map(y => y.zh)]);
      c.el.innerHTML = `<p class="zh">小測驗：聽到的單字是什麼意思？</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><div class="opts" id="op">${opts.map(o => `<button data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="fb"></div>`;
      const play = () => say(x.w, 0.9); $('#pl').onclick = play; play();
      c.el.querySelectorAll('#op button').forEach(b => b.onclick = () => {
        c.el.querySelectorAll('#op button').forEach(z => { z.disabled = true; if (z.dataset.o === x.zh) z.classList.add('right'); });
        if (b.dataset.o === x.zh) right++; else b.classList.add('wrong');
        $('#fb').innerHTML = `<div class="tip"><b class="en">${esc(x.w)}</b>　${esc(x.zh)}</div>${nextBtn()}`;
        $('#nx').onclick = () => { k++; q(); };
      });
    };
    q();
  };
  step();
}

// ───────── 抓字：在整句話裡聽出單字 ─────────
function gCatch(c) {
  const ls = lesson(); if (!ls) return gLadder(c);
  const pool = ls.boss ? ls.W.days.flatMap(d => d.words) : wordsUpTo(ls.n, 3);
  const dueW = Object.keys(S.vocab).filter(w => S.vocab[w].due <= today() && WMAP[w]).map(w => WMAP[w]);
  const items = [...shuffle(dueW).slice(0, 2), ...shuffle(pool)].filter((x, j, a) => a.findIndex(y => y.w === x.w) === j).slice(0, 6);
  const rate = RATE(S.lv.L), hard = S.lv.L >= 2; let i = 0, right = 0;
  const step = () => {
    if (i >= items.length) return c.done(right / items.length, `${items.length} 句裡抓到 ${right} 個字`);
    const x = items[i]; c.prog(i, items.length);
    const others = shuffle([...pool, ...ls.W.days.flatMap(d => d.words)].filter(y => y.w !== x.w && !x.ex.toLowerCase().includes(y.w.toLowerCase()))).filter((y, j, a) => a.findIndex(z => z.w === y.w) === j).slice(0, hard ? 5 : 3).map(y => y.w);
    const opts = shuffle([x.w, ...others]);
    c.el.innerHTML = `<p class="zh">聽一整句（正常速度），句子裡藏著下面哪一個字？</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button>
      <div class="opts" id="op">${opts.map(o => `<button class="en" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="fb"></div>`;
    const pl = $('#pl'); const play = r => { pl.classList.add('on'); say(x.ex, r).finally(() => pl.classList.remove('on')); };
    pl.onclick = () => play(rate); play(rate);
    c.el.querySelectorAll('#op button').forEach(b => b.onclick = () => {
      c.el.querySelectorAll('#op button').forEach(z => { z.disabled = true; if (z.dataset.o === x.w) z.classList.add('right'); });
      const ok = b.dataset.o === x.w;
      if (ok) right++; else { b.classList.add('wrong'); addVocab(x.w); S.vocab[x.w].box = 0; S.vocab[x.w].due = addDays(today(), 1); play(0.75); }
      $('#fb').innerHTML = `<div class="tip">${ok ? '抓到了！' : '放慢再聽一次，注意黃色的字：'}<br><span class="en" style="font-size:19px">${hl(x.ex, x.w)}</span><br><span class="muted">${esc(x.exzh)}</span></div>${nextBtn()}`;
      $('#nx').onclick = () => { i++; step(); };
    });
  };
  step();
}

// ───────── 新玩法的題目：優先出這週主題的 ─────────
function weekItems(id, n) {
  const all = EX[id] || [], wn = lesson()?.wn, week = all.filter(x => x.w === wn);
  return pickFresh(week.length >= n ? week : all, n, id);
}
// 說完之後的處理：有辨識到字就比對，不能辨識就請你自己評
function judge(el, target, said, cb) {
  if (said === null) return selfRate(el, cb);
  const r = match(target, said);
  el.innerHTML = `<p class="heard">你說的：${esc(said)}</p><div></div>`;
  coach(el.lastElementChild, target, said, r, true);
  cb(r.score >= 0.8 ? 1 : r.score);
}

// ───────── 抓錯字 ─────────
function gTypo(c) {
  const items = weekItems('typo', 8), rate = RATE(S.lv.L);
  let i = 0, right = 0;
  const step = () => {
    if (i >= items.length) return c.done(right / items.length, `${items.length} 題抓到 ${right} 題`);
    const it = items[i]; c.prog(i, items.length);
    const words = it.said.split(' '), at = words.findIndex(w => w.replace(/[^A-Za-z0-9'-]/g, '') === it.from);
    const shown = words.map((w, k) => k === at ? w.replace(it.from, it.shown) : w);
    c.el.innerHTML = `<p class="zh">聽一聽，哪個字跟你聽到的不一樣？點它。</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button>
      <p class="muted" style="text-align:center;margin:6px 0">按播放可以重複聽</p>
      <div class="words">${shown.map((w, k) => `<button data-k="${k}">${esc(w)}</button>`).join('')}</div><div id="fb"></div>`;
    const pl = $('#pl');
    const play = r => { pl.classList.add('on'); say(it.said, r).finally(() => pl.classList.remove('on')); };
    pl.onclick = () => play(rate); play(rate);
    c.el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      const ok = +b.dataset.k === at;
      c.el.querySelectorAll('[data-k]').forEach(x => { x.disabled = true; if (+x.dataset.k === at) x.classList.add('right'); });
      if (ok) right++; else { b.classList.add('wrong'); addBook(it.said, it.zh); }
      pl.onclick = () => play(0.85);
      $('#fb').innerHTML = `<div class="tip">${ok ? '抓到了！' : '差一點。'}聽到的是 <b>${esc(it.from)}</b>，不是 ${esc(it.shown)}。<br><span class="en">${esc(it.said)}</span><br>${esc(it.zh)}</div>${nextBtn()}`;
      $('#nx').onclick = () => { i++; step(); };
    });
  };
  step();
}

// ───────── 配音員 ─────────
function gDub(c) {
  const it = weekItems('dub', 1)[0], rate = RATE(S.lv.L), turns = it.lines.filter(l => l.who === 'You').length;
  let i = 0, n = 0, total = 0;
  c.el.innerHTML = `<div class="card"><b>${esc(it.title)}</b><p class="muted" style="margin:4px 0 0">對方是 ${esc(it.who)}，換你的時候照中文提示用英文接話。</p></div><div id="chat"></div><div id="act"></div>`;
  const chat = $('#chat'), act = $('#act');
  const bubble = (who, html) => { const d = document.createElement('div'); d.className = 'bubble ' + who; d.innerHTML = html; chat.appendChild(d); d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return d; };
  const step = () => {
    if (i >= it.lines.length) {
      act.innerHTML = `<div class="tip" style="text-align:center">這段配完了！</div>${nextBtn('結束')}`;
      $('#nx').onclick = () => c.done(total / turns, `配音「${esc(it.title)}」`);
      return;
    }
    const l = it.lines[i]; c.prog(i, it.lines.length);
    if (l.who !== 'You') {
      const b = bubble('npc', `<span class="en" hidden>${esc(l.en)}</span><button class="ghost" data-sub>看字幕</button> <button class="ghost" data-re>再聽</button>`);
      $('[data-sub]', b).onclick = e => { $('.en', b).hidden = false; e.currentTarget.remove(); };
      $('[data-re]', b).onclick = () => say(l.en, rate * 0.85);
      act.innerHTML = `<p class="zh">聽對方說…</p>${nextBtn('換我')}`;
      $('#nx').onclick = () => { stopAudio(); i++; step(); };
      say(l.en, rate);
      return;
    }
    let helped = false;
    act.innerHTML = `<div class="tip">換你：<b>${esc(l.zh)}</b></div><button class="ghost" id="peek">偷看英文</button><p class="en" id="ans" hidden>${esc(l.en)}</p><div id="sp"></div>`;
    $('#peek').onclick = () => { helped = true; $('#ans').hidden = false; $('#peek').remove(); };
    speakBox($('#sp'), {
      max: 15000,
      kbd: true,
      onDone: said => {
        if (said === '') return toast('沒聽到聲音，再說一次');
        $('#ans').hidden = false; $('#peek')?.remove(); say(l.en, rate);
        judge($('#sp'), l.en, said, score => {
          if (n > i) return; n = i + 1; // 重錄不重複計分
          total += score * (helped ? 0.6 : 1);
          if (score < 0.8) addBook(l.en, l.zh);
          $('#sp').insertAdjacentHTML('beforeend', nextBtn('繼續'));
          $('#nx').onclick = () => { stopAudio(); bubble('me', esc(l.en)); i++; step(); };
        });
      }
    });
  };
  step();
}

// ───────── 傳話筒 ─────────
function gRelay(c) {
  const it = weekItems('relay', 1)[0], rate = RATE(S.lv.L), story = it.story.join(' ');
  let finished = false;
  c.prog(0, 1);
  c.el.innerHTML = `<p class="zh">聽一個小故事，再用自己的話講給朋友聽。不用一字不差。</p><button class="playbtn" id="pl" aria-label="播放故事">${icon('play')}</button>
    <p class="muted" style="text-align:center;margin:6px 0">按播放可以重複聽</p>${nextBtn('換我講')}<div id="sp"></div><div id="res"></div>`;
  const pl = $('#pl');
  const play = () => { pl.classList.add('on'); say(story, rate).finally(() => pl.classList.remove('on')); };
  pl.onclick = play; play();
  const reveal = () => `<div class="tip"><b>故事原文</b>${it.story.map((x, k) => `<br><span class="en">${esc(x)}</span><br><span class="muted">${esc(it.zh[k])}</span>`).join('')}</div><div class="tip"><b>可以這樣轉述</b><br><span class="en">${esc(it.model)}</span></div>`;
  const end = hits => {
    if (finished) return; finished = true;
    const k = hits.filter(Boolean).length;
    $('#res').innerHTML = `<div class="tip">重點講到 <b>${k}／${it.points.length}</b><br>${it.points.map((p, j) => `${hits[j] ? '✓' : '✗'} ${esc(p.zh)}`).join('<br>')}</div>${reveal()}<div class="row" style="justify-content:center;margin-top:12px"><button id="mo">聽示範</button><button class="pri" id="fin">完成</button></div>`;
    $('#mo').onclick = () => say(it.model, rate * 0.9);
    $('#fin').onclick = () => c.done(k / it.points.length, `轉述「${esc(it.title)}」，講到 ${k} 個重點`);
  };
  // 不能辨識聲音時，自己勾選講到了哪些重點
  const selfCheck = () => {
    $('#res').innerHTML = `<div class="tip">剛剛哪些重點你有講到？<br>${it.points.map((p, j) => `<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-p="${j}" style="width:22px;height:22px"> ${esc(p.zh)}</label>`).join('')}</div>${nextBtn('看答案')}`;
    $('#res #nx').onclick = () => end([...$('#res').querySelectorAll('[data-p]')].map(x => x.checked));
  };
  $('#nx').onclick = () => {
    stopAudio(); $('#nx').parentElement.remove(); $('#pl').disabled = true;
    speakBox($('#sp'), {
      max: 45000,
      onDone: said => {
        if (said === '') return toast('沒聽到聲音，再說一次');
        if (said === null) { $('#sp').innerHTML = ''; return selfCheck(); }
        const low = ' ' + toks(said).join(' ') + ' ';
        end(it.points.map(p => p.keys.some(w => low.includes(' ' + toks(w).join(' ') + ' '))));
      }
    });
  };
}

// ───────── 句型變身 ─────────
function gMorph(c) {
  const sets = weekItems('morph', 2), rate = RATE(S.lv.L), list = sets.flatMap(x => x.steps.map((st, k) => ({ ...st, set: x, k, prev: k ? x.steps[k - 1].answer : x.base })));
  let i = 0, total = 0, ticking = null;
  const step = () => {
    clearInterval(ticking);
    if (i >= list.length) return c.done(total / list.length, `變身 ${list.length} 句`);
    const it = list[i]; c.prog(i, list.length); let left = 8, scored = false;
    c.el.innerHTML = `<p class="zh">${it.k ? '接著上一句改' : '新的句子，先聽再改'}</p><p class="sentence">${esc(it.prev)}</p>${it.k ? '' : `<p class="zh">${esc(it.set.basezh)}</p>`}
      <div class="tip" style="text-align:center;font-size:20px"><b>${esc(it.cue)}</b></div><div class="ring" id="tm">8</div><div id="sp"></div><div id="res"></div>`;
    if (!it.k) say(it.prev, rate);
    ticking = every(() => { left = Math.max(0, left - 1); $('#tm') && ($('#tm').textContent = left); if (!left) clearInterval(ticking); }, 1000);
    speakBox($('#sp'), {
      max: 15000,
      onDone: said => {
        if (said === '') return toast('沒聽到聲音，再說一次');
        clearInterval(ticking); if (scored) return;
        const best = said === null ? null : Math.max(...[it.answer, ...(it.alt || [])].map(a => match(a, said).score));
        const show = score => {
          if (scored) return; scored = true;
          total += score; if (score < 0.8) addBook(it.answer, it.cue);
          $('#res').insertAdjacentHTML('beforeend', nextBtn('下一句'));
          $('#nx').onclick = () => { stopAudio(); i++; step(); };
        };
        $('#res').innerHTML = `<div class="tip"><span class="en">${esc(it.answer)}</span></div>`;
        say(it.answer, rate);
        if (said === null) return selfRate($('#sp'), show);
        $('#sp').innerHTML = `<p class="heard">你說的：${esc(said)}</p>`;
        show(best >= 0.9 ? 1 : best >= 0.7 ? 0.6 : 0);
      }
    });
  };
  step();
}

// ───────── 聊天題目卡（複製到 ChatGPT 語音模式）─────────
// 題目卡用課程當天的場景（即使這台裝置沒有 Otto 也一樣）
const topicScene = ls => ls?.day?.mission ? { title: ls.day.scene, ...ls.day.mission } : todayMission();
function topicText() {
  const ls = lesson(), m = topicScene(ls), ph = ls?.day?.phrases || ls?.W?.days?.slice(0, 2).flatMap(d => d.phrases) || [];
  return [`Let's practice spoken English. I'm a traveler from Taiwan.`, `You are ${m.role}.`, `My goal: ${m.goalEn}`,
    `Speak in short, natural sentences, one turn at a time, and wait for my answer.`,
    ph.length ? `Help me use these sentences: ${ph.map(p => p.en).join(' / ')}` : '',
    `If I make a mistake, explain it briefly in Traditional Chinese (Taiwan), then continue the role-play. You start.`].filter(Boolean).join('\n');
}
function showTopic() {
  const m = topicScene(lesson()), text = topicText();
  modal(`<h2>今天聊：${esc(m.title)}</h2><p class="muted">${esc(m.goal)}</p>
    <textarea id="tt" readonly rows="8" style="width:100%">${esc(text)}</textarea>
    <p class="muted">1. 按「複製」　2. 打開 ChatGPT，貼上送出　3. 按語音按鈕開始聊</p>
    <div class="row"><button class="pri" id="cp">複製</button><a href="https://chatgpt.com" target="_blank" rel="noopener">打開 ChatGPT</a><button class="ghost" id="cl">關閉</button></div>`);
  $('#cp').onclick = async () => {
    try { await navigator.clipboard.writeText(text); toast('複製好了'); }
    catch (e) { $('#tt').focus(); $('#tt').select(); toast('請長按文字框自己複製'); }
  };
  $('#cl').onclick = closeModal;
}

// ───────── 問 Otto：點畫面上看不懂的句子，用中文解釋 ─────────
function screenSentences() {
  const out = [];
  document.querySelectorAll('#app .en, #app .sentence, #app .bubble').forEach(el => {
    if (!el.offsetParent || el.closest('.veil') || el.querySelector('.veil, .en')) return;
    const c = el.cloneNode(true);
    c.querySelectorAll('input, textarea').forEach(x => x.replaceWith(' ____ '));
    c.querySelectorAll('button, small, [hidden]').forEach(x => x.remove());
    const t = c.textContent.replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{2}/.test(t) && !out.includes(t)) out.push(t);
  });
  return out.slice(0, 12);
}
// 問不到 Claude 時（例如網頁版）：先用課程裡現成的中文意思回答
function localAnswer(q) {
  const norm = s => toks(s).join(' ');
  const nq = norm(q), pad = ' ' + nq + ' ', out = [];
  if (!nq) return out;
  let whole = ZHMAP.get(q.trim().toLowerCase());
  const part = [];
  if (!whole) for (const [en, zh] of ZHMAP) {
    const n = norm(en);
    if (n === nq) { whole = zh; break; }
    if (n.length >= 8 && pad.includes(' ' + n + ' ')) part.push([en, zh]);
  }
  if (whole) out.push('意思：' + whole);
  else part.sort((a, b) => b[0].length - a[0].length).slice(0, 2).forEach(([en, zh]) => out.push(`${ZHEN.get(en) || en}\n→ ${zh}`));
  Object.values(WMAP).filter(x => x.zh && pad.includes(' ' + norm(x.w) + ' '))
    .sort((a, b) => b.w.length - a.w.length).slice(0, 4)
    .forEach(x => out.push(`${x.w}：${x.zh}${x.ex ? `\n例：${x.ex}${x.exzh ? `（${x.exzh}）` : ''}` : ''}`));
  return out;
}
let askStop = null;
function askOtto() {
  stopAudio();
  const list = screenSentences();
  modal(`<h2>問 ${PN()}</h2>
    ${list.length ? `<p class="muted">點 🔊 聽，點句子問意思：</p><div class="asklist">${list.map((t, i) => `<div class="askrow"><button class="ghost" data-h="${i}" aria-label="聽這句">🔊</button><button class="ghost" data-q="${i}">${esc(t)}</button></div>`).join('')}</div>` : ''}
    <textarea id="aq" rows="2" style="width:100%;margin-top:10px" placeholder="或自己打問題，例如：for ages 是什麼意思？"></textarea>
    <div class="row" style="margin-top:8px"><button class="pri" id="asend">問</button><button class="ghost" id="cl">關閉</button></div>
    <div id="aans" class="tip" style="white-space:pre-wrap" hidden></div>`);
  $('#cl').onclick = () => { askStop?.abort(); closeModal(); };
  $('#asend').onclick = () => { const q = $('#aq').value.trim(); if (q) askAnswer(q); else toast('先打一個問題'); };
  $('#modalbox').querySelectorAll('[data-q]').forEach(b => b.onclick = () => askAnswer(list[+b.dataset.q]));
  $('#modalbox').querySelectorAll('[data-h]').forEach(b => b.onclick = () => say(list[+b.dataset.h], 0.9));
}
async function askAnswer(q) {
  const box = $('#aans'); box.hidden = false; box.scrollIntoView({ block: 'nearest' });
  const prompt = `一位台灣的成人正在學英文聽說，準備去英語系國家自助旅行。他在遊戲裡看不懂下面這個內容：
"""${q}"""
如果是英文句子或片語：先用一行寫出自然的中文意思，再挑 1 到 3 個值得學的片語解釋，每個附一個短例句和中文。如果是問題：直接回答。回答要簡短好懂，少用文法術語，只用純文字，不要用星號或井號排版。${TW}`;
  const manual = () => {
    const loc = localAnswer(q);
    const why = IN_ART ? '這裡連不到 Claude。' : RELAY_URL && !getPass() ? '到「設定」輸入通關密語，就能直接問 Claude。' : '現在連不到 Claude。';
    box.innerHTML = `${loc.length ? `${esc(loc.join('\n\n'))}\n\n<span class="muted">以上是課程裡現成的解釋。想問更細的：</span>` : `${why}課程裡也查不到這一句。`}可以複製問題，貼到 Claude 或 ChatGPT 問。<div class="row" style="margin-top:8px"><button id="acp">複製問題</button><a href="https://claude.ai/new" target="_blank" rel="noopener">打開 Claude</a><a href="https://chatgpt.com" target="_blank" rel="noopener">打開 ChatGPT</a></div>`;
    $('#acp').onclick = async () => {
      try { await navigator.clipboard.writeText(prompt); toast('複製好了'); }
      catch (e) { $('#aq').value = prompt; $('#aq').select(); toast('請長按文字框自己複製'); }
    };
  };
  if (!ai) return manual();
  askStop?.abort(); const ctl = askStop = new AbortController();
  box.textContent = `${petName()} 想一下…`;
  try {
    const r = await ai(prompt, { modelTier: 'quick', signal: ctl.signal, onText: x => { if (ctl === askStop) box.textContent = x.text; } });
    if (ctl === askStop) box.textContent = r.text;
  } catch (e) {
    if (ctl !== askStop || ctl.signal.aborted) return;
    if (e?.code === 'not_granted') { ai = null; return manual(); }
    box.textContent = e?.code === 'daily_cap' ? '今天的提問次數用完了，明天再問。' : e?.code === 'refusal' ? '這題 Claude 不回答，換個問法試試。' : '現在問不到，等一下再點一次。';
  }
}
$('#ask').onclick = askOtto;

// ───────── 結算＋複習（單字＋句子本）─────────
function gReview(c) {
  const vdue = shuffle(Object.keys(S.vocab).filter(w => S.vocab[w].due <= today() && WMAP[w])).slice(0, 6);
  const sdue = shuffle(dueList()).slice(0, vdue.length ? 3 : 5);
  const total = vdue.length + sdue.length; let i = 0, rem = 0;
  const mark = (v, ok) => { if (ok) { v.box = Math.min(v.box + 1, BOX.length - 1); v.due = addDays(today(), BOX[v.box]); rem++; } else { v.box = 0; v.due = addDays(today(), 1); } i++; step(); };
  const summary = () => {
    const d = plan();
    c.el.innerHTML = `<div style="text-align:center">${otterSvg('mini')}<h3>今天的成果</h3>
      <p>完成 <b>${d.done.length}</b> 關・拿到 <b>${d.xp}</b> 經驗值・連續 <b>${liveStreak()}</b> 天</p>
      <p class="muted">學過 ${Object.keys(S.vocab).length} 個單字・聽力 ${LV[S.lv.L]}・口說 ${LV[S.lv.S]}</p></div>${nextBtn('收下今天的星星')}`;
    $('#nx').onclick = () => c.done(total ? rem / total : 1, total ? `複習 ${total} 項，記得 ${rem} 項` : '');
  };
  const recall = (prompt, en, v) => {
    c.el.innerHTML = `<p class="zh">看中文，先用英文說出來，再按「看答案」。</p><p class="sentence" style="font-size:22px">${esc(prompt)}</p>
      <div id="sp"></div><p class="heard" id="heardR"></p><div id="ans"></div><div class="row" style="justify-content:center"><button class="blue" id="show">看答案</button></div>`;
    speakBox($('#sp'), { label: '先試著說說看', onDone: t => { if (t) $('#heardR').innerHTML = markHtml(match(en, t)); else if (t === null) $('#show')?.click(); } });
    $('#show').onclick = () => {
      $('#show').remove(); say(en, 0.95);
      $('#ans').innerHTML += `<div class="tip" style="text-align:center"><span class="en" style="font-size:20px">${esc(en)}</span></div>
        <div class="row" style="justify-content:center;margin-top:10px"><button class="pri" id="y">我記得</button><button class="ghost" id="n">忘了</button><button class="ghost" id="ag">再聽一次</button></div>`;
      $('#ag').onclick = () => say(en, 0.8); $('#y').onclick = () => mark(v, true); $('#n').onclick = () => mark(v, false);
    };
  };
  const step = () => {
    if (i >= total) return summary();
    c.prog(i, total);
    if (i < vdue.length) {
      const w = vdue[i], x = WMAP[w], v = S.vocab[w];
      if (i % 2) return recall(x.zh, x.w, v);
      const zhs = shuffle(Object.values(WMAP).filter(y => y.zh !== x.zh)).slice(0, 3).map(y => y.zh);
      const opts = shuffle([x.zh, ...zhs]);
      c.el.innerHTML = `<p class="zh">單字複習：聽到的是什麼意思？</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><div class="opts" id="op">${opts.map(o => `<button data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="fb"></div>`;
      const play = () => say(x.w, 0.9); $('#pl').onclick = play; play();
      c.el.querySelectorAll('#op button').forEach(b => b.onclick = () => {
        const ok = b.dataset.o === x.zh;
        c.el.querySelectorAll('#op button').forEach(z => { z.disabled = true; if (z.dataset.o === x.zh) z.classList.add('right'); });
        if (!ok) b.classList.add('wrong');
        $('#fb').innerHTML = `<div class="tip"><b class="en">${esc(x.w)}</b>　${esc(x.zh)}<br><span class="en">${hl(x.ex, x.w)}</span></div>${nextBtn()}`;
        $('#nx').onclick = () => mark(v, ok);
      });
      return;
    }
    const [en, v] = sdue[i - vdue.length];
    recall(v.zh || '（這句的中文）', en, v);
  };
  if (!total) { c.el.innerHTML = `<p class="zh">今天沒有要複習的內容。</p>`; return summary(); }
  step();
}

function showVocab() {
  const es = Object.keys(S.vocab).filter(w => WMAP[w]).sort((a, b) => WMAP[a].wk - WMAP[b].wk || WMAP[a].dn - WMAP[b].dn);
  const ls = lesson(), todays = (ls?.day?.words || ls?.W.days.flatMap(d => d.words) || []).filter(x => !S.vocab[x.w]);
  const list = [...es, ...todays.map(x => x.w)];
  const sents = [];
  const li = (w, k, info, x) => { const sid = x?.ex ? sents.push(x.ex) - 1 : -1; return `<li style="margin-bottom:10px"><button class="ghost" data-k="${k}" style="min-height:36px;padding:2px 10px">聽</button> <b class="en">${esc(w)}</b>　${esc(WMAP[w]?.zh || todays.find(y => y.w === w)?.zh)}<br><span class="muted">${info}</span>${sid >= 0 ? `<br><button class="ghost" data-s="${sid}" style="min-height:36px;padding:2px 10px;margin-top:4px">聽句子</button> <span class="en">${esc(x.ex)}</span><br><span class="muted">${esc(x.exzh || ZHMAP.get(x.ex.trim().toLowerCase()) || '')}</span>` : ''}</li>`; };
  modal(`<h2>單字本</h2><div style="max-height:60vh;overflow:auto">
    ${es.length ? `<h3>學過的字（${es.length}）</h3><ul class="book" style="padding-left:18px">${es.map((w, k) => { const x = WMAP[w], v = S.vocab[w]; return li(w, k, `第 ${x.wk} 週・${v.box >= 2 ? '已記熟' : '練習中'}・${v.due <= today() ? '今天複習' : '下次 ' + esc(v.due.slice(5))}`, x); }).join('')}</ul>` : '<p class="muted">還沒有學過的字。玩「單字暖身」按「下一個字」就會收進來。</p>'}
    ${todays.length ? `<h3>${ls.day ? '今天' : '本週'}要學的字（${todays.length}）</h3><ul class="book" style="padding-left:18px">${todays.map((x, k) => li(x.w, es.length + k, '還沒學', x)).join('')}</ul>` : ''}</div><button class="pri" id="cl">關閉</button>`);
  $('#modalbox').querySelectorAll('[data-k]').forEach(b => b.onclick = () => say(list[+b.dataset.k], 0.85));
  $('#modalbox').querySelectorAll('[data-s]').forEach(b => b.onclick = () => say(sents[+b.dataset.s], 0.9));
  $('#cl').onclick = closeModal;
}

// ───────── 分級測驗 ─────────
function placementIntro() {
  app.innerHTML = `<div class="stage" style="text-align:center">${otterSvg('mini', false)}<h2>嗨！我是海獺 <span class="pname">${PN()}</span></h2>
    <div style="max-width:320px;margin:0 auto 12px"><label class="muted" for="pn0">幫我取個名字（可以不填）</label><input id="pn0" maxlength="12" placeholder="Otto" value="${esc(S.pet || '')}" style="text-align:center"></div>
    <p>開始之前，先做個 <b>4 分鐘的耳朵健檢</b>：8 題聽力、3 題口說。<br>不用緊張，這不是考試，只是讓我知道題目要從哪裡開始。</p>
    <div class="tip" style="text-align:start">結果會分成<b>初級、中級、高級</b>，聽力和口說分開算。之後每玩幾關，我會依你的表現自動調整難度：太簡單就升級，太難就降一級。第 30、60、90 天會再複測一次，讓你看到自己的進步。</div>
    <div class="row" style="justify-content:center;margin-top:16px"><button class="pri" id="go">開始健檢</button><button class="ghost" id="skip">跳過，從初級開始</button></div></div>`;
  $('#pn0').oninput = e => { S.pet = e.target.value.trim(); applyPet(); };
  $('#go').onclick = () => { setPet($('#pn0').value); placement(0); };
  $('#skip').onclick = () => { setPet($('#pn0').value); S.placed = true; S.boost1 = 1; save(); home(); };
}
function placement(key) {
  onHome = false; document.body.classList.add('ingame'); clearAll();
  let i = 0, lc = 0, sp = 0; const L = D.placementListen, SP = D.placementSpeak;
  app.innerHTML = `<div class="stage"><div id="top"><button class="ghost" id="quit" aria-label="回首頁">${icon('back')}</button><div class="prog"><i style="width:0"></i></div><span class="muted" id="cnt"></span><svg class="tiny" viewBox="0 0 220 220" aria-hidden="true"><use href="#otter"/></svg></div><h2 id="ttl">耳朵健檢：聽力</h2><div id="g"></div></div>`;
  $('#quit').onclick = home;
  const g = $('#g'), prog = (a, n) => { $('#top .prog i').style.width = (a / n * 100) + '%'; $('#cnt').textContent = `${a + 1}／${n}`; };
  const total = L.length + SP.length;
  const lstep = () => {
    if (i >= L.length) { i = 0; $('#ttl').textContent = '耳朵健檢：口說'; return sstep(); }
    const it = L[i]; prog(i, total); let replay = 1;
    const opts = shuffle(it.opts.map((o, j) => ({ o, ok: j === it.a })));
    g.innerHTML = `<p class="zh">聽一句英文，選出意思。可以重聽一次。</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><p class="zh" id="rp">還可以重聽 1 次</p>
      <div class="opts">${opts.map(x => `<button data-ok="${x.ok ? 1 : 0}">${esc(x.o)}</button>`).join('')}</div><button class="ghost" id="idk" style="margin-top:10px;width:100%">完全聽不懂，跳過</button>`;
    const pl = $('#pl'); const play = () => { pl.classList.add('on'); say(it.en, it.rate).finally(() => pl.classList.remove('on')); };
    play(); pl.onclick = () => { if (replay > 0) { replay--; $('#rp').textContent = '已經重聽過了'; play(); } };
    g.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => { if (b.dataset.ok === '1') lc++; i++; lstep(); });
    $('#idk').onclick = () => { i++; lstep(); };
  };
  const selfStep = () => { // 麥克風不能用時的自我評估
    const qs = [['你能用英文點餐、問路這類簡單的事嗎？'], ['別人問你週末做什麼，你能馬上用英文回答 1–2 句嗎？'], ['你能用英文連續說 30 秒，介紹自己的一天嗎？']][i][0];
    g.innerHTML = `<p class="muted">這個裝置不能把聲音轉成文字，改用自我評估：</p><p class="sentence" style="font-size:22px">${qs}</p><div class="opts"><button data-v="1">可以，不太難</button><button data-v=".5">勉強可以，會卡</button><button data-v="0">還沒辦法</button></div>`;
    g.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { sp += +b.dataset.v; i++; sstep(); });
  };
  const sstep = () => {
    if (i >= SP.length) return result();
    const it = SP[i]; prog(L.length + i, total);
    g.innerHTML = `<p class="zh">${esc(it.zh)}</p><button class="playbtn" id="pl" aria-label="播放">${icon('play')}</button><p class="sentence">${esc(it.en)}</p><div id="sp"></div><div id="res"></div>
      <div class="row" style="justify-content:center"><button class="ghost" id="skip">說不出來，跳過</button><button class="pri" id="nx" disabled>下一題</button></div>`;
    const play = () => say(it.en, 0.9); play(); $('#pl').onclick = play;
    let pts = 0;
    speakBox($('#sp'), {
      max: it.type === 'repeat' ? 12000 : 40000,
      onDone: t => {
        if (t === null) return selfStep();
        if (!t) return;
        if (it.type === 'repeat') { const m = match(it.en, t); pts = m.score >= 0.7 ? 1 : m.score >= 0.4 ? 0.5 : 0; $('#res').innerHTML = `<p class="heard">${markHtml(m)}</p>`; }
        else { const n = wc(t); const need = i === 1 ? 8 : 18; pts = n >= need ? 1 : n >= need / 2 ? 0.5 : 0; $('#res').innerHTML = `<p class="heard">${esc(t)}</p>`; }
        $('#nx').disabled = false;
      }
    });
    $('#nx').onclick = () => { sp += pts; i++; sstep(); };
    $('#skip').onclick = () => { i++; sstep(); };
  };
  const result = () => {
    stopAudio();
    const lL = lc >= 7 ? 3 : lc >= 4 ? 2 : 1, lS = sp >= 2.5 ? 3 : sp >= 1.25 ? 2 : 1;
    const prev = S.tests[0];
    S.lv = { L: lL, S: lS }; S.hist = { L: [], S: [] }; S.placed = true; S.boost1 = 1;
    S.tests.push({ d: today(), L: lL, S: lS, lc, sp });
    if (key) S.retest[key] = 1;
    S.speed = [0, 0.8, 0.9, 1][lL];
    save(); renderStats();
    const why = { 1: '從慢一點、清楚的句子開始，先讓耳朵習慣。', 2: '用正常速度的日常對話來練。', 3: '會出現比較快、比較長、比較口語的句子。' };
    app.innerHTML = `<div class="stage" style="text-align:center">${otterSvg('mini')}<h2>${key ? `第 ${key} 天複測結果` : '健檢完成！'}</h2>
      <div class="grid" style="margin:14px 0"><div class="card"><p class="muted" style="margin:0">聽力</p><p class="big" style="font-size:34px;margin:0">${LV[lL]}</p><p class="muted">8 題答對 ${lc} 題</p></div>
      <div class="card"><p class="muted" style="margin:0">口說</p><p class="big" style="font-size:34px;margin:0">${LV[lS]}</p><p class="muted">${esc(why[lS])}</p></div></div>
      ${key && prev ? `<div class="tip">第一次健檢：聽力 ${LV[prev.L]}（答對 ${prev.lc} 題）、口說 ${LV[prev.S]} → 現在：聽力 ${LV[lL]}（答對 ${lc} 題）、口說 ${LV[lS]}</div>` : `<p class="muted">覺得不準也沒關係，之後玩幾關就會自動調整，也可以到「設定」手動改。</p>`}
      <div class="row" style="justify-content:center;margin-top:14px"><button class="pri" id="go">開始今天的任務</button></div></div>`;
    $('#go').onclick = home;
  };
  lstep();
}

// ───────── 句子本、日記、設定 ─────────
function showBook() {
  const es = Object.entries(S.book).sort((a, b) => a[1].due.localeCompare(b[1].due));
  const isLabel = z => !/[\u3400-\u9fff]/.test(z || '') || /^(回答|看圖說|日記修正)/.test(z || '');
  const mean = (en, v) => v.mean || (!isLabel(v.zh) ? v.zh : '') || ZHMAP.get(en.trim().toLowerCase()) || '';
  const li = ([en, v], k) => { const m = mean(en, v), tag = isLabel(v.zh) && v.zh ? v.zh + '・' : '';
    return `<li style="margin-bottom:10px"><button class="ghost" data-k="${k}" style="min-height:36px;padding:2px 10px">聽</button> <span class="en">${esc(en)}</span><br>${m ? `<span class="zh">${esc(m)}</span>` : ai ? `<button class="ghost" data-t="${k}" style="min-height:32px;padding:2px 10px">看中文意思</button>` : '<span class="muted">（這句還沒有中文意思）</span>'}<br><span class="muted">${esc(tag)}${v.due <= today() ? '今天複習' : '下次 ' + esc(v.due.slice(5))}</span></li>`; };
  modal(`<h2>句子本</h2>${es.length ? `<ul class="book" style="padding-left:18px;max-height:60vh;overflow:auto">${es.map(li).join('')}</ul>` : '<p class="muted">還沒有句子。卡住或答錯的句子會自動收進來。</p>'}<button class="pri" id="cl">關閉</button>`);
  $('#modalbox').querySelectorAll('[data-k]').forEach(b => b.onclick = () => say(es[+b.dataset.k][0], 0.9));
  $('#modalbox').querySelectorAll('[data-t]').forEach(b => b.onclick = async () => {
    const [en] = es[+b.dataset.t]; b.disabled = true; b.textContent = '翻譯中…';
    const r = await askJSON(`Translate this English sentence into natural Chinese for a Taiwanese learner. Sentence: "${en}". Return JSON {"zh":"the translation"}. ${TW}`);
    if (!r?.zh) { b.disabled = false; b.textContent = '現在翻不出來，再按一次'; return; }
    S.book[en].mean = String(r.zh); save();
    const sp = document.createElement('span'); sp.className = 'zh'; sp.textContent = S.book[en].mean; b.replaceWith(sp);
  });
  $('#cl').onclick = () => { closeModal(); if (onHome) home(); };
}
function showJournal() {
  const js = [...S.journal].reverse();
  modal(`<h2>我的英文日記</h2>${js.length ? `<div style="max-height:60vh;overflow:auto">${js.map(j => `<div class="card" style="margin:8px 0"><p class="muted" style="margin:0">${esc(j.d)}</p>${j.lines.map(l => `<p class="en" style="margin:2px 0">${esc(l)}</p>`).join('')}</div>`).join('')}</div>` : '<p class="muted">還沒有日記，抽到「三句話日記」就能寫第一篇。</p>'}<button class="pri" id="cl">關閉</button>`);
  $('#cl').onclick = closeModal;
}
function settings() {
  const lvRow = k => `<div class="row" role="group">${[1, 2, 3].map(n => `<button data-k="${k}" data-n="${n}" class="${S.lv[k] === n ? 'pri' : ''}">${LV[n]}</button>`).join('')}</div>`;
  modal(`<h2>設定</h2><p><b>海獺的名字</b></p><div class="row" style="flex-wrap:nowrap;margin-bottom:10px"><input id="pn" maxlength="12" placeholder="Otto" value="${esc(S.pet || '')}" style="flex:1;min-width:0"><button class="pri" id="pnsave" style="flex:none">改名</button></div><p><b>聽力等級</b></p>${lvRow('L')}<p style="margin-top:10px"><b>口說等級</b></p>${lvRow('S')}
    <div class="row" style="margin-top:10px"><button id="sndtest">🔊 測試聲音</button><button id="sndbeep">🔔 嗶一聲</button><button class="ghost" id="sndhelp">聽不到聲音？</button><button class="ghost" id="sndsrc">${forceFile ? '聲音來源：一律用錄好的' : '聲音來源：自動'}</button></div><p id="sndres" class="muted" role="status" style="word-break:break-all"></p>
    <p class="muted" style="margin-top:10px">版本 ${VER}・念英文：${fileFirst() && FA.idx ? '錄好的聲音' : tts ? 'Claude 語音' + (sndOwned ? (sndOn ? '（聲音已打開）' : '（聲音還沒打開，請點左下角的喇叭）') : '') : ttsDenied ? '朗讀被關掉了' : '瀏覽器內建語音'}・聽你說：${dict ? (dict.web ? '可以（用瀏覽器內建辨識）' : '可以') : '這個網頁不能直接用麥克風（改用電腦或手機鍵盤的語音輸入，再按檢查）'}・${PN()} 對話：${ai ? '可以' : '目前無法使用（任務對話用寫好的劇本）'}</p>
    ${!IN_ART && RELAY_URL ? `<p style="margin-top:10px"><b>直接問 Claude 的通關密語</b>（只存在這台裝置）</p><div class="row" style="flex-wrap:nowrap"><input id="apass" type="password" autocomplete="off" placeholder="${getPass() ? '已設定好；要改再輸入' : '輸入通關密語'}" style="flex:1;min-width:0"><button class="pri" id="apsave" style="flex:none">儲存</button></div>` : ''}
    ${C.length ? `<p style="margin-top:10px"><b>課程進度</b>（出發時間改了，可以直接跳週）</p><div class="road jump">${C.map((w, i) => `<button data-wk="${i + 1}" title="${esc(w.title)}" class="${lessonOf(S.lessonN || 1)?.wn === i + 1 ? 'now' : ''}">${i + 1}</button>`).join('')}</div><p class="muted" id="wkname" style="margin:4px 0 0">目前：第 ${lessonOf(S.lessonN || 1)?.wn} 週「${esc(lessonOf(S.lessonN || 1)?.W.title || '')}」</p>` : ''}
    <div class="row" style="margin-top:10px"><button id="rt">重新做分級健檢</button><button class="ghost" id="rs">重設所有進度</button><button class="pri" id="cl">關閉</button></div>`);
  $('#sndtest').onclick = async () => {
    const out = $('#sndres'), b = $('#sndtest'); b.disabled = true; out.textContent = '檢查中，大約 10 秒…';
    const before = DIAG.ttsSpoke + DIAG.webStart + DIAG.filePlay;
    await Promise.race([say('Hello! Can you hear me?', 0.9), new Promise(r => setTimeout(r, 12000))]);
    const d = diagNow(), sent = d.ttsSpoke + d.webStart + d.filePlay > before;
    const code = diagCode(d);
    let saved = false; try { if (diagRef) { await diagRef.set(d); saved = true; } } catch (e) {}
    if (!$('#sndres')) return;
    b.disabled = false;
    $('#sndres').textContent = (sent ? '遊戲有把聲音播出去。如果還是聽不到，請把手機的「媒體」音量調大。' : sndOwned && !sndOn ? '聲音還沒打開：請先點畫面左下角的喇叭按鈕，再按一次「測試聲音」。' : '這個畫面沒有成功播出聲音。') + `檢查碼：${code}` + (saved ? '（結果已記下來）' : '（請把這行字截圖給我）');
  };
  $('#sndbeep').onclick = () => { const r = beep(); $('#sndres').textContent = (r === 'running' ? '剛剛播了一聲「嗶」。聽得到嗎？' : '這個畫面連「嗶」都播不出來（' + r + '）。') + `檢查碼：${diagCode()}（請把這行字截圖給我）`; };
  $('#sndhelp').onclick = () => soundFail(true);
  $('#sndsrc').onclick = () => { forceFile = !forceFile; try { localStorage.setItem('otterEars.voice', forceFile ? 'file' : 'auto'); } catch (e) {} stopAudio(); settings(); };
  $('#modalbox').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { S.lv[b.dataset.k] = +b.dataset.n; S.hist[b.dataset.k] = []; save(); renderStats(); settings(); });
  $('#modalbox').querySelectorAll('[data-wk]').forEach(b => b.onclick = () => {
    S.lessonN = (+b.dataset.wk - 1) * 7 + 1; const t = today();
    if (S.days[t]) { if (!S.days[t].done.length) delete S.days[t]; else S.days[t].adv = true; } // 今天已玩過的，不要在完成時把跳週蓋回去
    save(); settings(); renderStats();
  });
  $('#apsave') && ($('#apsave').onclick = () => {
    const v = $('#apass').value.trim();
    if (!v) return toast('先輸入通關密語');
    try { localStorage.setItem(PASS_KEY, v); } catch (e) { return toast('這個瀏覽器存不了，請換一般模式'); }
    ai = relayAI(); toast(`存好了，現在可以直接問 ${petName()}`); settings();
  });
  $('#pnsave').onclick = () => { setPet($('#pn').value); toast(`好，以後叫 ${petName()}`); settings(); };
  $('#rt').onclick = () => { closeModal(); placement(0); };
  $('#rs').onclick = () => {
    modal(`<h2>確定要重設？</h2><p>經驗值、連續天數、句子本、日記都會清空，而且<b>無法復原</b>。</p><div class="row"><button class="ghost" id="no">取消</button><button class="pri" id="yes" style="background:var(--bad)">確定清空</button></div>`);
    $('#no').onclick = settings; $('#yes').onclick = () => { const keep = S.pet; S = blank(); S.pet = keep; S.resetAt = Date.now(); view = { name: 'map' }; save(); closeModal(); home(); };
  };
  $('#cl').onclick = () => { closeModal(); if (onHome) home(); };
}

home();
})();
