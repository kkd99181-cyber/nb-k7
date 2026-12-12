// 앱 셸: 잠금 → 데이터 → 해시 라우팅 → 화면 렌더 + 화면 안 조작(체크·결제·메모·바우처·복사·계산기·설정) + 공용 시트(바우처·택시 주소·대본·가이드·열차 상세·검색)
import { openWithStoredKey, openWithPassword, openAsset, clearKey, forgetKey, OpenError } from './data.js';
import { setupServiceWorker } from './sw-client.js';
import { formatDuration } from './core/now.js';
import { esc, icon, index, copyButton, localTime, dateLabel, legTitle, voucherButton, voucherSlot, item, MODE_LABEL, navButtons, legFrom } from './ui.js';
import { setChecked, setPaid, setMemo, memoOf, paidSet, resetAll } from './state.js';
import { searchAll } from './core/search.js';
import { viewNow, nowTitle } from './views/now.js';
import { viewDays, guideList } from './views/days.js';
import { viewMore, viewGuides, viewStays } from './views/more.js';
import { viewBookings, viewMoves, viewVouchers } from './views/bookings.js';
import { viewMoney, calc, calcResult, resetCalc } from './views/money.js';
import { viewCheck } from './views/check.js';
import { viewSettings } from './views/settings.js';
import { setupPlayer, playPlace, stop as stopAudio, nowPlaying, audioStatus, downloadAll, collapsePlayer } from './audio.js';

const $ = (id) => document.getElementById(id);

// 예약: #/vouchers(=#/bookings, 티켓 먼저) · #/moves · #/bookings/all|<예약 ID>|grp-<종류>(전체). 준비·설정·가이드·숙소는 더보기 아래
const ROUTES = {
  now: { title: '오늘', tab: 'now', render: (ctx) => viewNow(ctx) },
  days: { title: '일정', tab: 'days', render: (ctx, arg) => viewDays(ctx, arg) },
  bookings: { title: '예약', tab: 'bookings', render: (ctx, arg) => (arg ? viewBookings(ctx) : viewVouchers(ctx)) },
  vouchers: { title: '예약', tab: 'bookings', render: viewVouchers },
  moves: { title: '예약', tab: 'bookings', render: (ctx) => viewMoves(ctx) },
  money: { title: '비용', tab: 'money', render: (ctx) => viewMoney(ctx) },
  more: { title: '더보기', tab: 'more', render: viewMore },
  guides: { title: '오디오 가이드', tab: 'more', back: '#/more', render: viewGuides },
  stays: { title: '숙소 주소', tab: 'more', back: '#/more', render: viewStays },
  check: { title: '준비', tab: 'more', back: '#/more', render: viewCheck },
  settings: { title: '설정', tab: 'more', back: '#/more', render: (ctx) => viewSettings(ctx) },
};

let data = null;
let ix = null;
let locked = true;      // 잠금·오류 화면에서는 어떤 경로로도 복호화 데이터를 다시 그리지 않는다
let session = 0;        // 잠금·화면 이탈 때 늘려서, 늦게 끝난 바우처 복호화 결과를 버린다
let lastRoute = null;
const openRows = new Set(); // 펼친 일정 행(다시 그려도 유지)
const openVouchers = new Map(); // 연 바우처: 공개 이름 → { url(Blob), type }. 같은 화면에서 다시 그려도 유지

let pendingRow = null;   // 검색에서 고른 일정 행: 화면을 그린 뒤 그 행으로 스크롤
let searchQuery = '';

/** 연 바우처의 Blob URL 해제(화면 이탈·잠금·페이지 종료). 그 이미지를 띄운 시트도 함께 닫는다 */
function releaseVouchers() {
  if (sheetKind === 'voucher') closeSheet();
  for (const v of openVouchers.values()) URL.revokeObjectURL(v.url);
  openVouchers.clear();
  session++;
}

// ── 공용 시트: 전체 화면. 열려 있는 동안 뒤 화면은 inert, Esc·닫기로 닫고 원래 포커스로 돌아감 ──
let sheetKind = null;
let sheetReturn = null;
const BEHIND = ['.appbar', '#view', '.tabbar', '#player', '#update'];
const lastCtx = () => ({ data, ix, nowMs: Date.now(), paid: paidSet(), openRows, openVouchers, nowPlaying: nowPlaying() });
const closeBtn = '<button class="sheet__close" type="button" data-sheet-close aria-label="닫기">' + icon('close') + '</button>';

