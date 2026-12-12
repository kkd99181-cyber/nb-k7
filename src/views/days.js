// 일정: 날짜 띠 + 그날 시간표(행을 펼치면 설명·티켓·길안내·연결 예약·가이드·메모) + 그날 메모(이동 동선·참고)
import { dayMemoKey } from '../core/search.js';
import { findNowNext, currentDayId, formatDuration } from '../core/now.js';
import { esc, icon, chip, eventBadge, localTime, dateLabel, longDate, bookingBadgeOf, navButtons, formatLength, voucherBlock, dayShortLabel, legFrom } from '../ui.js';
import { memoOf, isHeard } from '../state.js';

/** "21:00-22:30경" → ["21:00", "22:30경"], "해질 무렵" → ["17:30", "해질 무렵"] */
function splitLabel(label, ev) {
  const m = /^(\d{1,2}:\d{2})(.*)$/.exec(label.replace(/\[[^\]]+\]/, '').trim());
  if (m) return [m[1], m[2].replace(/^\s*[-→~]\s*/, '').trim()];
  return [localTime(ev.startUtc, ev.tz), label];
}

/** 오디오 가이드: 동선 순서 트랙(제목·길이·위치 힌트·들음·대본). 트랙이 없는 대상 장소는 준비 중 */
export function guideList(ctx, guide, tracks, { pending = false } = {}) {
  if (!tracks.length) return pending ? '<p class="note">오디오 가이드 준비 중</p>' : '';
  const np = ctx.nowPlaying;
  return `<ol class="tracks" aria-label="${esc(guide.title)} 오디오 가이드">${tracks.map((t, i) => {
    const on = np && np.placeId === guide.id && np.trackId === t.id;
    const heard = isHeard(t.id);
    return `<li class="tracks__item"><button class="track${on ? ' track--on' : ''}${heard ? ' track--heard' : ''}" type="button" data-play-place="${esc(guide.id)}" data-play-index="${i}" aria-label="${esc(t.title)} 재생${on ? '(재생 중)' : ''}${heard ? ', 들음' : ''}">
      <span class="track__n">${icon(on && np.playing ? 'pause' : 'play', 'icon icon--sm')}</span>
      <span class="track__main"><span class="track__title">${esc(t.title)}</span><span class="track__sub">${t.durationSec ? formatLength(t.durationSec) : ''}${t.locationHint ? ` · ${esc(t.locationHint)}` : ''}${heard ? ' · <b class="track__heard">들음</b>' : ''}</span></span>
    </button>${t.transcript ? `<button class="track__script" type="button" data-script-place="${esc(guide.id)}" data-script-track="${esc(t.id)}" aria-label="${esc(t.title)} 대본 보기">${icon('text', 'icon icon--sm')}<span>대본</span></button>` : ''}</li>`;
  }).join('')}</ol>`;
}

/** 출발 구간 행의 보조 줄: 도착 시각(날짜가 바뀌면 날짜도), 같은 날 앞 구간에서 갈아타는 간격(시간표 기준) */
function legHint(ctx, ev, events, arrival) {
  if (ev.legRole !== 'depart') return '';
  const leg = ctx.ix.legs.get(ev.legIds[0]);
  if (!leg?.to.atUtc) return '';
  const nextDay = leg.to.local && leg.from.local && leg.to.local.slice(0, 10) !== leg.from.local.slice(0, 10);
  const parts = [`${nextDay ? `${dateLabel(leg.to.local.slice(0, 10))} ` : ''}${localTime(leg.to.atUtc, leg.to.tz)} 도착${leg.to.tz !== ev.tz ? '(도착지 시각)' : ''}`];
  const prev = events.filter((e) => e !== ev && e.legRole === 'depart').map((e) => ctx.ix.legs.get(e.legIds[0]))
    .filter((l) => l?.to.atUtc && l.from.atUtc && leg.from.atUtc && l.to.atUtc <= leg.from.atUtc)
    .sort((a, b) => b.to.atUtc - a.to.atUtc)[0];
  const gap = prev ? leg.from.atUtc - prev.to.atUtc : null;
  if (prev !== arrival && gap != null && gap <= 3 * 3600000) {
    parts.push(`환승 ${formatDuration(gap)}${arrival ? '' : '(시간표 기준)'}`);
  }
  return parts.join(' · ');
}

/** 출발 구간 행이면 출발지(역·공항) */
const depFrom = (ctx, ev) => (ev.legRole === 'depart' ? legFrom(ctx.ix.legs.get(ev.legIds[0])) : null);

