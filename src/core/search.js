// 통합 빠른 검색: 일정·예약·준비·오디오·메모. 순수 함수(화면·저장소 없음, 메모는 함수로 받음).
export const dayMemoKey = (day) => `day-${day.date}`;
const norm = (s) => String(s ?? '').normalize('NFC').toLowerCase();

/**
 * 공백으로 나눈 낱말이 모두 들어 있는 항목만(대소문자 무시). 종류 순서: 일정 → 날짜 메모 → 예약 → 오디오 → 준비.
 * 결과: { kind, id, title, sub, dayId?, key?, bookingId? }
 */
export function searchAll(data, query, memoOf = () => '', limit = 30) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = (...parts) => { const text = norm(parts.filter(Boolean).join(' ')); return words.every((w) => text.includes(w)); };
  const out = [];
  const days = new Map(data.days.map((d) => [d.id, d]));
  const eventsById = new Map(data.events.map((e) => [e.id, e]));
  for (const e of data.events) {
    const memo = memoOf(e.key);
    if (!hit(e.title, e.detail, e.timeLabel, ...e.stops.map((s) => s.name), memo)) continue;
    const d = days.get(e.dayId);
    out.push({ kind: 'event', id: e.id, title: e.title, sub: `${d ? `${d.n}일차 · ` : ''}${e.timeLabel ?? ''}${memo && hit(memo) ? ' · 메모' : ''}`, dayId: e.dayId, key: e.key });
  }
  for (const d of data.days) {
    const key = dayMemoKey(d);
    const memo = memoOf(key);
    if (memo && hit(memo)) out.push({ kind: 'memo', id: d.id, dayId: d.id, key, title: `${d.n}일차 · ${d.title}`, sub: '날짜별 메모' });
  }
  for (const b of data.bookings) {
    if (!hit(b.title, b.ref, b.address, b.provider, ...(b.notes ?? []))) continue;
    out.push({ kind: 'booking', id: b.id, title: b.title, sub: b.status === 'booked' ? '예약 완료' : '미예약', bookingId: b.id });
  }
  for (const p of data.audio?.places ?? []) {
    const e = eventsById.get(p.eventIds?.[0]);
    for (const t of p.tracks.filter((x) => x.file)) {
      if (!hit(p.title, t.title, t.locationHint)) continue;
      out.push({ kind: 'audio', id: t.id, title: t.title, sub: `오디오 가이드 · ${p.title}`, dayId: e?.dayId, key: e?.key });
    }
  }
  for (const c of data.checklist) {
    if (!hit(c.title, c.details, c.groupLabel)) continue;
    out.push({ kind: 'check', id: c.id, title: c.title, sub: `준비 · ${c.groupLabel}` });
  }
  return out.slice(0, limit);
}