function openSheet(kind, html, { paper = false, focus = null } = {}) {
  if (!sheetKind) sheetReturn = document.activeElement;
  sheetKind = kind;
  const panel = $('sheet-panel');
  panel.className = `sheet__panel${paper ? ' paper' : ''}`;
  panel.innerHTML = html;
  $('sheet').hidden = false;
  document.body.classList.add('sheet-open');
  for (const sel of BEHIND) { const el = document.querySelector(sel); if (el) el.inert = true; }
  (focus ? $(focus) : panel).focus({ preventScroll: true });
}
function closeSheet() {
  if (!sheetKind) return;
  sheetKind = null;
  sheetGuide = null;
  $('sheet').hidden = true;
  $('sheet-panel').innerHTML = ''; // 이미지·대본·검색 결과를 화면에 남기지 않음
  document.body.classList.remove('sheet-open');
  for (const sel of BEHIND) { const el = document.querySelector(sel); if (el) el.inert = false; }
  if (sheetReturn?.isConnected) sheetReturn.focus({ preventScroll: true });
  sheetReturn = null;
}
const sheetHead = (title) => `<div class="sheet__bar"><h2 class="sheet__title" id="sheet-title">${esc(title)}</h2>${closeBtn}</div>`;

function showVoucherFull(name) {
  const v = openVouchers.get(name);
  if (!v) return;
  const b = data.bookings.find((x) => x.voucher === name);
  openSheet('voucher', `${sheetHead(`${b?.title ?? ''} 바우처`)}<div class="sheet__body sheet__body--image"><img src="${esc(v.url)}" alt="${esc(b?.title ?? '')} 바우처"></div>`, { paper: true });
}

function showTaxi(id) {
  const b = ix.bookings.get(id);
  if (!b?.address) return;
  openSheet('taxi', `${sheetHead('택시 주소')}
    <div class="sheet__body taxi">
      <p class="taxi__name">${esc(b.title)}</p>
      <p class="taxi__addr">${esc(b.address)}</p>
      ${b.contact?.phone ? `<p class="taxi__phone">${esc(b.contact.phone)}</p>` : ''}
      <div class="links">${copyButton(b.address, { label: '주소', mono: false })}</div>
    </div>
    <button type="button" class="btn btn--lg btn--block taxi__close" data-sheet-close>닫기</button>`, { paper: true });
}

function showScript(p, t) {
  if (!t?.transcript) return;
  const paras = t.transcript.split(/\n{2,}/).map((x) => `<p>${esc(x.trim())}</p>`).join('');
  openSheet('script', `${sheetHead(t.title)}<div class="sheet__body script"><p class="note">${esc(p?.title ?? '')}${t.locationHint ? ` · ${esc(t.locationHint)}` : ''}</p>${paras}</div>`);
}

/** 장소 가이드 시트: 트랙을 누르면 시트를 닫고 펼친 재생 화면으로 */
let sheetGuide = null;
function guideBody(p) {
  return `${sheetHead(p.title)}<div class="sheet__body"><p class="note">${p.tracks.filter((t) => t.file).length}편 · 동선 순서 · 들음 표시는 이 폰에만</p>${guideList(lastCtx(), p, p.tracks.filter((t) => t.file), { pending: true })}</div>`;
}
function showGuide(placeId) {
  const p = data.audio.places.find((x) => x.id === placeId);
  if (!p) return;
  sheetGuide = p.id;
  openSheet('guide', guideBody(p));
}

