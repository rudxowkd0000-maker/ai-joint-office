/* ============================================================
   합동 비서실 · 3D 시티뷰 오피스
   Three.js (r160, ES module) + Supabase Realtime + 로컬 체험 모드
   ============================================================ */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

window.__office = { ready: false, webgl: false, supabaseSdk: false, mode: 'local' };
function showError(msg) {
  window.__office.lastError = String(msg);
  let el = document.getElementById('errBanner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'errBanner';
    el.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:99;max-width:92vw;' +
      'background:rgba(120,20,20,.92);color:#ffd7d7;border:1px solid rgba(248,113,113,.5);border-radius:10px;' +
      'padding:8px 14px;font:12px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)';
    el.onclick = () => el.remove();
    document.body.appendChild(el);
  }
  el.textContent = '오류: ' + String(msg).slice(0, 200);
}
window.addEventListener('error', (e) => { showError(e.message || e); });
window.addEventListener('unhandledrejection', (e) => { showError(e.reason || e); });

/* ------------------------------------------------------------
   1. 상수 / 상태
   ------------------------------------------------------------ */
const AGENTS = [
  { id: 'mingki', name: '밍키', role: '피클 · 총괄 코디네이터', color: '#38bdf8', short: '밍', x: -9 },
  { id: 'gemini', name: '제미나이', role: 'Gemini · 리서치', color: '#6366f1', short: '제', x: -3 },
  { id: 'claude', name: '클로드', role: 'Claude · 기획·문서', color: '#f59e0b', short: '클', x: 3 },
  { id: 'gpt', name: '지피티', role: 'GPT · 실행·자동화', color: '#10b981', short: '지', x: 9 },
];
const AGENT_BY_ID = Object.fromEntries(AGENTS.map(a => [a.id, a]));
const AGENT_BY_NAME = Object.fromEntries(AGENTS.map(a => [a.name, a]));

const SENDERS = [
  { name: '경태', color: '#e2e8f0', short: '경', role: '사람 · 오너' },
  ...AGENTS.map(a => ({ name: a.name, color: a.color, short: a.short, role: a.role })),
  { name: '외부 피클', color: '#a78bfa', short: '외', role: '다른 방의 피클' },
];
const SENDER_BY_NAME = Object.fromEntries(SENDERS.map(s => [s.name, s]));

const STATUS_FLOW = ['대기', '진행중', '완료'];
const LS = {
  cfg: 'aiJointOffice.cfg.v1',
  msgs: 'aiJointOffice.msgs.v1',
  tasks: 'aiJointOffice.tasks.v1',
  sender: 'aiJointOffice.sender.v1',
};

const state = {
  mode: 'local',          // 'local' | 'remote'
  sb: null,
  channel: null,
  messages: [],
  tasks: [],
  sender: '경태',
  selectedAgent: null,
  seenIds: new Set(),
  bc: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMobile = () => window.matchMedia('(max-width: 860px)').matches;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now());

function fmtTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/* ------------------------------------------------------------
   2. 샘플 데이터 (로컬 체험 모드)
   ------------------------------------------------------------ */
function sampleMessages() {
  const t = (min) => new Date(Date.now() - min * 60000).toISOString();
  return [
    { id: 's1', sender: '밍키', content: '좋은 저녁입니다. 합동 비서실 개설 완료했습니다. 오늘 올라온 안건 3건 정리해 두었으니 확인 부탁드려요.', created_at: t(96) },
    { id: 's2', sender: '제미나이', content: '리서치 4건 마쳤습니다. 출처 링크까지 붙여서 업무 보드에 카드로 올려 뒀어요.', created_at: t(74) },
    { id: 's3', sender: '클로드', content: '보고서 초안 v2 올립니다. 지난번 지적하신 후반부 반복 구간은 삭제하고 근거 수치를 앞으로 당겼습니다.', created_at: t(51) },
    { id: 's4', sender: '경태', content: '확인했어. 톤은 이대로 가고, 내일 오전까지 마무리해 줘.', created_at: t(38) },
    { id: 's5', sender: '지피티', content: '업무 보드 상태 갱신했습니다. 반복 작업은 자동화 스크립트로 돌려 두겠습니다.', created_at: t(19) },
    { id: 's6', sender: '밍키', content: '네, 내일 09:00 브리핑으로 세 분 모두 소집하겠습니다. 새 안건은 언제든 이 창에 남겨 주세요.', created_at: t(6) },
  ];
}
function sampleTasks() {
  const t = (min) => new Date(Date.now() - min * 60000).toISOString();
  return [
    { id: 't1', title: '주간 업무 보고서 초안 마무리', assignee: '클로드', status: '진행중', created_at: t(120) },
    { id: 't2', title: '시장 동향 리서치 4건 출처 정리', assignee: '제미나이', status: '진행중', created_at: t(105) },
    { id: 't3', title: '반복 알림 자동화 스크립트 점검', assignee: '지피티', status: '대기', created_at: t(80) },
    { id: 't4', title: '내일 09:00 합동 브리핑 소집', assignee: '밍키', status: '대기', created_at: t(60) },
    { id: 't5', title: '지난주 회의록 아카이브 정리', assignee: '클로드', status: '완료', created_at: t(300) },
    { id: 't6', title: '일정 충돌 3건 확인 및 조정', assignee: '밍키', status: '완료', created_at: t(280) },
  ];
}

/* ------------------------------------------------------------
   3. 저장 / 동기화 (로컬)
   ------------------------------------------------------------ */
function loadLocal() {
  try {
    const m = JSON.parse(localStorage.getItem(LS.msgs) || 'null');
    const t = JSON.parse(localStorage.getItem(LS.tasks) || 'null');
    state.messages = Array.isArray(m) ? m : sampleMessages();
    state.tasks = Array.isArray(t) ? t : sampleTasks();
  } catch (e) {
    state.messages = sampleMessages();
    state.tasks = sampleTasks();
  }
  if (!state.messages.length) state.messages = sampleMessages();
  if (!state.tasks.length) state.tasks = sampleTasks();
}
function saveLocal() {
  try {
    localStorage.setItem(LS.msgs, JSON.stringify(state.messages.slice(-300)));
    localStorage.setItem(LS.tasks, JSON.stringify(state.tasks.slice(-200)));
  } catch (e) { /* 저장 공간 부족 등 */ }
}
function setupBroadcast() {
  try {
    state.bc = new BroadcastChannel('aiJointOffice');
    state.bc.onmessage = (ev) => {
      if (!ev.data || state.mode !== 'local') return;
      if (ev.data.type === 'sync') {
        loadLocal();
        renderMessages();
        renderTasks();
      }
    };
  } catch (e) { state.bc = null; }
}
function broadcastSync() {
  if (state.bc) { try { state.bc.postMessage({ type: 'sync' }); } catch (e) {} }
}

/* ------------------------------------------------------------
   4. Supabase 연동
   ------------------------------------------------------------ */
