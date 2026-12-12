// 오늘: 머리(도시·현지 시각·풍경) · 지금/다음 카드(티켓·가이드·출발까지 남은 시간) · 이어지는 일정 · 다음 이동 · 오늘 숙소
// 출발 전: D-day · 여행 준비 · 오프라인 보관 · 첫날 일정. 실시간 교통·위치는 추정하지 않는다(시간표와 일정 데이터만).
import { offsetMinutes } from '../core/tz.js';
import { findNowNext, tripPhase, dDay, currentDayId, formatDuration } from '../core/now.js';
import { esc, icon, chip, tzLabel, localTime, MODE_LABEL, dateLabel, longDate, BADGE, navButtons, legFrom, legTime, legTitle, voucherButton, voucherSlot, item, dayShortLabel, modeIcon } from '../ui.js';
import { isChecked } from '../state.js';
import { board } from './days.js';
import { scene } from '../art.js';

const TICKET_LABEL = { admission: '입장권 보기', train: '승차권 보기', transfer: '승차권 보기', flight: '탑승권 보기', hotel: '예약서 보기' };

/** 이동하는 날(열차 출발 구간이 있는 날)은 철도 풍경, 그 밖엔 도시 풍경 */
function sceneOf(ctx, day) {
  const events = day ? ctx.ix.eventsByDay.get(day.id) ?? [] : [];
  return events.some((e) => e.legRole === 'depart' && ctx.ix.legs.get(e.legIds[0])?.mode === 'train') ? 'rail' : 'city';
}

// 같은 역에서 3시간 이내에 갈아타는 연속 열차만 시간표상 환승으로 본다.
function connections(ctx, day) {
  const legs = (ctx.ix.eventsByDay.get(day?.id) ?? []).filter(e => e.legRole === 'depart')
    .map(e => ctx.ix.legs.get(e.legIds[0])).filter(l => l?.from.atUtc).sort((a, b) => a.from.atUtc - b.from.atUtc);
  const result = [];
  for (let i = 1; i < legs.length; i++) {
    const leg = legs[i - 1], next = legs[i];
    const gap = next.from.atUtc - leg.to.atUtc;
    if (leg.mode === 'train' && next.mode === 'train' && leg.to.atUtc && leg.to.name && leg.to.name === next.from.name && gap >= 0 && gap <= 3 * 3600000) {
      result.push({ leg, next, gap });
    }
  }
  return result;
}

/**
 * 머리의 도시 이름(위치 추정 없이 일차 제목과 시간표만): "A → B"인 날은
 * 첫 출발 전 A, 이동 중(마지막 도착 전) "B행", 도착 뒤 B. 그 밖엔 일차 제목의 짧은 이름.
 */
export function placeLabel(ctx, day) {
  const t = String(day?.title ?? '');
  const short = dayShortLabel(day) || t || '오늘';
  if (!t.includes('→')) return short;
  const legs = (ctx.ix.eventsByDay.get(day.id) ?? []).filter((e) => e.legRole === 'depart').map((e) => ctx.ix.legs.get(e.legIds[0])).filter((l) => l?.from.atUtc);
  if (!legs.length) return short;
  const firstDep = Math.min(...legs.map((l) => l.from.atUtc));
  const lastArr = Math.max(...legs.map((l) => l.to.atUtc ?? l.from.atUtc));
  if (ctx.nowMs < firstDep) return t.slice(0, t.indexOf('→')).trim() || short;
  if (ctx.nowMs < lastArr) return `${short}행`;
  return short;
}

/** 머리 줄 제목(appbar): 출발 전 / N일차 · 날짜 / 여행 끝 */
export function nowTitle(ctx) {
  const phase = tripPhase(ctx.data, ctx.nowMs);
  if (phase === 'before') return '출발 전';
  if (phase === 'after') return '여행 끝';
  const day = ctx.ix.days.get(currentDayId(ctx.data, ctx.nowMs));
  return day ? `${day.n}일차 · ${longDate(day.date, day.weekday)}` : '오늘';
}