/** 구간 상세 시트: 출발·도착(현지 역명·시각), 편·좌석·승강장, 이 구간과 같은 날 다음 구간의 티켓, 그날 일정으로 */
function showLegDetail(legId) {
  const leg = ix.legs.get(legId);
  if (!leg) return;
  const b = ix.bookings.get(leg.bookingId);
  const at = (e) => (e.atUtc ? `${dateLabel(e.local.slice(0, 10))} ${localTime(e.atUtc, e.tz)}` : '시각 미정');
  const facts = [leg.service, leg.carrier, leg.coach ? `${leg.coach}호차` : null, leg.seat ? `좌석 ${leg.seat}` : null,
    leg.from.terminal ? `출발 터미널 ${leg.from.terminal}` : null, leg.to.terminal ? `도착 터미널 ${leg.to.terminal}` : null,
    leg.from.platform ? `승강장 ${leg.from.platform}(당일 전광판 확인)` : null].filter(Boolean).map(esc);
  const date = leg.from.local?.slice(0, 10);
  const later = data.legs.filter((l) => l !== leg && l.from.atUtc && leg.to.atUtc && l.from.atUtc >= leg.to.atUtc && l.from.local?.slice(0, 10) === date)
    .sort((a, c) => a.from.atUtc - c.from.atUtc)[0];
  const gap = later ? later.from.atUtc - leg.to.atUtc : null;
  const lb = later ? ix.bookings.get(later.bookingId) : null;
  const day = data.days.find((d) => d.date === date);
  const ctx = lastCtx();
  const ticket = (bk, label) => (bk?.voucher ? `<div class="links">${voucherButton(ctx, bk, label, '', 'btn btn--lg btn--block')}</div>${voucherSlot(ctx, bk)}` : '');
  openSheet('leg', `${sheetHead(`${MODE_LABEL[leg.mode] ?? '이동'} 상세`)}
    <div class="sheet__body">
      <dl class="kv">
        <dt>출발</dt><dd>${esc(leg.from.name ?? '')} · ${at(leg.from)}</dd>
        <dt>도착</dt><dd>${esc(leg.to.name ?? '')} · ${at(leg.to)}${leg.to.tz !== leg.from.tz ? ' <small>도착지 현지 시각</small>' : ''}</dd>
        ${leg.durationMin ? `<dt>소요</dt><dd>${formatDuration(leg.durationMin * 60000)}</dd>` : ''}
        ${facts.length ? `<dt>정보</dt><dd>${facts.join(' · ')}</dd>` : ''}
        <dt>상태</dt><dd>${leg.status === 'booked' ? '예약 완료' : '<span class="hot">미예약</span>'}${leg.ref ?? b?.ref ? ` · 예약 번호 ${copyButton(leg.ref ?? b.ref)}` : ''}</dd>
      </dl>
      ${ticket(b, '이번 승차권 보기')}
      ${later ? `<h3 class="sheet__sub">다음 구간</h3>
      <p class="note">${esc(legTitle(later, lb))} · ${at(later.from)} 출발${gap != null && gap <= 3 * 3600000 ? ` · 갈아타는 시간 ${formatDuration(gap)}(시간표 기준)` : ''}${later.status === 'booked' ? '' : ' · <span class="hot">미예약</span>'}</p>
      ${lb && lb !== b ? ticket(lb, '다음 승차권 보기') : ''}` : ''}
      ${legFrom(leg) ? navButtons(legFrom(leg), 'transit', '출발지 길안내', { small: true }) : ''}
      ${day ? `<a class="btn btn--lg btn--block" href="#/days/${esc(day.id)}" data-sheet-close>전체 일정 보기</a>` : ''}
    </div>`);
}