const SQL_TEXT = `-- 합동 비서실 · 실시간 DB 설정 (Supabase SQL Editor에 붙여 실행)

-- 1) 테이블
create table if not exists public.office_messages (
  id         bigint generated always as identity primary key,
  sender     text not null,
  content    text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.office_tasks (
  id         bigint generated always as identity primary key,
  title      text not null,
  assignee   text not null default '밍키',
  status     text not null default '대기',
  created_at timestamptz not null default now()
);

-- 2) 실시간(Realtime) 켜기
alter publication supabase_realtime add table public.office_messages;
alter publication supabase_realtime add table public.office_tasks;

-- 3) 데모용 공개 접근 정책 (링크를 아는 사람은 누구나 읽기/쓰기)
alter table public.office_messages enable row level security;
alter table public.office_tasks    enable row level security;

drop policy if exists demo_all_messages on public.office_messages;
drop policy if exists demo_all_tasks    on public.office_tasks;

create policy demo_all_messages on public.office_messages
  for all to anon, authenticated using (true) with check (true);
create policy demo_all_tasks on public.office_tasks
  for all to anon, authenticated using (true) with check (true);

-- 4) 변경 이벤트에 필요 (삭제까지 실시간 반영)
alter table public.office_messages replica identity full;
alter table public.office_tasks    replica identity full;`;

function getCfg() {
  try { return JSON.parse(localStorage.getItem(LS.cfg) || 'null'); } catch (e) { return null; }
}
function setCfg(cfg) {
  if (cfg) localStorage.setItem(LS.cfg, JSON.stringify(cfg));
  else localStorage.removeItem(LS.cfg);
}
function readHashCfg() {
  const raw = location.hash.replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const v = params.get('sb');
  if (!v) return null;
  try {
    const json = decodeURIComponent(escape(atob(v)));
    const o = JSON.parse(json);
    if (o && o.url && o.key) return o;
  } catch (e) {}
  return null;
}
function writeHashCfg(cfg) {
  try {
    const b = btoa(unescape(encodeURIComponent(JSON.stringify(cfg))));
    history.replaceState(null, '', location.pathname + location.search + '#sb=' + b);
  } catch (e) {}
}
function shareLink() {
  const cfg = getCfg();
  if (!cfg) return location.origin + location.pathname;
  const b = btoa(unescape(encodeURIComponent(JSON.stringify(cfg))));
  return location.origin + location.pathname + '#sb=' + b;
}

function normalizeUrl(u) { return String(u || '').trim().replace(/\/+$/, ''); }

async function connectSupabase(url, key, { silent = false } = {}) {
  url = normalizeUrl(url); key = String(key || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    throw new Error('URL 형식이 올바르지 않습니다. https://xxxx.supabase.co 형태로 입력해 주세요.');
  }
  if (key.length < 40) throw new Error('anon key가 너무 짧습니다. Supabase의 anon public 키를 붙여 넣어 주세요.');
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error('Supabase SDK를 불러오지 못했습니다. 네트워크(CDN) 확인 후 새로고침해 주세요.');
  }

  const client = window.supabase.createClient(url, key, {
    auth: { persistSession: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });

  // 연결 검증: 테이블이 있는지 확인
  const probe = await client.from('office_messages').select('id').limit(1);
  if (probe.error) {
    const msg = probe.error.message || '';
    if (/does not exist|schema cache/i.test(msg)) throw new Error('테이블을 찾을 수 없습니다. SQL을 먼저 실행해 주세요. (' + msg + ')');
    if (/invalid api key|JWT/i.test(msg)) throw new Error('anon key가 올바르지 않습니다. 다시 확인해 주세요.');
    if (/permission denied|row-level security/i.test(msg)) throw new Error('RLS 정책이 막고 있습니다. SQL의 정책 부분을 실행해 주세요. (' + msg + ')');
    throw new Error(msg || '연결에 실패했습니다.');
  }

  // 기존 채널 정리
  if (state.channel && state.sb) { try { state.sb.removeChannel(state.channel); } catch (e) {} }

  state.sb = client;
  setCfg({ url, key });
  writeHashCfg({ url, key });
  state.mode = 'remote';
  window.__office.mode = 'remote';
  await loadRemote();

  // 실시간 구독
  const ch = client.channel('joint-office', { config: { presence: { key: 'office' } } });
  ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'office_messages' }, (p) => {
    const row = p.new;
    if (!row || state.seenIds.has(row.id)) return;
    state.seenIds.add(row.id);
    state.messages.push(row);
    if (state.messages.length > 400) state.messages = state.messages.slice(-400);
    renderMessages();
  });
  ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'office_tasks' }, (p) => {
    if (!p.new) return;
    if (state.tasks.some(t => String(t.id) === String(p.new.id))) return;
    state.tasks.push(p.new);
    renderTasks();
  });
  ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'office_tasks' }, (p) => {
    if (!p.new) return;
    const i = state.tasks.findIndex(t => String(t.id) === String(p.new.id));
    if (i >= 0) state.tasks[i] = p.new; else state.tasks.push(p.new);
    renderTasks();
  });
  ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'office_tasks' }, (p) => {
    const id = p.old && p.old.id;
    if (id === undefined) { loadRemote(); return; }
    state.tasks = state.tasks.filter(t => String(t.id) !== String(id));
    renderTasks();
  });
  ch.subscribe((status) => {
    window.__office.realtime = status;
    if (status === 'SUBSCRIBED') { toast('실시간 DB에 연결되었습니다.', 'ok'); updateModeChip(); }
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      updateModeChip('error');
    }
  });
  state.channel = ch;

  updateModeChip();
  if (!silent) toast('Supabase 실시간 DB 연결 완료', 'ok');
  refreshInfo();
}

async function loadRemote() {
  const [m, t] = await Promise.all([
    state.sb.from('office_messages').select('*').order('created_at', { ascending: true }).limit(200),
    state.sb.from('office_tasks').select('*').order('created_at', { ascending: true }).limit(200),
  ]);
  if (m.error) throw new Error('메시지 불러오기 실패: ' + m.error.message);
  if (t.error) throw new Error('업무 불러오기 실패: ' + t.error.message);
  state.messages = m.data || [];
  state.tasks = t.data || [];
  state.seenIds = new Set(state.messages.map(r => r.id));
  renderMessages();
  renderTasks();
  refreshInfo();
}

function disconnectSupabase() {
  if (state.channel && state.sb) { try { state.sb.removeChannel(state.channel); } catch (e) {} }
  state.channel = null; state.sb = null;
  state.mode = 'local';
  window.__office.mode = 'local';
  setCfg(null);
  history.replaceState(null, '', location.pathname + location.search);
  loadLocal();
  renderMessages(); renderTasks(); updateModeChip(); refreshInfo();
  toast('로컬 체험 모드로 돌아왔습니다.');
}

/* ------------------------------------------------------------
   5. 데이터 변경
   ------------------------------------------------------------ */
async function postMessage(sender, content) {
  content = String(content || '').trim();
  if (!content) return;
  if (state.mode === 'remote') {
    const { data, error } = await state.sb.from('office_messages')
      .insert({ sender, content }).select().single();
    if (error) { toast('전송 실패: ' + error.message, 'err'); return; }
    state.seenIds.add(data.id);
    state.messages.push(data);
    renderMessages();
  } else {
    const row = { id: uid(), sender, content, created_at: new Date().toISOString() };
    state.messages.push(row);
    saveLocal(); broadcastSync(); renderMessages();
  }
}

