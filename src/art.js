// 머리 풍경 그림 2종(범용 도시·철도). 실제 지명·건물을 특정하지 않고, 색은 CSS 변수로 테마를 따른다.
const rep = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');

const RAIL = `<circle fill="var(--sun)" cx="144" cy="39" r="24"/>
<path fill="var(--sky)" d="M8 101 52 54 62 57 92 18 109 38 117 34 148 65 190 30 228 62V120H8Z"/>
<path fill="var(--light)" d="m68 50 24-32 17 20 8-4 21 22-21-12-2 5-15-12-3 7-6-14-7 15-2-6ZM163 53l27-23 23 19-23-10-11 12 3-10Z"/>
<path fill="var(--hill)" d="M12 119 79 59 111 83 132 70 147 75 178 51 228 69V120Z"/>
<path fill="var(--deep)" fill-rule="evenodd" d="M49 89H230V120H49Z${rep(7, (i) => `M${54 + i * 26} 120V106a10 10 0 0 1 20 0V120Z`)}"/>
<path stroke="var(--light)" stroke-width="1" d="M54 92h170"/>
<path fill="var(--deep)" stroke="var(--deep)" stroke-width="1" d="M73 88q9-12 22-12h132v12Z"/>
<path fill="var(--light)" d="M81 83q5-5 12-5h4v5Z${rep(13, (i) => `M${101 + i * 10} 78h7v5h-7Z`)}"/>
<path stroke="var(--sun)" stroke-width="2" d="M76 86H228"/>
${[8, 27, 41, 59, 180, 200, 217].map((x, i) => `<path fill="var(--deep)" d="M${x} 120l8-${22 + i * 4} 8 ${22 + i * 4}Z"/>`).join('')}`;

const CITY = `<circle cx="162" cy="41" r="27" fill="var(--sun)"/>
<path fill="var(--sky)" d="M0 117Q37 81 79 84T159 76T230 66V120H0Z"/>
<g fill="var(--hill)"><path d="M18 110h14V90h26V70h14v18h18v-8h23v40H18ZM137 119V89h19V75h12V63h7v19h51v37Z"/>
${rep(4, (i) => `<rect x="${42 + 38 * i}" y="89" width="3" height="9" fill="var(--light)"/>`)}</g>
<g stroke="var(--deep)" stroke-width="1.4" fill="var(--light)" stroke-linejoin="round"><path d="M115 15V3m-4 4h8M111 23V13h8v10M88 57Q88 35 111 22H119Q142 35 142 57Z"/><path fill="var(--hill)" d="M116 23q19 13 19 34h-7q0-20-12-34Z"/><path d="M114 23Q97 41 97 57M114 23q-8 19-8 34M115 23V57M85 57h60v4H85ZM90 61h50v23H90Z"/>
${rep(7, (i) => `<path fill="var(--deep)" d="M${94 + 6.5 * i} 75v-8a1.5 1.5 0 1 1 3 0v8Z"/>`)}
<path d="M67 91h96v29H67ZM78 89l37-16 37 16ZM76 89h78v4H76Z"/>
<path fill="var(--deep)" d="M73 94h84v26H73Z"/>
${rep(10, (i) => `<rect x="${74 + i * 8.5}" y="94" width="5" height="26" stroke="none"/>`)}
<path d="M25 106l56-8v22H25ZM149 98l77 9v13h-77Z"/>
<path stroke-width="2.7" d="${rep(9, (i) => `M${39 + i * 5} ${108 - i * 0.65}V120`)}${rep(13, (i) => `M${153 + i * 6} ${103 + i * 0.7}V120`)}"/></g>
<g fill="var(--deep)">${[29, 43, 180, 194, 211].map((x, i) => { const h = [42, 55, 37, 67, 52][i]; return `<path d="M${x} 120v-12q-12 0 1-${h} 14 ${h} 2 ${h}v12Z"/>`; }).join('')}</g>
<path stroke="var(--deep)" stroke-width="1.4" fill="none" stroke-linecap="round" d="M49 39q5-1 9 3 2-6 9-7M70 25q3-1 6 2 2-4 6-4"/>`;

/** kind: 'rail'(이동하는 날) | 'city'(그 밖) */
export const scene = (kind, cls = 'art') => `<svg class="${cls}" viewBox="0 0 226 120" aria-hidden="true" focusable="false">${kind === 'rail' ? RAIL : CITY}</svg>`;