const KIND_LABEL = { event: '일정', memo: '메모', booking: '예약', audio: '오디오', check: '준비' };
function searchResults() {
  if (!searchQuery.trim()) return '<p class="note">일정 · 예약 · 메모 · 오디오 가이드 · 준비 항목에서 찾아요</p>';
  const list = searchAll(data, searchQuery, memoOf);
  if (!list.length) return '<p class="note">찾는 항목이 없어요. 낱말을 줄여 보세요</p>';
  return `<ul class="list results">${list.map((r) => `<li><button class="list__row results__item" type="button" data-go="${r.kind}" data-go-id="${esc(r.bookingId ?? r.id)}"${r.dayId ? ` data-go-day="${esc(r.dayId)}"` : ''}${r.key ? ` data-go-key="${esc(r.key)}"` : ''}>
    <span class="list__main"><span class="list__title">${esc(r.title)}</span><span class="list__sub">${esc(r.sub)}</span></span><span class="chip chip--quiet">${KIND_LABEL[r.kind]}</span></button></li>`).join('')}</ul>`;
}
function openSearch() {
  if (locked || !data) return;
  openSheet('search', `<div class="sheet__bar"><h2 class="sr-only" id="sheet-title">검색</h2>
    <label class="sheet__search"><span class="sr-only">검색어</span>${icon('search')}<input class="input" id="search-in" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="일정·예약·가이드·메모 검색" value="${esc(searchQuery)}"></label>${closeBtn}</div>
    <div class="sheet__body" id="search-out" aria-live="polite">${searchResults()}</div>`, { focus: 'search-in' });
}
/** 검색 결과로 이동: 일정은 그날 화면에서 그 행을 펼쳐 보여 주고, 예약은 그 꼬리표로 */
function go(btn) {
  const { go: kind, goId, goDay, goKey } = btn.dataset;
  closeSheet();
  let hash = '#/check';
  if (kind === 'check') hash = `#/check/item-${goId}`;
  else if (kind === 'booking') hash = `#/bookings/${goId}`;
  else if (goDay) { hash = `#/days/${goDay}`; if (goKey) { openRows.add(goKey); pendingRow = goKey; } }
  if (location.hash === hash) { render(true); afterNavigate(); } else location.hash = hash;
}
function afterNavigate() {
  if (pendingRow) {
    const row = [...document.querySelectorAll('details[data-row]')].find((d) => d.dataset.row === pendingRow);
    pendingRow = null;
    if (row) {
      const head = row.querySelector('summary');
      head.scrollIntoView({ block: 'center' });
      head.focus({ preventScroll: true });
      return;
    }
  }
  const { name, arg } = route();
  if (name === 'check' && arg?.startsWith('item-')) {
    const input = [...document.querySelectorAll('[data-check]')].find((el) => el.dataset.check === arg.slice(5));
    if (input) {
      input.closest('.check').scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
      return;
    }
  }
  if (name === 'bookings' && arg) {
    const target = document.getElementById(`b-${arg}`) ?? (arg.startsWith('grp-') && document.getElementById(arg));
    if (target) { target.scrollIntoView({ block: 'start' }); return; }
  }
  scrollTo(0, 0);
}

/** 복사: Clipboard API, 안 되면(iOS 일부·http) 임시 입력칸 선택 복사. 버튼 안 배지만 1.8초 바꾼다 */
async function copyFrom(btn) {
  const text = btn.dataset.copy;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  const badge = btn.querySelector('.copy__badge');
  if (!badge) return;
  badge.textContent = ok ? '복사됨' : '복사 안 됨';
  btn.classList.toggle('copy--done', ok);
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { badge.textContent = '복사'; btn.classList.remove('copy--done'); }, 1800);
}

function route() {
  const [, name = 'now', arg = null] = location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?/) ?? [];
  return { name: ROUTES[name] ? name : 'now', arg };
}

function render(navigating = false) {
  if (locked || !data) return;
  const nowMs = Date.now();
  const { name, arg } = route();
  if (lastRoute !== null && name !== lastRoute) releaseVouchers(); // 예약 화면을 떠나면 바우처 닫음
  lastRoute = name;
  const r = ROUTES[name];
  for (const a of document.querySelectorAll('.tabbar__item')) {
    if (a.dataset.tab === r.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const ctx = { data, ix, nowMs, paid: paidSet(), openRows, openVouchers, nowPlaying: nowPlaying() };
  document.body.dataset.route = name;
  $('appbar-title').innerHTML = r.back ? `<a class="appbar__back" href="${r.back}" aria-label="더보기로 돌아가기">${icon('chev', 'icon')}</a>${esc(r.title)}` : esc(name === 'now' ? nowTitle(ctx) : r.title);
  const dayScroll = navigating ? null : document.querySelector('.days')?.scrollLeft;
  $('view').innerHTML = r.render(ctx, arg);
  if (name === 'settings') showVersion();
  const saved = $('view').querySelector('[data-ticket-cache]');
  if (saved && navigator.serviceWorker?.controller && globalThis.caches) {
    caches.match(saved.dataset.ticketCache).then(hit => { saved.hidden = !hit?.ok; }).catch(() => {});
  }
  if ($('audio-dl') || $('offline-ready')) showAudioStatus();
  if (name === 'days') {
    const selected = document.querySelector('.days__item[aria-selected="true"]');
    if (selected) {
      const strip = selected.parentElement;
      strip.scrollLeft = dayScroll ?? (selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2);
    }
  }
}

/** 입력 중(메모)에는 주기적 다시 그리기를 건너뛴다 */
const typing = () => document.activeElement?.matches?.('#view textarea, #view input');

function showVersion() {
  const ctl = navigator.serviceWorker?.controller;
  if (!ctl) return;
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.version && $('app-version')) $('app-version').textContent = e.data.version; }, { once: true });
  ctl.postMessage('VERSION');
}