function mast(ctx, phase, day, tz, transfer) {
  const days = ctx.data.days;
  let h = '', p = '';
  if (phase === 'before') {
    const n = dDay(ctx.data, ctx.nowMs);
    h = n === 0 ? '오늘 출발' : `출발 D-${n}`;
    p = days.length ? `${longDate(days[0].date)} – ${longDate(days.at(-1).date)} · ${days.length}일` : '';
  } else if (phase === 'after') {
    h = '여행 끝';
    p = '수고했어요';
  } else {
    h = esc(transfer?.next.from.name ?? placeLabel(ctx, day));
    p = `<b>${localTime(ctx.nowMs, tz)}</b> ${tzLabel(ctx, tz)}`;
  }
  return `<div class="mast mast--${phase}">${scene(phase === 'during' ? sceneOf(ctx, day) : 'city')}<div class="mast__text"><p class="mast__title${transfer ? ' mast__title--station' : ''}">${h}</p>${p ? `<p class="mast__sub">${p}</p>` : ''}</div></div>`;
}

/** 카드 버튼: 연결 예약의 티켓(여러 장이면 이름 붙임) + 가이드(이 장소 트랙 수) */
function actions(ctx, ev, extra = '') {
  const bookings = ev.bookingIds.map((id) => ctx.ix.bookings.get(id)).filter((b) => b?.voucher);
  const many = bookings.length > 1;
  const tickets = bookings.map((b) => voucherButton(ctx, b, many ? `${b.title} 티켓` : TICKET_LABEL[b.kind] ?? '티켓 보기', '', 'btn btn--lg')).join('');
  const guide = ctx.ix.audioByEvent?.get(ev.id);
  const n = guide?.tracks.filter((t) => t.file).length ?? 0;
  const g = n ? `<button class="btn btn--soft btn--lg" type="button" data-guide-place="${esc(guide.id)}">${icon('headphones', 'icon icon--sm')}가이드 ${n}편</button>` : '';
  const all = tickets + g + extra;
  return `${all ? `<div class="actions">${all}</div>` : ''}${bookings.map((b) => voucherSlot(ctx, b)).join('')}`;
}

/** 출발 구간 카드 본문: 출발·도착 시각과 현지 역·공항 이름, 편명·좌석·승강장 */
function routeBlock(ctx, leg, transfer = false) {
  const at = (e) => (e.atUtc ? localTime(e.atUtc, e.tz) : '—');
  const nextDay = leg.to.local && leg.from.local && leg.to.local.slice(0, 10) !== leg.from.local.slice(0, 10);
  const differentTime = leg.to.tz !== leg.from.tz && (!leg.to.atUtc || offsetMinutes(leg.to.atUtc, leg.to.tz) !== offsetMinutes(leg.to.atUtc, leg.from.tz));
  const facts = [
    ...(transfer ? [] : [leg.service, leg.coach ? `${leg.coach}호차` : null, leg.seat ? `좌석 ${leg.seat}` : null]),
    leg.from.terminal ? `터미널 ${leg.from.terminal}` : null, leg.from.gate ? `게이트 ${leg.from.gate}` : null,
    leg.from.platform ? `${leg.mode === 'train' ? '승강장' : '플랫폼'} ${leg.from.platform}` : leg.mode === 'train' ? '승강장 미확인 · 역 전광판 확인' : null,
  ].filter(Boolean).map(esc).join(' · ');
  return `
    <div class="route">
      <div><b>${at(leg.from)}</b><small>${esc(leg.from.name ?? '')}</small></div>
      ${icon('arrow', 'icon route__arrow')}
      <div><b>${nextDay ? `<span class="route__date">${dateLabel(leg.to.local.slice(0, 10))}</span>` : ''}${at(leg.to)}</b><small>${esc(leg.to.name ?? '')}${differentTime ? ' · 도착지 시각' : ''}</small></div>
    </div>
    ${facts ? `<p class="strip">${modeIcon(leg.mode)}<span>${facts}</span></p>` : ''}`;
}

const legDetailBtn = (leg) => `<button class="btn btn--soft btn--lg" type="button" data-leg-detail="${esc(leg.id)}">${MODE_LABEL[leg.mode] ?? '이동'} 상세</button>`;