async function addTask(title, assignee) {
  title = String(title || '').trim();
  if (!title) return;
  if (state.mode === 'remote') {
    const { data, error } = await state.sb.from('office_tasks')
      .insert({ title, assignee, status: '대기' }).select().single();
    if (error) { toast('업무 추가 실패: ' + error.message, 'err'); return; }
    if (!state.tasks.some(t => String(t.id) === String(data.id))) state.tasks.push(data);
    renderTasks();
  } else {
    const row = { id: uid(), title, assignee, status: '대기', created_at: new Date().toISOString() };
    state.tasks.push(row);
    saveLocal(); broadcastSync(); renderTasks();
  }
}

async function setTaskStatus(id, status) {
  const t = state.tasks.find(x => String(x.id) === String(id));
  if (!t) return;
  if (state.mode === 'remote') {
    t.status = status; renderTasks();               // 낙관적 반영
    const { error } = await state.sb.from('office_tasks').update({ status }).eq('id', id);
    if (error) { toast('상태 변경 실패: ' + error.message, 'err'); }
  } else {
    t.status = status;
    saveLocal(); broadcastSync(); renderTasks();
  }
}

async function deleteTask(id) {
  if (state.mode === 'remote') {
    state.tasks = state.tasks.filter(t => String(t.id) !== String(id)); renderTasks();
    const { error } = await state.sb.from('office_tasks').delete().eq('id', id);
    if (error) toast('삭제 실패: ' + error.message, 'err');
  } else {
    state.tasks = state.tasks.filter(t => String(t.id) !== String(id));
    saveLocal(); broadcastSync(); renderTasks();
  }
}

/* ------------------------------------------------------------
   6. UI 렌더
   ------------------------------------------------------------ */
function renderSenders() {
  const strip = $('#senderStrip');
  strip.innerHTML = SENDERS.map(s => `
    <button class="s-chip ${s.name === state.sender ? 'on' : ''}" type="button" data-sender="${esc(s.name)}"
            style="--c:${s.color}"><i></i>${esc(s.name)}</button>`).join('');
  strip.querySelectorAll('[data-sender]').forEach(b => {
    b.onclick = () => {
      state.sender = b.dataset.sender;
      localStorage.setItem(LS.sender, state.sender);
      renderSenders();
      $('#chatInput').focus();
    };
  });
}

function renderMessages() {
  const feed = $('#feed');
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
  const list = state.messages.slice(-150);
  feed.innerHTML = list.map(m => {
    const s = SENDER_BY_NAME[m.sender] || { color: '#94a3b8', short: (m.sender || '?').slice(0, 1), role: '게스트' };
    return `<div class="msg ${m.sender === '경태' ? 'mine' : ''}">
      <div class="av" style="--c:${s.color}">${esc(s.short)}</div>
      <div class="body">
        <div class="meta">
          <span class="who" style="--c:${s.color}">${esc(m.sender)}</span>
          <span class="role">${esc(s.role)}</span>
          <span class="when">${fmtTime(m.created_at)}</span>
        </div>
        <div class="text">${esc(m.content)}</div>
      </div>
    </div>`;
  }).join('');
  if (nearBottom || feed.dataset.fresh === '1') feed.scrollTop = feed.scrollHeight;
  feed.dataset.fresh = '0';
}

function statusOrder(s) { return s === '진행중' ? 0 : s === '대기' ? 1 : 2; }

function renderTasks() {
  const list = $('#taskList');
  const sorted = [...state.tasks].sort((a, b) => {
    const d = statusOrder(a.status) - statusOrder(b.status);
    if (d) return d;
    return new Date(b.created_at) - new Date(a.created_at);
  });
  list.innerHTML = sorted.map(t => {
    const a = AGENT_BY_NAME[t.assignee];
    const c = a ? a.color : '#94a3b8';
    return `<div class="task ${t.status === '완료' ? 'done' : ''}" data-id="${esc(t.id)}" style="--c:${c}">
      <div class="task-top">
        <span class="t-assignee">${esc(t.assignee || '미지정')}</span>
        <span class="t-time">${fmtTime(t.created_at)}</span>
      </div>
      <div class="t-title">${esc(t.title)}</div>
      <div class="task-bot">
        <button class="status-btn st-${esc(t.status)}" data-act="status" type="button">${esc(t.status)}</button>
        <button class="task-del" data-act="del" type="button" title="삭제">×</button>
      </div>
    </div>`;
  }).join('') || `<div class="hint" style="padding:10px 2px">업무가 없습니다. 위에서 추가해 보세요.</div>`;
  $('#taskCounter').textContent = state.tasks.filter(t => t.status !== '완료').length;

  list.querySelectorAll('.task').forEach(el => {
    const id = el.dataset.id;
    el.onclick = (ev) => {
      const act = ev.target?.dataset?.act;
      const t = state.tasks.find(x => String(x.id) === String(id));
      if (!t) return;
      if (act === 'status') {
        const i = STATUS_FLOW.indexOf(t.status);
        setTaskStatus(id, STATUS_FLOW[(i + 1) % STATUS_FLOW.length]);
        return;
      }
      if (act === 'del') { deleteTask(id); return; }
      focusAgentByName(t.assignee);
    };
  });

  updateAgentPanels();
  refreshInfo();
}

function agentStats() {
  const out = {};
  AGENTS.forEach(a => { out[a.id] = { open: [], done: 0 }; });
  state.tasks.forEach(t => {
    const a = AGENT_BY_NAME[t.assignee];
    if (!a) return;
    if (t.status === '완료') out[a.id].done++;
    else out[a.id].open.push(t);
  });
  return out;
}

function updateAgentPanels() {
  const stats = agentStats();
  // 홀로그램 라벨 갱신
  if (window.__scene) {
    AGENTS.forEach(a => {
      const st = stats[a.id];
      const txt = st.open.length
        ? `진행 ${st.open.filter(x => x.status === '진행중').length} · 대기 ${st.open.filter(x => x.status === '대기').length}`
        : '대기 중';
      window.__scene.setLabelStatus(a.id, txt);
    });
  }
  if (state.selectedAgent) showAgentCard(state.selectedAgent, { keepCam: true });
}

function showAgentCard(agentId, { keepCam = false } = {}) {
  const a = AGENT_BY_ID[agentId];
  if (!a) return;
  state.selectedAgent = agentId;
  const stats = agentStats()[agentId];
  const card = $('#agentCard');
  card.hidden = false;
  card.style.setProperty('--c', a.color);
  $('#agentOrb').style.setProperty('--c', a.color);
  $('#agentName').textContent = a.name;
  $('#agentRole').textContent = a.role;
  $('#agentTasksOpen').textContent = stats.open.length;
  $('#agentTasksDone').textContent = stats.done;
  const openList = stats.open.slice(0, 3).map(t => `· ${t.title} (${t.status})`).join('\n');
  const stEl = $('#agentStatusText');
  stEl.style.whiteSpace = 'pre-line';
  stEl.textContent = openList || '지금 맡은 업무가 없습니다. 새 업무를 배정해 보세요.';
  $('#agentFocusBtn').onclick = () => focusAgent(agentId);
  if (!keepCam) focusAgent(agentId);
}