function bindViewEvents() {
  const view = $('view');
  view.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.check) { setChecked(t.dataset.check, t.checked); render(); }
    else if (t.dataset.paid) { setPaid(t.dataset.paid, t.checked); render(); }
  });
  // 메모는 입력할 때마다 바로 저장한다(앱이 곧바로 닫히거나 새로고침돼도 남도록)
  view.addEventListener('input', (e) => {
    if (e.target.dataset.memo) setMemo(e.target.dataset.memo, e.target.value);
    if ('fxInput' in e.target.dataset) { calc.input = e.target.value; $('fx-out').innerHTML = calcResult(data); } // 결과 줄만 바꿈(입력칸 유지)
  });
  view.addEventListener('toggle', (e) => {
    const key = e.target.dataset?.row;
    if (key) { if (e.target.open) openRows.add(key); else openRows.delete(key); }
  }, true);
  view.addEventListener('click', async (e) => {
    if (sharedClick(e)) return;
    const fx = e.target.closest('[data-fx-cur], [data-fx-dir], [data-fx-clear]');
    if (fx) {
      if (fx.dataset.fxCur) calc.cur = fx.dataset.fxCur;
      if ('fxDir' in fx.dataset) calc.dir = calc.dir === 'toKRW' ? 'fromKRW' : 'toKRW';
      if ('fxClear' in fx.dataset) calc.input = '';
      render();
      if (!('fxCur' in fx.dataset)) $('fx-in')?.focus();
      return;
    }
    const a = e.target.closest('[data-action]');
    if (!a) return;
    if (a.dataset.action === 'relock') await lockApp('first');
    if (a.dataset.action === 'audio-dl') return runDownload();
    if (a.dataset.action === 'reset-state' && confirm('이 폰의 체크, 결제 완료 표시, 메모, 오디오 들음 표시를 모두 지울까요?')) { resetAll(); render(); }
    if (a.dataset.action === 'check-update') {
      const status = $('update-status');
      status.textContent = '확인 중';
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
        status.textContent = reg?.waiting || reg?.installing ? '새 버전을 받았어요. 위의 업데이트를 누르세요' : '최신이에요';
      } catch {
        status.textContent = '지금은 확인할 수 없어요(오프라인). 기존 데이터로 계속 쓸 수 있어요';
      }
    }
  });
}

/** 화면과 시트 모두에서 쓰는 조작: 바우처·복사·택시 주소·대본·가이드·구간 상세·트랙 재생. 처리했으면 true */
function sharedClick(e) {
  const t = e.target;
  const v = t.closest('[data-voucher]');
  if (v) { showVoucher(v); return true; }
  const vf = t.closest('[data-voucher-full]');
  if (vf) { showVoucherFull(vf.dataset.voucherFull); return true; }
  const vh = t.closest('[data-voucher-hide]');
  if (vh) {
    const had = openVouchers.get(vh.dataset.voucherHide);
    if (had) { URL.revokeObjectURL(had.url); openVouchers.delete(vh.dataset.voucherHide); }
    if (sheetKind === 'leg') closeSheet();
    render(); return true;
  }
  const cp = t.closest('[data-copy]');
  if (cp) { copyFrom(cp); return true; }
  const tx = t.closest('[data-taxi-card]');
  if (tx) { showTaxi(tx.dataset.taxiCard); return true; }
  const sc = t.closest('[data-script-track]');
  if (sc) {
    const p = data.audio.places.find((x) => x.id === sc.dataset.scriptPlace);
    showScript(p, p?.tracks.find((x) => x.id === sc.dataset.scriptTrack)); return true;
  }
  const gp = t.closest('[data-guide-place]');
  if (gp) { showGuide(gp.dataset.guidePlace); return true; }
  const ld = t.closest('[data-leg-detail]');
  if (ld) { showLegDetail(ld.dataset.legDetail); return true; }
  const tr = t.closest('[data-play-place]');
  if (tr) {
    const p = data.audio.places.find((x) => x.id === tr.dataset.playPlace);
    const i = Number(tr.dataset.playIndex);
    const np = nowPlaying();
    const fromSheet = !!t.closest('#sheet');
    if (fromSheet) closeSheet();
    if (p && np && np.placeId === p.id && np.trackId === p.tracks.filter((x) => x.file)[i]?.id) {
      const el = document.getElementById('audio');
      if (el.paused) el.play().catch(() => {}); else el.pause(); // 같은 트랙을 다시 누르면 재생/일시정지
    } else if (p) playPlace(p, i, { expand: fromSheet });
    return true;
  }
  return false;
}