/** 진행 중 카드 */
function liveCard(ctx, ev) {
  const leg = ev.legRole === 'depart' ? ctx.ix.legs.get(ev.legIds[0]) : null;
  if (leg) {
    return `<article class="card hero" aria-label="지금 일정">
      <div class="hero__top"><span class="status"><i class="dot"></i>${MODE_LABEL[leg.mode] ?? '이동'} 이동 중</span><b>${leg.to.atUtc ? `${localTime(leg.to.atUtc, leg.to.tz)} 도착` : ''}</b></div>
      ${routeBlock(ctx, leg)}
      ${actions(ctx, ev, legDetailBtn(leg))}
    </article>`;
  }
  const [title, ...stops] = ev.kind === 'visit' ? ev.title.split(' → ') : [ev.title];
  const entry = ev.bookingIds.map(id => ctx.ix.bookings.get(id)?.entryLocal).find(Boolean);
  const key = `hero-${ev.key}`;
  const brief = [entry ? `${entry.slice(11, 16)} 입장` : ev.timeLabel, ...stops].filter(Boolean).join(' · ');
  const label = ev.kind === 'visit' ? '관람 중' : ev.kind === 'stay' ? '숙소' : '진행 중';
  const stop = ev.stops[0];
  const nav = stop && !ev.bookingIds.some((id) => ctx.ix.bookings.get(id)?.voucher) && !ctx.ix.audioByEvent?.get(ev.id) ? navButtons(stop, ev.kind, '길안내') : '';
  return `<article class="card hero" aria-label="지금 일정">
    <div class="hero__top"><span class="status"><i class="dot"></i>${label}</span><b>${localTime(ev.endUtc, ev.tz)}까지</b></div>
    <h2 class="hero__title">${esc(title)}</h2>
    ${ev.detail && ev.kind === 'visit' ? `<details class="hero-info" data-row="${esc(key)}"${ctx.openRows?.has(key) ? ' open' : ''}>
      <summary class="hero__sub">${esc(brief || '관람 안내')}${icon('chev', 'icon icon--sm')}</summary>
      <p class="board__detail">${esc(ev.detail)}</p></details>`
      : `<p class="hero__sub">${esc([brief, ev.detail].filter(Boolean).join(' · '))}</p>`}
    ${actions(ctx, ev)}
    ${nav}
  </article>`;
}

/** 지금 일정 한 줄(곧 출발하는 구간을 앞에 둘 때): 제목·끝 시각·장소 길안내 */
function nowLine(ctx, ev) {
  const stop = ev.stops[0];
  return `<div class="nowline" aria-label="지금 일정">
    <p class="nowline__text"><span class="status"><i class="dot"></i>지금</span><b>${esc(ev.title)}</b><span class="muted">${localTime(ev.endUtc, ev.tz)}까지</span></p>
    ${stop ? navButtons(stop, ev.kind, '길안내', { small: true }) : ''}
  </div>`;
}

/** 다음 일정 카드(진행 중 일정이 없거나 곧 출발할 때): 출발 구간이면 출발까지 남은 시간과 현지 역명 */
function nextCard(ctx, ev, transfer) {
  const leg = ev.legRole === 'depart' ? ctx.ix.legs.get(ev.legIds[0]) : null;
  const left = ev.startUtc - ctx.nowMs;
  const soon = left <= 60 * 60000;
  const unbooked = ev.bookingIds.some((id) => ctx.ix.bookings.get(id)?.status !== 'booked') || (leg && leg.status !== 'booked');
  if (leg) {
    const from = transfer ? null : legFrom(leg);
    return `<article class="card hero" aria-label="다음 일정">
      <div class="hero__top"><span class="status${soon ? ' status--hot' : ''}"><i class="dot"></i>${transfer ? '환승 중' : `다음 ${MODE_LABEL[leg.mode] ?? '이동'}`}</span><b class="${soon ? 'hot' : ''}">${formatDuration(left)} 후 출발</b></div>
      ${routeBlock(ctx, leg, transfer)}
      ${unbooked ? `<p class="hero__warn">${chip(BADGE.not_booked)} 승차권 없음 · 일정상 목표 시각</p>` : ''}
      ${actions(ctx, ev, legDetailBtn(leg))}
      ${from ? navButtons(from, 'transit', '출발지 길안내', { small: true }) : ''}
    </article>`;
  }
  const stop = ev.stops[0];
  const when = ev.approx && ev.timeLabel ? esc(ev.timeLabel) : `${localTime(ev.startUtc, ev.tz)} ${tzLabel(ctx, ev.tz)}`;
  return `<article class="card hero" aria-label="다음 일정">
    <div class="hero__top"><span class="status"><i class="dot"></i>다음 일정</span><b>${formatDuration(left)} 후</b></div>
    <h2 class="hero__title">${esc(ev.title)}</h2>
    <p class="hero__sub">${when}${ev.detail ? ` · ${esc(ev.detail)}` : ''}</p>
    ${unbooked ? `<p class="hero__warn">${chip(BADGE.not_booked)} 예약 없이 가는 일정</p>` : ''}
    ${actions(ctx, ev)}
    ${stop ? navButtons(stop, ev.kind, '길안내', { small: true }) : ''}
  </article>`;
}

