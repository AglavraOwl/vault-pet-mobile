'use strict';
// vault-pet-mobile: 터치 · 펜 → 펫 창의 마우스 사건 다리.
//
// 왜 필요한가: 고양이 끌기 · 쓰다듬기 · 더블클릭 · 우클릭은 전부 mousedown / mousemove / mouseup / dblclick / contextmenu 로 만들어져 있다.
// 안드로이드 웹뷰는 손가락 · 펜을 끌면 마우스 사건을 보내지 않고 화면을 스크롤하는 동작(pan)으로 가져간다. 그래서 톡 · 길게 누르기는 되는데 끌기는 안 됐다.
// 펫 무대(iframe)는 pointer-events: none 이라 옵시디언 쪽 문서가 터치를 받는다. 여기서 touchstart 를 먼저 보고:
//   - 고양이 · 말풍선 · 친구 카드 · 바닥 물건 위에서 시작했으면 삼켜서(preventDefault) 노트가 스크롤되거나 커서가 옮겨 가지 않게 하고,
//   - 같은 순서로 마우스 사건을 펫 창 안에 흘려 넣는다. 펫 코드(src/kit/pet.js)는 그대로 쓴다.
// 그 밖의 자리는 건드리지 않는다 (노트 스크롤 · 글쓰기는 그대로).
//
// 하우스(탭으로 열린 iframe) 위에서 시작한 터치는 옵시디언 문서가 아니라 그 iframe 문서가 받는다. 그래서 하우스 창에도 같은 다리를 달고
// (main.js HouseView), 그 iframe 의 좌표를 옵시디언 화면 좌표로 옮겨서 넘긴다 (frameEl).

const SLOP = 10; // px. 이 안에서 움직이면 아직 '톡'이다 (손가락 떨림). 넘으면 끌기
const LONG_MS = 500; // 이만큼 가만히 누르고 있으면 우클릭 메뉴
const DBL_MS = 320; // 두 번 톡 사이 (더블클릭 = 하우스 열기)
const DBL_PX = 40;
const ZERO = { left: 0, top: 0 };

class TouchBridge {
  constructor(stage) {
    this.stage = stage;
    this.tp = null; // 지금 누르고 있는 터치
    this.lastTap = null; // 방금 전 톡 { t, x, y }
  }

  enabled() {
    const s = this.stage.plugin && this.stage.plugin.settings;
    return !s || s.get('touchBridge') !== false;
  }

  frameWin() {
    const st = this.stage;
    return st.frame && st.frame.win && !st.hidden ? st.frame.win : null;
  }

  find(list, id) {
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
    return null;
  }

  // 터치를 받은 문서가 iframe(하우스) 이면 그 iframe 이 옵시디언 화면 어디에 있는지
  offset(frameEl) {
    try {
      return frameEl && frameEl.getBoundingClientRect ? frameEl.getBoundingClientRect() : ZERO;
    } catch {
      return ZERO;
    }
  }

  // 펫 창 안에서 사건을 받을 요소. 말풍선 · 친구 카드처럼 자기 요소가 있으면 그것, 아니면 고양이 캔버스
  targetAt(W, x, y) {
    const d = W.document;
    const canvas = d.getElementById('pet');
    const el = d.elementFromPoint(x, y);
    if (!el || el === d.body || el === d.documentElement || el.id === 'field' || el.id === 'pet') return canvas || d.body;
    return el;
  }