async function showVoucher(btn) {
  const name = btn.dataset.voucher;
  const type = btn.dataset.type;
  const token = session;
  const inSheet = !!btn.closest('#sheet');
  btn.disabled = true;
  try {
    let url = await openAsset(name, type);
    if (token !== session || locked || (inSheet && !btn.isConnected)) { URL.revokeObjectURL(url); return; } // 그사이 잠금·화면 이동 → 버림
    const had = openVouchers.get(name);
    if (had) { URL.revokeObjectURL(url); url = had.url; } // 다시 그린 버튼으로 두 번 요청된 경우: 먼저 연 Blob 하나만 유지
    else openVouchers.set(name, { url, type });
    if (inSheet) {
      if (type.startsWith('image/')) return showVoucherFull(name);
      // 시트는 render()로 갱신되지 않는다. 자동 열기가 막혀도 같은 자리에서 다시 탭할 수 있게 한다.
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.className = btn.className;
      link.dataset.voucherLink = name;
      link.append(...btn.childNodes);
      btn.replaceWith(link);
      link.focus({ preventScroll: true });
    }
    // 이미지는 화면 안에, 그 밖(PDF)은 "바우처 열기" 링크로 표시(다시 그려도 유지).
    // 복호화가 늦어 사용자 동작이 만료되면 새 창이 막힐 수 있어서, 아직 활성일 때만 바로 연다(빈 창을 미리 열지 않음)
    if (!type.startsWith('image/') && navigator.userActivation?.isActive !== false) window.open(url, '_blank', 'noopener');
    if (!inSheet) render();
  } catch (err) {
    if (token !== session || locked) return;
    // 예약·이동 꼬리표, 펼친 일정 행, 지금 카드 어디서 눌렀든 같은 범위의 그 바우처 자리에 오류 표시
    const scope = btn.closest('.tag, .board__more, .card, .tix, .sheet__body') ?? $('view');
    const slot = [...scope.querySelectorAll('[data-voucher-slot]')].find((x) => x.dataset.voucherSlot === btn.dataset.voucher);
    if (slot) { slot.innerHTML = `<p class="lock__error">${esc(err.message ?? '바우처를 열지 못했어요')}</p>`; slot.hidden = false; }
  } finally {
    btn.disabled = false;
  }
}

