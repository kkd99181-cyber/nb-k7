// 예약 · 이동(같은 탭, 위쪽 전환)
import { bookingTotals } from '../core/money.js';
import { formatDuration, findNowNext, tripPhase } from '../core/now.js';
import { wallClock } from '../core/tz.js';
import { esc, icon, BADGE, money, moneyTotals, krwOf, fxNote, dateLabel, localTime, modeIcon, MODE_LABEL, bookingBadgeOf, linksOf, navButtons, legFrom, legTime, voucherButton, voucherSlot, copyButton, refStub, item, longDate } from '../ui.js';

const KIND = { hotel: '숙소', flight: '항공', train: '열차', transfer: '이동', admission: '입장권' };
const ADVANCE = {
  recommended: '사전 예매 권장', time_slot_required: '시간 지정 필수', optional_time_slot: '시간 지정(선택)', optional: '선택',
  weather_dependent: '날씨 보고 결정', no_ticket_for_store: '입장권 필요 없음', not_usually_needed_for_regular_service: '보통 사전 예약 불필요',
};
const PLAN = { candidate: '후보', selected: '정함' };
const GROUP_ICON = { hotel: 'hotel', flight: 'plane', train: 'train', admission: 'museum' };
const GROUP_SUB = { hotel: '체크인 · 주소 · 연락처', flight: '편명 · 터미널 · 현지 시각', train: '경로 · 예매 상태', admission: '관람 시각 · 티켓' };

/** 예약 탭 위쪽 전환: 티켓(바우처) · 이동 · 전체 */
export const segTabs = (current, ctx) => `
  <nav class="seg seg--travel" aria-label="티켓, 이동, 전체 예약">
    <a class="seg__item" href="#/vouchers"${current === 'vouchers' ? ' aria-current="page"' : ''}>티켓 ${ctx.data.bookings.filter((b) => b.voucher).length}</a>
    <a class="seg__item" href="#/moves"${current === 'moves' ? ' aria-current="page"' : ''}>이동 ${ctx.data.legs.length}</a>
    <a class="seg__item" href="#/bookings/all"${current === 'bookings' ? ' aria-current="page"' : ''}>전체 ${ctx.data.bookings.length}</a>
  </nav>`;

const TICKET_ICON = { admission: 'museum', train: 'train', transfer: 'train', flight: 'plane', hotel: 'hotel' };
const TICKET_WORD = { admission: '입장권', train: '승차권', transfer: '승차권', flight: '탑승권', hotel: '예약서' };

/** 오늘 현지 날짜(여행 중엔 그날 일정의 시간대, 그 밖엔 한국) */
function todayDate(ctx) {
  const { current, next } = findNowNext(ctx.data.events, ctx.nowMs);
  const tz = current?.tz ?? (tripPhase(ctx.data, ctx.nowMs) === 'during' ? next?.tz : null) ?? ctx.data.trip.homeTz;
  return wallClock(ctx.nowMs, tz).date;
}

/**
 * 티켓: 예약 본문을 거치지 않고 오늘·다음 티켓을 먼저 꺼낸다. 날짜와 출발 순서.
 * 이미 탄 열차(도착 시각 지남)와 날짜가 지난 티켓은 아래 접힌 목록으로.
 */