/** 하루 시간표. details=true면 행을 펼쳐 메모까지 */
export function board(ctx, day, { details, pick = null, limit = null, connection = null }) {
  const live = findNowNext(ctx.data.events, ctx.nowMs).current; // 진행 중 행은 하나만
  const all = ctx.ix.eventsByDay.get(day.id) ?? [];
  if (!all.length) return '<p class="empty">이날은 아직 일정이 없어요</p>';
  let events = pick ? all.filter(pick) : all;
  if (limit) events = events.slice(0, limit);
  if (!events.length) return '';
  // 한국 시각과 현지 시각이 섞인 날에만 행마다 표시(현지끼리 시간대 이름만 다른 경우는 표시 안 함)
  const home = ctx.data.trip.homeTz;
  const mixedTz = all.some((e) => e.tz === home) && all.some((e) => e.tz !== home);
  const rows = events.map((ev) => {
    const when = ev === live ? 'now' : ctx.nowMs >= ev.startUtc ? 'past' : 'next';
    const badge = eventBadge(ctx, ev);
    const [main, sub] = ev.approx && ev.timeLabel ? splitLabel(ev.timeLabel, ev) : [localTime(ev.startUtc, ev.tz), ''];
    const tz = mixedTz ? `<span class="board__tz">${ev.tz === home ? '한국' : '현지'}</span>` : '';
    const memo = memoOf(ev.key);
    const guide = ctx.ix.audioByEvent?.get(ev.id);
    const tracks = guide?.tracks.filter((t) => t.file) ?? [];
    const bookings = ev.bookingIds.map((id) => ctx.ix.bookings.get(id)).filter(Boolean);
    const ticket = bookings.some((b) => b.voucher);
    const leg = connection && ev.legRole === 'depart' ? ctx.ix.legs.get(ev.legIds[0]) : null;
    const heading = leg?.mode === 'train' && leg.to.name ? `${leg.to.name}행` : null;
    const hint = legHint(ctx, ev, all, connection?.leg);
    const chips = [
      when === 'now' ? '<span class="chip chip--live">진행 중</span>' : '',
      badge.state !== 'plan' && !(heading && ticket && badge.state === 'booked') ? chip(badge) : '',
      ticket && !(heading && hint) ? '<span class="chip chip--quiet">티켓</span>' : '',
      tracks.length ? `<span class="chip chip--quiet">가이드 ${tracks.length}편</span>` : '',
      memo ? '<span class="chip chip--quiet">메모</span>' : '',
    ].join('');
    const head = `
      <p class="board__time">${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}${tz}</p>
      <span class="board__mark" aria-hidden="true"></span>
      <div class="board__main">
        <p class="board__title">${when === 'now' ? '<span class="sr-only">진행 중 </span>' : ''}${esc(heading ?? ev.title)}</p>
        ${hint ? `<p class="board__hint">${heading && ticket ? '티켓 · ' : ''}${esc(hint)}</p>` : ''}
        ${ev.detail && !details ? `<p class="board__detail">${esc(ev.detail)}</p>` : ''}
        ${chips ? `<p class="board__chips">${chips}</p>` : ''}
      </div>`;
    if (!details) return `<li class="board__row" data-when="${when}">${head}</li>`;
    const open = ctx.openRows.has(ev.key) ? ' open' : '';
    return `
    <li class="board__row board__row--details" data-when="${when}" data-row-key="${ev.key}">
      <details data-row="${ev.key}"${open}>
        <summary>${head}${icon('chev', 'icon board__chev')}</summary>
        <div class="board__more">
          ${heading ? `<p class="board__title">${esc(ev.title)}</p>` : ''}
          ${ev.detail ? `<p class="board__detail">${esc(ev.detail)}</p>` : ''}
          ${voucherBlock(ctx, bookings)}
          ${ev.stops.map((s) => navButtons(s, ev.kind, s.name, { small: true })).join('')}
          ${depFrom(ctx, ev) ? navButtons(depFrom(ctx, ev), 'transit', '출발지 길안내', { small: true }) : ''}
          ${bookings.length ? `<div class="links">${bookings.map((b) => `<a class="btn btn--line btn--sm" href="#/bookings/${esc(b.id)}">${esc(b.title)} · ${bookingBadgeOf(ctx, b).label}</a>`).join('')}</div>` : ''}
          ${guideList(ctx, guide, tracks, { pending: !!guide || ev.kind === 'visit' })}
          <label class="memo">
            <span class="field__label">메모(이 폰에만 저장)</span>
            <textarea data-memo="${ev.key}" rows="3">${esc(memo)}</textarea>
          </label>
        </div>
      </details>
    </li>`;
  });
  if (connection) {
    const { leg, gap } = connection;
    rows.unshift(`<li class="board__row board__row--details">
      <button class="board__arrival" type="button" data-leg-detail="${esc(leg.id)}">
        <span class="board__time">${localTime(leg.to.atUtc, leg.to.tz)}</span>
        <span class="board__mark" aria-hidden="true"></span>
        <span class="board__main"><span class="board__title">${esc(leg.to.name)} 도착</span>
        <span class="board__detail">환승 시간 ${formatDuration(gap)} · 시간표 기준</span></span>
        ${icon('chev', 'icon board__chev')}
      </button>
    </li>`);
  }
  return `<ol class="board${connection ? ' board--transfer' : ''}" aria-label="${esc(day.title)} 일정">${rows.join('')}</ol>`;
}