const kb = (n) => (!n ? '0KB' : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
let downloading = false;

/** 사전 캐시에 든 바우처 수(서비스 워커가 설치될 때 받아 둠) */
async function voucherCache() {
  const names = [...new Set(data.bookings.map((b) => b.voucher).filter(Boolean))];
  const hits = globalThis.caches ? await Promise.all(names.map((n) => caches.match(n).catch(() => null))) : [];
  return { count: names.length, have: hits.filter(Boolean).length, app: !!navigator.serviceWorker?.controller };
}

/** 지금 화면(출발 전)의 오프라인 준비 카드 */
function offlineHtml(s, v) {
  const done = s.done ?? s.have;
  const audioAll = !s.count || done === s.count;
  const appReady = v.app && v.have === v.count;
  const tickets = appReady ? `바우처 ${v.have}장 저장됨` : v.app ? `바우처 ${v.have}/${v.count}장 저장됨` : '아직 설치 전';
  const audio = `${s.count}편 중 ${done}편 저장됨 · ${kb(s.bytes ?? s.haveBytes)} / ${kb(s.total)}`;
  return `${item({ href: '#/settings', tile: 'cloud', title: '앱과 티켓', sub: tickets })}
    ${s.count ? item({ href: '#/guides', tile: 'headphones', title: '오디오 가이드', sub: audio }) : ''}
    ${appReady && audioAll ? '<p class="note">비행기 모드에서도 쓸 수 있어요</p>'
      : `${appReady ? '' : '<p class="note">와이파이에서 앱을 한 번 닫았다가 다시 열면 받아 둬요</p>'}${audioAll ? '' : `<button class="btn btn--soft btn--block" type="button" data-action="audio-dl" ${downloading ? 'disabled' : ''}>${downloading ? '받는 중' : s.failed ? '다시 시도' : '오디오 전체 내려받기'}</button>`}`}`;
}

const lastStatus = { audio: '', offline: '' }; // 다시 그릴 때 '확인 중'으로 깜박이지 않게 마지막 내용을 먼저 넣는다

/** 오디오 내려받기 상태: 설정 화면과 지금 화면(출발 전) 카드를 함께 채움(비동기) */
async function showAudioStatus(progress) {
  if (!data) return;
  for (const [id, k] of [['audio-dl', 'audio'], ['offline-ready', 'offline']]) if ($(id) && lastStatus[k] && !progress) $(id).innerHTML = lastStatus[k];
  const s = progress ?? await audioStatus(data);
  const v = $('offline-ready') ? await voucherCache() : null;
  if (locked || !data) return;
  if (v && $('offline-ready')) $('offline-ready').innerHTML = lastStatus.offline = offlineHtml(s, v);
  const box = $('audio-dl');
  if (!box) return;
  if (!s.count) { box.innerHTML = '<p class="note">오디오 가이드 준비 중이에요. 트랙이 생기면 여기서 한 번에 받아요</p>'; return; }
  const all = s.have === s.count || s.done === s.count;
  const done = s.done ?? s.have;
  const bytes = s.bytes ?? s.haveBytes;
  box.innerHTML = lastStatus.audio = `
    <div class="sum__row"><span class="sum__label">트랙</span><span class="sum__value">${done}/${s.count}개 · ${kb(bytes)} / ${kb(s.total)}</span></div>
    <progress max="${s.count}" value="${done}" aria-label="내려받기 진행"></progress>
    ${s.failed ? `<p class="lock__error">${s.failed}개를 ${s.noSpace ? '저장하지 못했어요(폰 저장 공간 부족). 공간을 비운 뒤' : '받지 못했어요. 와이파이에서'} 다시 시도하세요</p>` : ''}
    ${all ? '<p class="note"><b>모두 받았어요.</b> 비행기 모드에서도 들을 수 있어요(암호화된 채로 이 폰에 보관)</p>' : ''}
    ${all ? '' : `<button class="btn" type="button" data-action="audio-dl" ${downloading ? 'disabled' : ''}>${downloading ? '받는 중' : s.failed ? '다시 시도' : '오디오 전체 내려받기'}</button>`}
    ${all ? '' : '<p class="note">와이파이에서 한 번 받아 두면 오프라인으로 들을 수 있어요</p>'}`;
}

async function runDownload() {
  if (downloading || !data) return;
  downloading = true;
  const my = data;
  try {
    await showAudioStatus({ ...(await audioStatus(my)), done: undefined });
    const res = await downloadAll(my, (p) => { if (data === my) showAudioStatus(p); });
    downloading = false;
    if (data === my) showAudioStatus(res);
  } catch {
    downloading = false;
    if (data === my) showAudioStatus({ ...(await audioStatus(my)), failed: 1 });
  }
}

/** 명시적 잠금: 메모리 데이터·키·바우처와 저장 키를 모두 지우고 잠금 화면 */
async function lockApp(reason) {
  locked = true;
  closeSheet(); // 바우처·대본·검색 결과를 화면에서 지움
  searchQuery = ''; pendingRow = null;
  resetCalc();
  lastStatus.audio = lastStatus.offline = '';
  stopAudio(); // 재생 중지·Blob 해제·진행 중 복호화 무효화
  releaseVouchers();
  data = null;
  ix = null;
  openRows.clear();
  forgetKey();
  await clearKey();
  showLock(reason);
}

let booted = false;
function boot(d) {
  data = d;
  ix = index(data);
  locked = false;
  lastRoute = null;
  document.body.classList.remove('locked');
  render();
  afterNavigate();
  if (booted) return;
  booted = true;
  bindViewEvents();
  setupPlayer({
    changed: () => {
      if (locked) return;
      if (!typing()) render();
      if (sheetKind === 'guide') { const p = data.audio.places.find((x) => x.id === sheetGuide); if (p) $('sheet-panel').innerHTML = guideBody(p); }
    },
    script: (p, t) => { if (!locked) showScript(p, t); },
  });
  addEventListener('pagehide', releaseVouchers);
  addEventListener('hashchange', () => { if (locked) return; render(true); $('view').focus({ preventScroll: true }); afterNavigate(); });
  $('search-btn').addEventListener('click', openSearch);
  const sheet = $('sheet');
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) return closeSheet(); // 바깥(어두운 면) 누르면 닫기
    if (e.target.closest('[data-sheet-close]')) return closeSheet();
    const g = e.target.closest('[data-go]');
    if (g) return go(g);
    sharedClick(e);
  });
  sheet.addEventListener('input', (e) => { if (e.target.id === 'search-in') { searchQuery = e.target.value; $('search-out').innerHTML = searchResults(); } });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (sheetKind) closeSheet(); else collapsePlayer(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !typing()) render(); });
  setInterval(() => { if (!sheetKind && !typing()) render(); }, 30 * 1000);
}