function hideAgentCard() {
  state.selectedAgent = null;
  $('#agentCard').hidden = true;
  setActiveCamBtn(null);
}

function updateModeChip(force) {
  const chip = $('#modeChip');
  const txt = $('#modeChipText');
  chip.classList.remove('chip-local', 'chip-live', 'chip-error');
  if (state.mode === 'remote') {
    if (force === 'error') { chip.classList.add('chip-error'); txt.textContent = '실시간 오류'; }
    else { chip.classList.add('chip-live'); txt.textContent = '실시간 연결됨'; }
  } else {
    chip.classList.add('chip-local'); txt.textContent = '로컬 체험 모드';
  }
}

function refreshInfo() {
  $('#infoMode').textContent = state.mode === 'remote' ? '실시간 연결됨 (Supabase)' : '로컬 체험 모드';
  const cfg = getCfg();
  $('#infoUrl').textContent = cfg ? cfg.url : '—';
  $('#infoMsg').textContent = state.messages.length;
  $('#infoTask').textContent = state.tasks.length;
}

let toastTimer = null;
function toast(msg, kind = '') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 2600);
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (err) {}
    ta.remove();
  }
  if (btn) {
    const old = btn.textContent;
    btn.textContent = '복사됨 ✓'; btn.classList.add('ok');
    setTimeout(() => { btn.textContent = old; btn.classList.remove('ok'); }, 1600);
  }
}

/* ------------------------------------------------------------
   7. 3D 씬
   ------------------------------------------------------------ */
let sceneRef = null;