export function viewVouchers(ctx) {
  const today = todayDate(ctx);
  const tickets = ctx.data.bookings.filter((b) => b.voucher).map((b) => {
    const leg = ctx.ix.legs.get(b.legIds?.[0]);
    const lastLeg = ctx.ix.legs.get(b.legIds?.at(-1));
    const local = leg?.from.local ?? b.entryLocal;
    const date = local?.slice(0, 10) || b.date || b.checkIn;
    const past = lastLeg?.to.atUtc ? lastLeg.to.atUtc <= ctx.nowMs : (date ?? '9999') < today;
    return { b, date, time: local?.slice(11, 16) ?? '', past, leg };
  }).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || (a.time || '99').localeCompare(b.time || '99'));
  if (!tickets.length) return `${segTabs('vouchers', ctx)}<p class="empty">등록된 티켓·바우처가 없어요</p>`;
  const live = tickets.filter((t) => !t.past);
  const past = tickets.filter((t) => t.past);
  const [first, ...rest] = live;
  const what = (t) => `${t.time ? `${t.time} ` : ''}${t.leg ? '출발' : t.b.kind === 'admission' ? '입장' : ''}`.trim();
  const weekday = (date) => ctx.data.days.find((d) => d.date === date)?.weekday;
  const todayLabel = first?.leg
    ? `${first.leg.from.atUtc && first.leg.from.atUtc <= ctx.nowMs ? '이동 중인' : '곧 타는'} ${MODE_LABEL[first.leg.mode] ?? '교통편'}`
    : '오늘 사용하는 티켓';
  const row = (t) => `
      <li class="tix">
        <a class="tix__main" href="#/bookings/${esc(t.b.id)}">
          <span class="tix__date">${t.date ? `<b>${Number(t.date.slice(8))}</b>${weekday(t.date) ? `${weekday(t.date)}요일` : dateLabel(t.date)}` : '<b>—</b>미정'}</span>
          <span class="item__main"><span class="item__title">${esc(t.b.title)}</span><span class="item__sub">${t.date && t.date.slice(0, 7) !== today.slice(0, 7) && weekday(t.date) ? `${dateLabel(t.date)} · ` : ''}${esc(what(t))}</span></span>
        </a>
        ${voucherButton(ctx, t.b, '', `${t.b.title} ${TICKET_WORD[t.b.kind] ?? '티켓'} 보기`, 'btn tix__open', TICKET_ICON[t.b.kind])}
        ${voucherSlot(ctx, t.b)}
      </li>`;
  const featured = first ? `
    <p class="label">${first.date === today ? (todayLabel) : first.date && first.date > today && tripPhase(ctx.data, ctx.nowMs) === 'before' ? '첫 티켓' : '다음 티켓'}</p>
    <article class="card ticket-card">
      <div class="ticket-card__top">
        <div class="hero__top"><p class="status">${icon(TICKET_ICON[first.b.kind] ?? 'ticket', 'icon icon--sm')}${TICKET_WORD[first.b.kind] ?? '티켓'}</p>
        <span class="saved" data-ticket-cache="${esc(first.b.voucher)}" hidden>${icon('cloud', 'icon icon--sm')}저장됨</span></div>
        <a class="ticket-card__title" href="#/bookings/${esc(first.b.id)}">${esc(first.b.title)}</a>
        <p class="hero__sub">${first.date ? longDate(first.date, weekday(first.date)) : '날짜 미정'}${what(first) ? ` · ${esc(what(first))}` : ''}</p>
      </div>
      <div class="stub">${voucherButton(ctx, first.b, `${TICKET_WORD[first.b.kind] ?? '티켓'} 보기`, '', 'btn btn--lg btn--block')}${voucherSlot(ctx, first.b)}</div>
    </article>` : '<p class="empty">남은 티켓이 없어요</p>';
  return `${segTabs('vouchers', ctx)}
  <section class="section" aria-label="티켓">
    ${featured}
    ${rest.length ? `<p class="label">다음 티켓</p><ul class="tixes">${rest.map(row).join('')}</ul>` : ''}
    ${past.length ? `<details class="more-past" data-row="past-tickets"${ctx.openRows?.has('past-tickets') ? ' open' : ''}><summary class="btn btn--soft btn--block">사용일 지난 티켓 ${past.length}장</summary><ul class="tixes">${past.map(row).join('')}</ul></details>` : ''}
  </section>`;
}

const kvRow = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
const yesNo = (v, yes, no) => (v == null ? '미확인' : v ? yes : no);

function paymentLine(ctx, p) {
  const m = money(ctx, p.amountMinor, p.currency);
  const shared = p.bookingIds.length > 1 ? ' · 다른 예약과 같은 결제(합계엔 한 번)' : '';
  const paidHere = ctx.paid.has(p.id);
  const state = p.status === 'paid' ? '선결제 완료'
    : paidHere ? '결제 완료로 표시함'
    : p.status === 'unpaid' || p.timing === 'on_site' ? `현장 결제${p.dueDate ? ` · ${dateLabel(p.dueDate)}` : ''}`
    : '결제 상태 미확인';
  const cash = p.cash === 'required' ? ' · 현금 필요' : p.cash === 'unknown' && p.status !== 'paid' ? ' · 카드·현금 미확인' : '';
  const ref = p.reference ? `<small>참고액 ${money(ctx, p.reference.amountMinor, p.currency).orig}(합계 제외)</small>` : '';
  return `<dt>${esc(p.kind === 'city_tax' ? '도시세' : p.kind === 'room' ? '객실' : p.kind === 'airfare' ? '항공권' : '결제')}</dt>
    <dd>${m.orig}${m.krw ? ` <small>${m.krw}</small>` : ''}<small>${state}${cash}${shared}</small>${ref}</dd>`;
}

