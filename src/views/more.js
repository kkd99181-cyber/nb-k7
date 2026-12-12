// 더보기: 여행 도구(오디오 가이드 전체·준비 목록·숙소 주소·오프라인 보관)와 설정 입구 + 가이드 전체 · 숙소 주소 화면
import { esc, icon, item, dateLabel, navButtons, copyButton } from '../ui.js';
import { isChecked, isHeard } from '../state.js';
import { guideList } from './days.js';

const hotels = (ctx) => ctx.data.bookings.filter((b) => b.kind === 'hotel');

export function viewMore(ctx) {
  const tracks = ctx.data.audio.places.flatMap((p) => p.tracks).filter((t) => t.file);
  const heard = tracks.filter((t) => isHeard(t.id)).length;
  const scripts = tracks.filter((t) => t.transcript).length;
  const left = ctx.data.checklist.filter((c) => !isChecked(c)).length;
  const h = hotels(ctx);
  return `
  <section class="section">
    <h2 class="section__title">여행 도구</h2>
    <div class="items">
      ${item({ href: '#/guides', tile: 'headphones', title: '오디오 가이드', sub: tracks.length ? `전체 ${tracks.length}편${scripts ? ` · 대본 ${scripts}편` : ''}${heard ? ` · 들음 ${heard}편` : ''}` : '준비 중' })}
      ${item({ href: '#/check', tile: 'list', title: '준비 목록', sub: left ? `남은 항목 ${left}개` : '모두 마침' })}
      ${h.length ? item({ href: '#/stays', tile: 'hotel', title: '숙소 주소', sub: `${h.length}곳 · 택시 기사님께 보여 주기` }) : ''}
      ${item({ href: '#/settings', tile: 'cloud', title: '오프라인 보관', sub: '앱 · 티켓 · 오디오 가이드' })}
    </div>
  </section>
  <section class="section">
    <h2 class="section__title">이 기기</h2>
    <div class="items">${item({ href: '#/settings', tile: 'gear', title: '설정', sub: '업데이트 · 비밀번호 · 이 폰 기록' })}</div>
  </section>`;
}

/** 가이드 전체: 장소별 트랙(일정 순서), 재생·대본·들음, 그 일정으로 가기 */
export function viewGuides(ctx) {
  const places = ctx.data.audio.places.map((p) => {
    const evs = ctx.data.events.filter((e) => p.eventIds.includes(e.id));
    return { p, ev: evs.sort((a, b) => a.startUtc - b.startUtc)[0] ?? null, tracks: p.tracks.filter((t) => t.file) };
  }).filter((x) => x.tracks.length).sort((a, b) => (a.ev?.startUtc ?? Infinity) - (b.ev?.startUtc ?? Infinity));
  if (!places.length) return '<p class="empty">오디오 가이드 준비 중이에요</p>';
  const total = places.reduce((n, x) => n + x.tracks.length, 0);
  return `
  <p class="legend">${places.length}곳 · ${total}편 · 들음 표시는 이 폰에만 저장돼요</p>
  ${places.map(({ p, ev, tracks }) => {
    const day = ev ? ctx.ix.days.get(ev.dayId) : null;
    return `
  <section class="section guide-group">
    <div class="section__head"><h2 class="section__title">${esc(p.title)}</h2>${day ? `<a class="jump" href="#/days/${esc(day.id)}">${dateLabel(day.date, day.weekday)}${icon('chev', 'icon icon--xs')}</a>` : ''}</div>
    ${guideList(ctx, p, tracks)}
  </section>`;
  }).join('')}`;
}

/** 숙소 주소: 숙소마다 택시용 크게 보기·주소 복사·길안내·예약 보기 */
export function viewStays(ctx) {
  const list = hotels(ctx).sort((a, b) => (a.checkIn ?? '').localeCompare(b.checkIn ?? ''));
  if (!list.length) return '<p class="empty">숙소 예약이 없어요</p>';
  return list.map((b) => `
  <article class="card stay-card">
    <p class="status">${icon('hotel', 'icon icon--sm')}${esc(b.city ?? '숙소')}${b.checkIn ? ` · ${dateLabel(b.checkIn)} – ${dateLabel(b.checkOut)}` : ''}</p>
    <h2 class="hero__title">${esc(b.title)}</h2>
    ${b.address ? `<div class="links">${copyButton(b.address, { label: '주소', mono: false })}</div>` : '<p class="note">주소 미확인</p>'}
    <div class="actions">
      ${b.address ? `<button class="btn btn--lg" type="button" data-taxi-card="${esc(b.id)}">${icon('car', 'icon icon--sm')}택시 주소</button>` : ''}
      <a class="btn btn--soft btn--lg" href="#/bookings/${esc(b.id)}">예약 보기</a>
    </div>
    ${b.address ? navButtons({ name: b.title, address: b.address, lat: b.lat, lng: b.lng }, 'transit', '숙소 길안내', { small: true }) : ''}
  </article>`).join('');
}