const NOTE_ICON = { '이동 동선': 'nav', 참고: 'text' };

/** 그날 메모(이동 동선·참고): 접힌 줄을 누르면 전문 */
export const dayNotes = (day) => (day.notes.length ? `${day.notes.map((n) => `
  <details class="item item--more">
    <summary><span class="tile">${icon(NOTE_ICON[n.label] ?? 'text')}</span><span class="item__main"><b class="item__title">${esc(n.label)}</b><span class="item__sub item__sub--clip">${esc(n.text)}</span></span>${icon('chev', 'icon item__chev')}</summary>
    <p class="item__body">${esc(n.text)}</p>
  </details>`).join('')}` : '');

/** 날짜별 메모 키: 일정 행 키(e-…)와 겹치지 않게 day-YYYY-MM-DD. 저장은 기존 메모와 같은 방식(이 폰에만) */
export { dayMemoKey };

/** 오늘의 메모(접이식). 펼침 상태는 일정 행처럼 기억한다 */
function dayMemo(ctx, day, today) {
  const key = dayMemoKey(day);
  const text = memoOf(key);
  return `
  <details class="item item--more" data-row="${key}"${ctx.openRows.has(key) ? ' open' : ''}>
    <summary><span class="tile">${icon('file')}</span><span class="item__main"><b class="item__title">${today ? '오늘의 메모' : '이날의 메모'}</b><span class="item__sub item__sub--clip">${text ? esc(text) : '이 폰에만 저장'}</span></span>${icon('chev', 'icon item__chev')}</summary>
    <label class="memo item__memo"><span class="field__label">${longDate(day.date, day.weekday)} 메모(이 폰에만 저장)</span><textarea data-memo="${key}" rows="4">${esc(text)}</textarea></label>
  </details>`;
}

export function viewDays(ctx, dayId) {
  const day = ctx.ix.days.get(dayId) ?? ctx.ix.days.get(currentDayId(ctx.data, ctx.nowMs)) ?? ctx.data.days[0];
  if (!day) return '<p class="empty">일정이 없어요</p>';
  const todayId = currentDayId(ctx.data, ctx.nowMs);
  const tabs = ctx.data.days.map((d) => `
    <a class="days__item" role="tab" href="#/days/${d.id}" aria-selected="${d.id === day.id}"${d.id === todayId ? ' data-today="true"' : ''}>${d.weekday}<b>${Number(d.date.slice(8))}</b><span class="days__city">${esc(dayShortLabel(d))}</span></a>`).join('');
  const stayBooking = day.stay?.bookingId ? ctx.ix.bookings.get(day.stay.bookingId) : null;
  return `
  <nav class="days" role="tablist" aria-label="여행 날짜">${tabs}</nav>
  <section class="section">
    <div class="section__head"><h2 class="section__title section__title--lg">${esc(day.title)}</h2>${stayBooking?.address ? `<button class="jump" type="button" data-taxi-card="${esc(stayBooking.id)}">숙소 주소${icon('chev', 'icon icon--xs')}</button>` : ''}</div>
    <p class="legend">${longDate(day.date, day.weekday)} · ${day.n}일차 · 현지 시각 기준</p>
    ${day.stay ? `<p class="legend">숙박 <b>${esc(day.stay.name)}</b>${day.stay.nth ? ` · ${day.stay.nth}/${day.stay.total}박` : ''}${stayBooking ? ` · <a href="#/bookings/${esc(stayBooking.id)}">예약 보기</a>` : ''}</p>` : ''}
    ${board(ctx, day, { details: true })}
    <div class="items">${dayNotes(day)}${dayMemo(ctx, day, day.id === todayId)}</div>
  </section>`;
}