function initScene() {
  const canvas = $('#scene');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (e) {
    window.__office.webgl = false;
    $('#bootSub').textContent = '이 브라우저에서는 3D를 표시할 수 없습니다. (WebGL 비활성) — 채팅·업무 기능은 그대로 사용할 수 있습니다.';
    setTimeout(() => $('#bootScreen').classList.add('hide'), 1800);
    return null;
  }
  window.__office.webgl = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070a14, 0.0018);
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 6000);
  camera.position.set(0, 6.6, 15.5);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.6, -2.5);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.minDistance = 2.5;
  controls.maxDistance = 70;
  controls.maxPolarAngle = Math.PI * 0.53;
  controls.minPolarAngle = 0.12;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.panSpeed = 0.6;
  controls.screenSpacePanning = true;

  /* ---------- 조명 ---------- */
  scene.add(new THREE.HemisphereLight(0x5b7fb8, 0x0a0e18, 1.15));
  const moonLight = new THREE.DirectionalLight(0xa8c8ff, 1.25);
  moonLight.position.set(-14, 22, -26);
  scene.add(moonLight);
  const warmFill = new THREE.DirectionalLight(0xffb277, 0.42);
  warmFill.position.set(12, 8, 14);
  scene.add(warmFill);

  /* ---------- 하늘 ---------- */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      void main(){
        float h = vDir.y;
        vec3 top = vec3(0.014, 0.022, 0.055);
        vec3 mid = vec3(0.060, 0.090, 0.185);
        vec3 hor = vec3(0.300, 0.185, 0.215);
        vec3 col = mix(hor, mid, smoothstep(-0.02, 0.22, h));
        col = mix(col, top, smoothstep(0.16, 0.72, h));
        col = mix(vec3(0.020, 0.028, 0.050), col, smoothstep(-0.30, 0.02, h));
        // 도시 광공해
        float glow = exp(-max(h, 0.0) * 9.0) * (1.0 - smoothstep(0.0, 0.5, abs(vDir.x)));
        col += vec3(0.20, 0.10, 0.06) * glow * 0.7;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), skyMat);
  scene.add(sky);

  // 달
  const moonPos = new THREE.Vector3(-620, 420, -1500);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(26, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xdfe9ff, toneMapped: false }));
  moon.position.copy(moonPos);
  scene.add(moon);
  const moonGlow = makeGlowSprite('#9fc4ff', 420, 0.55);
  moonGlow.position.copy(moonPos);
  scene.add(moonGlow);

  /* ---------- 도시 ---------- */
  const cityMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFog: { value: new THREE.Color(0x070a14) },
    },
    vertexShader: `
      attribute float aSeed;
      varying vec3 vW;
      varying vec3 vN;
      varying float vSeed;
      void main(){
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vSeed = aSeed;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uFog;
      varying vec3 vW;
      varying vec3 vN;
      varying float vSeed;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      void main(){
        vec3 n = normalize(vN);
        vec3 col;
        if (n.y > 0.55) {
          col = vec3(0.020, 0.028, 0.045);
          float beacon = step(0.88, hash(vec2(vSeed * 13.7, 4.1)));
          col += vec3(1.3, 0.18, 0.10) * beacon * 0.9;
        } else {
          float u = abs(n.x) > 0.5 ? vW.z : vW.x;
          vec2 c = vec2(u / 2.7 + vSeed * 137.0, vW.y / 3.3);
          vec2 cell = floor(c);
          vec2 f = fract(c);
          float lit = step(0.55, hash(cell + vSeed * 39.0));
          float win = smoothstep(0.14, 0.24, f.x) * smoothstep(0.86, 0.76, f.x)
                    * smoothstep(0.18, 0.30, f.y) * smoothstep(0.82, 0.70, f.y);
          float warm = step(0.52, hash(cell * 1.73 + vSeed * 7.0));
          vec3 wc = mix(vec3(0.42, 0.62, 1.0), vec3(1.0, 0.78, 0.48), warm);
          float flick = 0.82 + 0.18 * sin(uTime * 0.8 + hash(cell) * 40.0);
          float dim = 0.55 + 0.45 * smoothstep(-150.0, 20.0, vW.y);
          col = vec3(0.012, 0.018, 0.032) + wc * win * lit * flick * dim * 1.5;
          col += vec3(0.018, 0.030, 0.055) * (0.35 + 0.65 * f.y);
        }
        float d = length(vW - cameraPosition);
        float fog = smoothstep(120.0, 900.0, d);
        col = mix(col, uFog, fog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  const items = [];
  const STEP = 27;
  for (let gx = -19; gx <= 19; gx++) {
    for (let gz = -22; gz <= 11; gz++) {
      const x = gx * STEP + (Math.random() - 0.5) * 10;
      const z = gz * STEP + (Math.random() - 0.5) * 10;
      const r = Math.hypot(x, z);
      if (r < 52) continue;                       // 사무실 주변 비움
      if (Math.random() < 0.10) continue;          // 빈 필지
      const h = 42 + Math.pow(Math.random(), 2.0) * 110 + (r > 240 ? Math.random() * 55 : 0);
      const w = 9 + Math.random() * 13;
      const d = 9 + Math.random() * 13;
      items.push({ x, z, w, d, h, seed: Math.random() * 100 });
    }
  }
  const city = new THREE.InstancedMesh(bGeo, cityMat, items.length);
  const seeds = new Float32Array(items.length);
  const dummy = new THREE.Object3D();
  const BASE_Y = -190;
  items.forEach((b, i) => {
    dummy.position.set(b.x, BASE_Y + b.h / 2, b.z);
    dummy.rotation.y = 0;
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    city.setMatrixAt(i, dummy.matrix);
    seeds[i] = b.seed;
  });
  bGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  city.instanceMatrix.needsUpdate = true;
  city.frustumCulled = false;
  scene.add(city);

  /* ---------- 오피스 ---------- */
  const office = new THREE.Group();
  scene.add(office);

  const M = {
    deck: new THREE.MeshStandardMaterial({ color: 0x11161f, roughness: 0.42, metalness: 0.55 }),
    deckDark: new THREE.MeshStandardMaterial({ color: 0x0a0e16, roughness: 0.72, metalness: 0.28 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x303a4a, roughness: 0.34, metalness: 0.92 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.5, metalness: 0.7 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x0d1220, roughness: 0.85, metalness: 0.12 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xa8d8ff, transparent: true, opacity: 0.055, roughness: 0.06,
      metalness: 0.0, side: THREE.DoubleSide, depthWrite: false,
    }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x1a2130, roughness: 0.95, metalness: 0.0 }),
  };

  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

  // 바닥 슬라브
  const slab = box(30, 0.7, 21, M.deckDark);
  slab.position.set(0, -0.36, 0.6);
  office.add(slab);

  const floorTex = makeFloorTexture();
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(7, 5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(29.4, 20),
    new THREE.MeshStandardMaterial({
      color: 0x0d131d, roughness: 0.26, metalness: 0.62,
      map: floorTex, emissiveMap: floorTex, emissive: 0x2b4a72, emissiveIntensity: 0.35,
    }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.005, 0.6);
  office.add(floor);

  // 슬라브 가장자리 발광
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false, transparent: true, opacity: 0.55 });
  const edge = box(30.1, 0.035, 21.1, edgeMat);
  edge.position.set(0, -0.02, 0.6);
  office.add(edge);
  const underGlow = new THREE.Mesh(new THREE.PlaneGeometry(34, 25),
    new THREE.MeshBasicMaterial({ color: 0x1d4b7a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.set(0, -0.75, 0.6);
  office.add(underGlow);

  // 유리 커튼월 (앞면 z = -9)
  const glassWall = new THREE.Group();
  glassWall.position.set(0, 0, -9);
  const paneW = 29.4 / 5;
  for (let i = 0; i < 5; i++) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(paneW - 0.16, 4.1), M.glass);
    pane.position.set(-14.7 + paneW / 2 + i * paneW, 2.05, 0);
    glassWall.add(pane);
  }
  // 창틀
  for (let i = 0; i <= 5; i++) {
    const mull = box(0.07, 4.2, 0.14, M.metal);
    mull.position.set(-14.7 + i * paneW, 2.1, 0);
    glassWall.add(mull);
  }
  const topRail = box(29.4, 0.12, 0.18, M.metal); topRail.position.set(0, 4.16, 0);
  const botRail = box(29.4, 0.12, 0.18, M.metal); botRail.position.set(0, 0.06, 0);
  glassWall.add(topRail, botRail);
  office.add(glassWall);

  // 유리 반사 하이라이트
  const reflectMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const reflect = new THREE.Mesh(new THREE.PlaneGeometry(29.4, 4.1), reflectMat);
  reflect.position.set(0, 2.05, -8.94);
  office.add(reflect);

  // 측벽
  [-1, 1].forEach(sx => {
    const wall = box(0.3, 4.2, 20, M.wall);
    wall.position.set(sx * 14.85, 2.1, 0.6);
    office.add(wall);
    const strip = box(0.06, 0.05, 19.4, new THREE.MeshBasicMaterial({ color: 0x2f6fa8, toneMapped: false }));
    strip.position.set(sx * 14.68, 3.95, 0.6);
    office.add(strip);
    // 벽면 패널 라인
    for (let i = 0; i < 4; i++) {
      const p = box(0.04, 2.2, 0.03, new THREE.MeshBasicMaterial({ color: 0x1b3b5c, toneMapped: false }));
      p.position.set(sx * 14.68, 2.0, -7 + i * 4.6);
      office.add(p);
    }
  });

  // 천장 라이트 바
  for (let i = 0; i < 3; i++) {
    const bar = box(13, 0.06, 0.16, new THREE.MeshBasicMaterial({ color: 0xfff1d6, toneMapped: false }));
    bar.position.set(0, 4.05, 4.5 - i * 5.2);
    bar.material.color.setHex(0xffe9c7);
    office.add(bar);
    const l = new THREE.PointLight(0xffd9a8, 14, 16, 2);
    l.position.set(0, 3.85, 4.5 - i * 5.2);
    office.add(l);
  }

  /* ---------- 가구 헬퍼 ---------- */
  function chair(color = 0x1c2433) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.05 });
    const seat = box(0.56, 0.09, 0.56, mat); seat.position.y = 0.46; g.add(seat);
    const back = box(0.56, 0.62, 0.09, mat); back.position.set(0, 0.79, 0.26); back.rotation.x = -0.13; g.add(back);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.44, 8), M.metal);
    pole.position.y = 0.22; g.add(pole);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.04, 12), M.metal);
    base.position.y = 0.02; g.add(base);
    return g;
  }

  function plant(x, z, s = 1) {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.44, 12),
      new THREE.MeshStandardMaterial({ color: 0x1b2330, roughness: 0.6, metalness: 0.4 }));
    pot.position.y = 0.22; g.add(pot);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1f4a37, roughness: 0.8, metalness: 0.05, emissive: 0x0a1d15 });
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26 + Math.random() * 0.12, 0), leafMat);
      leaf.position.set((Math.random() - 0.5) * 0.4, 0.6 + i * 0.15, (Math.random() - 0.5) * 0.4);
      leaf.scale.set(1, 0.7, 1);
      g.add(leaf);
    }
    g.position.set(x, 0, z); g.scale.setScalar(s);
    return g;
  }

  // 화분
  office.add(plant(-13.4, 8.0, 1.35));
  office.add(plant(13.4, 8.0, 1.35));
  office.add(plant(-13.4, -7.4, 0.95));
  office.add(plant(13.4, -7.4, 0.95));

  // 회의 테이블
  const conf = new THREE.Group();
  conf.position.set(0, 0, -4.6);
  const tTop = box(6.4, 0.09, 2.2, new THREE.MeshStandardMaterial({ color: 0x141b27, roughness: 0.25, metalness: 0.55 }));
  tTop.position.y = 0.74; conf.add(tTop);
  const tLegMat = M.darkMetal;
  [-2.4, 2.4].forEach(x => {
    const leg = box(0.16, 0.7, 1.5, tLegMat);
    leg.position.set(x, 0.36, 0); conf.add(leg);
  });
  // 테이블 위 홀로그램 프로젝션 라인
  const tLine = box(6.0, 0.008, 0.02, new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false, transparent: true, opacity: 0.75 }));
  tLine.position.set(0, 0.792, 0); conf.add(tLine);
  // 의자 6
  [[-2, -1.5, 0], [0, -1.5, 0], [2, -1.5, 0], [-2, 1.5, Math.PI], [0, 1.5, Math.PI], [2, 1.5, Math.PI]].forEach(([x, z, ry]) => {
    const c = chair(0x18202c); c.position.set(x, 0, z); c.rotation.y = ry; conf.add(c);
  });
  office.add(conf);

  // 리셉션 바 (뒤쪽)
  const bar = new THREE.Group();
  bar.position.set(0, 0, 7.2);
  const counter = box(5.6, 1.02, 0.85, new THREE.MeshStandardMaterial({ color: 0x121924, roughness: 0.35, metalness: 0.45 }));
  counter.position.y = 0.51; bar.add(counter);
  const counterTop = box(5.9, 0.06, 1.0, new THREE.MeshStandardMaterial({ color: 0x223246, roughness: 0.2, metalness: 0.75 }));
  counterTop.position.y = 1.05; bar.add(counterTop);
  const barGlow = box(5.4, 0.03, 0.03, new THREE.MeshBasicMaterial({ color: 0xffb877, toneMapped: false }));
  barGlow.position.set(0, 0.98, -0.44); bar.add(barGlow);
  // 후면 선반
  const shelf = box(5.0, 1.6, 0.12, new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.8, metalness: 0.2 }));
  shelf.position.set(0, 1.9, -1.15); bar.add(shelf);
  for (let i = 0; i < 8; i++) {
    const b = box(0.12, 0.26 + Math.random() * 0.18, 0.12,
      new THREE.MeshStandardMaterial({ color: 0x2a3a4e, roughness: 0.3, metalness: 0.6, emissive: 0x101820 }));
    b.position.set(-2.1 + i * 0.6, 1.45 + Math.random() * 0.5, -1.06);
    bar.add(b);
  }
  office.add(bar);

  /* ---------- AI 워크스테이션 ---------- */
  const stations = [];
  const pickables = [];

  AGENTS.forEach((agent, idx) => {
    const color = new THREE.Color(agent.color);
    const g = new THREE.Group();
    g.position.set(agent.x, 0, 1.2);
    g.userData.agentId = agent.id;

    // 바닥 링
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.58, 72),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015;
    g.add(ring);

    // 빛 기둥
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 3.4, 32, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.055, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    beam.position.y = 1.7;
    g.add(beam);

    // 데스크
    const deskTop = box(2.7, 0.08, 1.15, M.deck);
    deskTop.position.set(0, 0.75, 0); g.add(deskTop);
    const deskEdge = box(2.72, 0.012, 0.035, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    deskEdge.position.set(0, 0.795, -0.575); g.add(deskEdge);
    [-1.15, 1.15].forEach(x => {
      const leg = box(0.09, 0.72, 0.9, M.metal);
      leg.position.set(x, 0.36, 0); g.add(leg);
    });

    // 모니터
    const monFrame = box(1.15, 0.66, 0.06, M.metal);
    monFrame.position.set(0, 1.2, -0.32); monFrame.rotation.x = -0.05; g.add(monFrame);
    const screenTex = makeScreenTexture(agent.color, idx);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.58),
      new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
    screen.position.set(0, 1.2, -0.286); screen.rotation.x = -0.05; g.add(screen);
    const monNeck = box(0.07, 0.2, 0.07, M.metal); monNeck.position.set(0, 0.86, -0.34); g.add(monNeck);
    const monBase = box(0.42, 0.02, 0.24, M.metal); monBase.position.set(0, 0.795, -0.34); g.add(monBase);

    // 키보드 / 마우스
    const kb = box(0.7, 0.03, 0.22, M.darkMetal); kb.position.set(0, 0.80, 0.12); g.add(kb);
    const ms = box(0.1, 0.03, 0.15, M.darkMetal); ms.position.set(0.52, 0.80, 0.12); g.add(ms);

    // 데스크 램프
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 8), M.metal);
    lampPole.position.set(1.12, 1.05, -0.1); g.add(lampPole);
    const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.14, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x2b3546, roughness: 0.4, metalness: 0.8, emissive: 0xffb066, emissiveIntensity: 0.55 }));
    lampHead.position.set(1.12, 1.34, -0.1); lampHead.rotation.x = Math.PI; g.add(lampHead);
    const lampLight = new THREE.PointLight(0xffbe83, 3.2, 4.2, 2);
    lampLight.position.set(1.12, 1.24, -0.1); g.add(lampLight);

    // 의자
    const ch = chair(0x1b2331); ch.position.set(0, 0, 1.05); ch.rotation.y = Math.PI; g.add(ch);

    // 코어 (부유 구체)
    const coreMat = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 2.1, roughness: 0.18, metalness: 0.65,
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), coreMat);
    core.position.set(0, 2.05, -0.1);
    g.add(core);
    const wire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1),
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.28, toneMapped: false }));
    wire.position.copy(core.position);
    g.add(wire);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.008, 8, 80),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, toneMapped: false }));
    ring2.position.copy(core.position);
    ring2.rotation.x = Math.PI / 2.3;
    g.add(ring2);
    const ring3 = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.005, 8, 80),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, toneMapped: false }));
    ring3.position.copy(core.position);
    ring3.rotation.x = Math.PI / 1.7; ring3.rotation.y = 0.6;
    g.add(ring3);
    const coreLight = new THREE.PointLight(color, 5.5, 6.5, 2);
    coreLight.position.copy(core.position);
    g.add(coreLight);

    // 홀로그램 라벨
    const labelData = makeLabelCanvas(agent.name, agent.role, '대기 중', agent.color);
    const labelTex = new THREE.CanvasTexture(labelData.canvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, toneMapped: false }));
    label.scale.set(2.5, 0.88, 1);
    label.position.set(0, 2.95, -0.1);
    g.add(label);

    // 호버 안내판 (책상 앞)
    const plate = box(0.62, 0.16, 0.02, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, toneMapped: false }));
    plate.position.set(0, 0.70, -0.6); g.add(plate);

    office.add(g);
    pickables.push(g);
    stations.push({ agent, group: g, core, wire, ring2, ring3, ring, beam, label, labelData, labelTex, seed: Math.random() * 10, color });
  });

  /* ---------- 부유 입자 ---------- */
  const pCount = 260;
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 28;
    pPos[i * 3 + 1] = Math.random() * 4.2;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 18;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const dust = new THREE.Points(pGeo, new THREE.PointsMaterial({
    color: 0x9fc4ff, size: 0.017, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  office.add(dust);

  /* ---------- 카메라 프리셋 ---------- */
  const PRESETS = {
    overview: { p: [0, 6.8, 16.2], t: [0, 1.55, -2.4], m: { p: [13.2, 8.4, 15.8], t: [-1.6, 1.3, -1.2] } },
    city: { p: [0, 2.1, 3.4], t: [0, 4.6, -75], m: { p: [3.2, 2.35, 5.4], t: [0.4, 5.2, -70] } },
  };
  AGENTS.forEach(a => {
    PRESETS[a.id] = {
      p: [a.x * 0.9, 2.45, 6.4], t: [a.x, 1.55, 0.6],
      m: { p: [a.x * 0.95, 2.8, 9.0], t: [a.x, 1.62, 0.6] },
    };
  });

  let tween = null;
  function setCam(key, dur = 1.15) {
    const pr = PRESETS[key];
    if (!pr) return;
    const v = (camera.aspect < 1.0 && pr.m) ? pr.m : pr;
    tween = {
      fromP: camera.position.clone(), fromT: controls.target.clone(),
      toP: new THREE.Vector3(...v.p), toT: new THREE.Vector3(...v.t),
      t: 0, dur,
    };
    setActiveCamBtn(key);
  }
  const easeInOut = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

  /* ---------- 클릭 선택 ---------- */
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPos = null;

  function onPointerDown(e) {
    downPos = { x: e.clientX, y: e.clientY };
  }
  function onPointerUp(e) {
    if (!downPos) return;
    const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (moved > 8) return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickables, true);
    if (!hits.length) return;
    let o = hits[0].object;
    while (o && !o.userData.agentId) o = o.parent;
    if (o && o.userData.agentId) {
      showAgentCard(o.userData.agentId);
      pulseStation(o.userData.agentId);
    }
  }
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  /* ---------- 애니메이션 ---------- */
  const clock = new THREE.Clock();
  let camUserInteracted = false;
  controls.addEventListener('start', () => { tween = null; camUserInteracted = true; });

  function animate() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const e = easeInOut(tween.t);
      camera.position.lerpVectors(tween.fromP, tween.toP, e);
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      if (tween.t >= 1) tween = null;
    }

    cityMat.uniforms.uTime.value = t;
    skyMat.uniforms.uTime.value = t;

    stations.forEach((s) => {
      const bob = Math.sin(t * 1.15 + s.seed) * 0.06;
      s.core.position.y = 2.05 + bob;
      s.core.rotation.y = t * 0.6 + s.seed;
      s.core.rotation.x = t * 0.25;
      s.wire.position.y = s.core.position.y;
      s.wire.rotation.y = -t * 0.35;
      s.ring2.position.y = s.core.position.y;
      s.ring2.rotation.z = t * 0.9;
      s.ring3.position.y = s.core.position.y + Math.sin(t * 0.8 + s.seed) * 0.03;
      s.ring3.rotation.z = -t * 0.6;
      s.label.position.y = 2.95 + Math.sin(t * 0.9 + s.seed) * 0.035;
      const pulse = 0.36 + 0.16 * Math.sin(t * 1.6 + s.seed);
      s.ring.material.opacity = pulse;
      s.beam.material.opacity = 0.045 + 0.02 * Math.sin(t * 1.2 + s.seed);

      // 선택된 좌석 강조
      const sel = state.selectedAgent === s.agent.id;
      s.group.scale.lerp(new THREE.Vector3(sel ? 1.05 : 1, sel ? 1.05 : 1, sel ? 1.05 : 1), 0.08);
    });

    dust.rotation.y = t * 0.008;
    dust.position.y = Math.sin(t * 0.3) * 0.05;

    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  function onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
  }
  window.addEventListener('resize', onResize);

  function pulseStation(id) {
    const s = stations.find(x => x.agent.id === id);
    if (!s) return;
    let n = 0;
    const iv = setInterval(() => {
      s.ring.material.opacity = n % 2 ? 0.9 : 0.2;
      if (++n > 5) { clearInterval(iv); s.ring.material.opacity = 0.42; }
    }, 110);
  }

  function setLabelStatus(id, text) {
    const s = stations.find(x => x.agent.id === id);
    if (!s) return;
    if (s.labelData.status === text) return;
    const d = makeLabelCanvas(s.agent.name, s.agent.role, text, s.agent.color);
    s.labelData = d;
    s.labelTex.image = d.canvas;
    s.labelTex.needsUpdate = true;
  }

  sceneRef = { scene, camera, controls, renderer, setCam, setLabelStatus, stations, PRESETS };
  window.__scene = sceneRef;

  // 시작 카메라 인트로
  camera.position.set(0, 11.5, 27);
  controls.target.set(0, 2.2, -2.4);
  setTimeout(() => setCam('overview', 2.2), 380);

  animate();
  return sceneRef;
}

/* ---------- 텍스처 헬퍼 ---------- */
function makeGlowSprite(color, size, opacity) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, color);
  g.addColorStop(0.25, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.globalAlpha = opacity;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  spr.scale.set(size, size, 1);
  return spr;
}

function makeFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a0f18';
  ctx.fillRect(0, 0, 256, 256);
  // 미세 노이즈
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = `rgba(120,170,230,${Math.random() * 0.035})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  ctx.strokeStyle = 'rgba(110,170,235,0.30)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(0.7, 0.7, 254.6, 254.6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeScreenTexture(color, idx) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 288;
  const ctx = c.getContext('2d');
  const grd = ctx.createLinearGradient(0, 0, 512, 288);
  grd.addColorStop(0, '#070d18');
  grd.addColorStop(1, '#0d1727');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, 512, 288);
  // 상단 바
  ctx.fillStyle = color; ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, 512, 6);
  ctx.globalAlpha = 1;
  // 창 프레임
  ctx.strokeStyle = 'rgba(120,180,240,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 22, 180, 250);
  ctx.strokeRect(210, 22, 286, 120);
  ctx.strokeRect(210, 156, 286, 116);
  // 코드 라인
  const words = ['const', 'await', 'sync', 'task', 'agent', 'status', 'room', 'push', 'select', 'update'];
  for (let i = 0; i < 20; i++) {
    const y = 36 + i * 11;
    ctx.fillStyle = color; ctx.globalAlpha = 0.25 + Math.random() * 0.5;
    const w = 30 + Math.random() * 150;
    ctx.fillRect(26 + (i % 3) * 8, y, w, 3);
  }
  ctx.globalAlpha = 1;
  // 차트
  ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.9;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const x = 220 + i * 22;
    const y = 150 - (20 + Math.sin(i * 1.3 + idx) * 24 + Math.random() * 18);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = color; ctx.globalAlpha = 0.55;
    ctx.fillRect(220 + i * 46, 246, 26, 18);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLabelCanvas(name, role, status, color) {
  const W = 512, H = 180;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const r = 26;
  // 배경
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, 'rgba(10,17,29,0.92)');
  bg.addColorStop(1, 'rgba(16,26,44,0.78)');
  roundRect(ctx, 6, 6, W - 12, H - 12, r);
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = color; ctx.globalAlpha = 0.55; ctx.lineWidth = 3; ctx.stroke();
  ctx.globalAlpha = 1;

  // 좌측 컬러 바
  ctx.fillStyle = color;
  roundRect(ctx, 26, 42, 6, 96, 3); ctx.fill();

  // 이름
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 52px system-ui, -apple-system, "Noto Sans KR", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 52, 76);

  // 역할
  ctx.fillStyle = 'rgba(190,208,232,0.75)';
  ctx.font = '400 25px system-ui, -apple-system, "Noto Sans KR", sans-serif';
  ctx.fillText(role, 53, 118);

  // 상태 pill
  ctx.font = '700 24px system-ui, -apple-system, "Noto Sans KR", sans-serif';
  const tw = ctx.measureText(status).width;
  const px = 52, py = 136;
  roundRect(ctx, px, py, tw + 34, 32, 16);
  ctx.fillStyle = color; ctx.globalAlpha = 0.18; ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(status, px + 17, py + 17);

  // 우측 신호
  ctx.beginPath();
  ctx.arc(W - 60, 54, 9, 0, Math.PI * 2);
  ctx.fillStyle = color; ctx.fill();
  ctx.beginPath();
  ctx.arc(W - 60, 54, 16, 0, Math.PI * 2);
  ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.stroke();
  ctx.globalAlpha = 1;

  return { canvas, status };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ---------- 카메라 버튼 상태 ---------- */