/** 예약의 길안내 대상: 숙소 주소 / 이동은 첫 구간 출발지 / 입장권은 연결된 일정의 장소 */
function navTo(ctx, b, legs) {
  if (b.kind === 'hotel') return navButtons({ name: b.title, address: b.address, lat: b.lat, lng: b.lng }, 'transit', '숙소 길안내', { small: true });
  if (legs.length) { const f = legFrom(legs[0]); return f ? navButtons(f, 'transit', '출발지 길안내', { small: true }) : ''; }
  const stop = ctx.data.events.find((e) => e.bookingIds.includes(b.id) && e.stops.length)?.stops[0];
  return stop ? navButtons(stop, 'transit', `${stop.name} 길안내`, { small: true }) : '';
}

function bookingTag(ctx, b) {
  const badge = bookingBadgeOf(ctx, b);
  const pays = b.paymentIds.map((id) => ctx.ix.payments.get(id)).filter(Boolean);
  const legs = b.legIds.map((id) => ctx.ix.legs.get(id)).filter(Boolean);
  const t = pays.length ? bookingTotals(pays, ctx.paid) : null;
  let rows = '';
  if (b.kind === 'hotel') {
    // 예약 확인서 시각이 없으면 호텔 공식 일반 안내를 따로 표시(이 예약의 조건·늦은 도착 보장 아님)
    const general = (t, suffix) => (t ? `<small>예약 시각 미확인 · 호텔 일반 안내 ${t}${suffix}(예약 조건 아님)</small>` : '<small>시각 미확인</small>');
    rows += kvRow('체크인', `${dateLabel(b.checkIn)} ${b.checkInFrom ? `${b.checkInFrom}부터` : general(b.generalPolicy?.checkInFrom, '부터')}`);
    rows += kvRow('체크아웃', `${dateLabel(b.checkOut)} ${b.checkOutBy ? `${b.checkOutBy}까지` : general(b.generalPolicy?.checkOutBy, '까지')}`);
    rows += kvRow('객실', `${esc(b.room ?? '미확인')} · 조식 ${yesNo(b.breakfast, '포함', '미포함')}${b.nights ? ` · ${b.nights}박` : ''}`);
    if (b.refundability === 'nonrefundable') rows += kvRow('취소', '환불 불가');
    if (b.freeCancelUntil) rows += kvRow('무료 취소', `${dateLabel(b.freeCancelUntil)}까지`);
    if (b.address) rows += kvRow('주소', copyButton(b.address, { label: '주소', mono: false })); // 누르면 복사
  } else if (legs.length) {
    const first = legs[0], last = legs.at(-1);
    const at = (e) => (e.atUtc ? `${dateLabel(e.local.slice(0, 10))} ${localTime(e.atUtc, e.tz)}` : '');
    rows += kvRow('출발', `${esc(first.from.name ?? '')} ${at(first.from)}`.trim() || '미정');
    rows += kvRow('도착', `${esc(last.to.name ?? '')} ${at(last.to)}`.trim() || '미정');
    if (legs.length > 1) rows += kvRow('구간', `${legs.length}개 · <a href="#/moves">이동에서 보기</a>`);
    else if (first.service) rows += kvRow('편·열차', esc(first.service));
    if (b.planStatus) rows += kvRow('계획', PLAN[b.planStatus] ?? esc(b.planStatus));
  } else if (b.date) {
    rows += kvRow('날짜', `${dateLabel(b.date)}${b.entryLocal ? ` ${b.entryLocal.slice(11, 16)} 입장` : ''}`);
  }
  if (b.advanceBooking) rows += kvRow('예매', ADVANCE[b.advanceBooking] ?? esc(b.advanceBooking));
  if (b.choiceGroup) rows += kvRow('선택', '같은 날 후보 중 한 곳');
  if (b.priceRef?.totalMinor != null) {
    const m = money(ctx, b.priceRef.totalMinor, b.priceRef.currency);
    rows += kvRow('예상 가격', `${m.orig} <small>2인 · 기준 ${dateLabel(b.priceRef.asOf)}${m.krw ? ` · ${m.krw}` : ''}</small>`);
  }
  rows += pays.map((p) => paymentLine(ctx, p)).join('');
  if (t && pays.length > 1) {
    rows += kvRow('총액', moneyTotals(ctx, t.total));
    rows += kvRow('선결제', moneyTotals(ctx, t.paid));
    rows += kvRow('추가 결제', moneyTotals(ctx, t.remaining));
  }
  if (b.notes.length) rows += kvRow('메모', b.notes.map(esc).join('<br>'));
  const links = linksOf(b.contact) + voucherButton(ctx, b);
  // 숙소 주소: 복사 + 택시 기사에게 보여 줄 큰 카드
  const addr = b.kind === 'hotel' && b.address ? `<div class="links"><button class="btn btn--line btn--sm" type="button" data-taxi-card="${esc(b.id)}">${icon('car', 'icon icon--sm')}택시용 크게 보기</button></div>` : '';
  return `
  <article class="tag" data-state="${badge.state}" id="b-${esc(b.id)}">
    <div class="tag__band"><span>${badge.label}</span><span class="tag__band-meta">${KIND[b.kind] ?? ''}</span></div>
    <div class="tag__body">
      <h3 class="tag__title">${esc(b.title)}</h3>
      ${rows ? `<dl class="kv">${rows}</dl>` : ''}
      ${addr}
      ${navTo(ctx, b, legs)}
      ${links ? `<div class="links">${links}</div>` : ''}
      ${voucherSlot(ctx, b)}
    </div>
    <div class="tag__perf" aria-hidden="true"></div>
    ${refStub(b.ref, b.status === 'booked' ? '미확인' : '아직 없음')}
  </article>`;
}