/** 다음 이동 구간(카드·시간표에 이미 있으면 생략). 시각 미정 구간은 날짜·희망 시간대 기준 */
function nextMove(ctx, shown, day) {
  const leg = ctx.data.legs
    .map((l) => ({ l, t: legTime(ctx, l) }))
    .filter(({ t }) => Number.isFinite(t.start)) // 날짜도 시각도 없는 구간은 다음 이동이 아님(이동 화면의 '날짜 미정'에만)
    .filter(({ l, t }) => (l.from.atUtc ? t.start > ctx.nowMs : t.end > ctx.nowMs))
    .sort((a, b) => a.t.start - b.t.start)[0]?.l;
  if (!leg || shown.has(leg.id)) return '';
  const b = ctx.ix.bookings.get(leg.bookingId);
  if ((leg.from.local?.slice(0, 10) ?? b?.date) !== day?.date) return '';
  const when = leg.from.atUtc
    ? `${dateLabel(leg.from.local.slice(0, 10))} ${localTime(leg.from.atUtc, leg.from.tz)} 출발`
    : `${dateLabel(b.date)} ${leg.window ? `${leg.window.from}–${leg.window.to} ${leg.window.kind === 'depart' ? '출발 예정' : '도착 목표'}` : '시각 미정'}`;
  const state = leg.status === 'booked' ? '' : ` · <span class="hot">미예약</span>`;
  return `<section class="section" aria-label="다음 이동">
    <div class="section__head"><h2 class="section__title">다음 이동</h2><a class="jump" href="#/moves">이동 전체${icon('chev', 'icon icon--xs')}</a></div>
    <div class="items">${item({ href: '#/moves', tile: leg.mode === 'flight' ? 'plane' : leg.mode === 'train' ? 'train' : 'car', title: esc(legTitle(leg, b)), sub: `${esc(when)}${state}` })}</div>
    ${legFrom(leg) ? navButtons(legFrom(leg), 'transit', '출발지 길안내', { small: true }) : ''}
  </section>`;
}

function staySection(ctx, day, phase) {
  const b = day?.stay?.bookingId ? ctx.ix.bookings.get(day.stay.bookingId) : null;
  if (!b) return '';
  const sub = `${esc(b.city ?? day.stay.name)}${day.stay.nth ? ` · ${day.stay.nth}/${day.stay.total}박` : ''}`;
  return `<div class="items items--stay">${item({ href: b.address ? null : `#/bookings/${esc(b.id)}`, attrs: b.address ? `data-taxi-card="${esc(b.id)}"` : '', tile: 'hotel', title: phase === 'before' ? '첫 숙소' : '오늘 숙소', sub, tail: b.address ? '<span class="item__tail">택시 주소</span>' : '' })}</div>`;
}

function prepCard(ctx) {
  const all = ctx.data.checklist;
  const todo = all.filter((c) => !isChecked(c));
  const done = all.length - todo.length;
  const top = [...todo].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999')).slice(0, 3);
  return `<article class="card" aria-label="여행 준비">
    <div class="hero__top"><span class="status">여행 준비</span><span class="muted">${all.length}개 중 ${done}개 완료</span></div>
    <div class="bar" role="progressbar" aria-label="준비 진행" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${done}"><i style="width:${all.length ? Math.round((done / all.length) * 100) : 100}%"></i></div>
    ${todo.length ? `<a class="btn btn--soft btn--lg btn--block" href="#/check/remaining">남은 준비 ${todo.length}개 보기${icon('chev', 'icon icon--sm')}</a>
    <details class="prep-list" data-row="prep-list"${ctx.openRows?.has('prep-list') ? ' open' : ''}><summary>먼저 할 일 ${icon('chev', 'icon icon--sm')}</summary>
    <div class="items items--tight">${top.map((c) => item({ href: `#/check/item-${c.id}`, title: esc(c.title), sub: `${esc(c.groupLabel)}${c.due ? ` · <b class="hot">${dateLabel(c.due)}까지</b>` : ''}` })).join('')}</div></details>` : '<p class="empty">준비를 모두 마쳤어요</p>'}
  </article>`;
}

