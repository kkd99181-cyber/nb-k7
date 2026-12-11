// 준비: 그룹별 체크리스트(폰별 저장)
import { esc, icon, dateLabel } from '../ui.js';
import { isChecked } from '../state.js';

export function viewCheck(ctx, filter) {
  const groups = new Map();
  for (const c of ctx.data.checklist) { if (!groups.has(c.groupLabel)) groups.set(c.groupLabel, []); groups.get(c.groupLabel).push(c); }
  const done = ctx.data.checklist.filter(isChecked).length;
  const left = ctx.data.checklist.length - done;
  const remaining = filter === 'remaining';
  return `
  <section class="section">
    <nav class="seg" aria-label="준비 항목 표시">
      <a class="seg__item" href="#/check"${remaining ? '' : ' aria-current="page"'}>전체 ${ctx.data.checklist.length}</a>
      <a class="seg__item" href="#/check/remaining"${remaining ? ' aria-current="page"' : ''}>남은 준비 ${left}</a>
    </nav>
    <p class="note"><b>${done}/${ctx.data.checklist.length}</b> 완료 · 체크는 이 폰에만 저장돼요</p>
  </section>
  ${remaining && !left ? '<p class="empty">준비를 모두 마쳤어요</p>' : ''}
  ${[...groups].map(([label, items]) => {
    const visible = remaining ? items.filter((c) => !isChecked(c)) : items;
    if (!visible.length) return '';
    return `
  <section class="section">
    <div class="section__head"><h2 class="section__title">${esc(label)}</h2><p class="section__aside">${remaining ? `남은 항목 ${visible.length}개` : `${items.filter(isChecked).length}/${items.length}`}</p></div>
    <div class="list">${visible.map((c) => `
      <label class="list__row check">
        <input type="checkbox" data-check="${esc(c.id)}"${isChecked(c) ? ' checked' : ''}>
        <span class="check__box">${icon('check')}</span>
        <span class="list__main">
          <span class="list__title">${esc(c.title)}</span>
          ${c.details || c.due ? `<span class="list__sub">${c.due ? `<b>${dateLabel(c.due)}까지</b> · ` : ''}${esc(c.details ?? '')}</span>` : ''}
        </span>
      </label>
      ${c.links.length ? `<div class="list__row links">${c.links.map((u) => `<a class="btn btn--line btn--sm" href="${esc(u)}" target="_blank" rel="noopener">${icon('link', 'icon icon--sm')}공식 안내</a>`).join('')}</div>` : ''}`).join('')}
    </div>
  </section>`; }).join('')}`;
}