/** 비밀번호 화면. reason: first | changed */
function showLock(reason) {
  locked = true;
  document.body.classList.add('locked');
  $('appbar-title').textContent = '일정';
  document.body.dataset.route = 'lock';
  const changed = reason === 'changed';
  $('view').innerHTML = `
  <form class="tag lock" data-state="plan" id="lock" novalidate>
    <div class="tag__band"><span>두 사람 전용</span></div>
    <div class="tag__body">
      <h2 class="lock__title">${changed ? '비밀번호가 바뀌었어요' : '비밀번호를 입력하세요'}</h2>
      <p class="note">${changed ? '새 비밀번호를 한 번 입력하면 다시 기억돼요' : '처음 한 번만 입력하면 이 폰에 기억돼요'}</p>
      <label class="field-input">
        <span class="field__label">비밀번호</span>
        <input class="input" id="pw" type="password" name="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" required>
      </label>
      <p class="lock__error" id="pw-error" role="alert"></p>
      <button class="btn" type="submit" id="pw-btn">열기</button>
    </div>
  </form>`;
  const form = $('lock');
  const input = $('pw');
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('pw-btn');
    if (!input.value) { $('pw-error').textContent = '비밀번호를 입력하세요'; return; }
    btn.disabled = true; btn.textContent = '확인 중';
    $('pw-error').textContent = '';
    try {
      const d = await openWithPassword(input.value);
      input.value = '';
      boot(d);
    } catch (err) {
      input.value = '';
      if (err instanceof OpenError && err.kind === 'wrong') { $('pw-error').textContent = err.message; input.focus(); }
      else showError(err);
    } finally {
      btn.disabled = false; btn.textContent = '열기';
    }
  });
}

/** 손상·누락 등 복구 화면. 다시 열기 또는 비밀번호 다시 입력 */
function showError(err) {
  locked = true;
  document.body.classList.add('locked');
  const msg = err instanceof OpenError ? err.message : '일정을 열지 못했어요';
  $('view').innerHTML = `
  <div class="empty">
    <p><b>${esc(msg)}</b></p>
    <p class="note">앱을 다시 열거나, 업데이트 배너가 보이면 눌러 주세요</p>
    <div class="lock__actions">
      <button class="btn" type="button" id="retry">다시 열기</button>
      <button class="btn btn--line" type="button" id="relock">비밀번호 다시 입력</button>
    </div>
  </div>`;
  $('retry').onclick = () => location.reload();
  $('relock').onclick = () => lockApp('first');
}

// ── 테마: 시스템 설정이 기본. 해·달 버튼은 이 세션에서만 바꾼다(저장하지 않음, 잠가도 데이터와 무관) ──
const THEME_COLOR = { light: '#f8f8f3', dark: '#101e21' };
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeNow = () => document.documentElement.dataset.theme ?? (systemDark.matches ? 'dark' : 'light');
function showThemeButton() {
  const dark = themeNow() === 'dark';
  const btn = $('theme-btn');
  btn.innerHTML = icon(dark ? 'sun' : 'moon');
  btn.setAttribute('aria-label', dark ? '밝은 화면으로 바꾸기' : '어두운 화면으로 바꾸기');
}
function toggleTheme() {
  const next = themeNow() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = THEME_COLOR[next];
  showThemeButton();
}

async function start() {
  $('theme-btn').addEventListener('click', toggleTheme);
  systemDark.addEventListener('change', showThemeButton);
  showThemeButton();
  setupServiceWorker({ banner: $('update'), button: $('update-btn') });
  try {
    boot(await openWithStoredKey());
  } catch (err) {
    if (err instanceof OpenError && err.kind === 'locked') showLock(err.message);
    else showError(err);
  }
}

start();