  fire(W, type, tp, buttons, target, button = 0) {
    try {
      target.dispatchEvent(
        new W.MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: W,
          clientX: tp.x,
          clientY: tp.y,
          screenX: tp.sx,
          screenY: tp.sy,
          button,
          buttons,
          detail: type === 'dblclick' ? 2 : 1,
        }),
      );
    } catch {
      // 펫 창이 막 닫히는 중
    }
  }

  // frameEl: 이 터치를 받은 문서가 iframe(하우스) 이면 그 iframe 요소. 옵시디언 문서면 비운다
  start(e, frameEl) {
    if (!this.enabled() || !e.touches) return;
    if (this.tp) {
      // 눌려 있는 손가락이 새 손가락 하나뿐이면 옛 터치는 끝난 것이다 (touchend 를 놓쳤다: 키보드 · 메뉴 · 화면 전환).
      // 그대로 두면 다리가 영영 새 터치를 안 받아서 고양이가 눌러도 반응이 없다
      if (e.touches.length === 1) this.reset();
      else return;
    }
    if (e.touches.length !== 1) return;
    const W = this.frameWin();
    if (!W || typeof W.__kcHit !== 'function') return;
    const t = e.changedTouches[0];
    const off = this.offset(frameEl);
    const cx = t.clientX + off.left; // 옵시디언 화면 좌표
    const cy = t.clientY + off.top;
    const r = this.stage.rect();
    if (cx < r.left || cx >= r.right || cy < r.top || cy >= r.bottom) return;
    const x = cx - r.left;
    const y = cy - r.top;
    let hit = false;
    try {
      hit = !!W.__kcHit(x, y);
    } catch {
      return;
    }
    if (!hit) return; // 고양이가 아닌 곳: 그대로 지나간다
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    this.stage.mouse = { x: cx, y: cy };
    const tp = {
      id: t.identifier,
      frameEl: frameEl || null,
      doc: (e.target && e.target.ownerDocument) || null,
      x0: cx,
      y0: cy,
      x,
      y,
      sx: t.screenX,
      sy: t.screenY,
      moved: false,
      long: false,
      target: this.targetAt(W, x, y),
      timer: window.setTimeout(() => this.longPress(), LONG_MS),
    };
    this.tp = tp;
    this.fire(W, 'mousemove', tp, 0, W.document);
    this.fire(W, 'mousedown', tp, 1, tp.target);
  }

  // 이 터치를 시작한 문서가 보낸 사건인가 (옵시디언 문서와 하우스 iframe 문서가 같은 손가락 번호를 쓸 수 있다)
  mine(e) {
    const tp = this.tp;
    const d = e.target && e.target.ownerDocument;
    return !(tp && tp.doc && d && d !== tp.doc);
  }

  move(e) {
    const tp = this.tp;
    if (!tp || !this.mine(e)) return;
    const t = this.find(e.changedTouches, tp.id);
    if (!t) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    if (tp.long) return; // 메뉴가 떴다
    const off = this.offset(tp.frameEl);
    const cx = t.clientX + off.left;
    const cy = t.clientY + off.top;
    if (!tp.moved && Math.hypot(cx - tp.x0, cy - tp.y0) < SLOP) return;
    const W = this.frameWin();
    if (!W) return this.reset();
    tp.moved = true;
    window.clearTimeout(tp.timer);
    const r = this.stage.rect();
    Object.assign(tp, { x: cx - r.left, y: cy - r.top, sx: t.screenX, sy: t.screenY });
    this.stage.mouse = { x: cx, y: cy };
    this.fire(W, 'mousemove', tp, 1, W.document);
  }

  end(e, cancelled) {
    const tp = this.tp;
    if (!tp || !this.mine(e)) return;
    const t = this.find(e.changedTouches, tp.id);
    if (!t) return;
    if (e.cancelable) e.preventDefault(); // 이 손가락이 만드는 click 이 아래 노트나 메뉴를 누르지 않게
    e.stopPropagation();
    window.clearTimeout(tp.timer);
    this.tp = null;
    const W = this.frameWin();
    if (!W) return;
    if (tp.moved) {
      const off = this.offset(tp.frameEl);
      const r = this.stage.rect();
      Object.assign(tp, { x: t.clientX + off.left - r.left, y: t.clientY + off.top - r.top, sx: t.screenX, sy: t.screenY });
    }
    // 길게 눌러 메뉴를 띄웠으면 놓을 때 쓰다듬기가 되지 않게 오른쪽 버튼으로 뗀다 (pet.js 는 왼쪽 버튼 mouseup 만 쓰다듬는다)
    this.fire(W, 'mouseup', tp, 0, W.document, tp.long ? 2 : 0);
    if (cancelled || tp.moved || tp.long) {
      this.lastTap = null;
      return;
    }
    // 톡: click (말풍선 · 버튼) 과, 두 번 연달아면 dblclick (하우스 열기)
    this.fire(W, 'click', tp, 0, tp.target);
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tp.target.tagName || '') && tp.target.focus) tp.target.focus(); // 친구 카드의 글자 칸
    const now = Date.now();
    const prev = this.lastTap;
    if (prev && now - prev.t <= DBL_MS && Math.hypot(prev.x - tp.x, prev.y - tp.y) <= DBL_PX) {
      this.lastTap = null;
      this.fire(W, 'dblclick', tp, 0, W.document.getElementById('pet') || tp.target);
    } else {
      this.lastTap = { t: now, x: tp.x, y: tp.y };
    }
  }

  longPress() {
    const tp = this.tp;
    const W = this.frameWin();
    if (!tp || !W || tp.moved) return;
    tp.long = true;
    this.fire(W, 'contextmenu', tp, 0, tp.target, 2);
    try {
      if (window.navigator && window.navigator.vibrate) window.navigator.vibrate(15);
    } catch {
      // 진동을 못 쓰는 기기
    }
  }

  // 무대를 닫을 때 · '꼬인 것 풀기' 명령: 누르고 있던 것을 놓고 타이머를 치운다
  reset() {
    if (this.tp) {
      window.clearTimeout(this.tp.timer);
      const W = this.frameWin();
      if (W) this.fire(W, 'mouseup', this.tp, 0, W.document);
    }
    this.tp = null;
    this.lastTap = null;
  }
}

module.exports = { TouchBridge, SLOP, LONG_MS, DBL_MS };
