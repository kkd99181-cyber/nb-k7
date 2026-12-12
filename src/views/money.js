// 현지에서 낼 돈: 날짜순 항목 + 결제 완료 체크(폰별) + 통화별·원화 합계 + 확인 필요
import { onSiteSummary, convertFx, parseAmount, formatMoney } from '../core/money.js';
import { esc, icon, money, moneyTotals, krwOf, dateLabel, fxNote } from '../ui.js';

// 환율 계산기 입력 상태: 모듈 메모리에만(주기적으로 다시 그려도 유지, 잠그면 main.js가 비움)
export const calc = { cur: null, dir: 'toKRW', input: '' };
export const resetCalc = () => Object.assign(calc, { cur: null, dir: 'toKRW', input: '' });

/** 계산 결과 한 줄(입력할 때 이 부분만 바꿔 끼운다) */
export function calcResult(data) {
  const cur = calc.cur ?? Object.keys(data.fx.toKRW)[0];
  const r = convertFx(parseAmount(calc.input), cur, calc.dir, data.fx);
  if (!calc.input.trim()) return '<span class="calc__hint">금액을 넣으면 바로 바꿔 보여 줘요</span>';
  if (!r) return '<span class="calc__hint">숫자만 넣어 주세요</span>';
  return `<b>${r.currency === 'KRW' ? `약 ${r.minor.toLocaleString('ko-KR')}원` : `약 ${formatMoney(r.minor, r.currency, data.fx.digits)}`}</b>`;
}

function calculator(ctx) {
  const curs = Object.keys(ctx.data.fx.toKRW);
  if (!curs.length) return '';
  if (!curs.includes(calc.cur)) calc.cur = curs[0];
  const toKRW = calc.dir === 'toKRW';
  const rate = ctx.data.fx.toKRW[calc.cur];
  return `
  <section class="section">
    <h2 class="section__title">환율 계산</h2>
    <div class="sum calc">
      <div class="calc__top">
        ${curs.length > 1 ? `<div class="seg calc__cur" role="group" aria-label="통화">${curs.map((c) => `<button class="seg__item" type="button" data-fx-cur="${esc(c)}" aria-pressed="${c === calc.cur}">${esc(c)}</button>`).join('')}</div>` : ''}
        <button class="btn btn--line btn--sm calc__dir" type="button" data-fx-dir aria-label="계산 방향 바꾸기, 지금 ${toKRW ? `${esc(calc.cur)}에서 원` : `원에서 ${esc(calc.cur)}`}">${toKRW ? `${esc(calc.cur)} → 원` : `원 → ${esc(calc.cur)}`}</button>
      </div>
      <label class="field-input">
        <span class="field__label">${toKRW ? `${esc(calc.cur)} 금액` : '원화 금액'}</span>
        <span class="calc__row">
          <input class="input" id="fx-in" data-fx-input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${esc(calc.input)}">
          <button class="btn btn--line btn--sm" type="button" data-fx-clear>지우기</button>
        </span>
      </label>
      <p class="calc__out" id="fx-out" aria-live="polite">${calcResult(ctx.data)}</p>
      <p class="note">1 ${esc(calc.cur)} = ${rate.toLocaleString('ko-KR')}원 · ${esc(fxNote(ctx))}</p>
    </div>
  </section>`;
}

const checkRow = (ctx, p, checked) => {
  const m = money(ctx, p.amountMinor, p.currency);
  const cash = p.cash === 'required' ? '현금 필요' : p.cash === 'unknown' ? '카드·현금 미확인' : '';
  return `
  <label class="list__row check">
    <input type="checkbox" data-paid="${esc(p.id)}"${checked ? ' checked' : ''}>
    <span class="check__box">${icon('check')}</span>
    <span class="list__main"><span class="list__title">${esc(p.label)}</span><span class="list__sub">${p.dueDate ? dateLabel(p.dueDate) : '날짜 미정'}${cash ? ` · ${cash}` : ''}</span></span>
    <span class="amount${p.amountMinor == null ? ' amount--unknown' : ''}"><span class="amount__orig">${m.orig}</span>${m.krw ? `<span class="amount__krw">${m.krw}</span>` : ''}</span>
  </label>`;
};

export function viewMoney(ctx) {
  const s = onSiteSummary(ctx.data.payments, ctx.data.fx, ctx.paid);
  const markedPaid = ctx.data.payments.filter((p) => p.status !== 'paid' && ctx.paid.has(p.id));
  const krw = krwOf(ctx, s.totals);
  const missing = s.due.filter((p) => p.amountMinor == null).length;
  const cash = ctx.data.cashPlanning;
  const krwText = krw != null && Object.keys(s.totals).some((c) => c !== 'KRW') ? `약 ${krw.toLocaleString('ko-KR')}원 · ` : '';
  return `
  <article class="card money-hero" aria-label="남은 합계">
    <p class="kicker">현지에서 낼 돈</p>
    <p class="big">${moneyTotals(ctx, s.totals)}</p>
    <p class="hero__sub">${krwText}${ctx.data.fx.confirmed ? '' : '임시 환율 · '}환율 기준 ${dateLabel(ctx.data.fx.asOf)}${missing ? ` · 금액 미확인 ${missing}건 제외` : ''}</p>
  </article>
  <section class="section">
    <div class="section__head"><h2 class="section__title">현장 결제 ${s.due.length}</h2><p class="section__aside">결제 후 눌러서 완료 표시</p></div>
    <div class="list">
      ${s.due.length ? s.due.map((p) => checkRow(ctx, p, false)).join('') : '<p class="list__row note">현지에서 낼 돈이 없어요</p>'}
    </div>
    ${ctx.data.fx.confirmed ? '' : '<p class="note"><span class="flag">임시 환율</span> 원화 환산은 참고용이에요</p>'}
  </section>
  ${calculator(ctx)}
  ${s.unknown.length ? `
  <section class="section">
    <div class="section__head"><h2 class="section__title">확인 필요 ${s.unknown.length}</h2><p class="section__aside">합계에 넣지 않음</p></div>
    <div class="list">${s.unknown.map((p) => {
      const ref = p.reference ? `참고액 ${money(ctx, p.reference.amountMinor, p.currency).orig}` : '';
      const what = p.amountMinor == null ? '금액·결제 방식 미확인' : '선결제인지 현장 결제인지 미확인';
      return `<div class="list__row"><span class="list__main"><span class="list__title">${esc(p.label)}</span><span class="list__sub">${p.dueDate ? dateLabel(p.dueDate) : '날짜 미정'} · ${what}${ref ? ` · ${ref}` : ''}</span></span><span class="amount${p.amountMinor == null ? ' amount--unknown' : ''}"><span class="amount__orig">${money(ctx, p.amountMinor, p.currency).orig}</span></span></div>`;
    }).join('')}</div>
  </section>` : ''}
  ${markedPaid.length ? `
  <section class="section">
    <div class="section__head"><h2 class="section__title">결제 완료로 표시함 ${markedPaid.length}</h2><p class="section__aside">이 폰에만 저장</p></div>
    <div class="list">${markedPaid.map((p) => checkRow(ctx, p, true)).join('')}</div>
  </section>` : ''}
  ${cash?.notes ? `<section class="section"><h2 class="section__title">현금 메모</h2><p class="note">${esc(cash.notes)}</p></section>` : ''}`;
}
