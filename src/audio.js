// 오디오 가이드: 앱 전체가 공유하는 <audio> 하나 + 아래쪽 재생 막대 + 암호문 캐시(전체 내려받기).
// - 오프라인 보관은 암호문(a/*.bin)만. 재생할 때 메모리에서 풀어 Blob URL로 넣고, 트랙 변경·닫기·잠금 때 해제한다.
// - 캐시 이름은 서비스 워커와 같은 규칙(`trip:<경로>:audio`). 앱 갱신으로 지워지지 않고, 같은 공개 이름이면 다시 받지 않는다.
import { decryptAsset, verifyAsset } from './data.js';
import { formatLength as fmt } from './ui.js';
import { scene } from './art.js';
import { isHeard, setHeard } from './state.js';

const audio = () => document.getElementById('audio');
const bar = () => document.getElementById('player');
const audioCache = () => caches.open(`trip:${new URL('./', location.href).pathname}:audio`); // 서비스 워커와 같은 이름 규칙

let queue = [];        // 지금 장소의 트랙들
let place = null;
let index = -1;
let url = null;        // 지금 트랙의 Blob URL
let token = 0;         // 트랙 변경·닫기·잠금 때 증가 → 늦게 끝난 복호화 결과는 버림
let onChange = () => {};
let onScript = () => {};
const RATES = [1, 1.15, 1.25];
let rate = 1;          // 재생 속도: 트랙을 바꿔도 유지
let expanded = false;  // 접힌 미니 막대 ↔ 펼친 재생 화면(일정을 가리지 않게 기본은 접힘)

export const nowPlaying = () => (index >= 0 ? { placeId: place?.id, trackId: queue[index]?.id, playing: !audio().paused } : null);

// 저장 실패(공간 부족 등)는 예외로 올린다. 실시간 재생 쪽만 호출부에서 무시한다
const put = (cache, name, bytes) => cache.put(name, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }));

