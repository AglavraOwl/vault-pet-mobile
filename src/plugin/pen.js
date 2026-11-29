'use strict';
// vault-pet-mobile: 펜으로 그리는 중이면 고양이도 같이 타이핑한다.
//
// 타이핑 모션은 편집기의 editor-change 로만 켜졌다. 손글씨 플러그인(그림판 위에 펜으로 쓰고, 나중에 글자로 바꾼다)이나
// 그림 플러그인은 editor-change 를 만들지 않아서, 한 페이지를 다 쓰는 동안 고양이는 가만히 있거나 졸았다.
//
// 여기서는 플러그인과 상관없이 '펜이 그림판(<canvas> · <svg>) 위에서 획을 긋는 중' 을 본다.
//  - 펜만 본다: pointerType 'pen'. 안드로이드에는 pointerType 이 빈 문자열('')로 오는 펜 사건이 있어서 그것도 펜으로 본다
//    (손글씨 플러그인도 같은 이유로 그렇게 다룬다). 손가락(touch)은 스크롤이라 보지 않는다
//  - 그림판 위에서 누른 것만 본다. 눌린 채 8px 넘게 움직여야 획이다 (펜으로 메뉴를 톡 누른 건 제외)
//  - 그래프 · 아이콘 · 버튼 · 리본 · 캔버스(보드) · 고양이 위는 뺀다
// 그 밖의 일은 하지 않는다: 글자를 세지 않고, 노트를 건드리지 않는다. 경험치는 글자로 바뀌어 노트에 들어온 뒤에 지금 규칙대로 센다.

const MIN_DRAW_PX = 8; // 이 이상 끌어야 획이다
const THROTTLE_MS = 400; // onPen 을 이보다 자주 부르지 않는다

// 그림판이 아닌 곳. closest() 에 한꺼번에 넣는다 (단순한 태그 · 클래스 선택자만)
const SKIP = [
  '.graph-view-container',
  '.canvas-wrapper',
  '.kitcommit-stage',
  '.workspace-ribbon',
  '.view-header',
  '.nav-header',
  '.status-bar',
  '.menu',
  '.modal-close-button',
  '.clickable-icon',
  'svg.svg-icon',
  'button',
].join(', ');

class PenWatcher {
  constructor(plugin) {
    this.plugin = plugin;
    this.stroke = null; // 지금 긋고 있는 획 { id, x, y, moved }
    this.last = 0;
  }

  enabled() {
    const s = this.plugin.settings;
    return !s || s.get('penTyping') !== false;
  }

  static isPen(e) {
    return e.pointerType === 'pen' || e.pointerType === '';
  }

  // 그림판 요소(<canvas> · <svg>)면 그것, 아니면 null
  surface(el) {
    if (!el || typeof el.closest !== 'function') return null;
    const s = el.closest('canvas, svg');
    if (!s || s.closest(SKIP)) return null;
    return s;
  }

  onCat(e) {
    const st = this.plugin.stage;
    return !!(st && typeof st.catAt === 'function' && st.catAt(e.clientX, e.clientY));
  }

  down(e) {
    this.stroke = null;
    if (!this.enabled() || !PenWatcher.isPen(e)) return;
    if (!this.surface(e.target) || this.onCat(e)) return;
    this.stroke = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  }

  move(e) {
    const s = this.stroke;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved) {
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < MIN_DRAW_PX) return;
      s.moved = true;
    }
    const now = Date.now();
    if (now - this.last < THROTTLE_MS) return;
    this.last = now;
    this.plugin.onPen();
  }

  up(e) {
    if (this.stroke && e.pointerId === this.stroke.id) this.stroke = null;
  }
}

module.exports = { PenWatcher, MIN_DRAW_PX, THROTTLE_MS, SKIP };