export function viewBookings(ctx) {
  const t = bookingTotals(ctx.data.payments, ctx.paid);
  const line = (label, totals, strong) => {
    const k = krwOf(ctx, totals);
    return `<div class="sum__row${strong ? ' sum__row--strong' : ''}"><span class="sum__label">${label}</span><span class="sum__value">${moneyTotals(ctx, totals)}${k != null && Object.keys(totals).some((c) => c !== 'KRW') ? `<small>약 ${k.toLocaleString('ko-KR')}원</small>` : ''}</span></div>`;
  };
  const open = ctx.data.bookings.filter((b) => b.status !== 'booked').length;
  const groups = [['hotel', '숙소'], ['flight', '항공'], ['train', '열차·이동'], ['admission', '입장권']];
  const byKind = (k) => ctx.data.bookings.filter((b) => (k === 'train' ? b.kind === 'train' || b.kind === 'transfer' : b.kind === k));
  return `
  ${segTabs('bookings', ctx)}
  <section class="sum" aria-label="예약 합계">
    ${line('총액', t.total, true)}
    ${line('선결제', t.paid)}
    ${line('남은 결제', t.remaining)}
    <div class="sum__row"><span class="sum__label">확인 필요</span><span class="sum__value">금액 미확인 ${t.unknownAmount}건<small>결제 상태 미확인 ${t.unknownStatus}건</small></span></div>
    <div class="sum__row"><span class="sum__label">미예약</span><span class="sum__value">${open}건</span></div>
    <p class="note">같은 결제를 여러 예약이 나눠 써도 한 번만 더했어요 · ${fxNote(ctx)}</p>
  </section>
  <nav class="items" aria-label="예약 종류로 이동">${groups.filter(([k]) => byKind(k).length).map(([k, label]) => item({ href: `#/bookings/grp-${k}`, tile: GROUP_ICON[k], title: `${label} ${byKind(k).length}건`, sub: GROUP_SUB[k] })).join('')}</nav>
  ${groups.map(([k, label]) => {
    const list = byKind(k);
    return list.length ? `<section class="section" id="grp-${k}"><h2 class="section__title">${label} ${list.length}</h2>${list.map((b) => bookingTag(ctx, b)).join('')}</section>` : '';
  }).join('')}`;
}

function legTag(ctx, l) {
  const b = ctx.ix.bookings.get(l.bookingId);
  const badge = l.status === 'booked' ? BADGE.booked : BADGE.not_booked;
  const time = (e) => (e.atUtc ? localTime(e.atUtc, e.tz) : '');
  // 출발과 도착의 현지 날짜가 다르면 도착 시각 앞에 날짜를 붙인다(밤 비행 등)
  const arrDate = l.to.local && l.from.local && l.to.local.slice(0, 10) !== l.from.local.slice(0, 10) ? `<small class="leg__date">${dateLabel(l.to.local.slice(0, 10))}</small>` : '';
  const from = legFrom(l);
  const meta = [
    l.service, l.carrier,
    l.coach ? `${l.coach}호차` : null, l.seat ? `좌석 ${l.seat}` : null,
    l.from.terminal ? `터미널 ${l.from.terminal}` : null, l.from.gate ? `게이트 ${l.from.gate}` : null,
    l.from.platform ? `플랫폼 ${l.from.platform}` : null,
    l.durationMin ? formatDuration(l.durationMin * 60000) : null,
  ].filter(Boolean).map(esc).join(' · ');
  const windowText = l.window ? `${l.window.from}–${l.window.to} ${l.window.kind === 'depart' ? '출발 예정' : '도착 목표'}` : '시각 미정';
  const ref = l.ref ?? b?.ref;
  return `
  <article class="tag" data-state="${badge.state}">
    <div class="tag__band"><span>${badge.label}</span><span class="tag__band-meta">${MODE_LABEL[l.mode] ?? '이동'}${l.timetableStatus === 'candidate_unverified_for_date' ? ' · 후보' : ''}</span></div>
    <div class="tag__body">
      <div class="leg">
        <span class="leg__icon">${modeIcon(l.mode)}</span>
        <div>
          <p class="leg__line"><span class="leg__time">${time(l.from) || '—'}</span><span class="leg__place">${esc(l.from.name ?? b?.title ?? '')}</span></p>
          <p class="leg__mid">${meta || (l.from.atUtc ? '' : esc(windowText))}</p>
          <p class="leg__line"><span class="leg__time">${arrDate}${time(l.to) || '—'}</span><span class="leg__place">${esc(l.to.name ?? '')}</span></p>
        </div>
      </div>
      ${from ? navButtons(from, 'transit', '출발지 길안내', { small: true }) : ''}
      ${l.note ? `<p class="note">${esc(l.note)}</p>` : ''}
      ${b?.voucher ? `${voucherButton(ctx, b) ? `<div class="links">${voucherButton(ctx, b)}</div>` : ''}${voucherSlot(ctx, b)}` : ''}
    </div>
    <div class="tag__perf" aria-hidden="true"></div>
    ${refStub(ref, l.status === 'booked' ? '미확인' : '아직 없음')}
  </article>`;
}

export function viewMoves(ctx) {
  const dateOf = (l) => l.from.local?.slice(0, 10) ?? ctx.ix.bookings.get(l.bookingId)?.date ?? '';
  const legs = [...ctx.data.legs].sort((a, b) => legTime(ctx, a).start - legTime(ctx, b).start); // 미정 구간도 희망 시간대로 제자리에
  const groups = new Map();
  for (const l of legs) { const d = dateOf(l); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(l); }
  const dayOf = (date) => ctx.data.days.find((d) => d.date === date);
  const open = legs.filter((l) => l.status !== 'booked').length;
  return `
  ${segTabs('moves', ctx)}
  <p class="note">구간 ${legs.length}개 · <b>미예약 ${open}개</b> · 시각은 모두 그 장소의 현지 시각</p>
  ${[...groups].map(([date, list]) => `
    <section class="section">
      <h2 class="group-title">${date ? dateLabel(date, dayOf(date)?.weekday) : '날짜 미정'}${dayOf(date) ? ` · ${esc(dayOf(date).title)}` : ''}</h2>
      ${list.map((l) => legTag(ctx, l)).join('')}
    </section>`).join('')}`;
}