/** 네트워크에서 암호문 받기(HTTP 캐시를 거치지 않음 — 다시 시도할 때 같은 손상 응답을 받지 않게) */
async function fetchCipher(name) {
  const res = await fetch(name, { cache: 'no-store' });
  if (!res.ok) throw new Error(`오디오를 받지 못했어요 (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * 트랙을 풀어 Blob URL로. 캐시 → (인증 실패면 그 항목을 지우고) 네트워크.
 * 네트워크에서 받은 암호문은 AES-GCM 인증(복호화)에 성공한 뒤에만 캐시에 넣는다.
 */
async function trackUrl(t) {
  const cache = await audioCache().catch(() => null);
  const hit = await cache?.match(t.file);
  if (hit) {
    try {
      return await decryptAsset(t.file, new Uint8Array(await hit.arrayBuffer()), typeOf(t));
    } catch (err) {
      if (err?.kind === 'locked') throw err;
      await cache.delete(t.file); // 손상된 캐시 항목 → 지우고 다시 받기
    }
  }
  const bytes = await fetchCipher(t.file);
  const url = await decryptAsset(t.file, bytes, typeOf(t)); // 인증 실패면 여기서 예외 → 캐시에 넣지 않음
  if (cache) await put(cache, t.file, bytes).catch(() => {}); // 재생은 저장 실패와 무관하게 계속(다음에 다시 받음)
  return url;
}

/** 원본 형식(빌드가 확장자로 기록). 없으면 MP3로 가정 */
const typeOf = (t) => t.type ?? 'audio/mpeg';

function releaseUrl() {
  if (url) URL.revokeObjectURL(url);
  url = null;
}

async function load(i, autoplay = true) {
  const t = queue[i];
  if (!t?.file) return;
  const my = ++token;
  index = i;
  renderBar('loading');
  try {
    const next = await trackUrl(t);
    if (my !== token) { URL.revokeObjectURL(next); return; } // 그사이 다른 트랙·닫기·잠금
    const el = audio();
    el.src = next;
    el.defaultPlaybackRate = rate; el.playbackRate = rate; // src를 바꾸면 속도가 기본값으로 돌아간다
    releaseUrl();
    url = next;
    setMeta(t);
    if (autoplay) await el.play().catch(() => {}); // 자동 재생이 막히면 재생 버튼으로
    renderBar();
  } catch (err) {
    if (my !== token) return;
    // 네트워크 실패(브라우저 영문 메시지)는 한국어 안내로
    renderBar('error', /[가-힣]/.test(err?.message ?? '') ? err.message : '받지 못했어요. 연결을 확인하고 다시 시도하세요');
  }
}

/** 장소의 트랙 재생 시작. expand: 펼친 재생 화면으로 열기 */
export function playPlace(p, trackIndex = 0, { expand = false } = {}) {
  place = p;
  if (expand) expanded = true;
  queue = p.tracks.filter((t) => t.file);
  return load(Math.min(trackIndex, queue.length - 1));
}

export const next = () => (index < queue.length - 1 ? load(index + 1) : undefined);
export const prev = () => {
  const el = audio();
  if (el.currentTime > 3 || index === 0) { el.currentTime = 0; return undefined; }
  return load(index - 1);
};
/** 앞뒤로 sec초 이동(처음·끝을 넘지 않음) */
export function skip(sec) {
  const el = audio();
  if (!el.src || !Number.isFinite(el.duration)) return;
  el.currentTime = Math.min(Math.max(0, el.currentTime + sec), el.duration);
}
/** 재생 속도 1× → 1.15× → 1.25× → 1× */
function cycleRate() {
  rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
  const el = audio();
  el.defaultPlaybackRate = rate; el.playbackRate = rate;
  renderBar(); syncPosition();
}
/** 끝까지 또는 90% 이상 들으면 이 폰에 '들음'으로 기록(한 번만) */
function markHeard() {
  const el = audio();
  const t = queue[index];
  if (!t || isHeard(t.id)) return;
  if (el.ended || (el.duration > 0 && el.currentTime / el.duration >= 0.9)) { setHeard(t.id, true); onChange(); }
}

export function toggle() {
  const el = audio();
  if (!el.src) return;
  if (el.paused) el.play().catch(() => {}); else el.pause();
}

/** 펼친 재생 화면 접기(Esc·접기 버튼) */
export function collapsePlayer() {
  if (!expanded || index < 0) return;
  expanded = false;
  renderBar();
  bar().querySelector('[data-p="expand"]')?.focus({ preventScroll: true });
}

/** 재생 막대 닫기·잠금: 재생 중지, Blob 해제, 진행 중 작업 무효화 */
export function stop() {
  token++;
  const el = audio();
  el.pause();
  el.removeAttribute('src');
  el.load();
  releaseUrl();
  queue = []; place = null; index = -1; expanded = false;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = null;
    try { navigator.mediaSession.playbackState = 'none'; } catch { /* 일부 브라우저 미지원 */ }
  }
  renderBar();
}

// ── Media Session(잠금화면·이어폰 조작). 지원하지 않는 동작은 건너뛴다 ──
function setMeta(t) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: place?.title ?? '', album: '여행 오디오 가이드' });
  } catch { /* MediaMetadata 미지원 */ }
}
function bindMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* 미지원 동작 */ } };
  set('play', () => audio().play().catch(() => {}));
  set('pause', () => audio().pause());
  set('previoustrack', () => prev());
  set('nexttrack', () => next());
  set('seekto', (d) => { if (Number.isFinite(d.seekTime)) audio().currentTime = d.seekTime; });
  set('seekbackward', (d) => skip(-(d.seekOffset || 10)));
  set('seekforward', (d) => skip(d.seekOffset || 10));
}
function syncPosition() {
  const el = audio();
  if (!('mediaSession' in navigator) || !Number.isFinite(el.duration)) return;
  try {
    navigator.mediaSession.playbackState = el.paused ? 'paused' : 'playing';
    navigator.mediaSession.setPositionState?.({ duration: el.duration, position: Math.min(el.currentTime, el.duration), playbackRate: el.playbackRate || 1 });
  } catch { /* 위치 정보 미지원 */ }
}

// ── 재생 막대 ──
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = (id) => `<svg class="icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;

function renderBar(state = null, message = '') {
  const el = audio();
  const b = bar();
  const t = queue[index];
  document.body.classList.toggle('has-player', !!t);
  document.body.classList.toggle('player-open', !!t && expanded);
  b.classList.toggle('player--open', !!t && expanded);
  if (!t) { b.hidden = true; b.innerHTML = ''; onChange(); return; }
  b.hidden = false;
  const playing = !el.paused;
  const sub = state === 'loading' ? '여는 중' : state === 'error' ? `<span class="lock__error">${esc(message)}</span>` : `${esc(place?.title ?? '')} · ${index + 1}/${queue.length}${t.locationHint ? ` · ${esc(t.locationHint)}` : ''}`;
  const main = state === 'error'
    ? `<button class="player__btn player__btn--main" type="button" data-p="retry" aria-label="다시 시도">${ico('retry')}</button>`
    : `<button class="player__btn player__btn--main" type="button" data-p="toggle" aria-label="${playing ? '일시정지' : '재생'}" ${state === 'loading' ? 'disabled' : ''}>${ico(playing ? 'pause' : 'play')}</button>`;
  const known = Number.isFinite(el.duration);
  if (!expanded) {
    b.innerHTML = `
    <div class="mini">
      <button class="mini__info" type="button" data-p="expand" aria-label="${esc(t.title)}, 재생 화면 펼치기">${ico('headphones')}<span class="mini__text"><span class="mini__title">${esc(t.title)}</span><span class="mini__sub">${sub}</span></span></button>
      ${main}
      <button class="player__btn" type="button" data-p="close" aria-label="재생 막대 닫기">${ico('close')}</button>
      <span class="mini__bar" aria-hidden="true"><i id="p-mini" style="width:${known && el.duration ? (el.currentTime / el.duration) * 100 : 0}%"></i></span>
    </div>`;
    onChange();
    return;
  }
  b.innerHTML = `
    <div class="player__head">
      <h2 class="player__heading">오디오 가이드</h2>
      <button class="player__btn" type="button" data-p="collapse" aria-label="재생 화면 접기">${ico('close')}</button>
    </div>
    <div class="player__card">
      ${scene('city', 'art player__art')}
      <p class="player__title">${esc(t.title)}</p>
      <p class="player__sub">${sub}</p>
      <div class="player__seek">
        <input type="range" id="p-seek" min="0" max="${known ? el.duration : 0}" step="0.1" value="${el.currentTime || 0}" aria-label="재생 위치" ${known ? '' : 'disabled'}>
        <span class="player__times"><span class="player__time" id="p-cur">${fmt(el.currentTime)}</span><span class="player__time" id="p-dur">${fmt(el.duration)}</span></span>
      </div>
      <div class="player__ctrls">
        <button class="player__btn" type="button" data-p="prev" aria-label="이전 트랙">${ico('prev')}</button>
        <button class="player__btn player__btn--soft" type="button" data-p="back10" aria-label="10초 뒤로" ${known ? '' : 'disabled'}>${ico('back10')}</button>
        ${main}
        <button class="player__btn player__btn--soft" type="button" data-p="fwd10" aria-label="10초 앞으로" ${known ? '' : 'disabled'}>${ico('fwd10')}</button>
        <button class="player__btn" type="button" data-p="next" aria-label="다음 트랙" ${index >= queue.length - 1 ? 'disabled' : ''}>${ico('next')}</button>
      </div>
    </div>
    <div class="player__tools">
      ${t.transcript ? `<button class="player__tool" type="button" data-p="script">${ico('text')}대본</button>` : ''}
      <button class="player__tool player__rate" type="button" data-p="rate" aria-label="재생 속도 ${rate}배, 눌러서 바꾸기">${rate}×</button>
      <button class="player__tool" type="button" data-p="collapse">접기</button>
      <button class="player__tool" type="button" data-p="close">닫기</button>
    </div>`;
  onChange();
}

function tick() {
  const el = audio();
  const cur = document.getElementById('p-cur');
  const seek = document.getElementById('p-seek');
  if (cur) cur.textContent = fmt(el.currentTime);
  if (seek && document.activeElement !== seek) { seek.max = Number.isFinite(el.duration) ? el.duration : 0; seek.value = el.currentTime; seek.disabled = !Number.isFinite(el.duration); }
  const dur = document.getElementById('p-dur');
  if (dur) dur.textContent = fmt(el.duration);
  const mini = document.getElementById('p-mini');
  if (mini) mini.style.width = `${Number.isFinite(el.duration) && el.duration ? (el.currentTime / el.duration) * 100 : 0}%`;
}

/** 한 번만: 공유 오디오 요소·막대 이벤트 연결. changed: 막대 상태가 바뀔 때(화면 목록의 재생 표시 갱신용), script: 대본 보기 */
export function setupPlayer({ changed, script } = {}) {
  onChange = changed ?? onChange;
  onScript = script ?? onScript;
  const el = audio();
  el.addEventListener('timeupdate', () => { tick(); syncPosition(); markHeard(); });
  el.addEventListener('loadedmetadata', () => { tick(); syncPosition(); renderBar(); }); // 길이를 알면 10초 이동 버튼을 켠다
  el.addEventListener('play', () => { renderBar(); syncPosition(); });
  el.addEventListener('pause', () => { renderBar(); syncPosition(); });
  el.addEventListener('ended', () => { markHeard(); if (index < queue.length - 1) load(index + 1); else renderBar(); });
  bar().addEventListener('click', (e) => {
    const a = e.target.closest('[data-p]')?.dataset.p;
    if (a === 'toggle') toggle();
    if (a === 'prev') prev();
    if (a === 'next') next();
    if (a === 'close') stop();
    if (a === 'retry') load(index);
    if (a === 'back10') skip(-10);
    if (a === 'fwd10') skip(10);
    if (a === 'rate') cycleRate();
    if (a === 'script' && queue[index]) onScript(place, queue[index]);
    if (a === 'expand') { expanded = true; renderBar(); bar().querySelector('[data-p="collapse"]')?.focus({ preventScroll: true }); }
    if (a === 'collapse') collapsePlayer();
  });
  bar().addEventListener('input', (e) => { if (e.target.id === 'p-seek') el.currentTime = Number(e.target.value); });
  bindMediaSession();
}

// ── 전체 내려받기 ──
/** 트랙 목록에서 받을 것·받은 것 계산 */
export async function audioStatus(data) {
  const tracks = data.audio.places.flatMap((p) => p.tracks).filter((t) => t.file);
  const cache = await audioCache().catch(() => null);
  let have = 0, haveBytes = 0, total = 0;
  for (const t of tracks) {
    total += t.bytes ?? 0;
    if (await cache?.match(t.file)) { have++; haveBytes += t.bytes ?? 0; }
  }
  return { count: tracks.length, have, total, haveBytes };
}

/**
 * 받지 않은 트랙만 받는다(공개 이름이 같으면 이미 받은 것으로 침). 끝나면 지금 데이터에 없는 옛 트랙은 지운다.
 * progress({ done, count, bytes, total, failed })
 */
export async function downloadAll(data, progress = () => {}) {
  const tracks = data.audio.places.flatMap((p) => p.tracks).filter((t) => t.file);
  const cache = await audioCache();
  const total = tracks.reduce((s, t) => s + (t.bytes ?? 0), 0);
  let done = 0, bytes = 0, failed = 0, noSpace = 0;
  for (const t of tracks) {
    // 이미 있는 항목도 인증해 본다(손상된 옛 항목은 지우고 다시 받음)
    const hit = await cache.match(t.file);
    if (hit && await verifyAsset(t.file, new Uint8Array(await hit.arrayBuffer()))) {
      done++; bytes += t.bytes ?? 0; progress({ done, count: tracks.length, bytes, total, failed }); continue;
    }
    if (hit) await cache.delete(t.file);
    try {
      const buf = await fetchCipher(t.file);
      if (!(await verifyAsset(t.file, buf))) throw new Error('인증 실패'); // 인증된 암호문만 보관
      await put(cache, t.file, buf); // 저장 실패도 실패로 센다(아래 catch) — 완료는 저장 성공 뒤에만
      done++; bytes += buf.byteLength;
    } catch (err) {
      failed++;
      if (err?.name === 'QuotaExceededError') noSpace++;
    }
    progress({ done, count: tracks.length, bytes, total, failed, noSpace });
  }
  if (!failed) { // 정리: 지금 데이터가 쓰지 않는 옛 트랙
    const keep = new Set(tracks.map((t) => new URL(t.file, location.href).href));
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
  }
  return { done, count: tracks.length, bytes, total, failed, noSpace };
}