export function viewNow(ctx) {
  const phase = tripPhase(ctx.data, ctx.nowMs);
  const { current, next } = findNowNext(ctx.data.events, ctx.nowMs);
  const day = ctx.ix.days.get(currentDayId(ctx.data, ctx.nowMs));
  const tz = current?.tz ?? (phase === 'during' ? next?.tz : null) ?? ctx.data.trip.homeTz;
  const changes = phase === 'during' ? connections(ctx, day) : [];
  const transfer = changes.find(c => c.leg.to.atUtc <= ctx.nowMs && ctx.nowMs < c.next.from.atUtc && next?.legIds.includes(c.next.id));
  const parts = [mast(ctx, phase, day, tz, transfer)];

  if (phase === 'before') {
    parts.push(prepCard(ctx));
    // 내용(사전 캐시·오디오 보관 상태)은 화면을 그린 뒤 main.js가 비동기로 채운다
    parts.push(`<section class="section"><div class="section__head"><h2 class="section__title">오프라인 보관</h2><a class="jump" href="#/settings">설정${icon('chev', 'icon icon--xs')}</a></div><div class="items" id="offline-ready" aria-live="polite"><p class="note">확인 중</p></div></section>`);
    if (day) parts.push(`<section class="section"><div class="section__head"><h2 class="section__title">첫날 일정</h2><a class="jump" href="#/days/${day.id}">일정 보기${icon('chev', 'icon icon--xs')}</a></div>${board(ctx, day, { details: true })}</section>`);
    parts.push(staySection(ctx, day, phase));
    return parts.join('');
  }
  if (phase === 'after') {
    parts.push('<p class="empty">여행이 끝났어요. 수고했어요</p>');
    parts.push(`<div class="items">${item({ href: '#/days', tile: 'days', title: '일정 다시 보기', sub: `${ctx.data.days.length}일 일정` })}</div>`);
    return parts.join('');
  }

  // 이동 전(체크아웃·역으로 가는 중 등): 3시간 안에 출발하는 구간이 있으면 그 출발을 앞에, 지금 일정은 한 줄로
  const departSoon = current && current.legRole !== 'depart' && next?.legRole === 'depart' && next.startUtc - ctx.nowMs <= 3 * 3600000;
  const hero = departSoon ? next : current ?? next;
  if (departSoon) parts.push(nowLine(ctx, current), nextCard(ctx, next, transfer));
  else if (current) parts.push(liveCard(ctx, current));
  else if (next) parts.push(nextCard(ctx, next, transfer));
  else parts.push('<article class="card hero"><p class="hero__sub">오늘 남은 일정이 없어요</p></article>');

  const shown = new Set(hero?.legIds ?? []);
  if (day) {
    const connection = changes.find(c => hero?.legIds.includes(c.leg.id));
    const rest = board(ctx, day, { details: true, connection, limit: connection ? 2 : 3, pick: (e) => e !== hero && e.startUtc >= (hero?.startUtc ?? ctx.nowMs) });
    if (rest) {
      for (const e of ctx.ix.eventsByDay.get(day.id) ?? []) if (e !== hero && e.startUtc >= (hero?.startUtc ?? ctx.nowMs)) for (const id of e.legIds) shown.add(id);
      const title = connection ? '다음 환승' : current ? '다음 일정' : '이어지는 일정';
      parts.push(`<section class="section" aria-label="${title}"><div class="section__head"><h2 class="section__title">${title}</h2><a class="jump" href="#/days/${day.id}">오늘 일정${icon('chev', 'icon icon--xs')}</a></div>${rest}</section>`);
    }
  }
  parts.push(nextMove(ctx, shown, day));
  parts.push(staySection(ctx, day, phase));
  return parts.join('');
}