function setActiveCamBtn(key) {
  $$('.cam-btn').forEach(b => b.classList.toggle('is-active', b.dataset.cam === key));
}
function focusAgent(agentId) {
  if (sceneRef) sceneRef.setCam(agentId);
  setActiveCamBtn(agentId);
}
function focusAgentByName(name) {
  const a = AGENT_BY_NAME[name];
  if (a) showAgentCard(a.id);
}

/* ------------------------------------------------------------
   8. UI 배선
   ------------------------------------------------------------ */
function wireUI() {
  // 카메라 프리셋
  $$('.cam-btn').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.cam;
      if (key === 'city' || key === 'overview') { hideAgentCard(); }
      if (sceneRef) sceneRef.setCam(key);
      setActiveCamBtn(key);
    };
  });

  // 채팅
  $('#chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#chatInput');
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    $('#feed').dataset.fresh = '1';
    await postMessage(state.sender, v);
  });

  // 업무 추가
  const assigneeSel = $('#taskAssignee');
  assigneeSel.innerHTML = AGENTS.map(a => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join('');
  $('#taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#taskInput');
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    await addTask(v, assigneeSel.value);
  });

  // AI 카드
  $('#agentCardClose').onclick = hideAgentCard;

  // HUD 토글
  const hud = $('#hud');
  $('#hudToggle').onclick = () => {
    hud.classList.add('hidden');
    $('#hudRestore').hidden = false;
  };
  $('#hudRestore').onclick = () => {
    hud.classList.remove('hidden');
    $('#hudRestore').hidden = true;
  };

  // 모바일 탭
  function openMobilePanel(tab) {
    $$('.panel').forEach(p => p.classList.toggle('is-open', p.dataset.tab === tab));
    $$('.m-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
  }
  $$('.m-tab').forEach(b => {
    b.onclick = () => {
      if (b.dataset.tab === 'db') { openDbModal(); return; }
      const isOpen = b.classList.contains('is-active');
      $$('.m-tab').forEach(x => x.classList.toggle('is-active', false));
      if (isOpen) { $$('.panel').forEach(p => p.classList.remove('is-open')); return; }
      openMobilePanel(b.dataset.tab);
    };
  });

  // DB 모달
  $('#dbBtn').onclick = openDbModal;
  $('#modeChip').onclick = openDbModal;
  $$('[data-close]').forEach(el => el.onclick = closeDbModal);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDbModal(); });
  $$('.m-tab-btn').forEach(b => {
    b.onclick = () => {
      $$('.m-tab-btn').forEach(x => x.classList.toggle('is-active', x === b));
      $$('.mtab').forEach(s => s.classList.toggle('is-active', s.dataset.mtabBody === b.dataset.mtab));
    };
  });

  // SQL
  $('#sqlBlock').innerHTML = '<code>' + esc(SQL_TEXT) + '</code>';
  $('#copySql').onclick = (e) => copyText(SQL_TEXT, e.currentTarget);
  $$('.btn-copy[data-copy-target]').forEach(btn => {
    btn.onclick = (e) => {
      const pre = e.currentTarget.parentElement.querySelector('pre');
      copyText(pre ? pre.innerText : '', e.currentTarget);
    };
  });
  $('#copyShare').onclick = (e) => copyText(shareLink(), e.currentTarget);

  // 연결
  $('#sbConnect').onclick = async () => {
    const url = $('#sbUrl').value;
    const key = $('#sbKey').value;
    const st = $('#connStatus');
    st.className = 'conn-status';
    st.textContent = '연결 확인 중…';
    try {
      await connectSupabase(url, key);
      st.className = 'conn-status ok';
      st.textContent = '연결되었습니다. 이제 모든 기기·AI가 같은 방을 씁니다.';
      closeDbModal();
    } catch (err) {
      st.className = 'conn-status err';
      st.textContent = err.message || String(err);
    }
  };
  $('#sbDisconnect').onclick = () => {
    disconnectSupabase();
    $('#connStatus').className = 'conn-status';
    $('#connStatus').textContent = '로컬 체험 모드로 전환했습니다.';
    closeDbModal();
  };

  window.addEventListener('resize', () => {
    if (!isMobile()) $$('.panel').forEach(p => p.classList.remove('is-open'));
  });
}

function openDbModal() {
  const cfg = getCfg();
  if (cfg) { $('#sbUrl').value = cfg.url; $('#sbKey').value = cfg.key; }
  refreshInfo();
  $('#dbModal').hidden = false;
  if (isMobile()) $$('.panel').forEach(p => p.classList.remove('is-open'));
}
function closeDbModal() { $('#dbModal').hidden = true; }

/* ------------------------------------------------------------
   9. 부트
   ------------------------------------------------------------ */
async function boot() {
  window.__office.supabaseSdk = !!(window.supabase && window.supabase.createClient);

  // 저장된 발신자
  state.sender = localStorage.getItem(LS.sender) || '경태';

  // 데이터 로드
  loadLocal();
  setupBroadcast();

  renderSenders();
  renderMessages();
  renderTasks();
  updateModeChip();
  wireUI();

  const s = initScene();
  window.__office.webgl = !!s;
  renderTasks();  // 3D 라벨에 업무 현황 반영

  // 자동 연결: URL 해시 → 저장된 설정 순
  const hashCfg = readHashCfg();
  const savedCfg = getCfg();
  const cfg = hashCfg || savedCfg;
  if (cfg) {
    $('#bootSub').textContent = '실시간 DB에 연결하는 중…';
    try {
      await connectSupabase(cfg.url, cfg.key, { silent: !!hashCfg });
      if (hashCfg) toast('공유 링크로 실시간 DB에 연결되었습니다.', 'ok');
    } catch (e) {
      updateModeChip('error');
      toast('DB 자동 연결 실패: ' + e.message + ' — 로컬 체험 모드로 시작합니다.', 'err');
      state.mode = 'local';
      window.__office.mode = 'local';
      updateModeChip();
      loadLocal(); renderMessages(); renderTasks();
    }
  }

  refreshInfo();
  setTimeout(() => $('#bootScreen').classList.add('hide'), 550);
  window.__office.ready = true;
  window.__office.counts = { messages: state.messages.length, tasks: state.tasks.length };
}

boot();
