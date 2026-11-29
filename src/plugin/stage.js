// 펫 무대. 킷커밋 데스크톱판의 '화면 전체를 덮는 투명한 펫 창' 자리.
// 옵시디언 작업 영역(.workspace) 위에 투명한 iframe 을 한 장 덮는다. 바닥은 작업 영역 맨 아래(상태 표시줄 바로 위)다.
//
// 클릭 통과: 데스크톱판은 setIgnoreMouseEvents(true, { forward: true }) 로 클릭은 뒤 창에 넘기고 마우스 움직임만 받았다.
// 여기서는 iframe 을 pointer-events: none 으로 두고, 옵시디언 쪽에서 받은 mousemove 를 iframe 안으로 흘려 넣는다.
// 고양이·말풍선·장난감 위에 올라가면 펫 창이 hover(true) 를 보내고, 그때만 iframe 이 마우스를 받는다.
const { KitFrame } = require('./frame');
const { TouchBridge } = require('./touch');

// 고양이가 걸을 가로 폭이 이보다 좁아지면 (사이드바를 아주 넓힌 때) 예전처럼 작업 영역 전체를 쓴다
const MIN_LANE = 240;

// 글자 칸에 포커스가 있을 때 보이는 아래쪽이 기준보다 이만큼 넘게 올라가면 소프트 키보드로 본다. 포커스가 있을 때만 보므로 작아도 안전하다 (한 걸음씩 올라오는 키보드의 첫 걸음도 잡는다)
const KBD_MIN_PX = 48;

class PetStage {
  constructor(plugin, host) {
    this.plugin = plugin;
    this.host = host;
    this.el = null;
    this.frame = null;
    this.hidden = false;
    this.interactive = false;
    this.mouse = null; // 마지막 마우스 자리 (옵시디언 창 좌표)
    this.touch = new TouchBridge(this); // vault-pet-mobile: 터치 · 펜 → 마우스 사건 (plugin/touch.js)
    this.lastRect = null; // vault-pet-mobile: 마지막으로 적용한 무대 자리 (키보드가 올라와 있는 동안 이 자리를 지킨다)
    this.stable = null; // 키보드가 없을 때의 화면 크기 { w, h }
    this.kbd = false; // 소프트 키보드가 올라와 있다
    this.timers = new Set(); // later() 가 건 타이머 (무대를 닫을 때 치운다)
    this.dragInset = 0; // 무대 윗변을 내릴 만큼 (맨 위 탭 바 높이, measureDragInset)
    this.cleanup = [];
  }

  mount() {
    if (this.el) return;
    const doc = document;
    const el = doc.body.createDiv({ cls: 'kitcommit-stage' });
    this.el = el;
    this.fit();
    const frame = new KitFrame(this.host, 'pet');
    frame.mount(el, { fontCss: this.plugin.fontCss(), dark: this.plugin.isDark() });
    this.frame = frame;
    this.setInteractive(false);
    this.host.attachPet(frame);

    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.cleanup.push(() => target.removeEventListener(type, fn, opts));
    };
    // 옵시디언 위에서 움직인 마우스를 펫 창으로 흘려 넣는다 (펫 창이 마우스를 안 받는 동안만)
    on(doc, 'mousemove', (e) => this.forward(e), { capture: true, passive: true });
    on(doc.documentElement, 'mouseleave', () => this.leave(), { passive: true });
    // 터치 · 펜: 고양이 위에서 시작한 것만 삼켜서 펫 창에 마우스 사건으로 넘긴다 (끌기 · 길게 누르기 · 더블탭). preventDefault 를 쓰려면 passive: false
    on(doc, 'touchstart', (e) => this.touch.start(e), { capture: true, passive: false });
    on(doc, 'touchmove', (e) => this.touch.move(e), { capture: true, passive: false });
    on(doc, 'touchend', (e) => this.touch.end(e, false), { capture: true, passive: false });
    on(doc, 'touchcancel', (e) => this.touch.end(e, true), { capture: true, passive: false });
    on(window, 'blur', () => this.leave());
    // 펫 창이 직접 받는 마우스 (고양이 위). 우클릭 메뉴를 띄울 자리를 기억한다
    const fw = frame.win;
    const own = (e) => {
      const r = this.rect();
      this.mouse = { x: r.left + e.clientX, y: r.top + e.clientY };
    };
    fw.addEventListener('mousemove', own, { passive: true });
    fw.addEventListener('mousedown', own, { passive: true });
    fw.addEventListener('contextmenu', own, { capture: true });
    // 데스크톱판 펫 창은 포커스를 안 가져갔다(focusable: false). 고양이를 눌러도 쓰던 노트에서 커서가 빠지지 않게 되돌려 준다
    fw.addEventListener('mousedown', () => {
      const a = doc.activeElement;
      this.prevFocus = a && a !== doc.body && a !== frame.iframe ? a : null;
    }, { capture: true });
    fw.addEventListener('mouseup', () => {
      const prev = this.prevFocus;
      this.prevFocus = null;
      // 친구 카드의 글자 칸처럼 펫 창 안에서 글을 쓰는 곳이면 그대로 둔다
      const inner = fw.document.activeElement;
      if (inner && ['INPUT', 'TEXTAREA', 'SELECT'].includes(inner.tagName)) return;
      if (prev && prev.isConnected) setTimeout(() => prev.focus({ preventScroll: true }), 0);
    }, { capture: true });
    // 크기: 작업 영역이 바뀔 때마다 맞춘다 (사이드바 열고 닫기·창 크기)
    const ws = doc.querySelector('.workspace');
    if (ws && window.ResizeObserver) {
      const ro = new ResizeObserver(() => this.fit());
      ro.observe(ws);
      // 사이드바 폭을 끌어 바꾸면 작업 영역은 그대로이고 가운데 편집 영역만 바뀐다 (이슈 #22)
      const root = doc.querySelector('.workspace-split.mod-root');
      if (root) ro.observe(root);
      // 오른쪽 아래 알약은 플러그인들이 상태 표시줄 항목을 붙이면서 나중에 넓어진다. 넓어지면 고양이 길도 다시 줄인다
      const sb = doc.querySelector('.status-bar');
      if (sb) ro.observe(sb);
      this.cleanup.push(() => ro.disconnect());
    }
    on(window, 'resize', () => this.fitSoon());
    if (window.visualViewport) on(window.visualViewport, 'resize', () => this.fitSoon());
    // 소프트 키보드는 글자 칸에 포커스가 가고 빠질 때 올라오고 내려온다. 그 뒤 레이아웃이 자리 잡을 때까지 몇 번 다시 맞춘다
    on(doc, 'focusin', () => this.fitSoon());
    on(doc, 'focusout', () => this.fitSoon());
    // 사건을 놓쳐도 1초 안에는 제자리를 찾는다 (모바일만). 작업 영역은 그대로인데 창들의 높이만 바뀐 경우처럼 관찰자가 못 보는 변화가 있다
    if (doc.body.classList.contains('is-mobile')) {
      const wd = window.setInterval(() => {
        if (!this.hidden) this.fit();
      }, 1000);
      this.cleanup.push(() => window.clearInterval(wd));
    }
    // 탭 바가 생기거나 사라지면 무대 윗변도 다시 잡는다 (작업 영역 크기는 그대로라 위 관찰자로는 모른다)
    const wsp = this.plugin.app && this.plugin.app.workspace;
    if (wsp && wsp.on) {
      const ref = wsp.on('layout-change', () => this.fitSoon());
      this.cleanup.push(() => wsp.offref(ref));
    }
  }

  unmount() {
    this.touch.reset();
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    for (const f of this.cleanup) f();
    this.cleanup = [];
    this.host.detachPet();
    if (this.frame) this.frame.destroy();
    this.frame = null;
    if (this.el) this.el.remove();
    this.el = null;
  }

  // 작업 영역에 맞춘다. 바닥은 상태 표시줄 바로 위 (데스크톱판의 '작업표시줄 바로 위')
  // 윗변은 맨 위 탭 바 아래. 제목 표시줄을 숨긴 창에서는 탭 바 빈 곳이 창을 끄는 자리(app-region: drag)인데,
  // 무대가 그 위를 덮으면 pointer-events: none 이어도 창 옮기기·더블클릭 최대화가 막힌다 (이슈 #2)
  rect() {
    return this.lastRect || this.computeRect();
  }

  // vault-pet-mobile: 바닥(무대 아랫변)을 설정(floorMode)에 따라 옮긴다.
  //   window  = 지금까지처럼 작업 영역 맨 아래
  //   topPane = 맨 위 줄 창(탭 묶음)의 아랫변. 위아래로 나눈 화면에서 아래 창(글 쓰는 곳)을 안 가린다
  //   custom  = 작업 영역 높이의 floorPct % 자리
  floorBottom(bottom, ws) {
    const settings = this.plugin.settings;
    const mode = settings && settings.get('floorMode');
    if (mode !== 'topPane' && mode !== 'custom') return bottom;
    let b = bottom;
    if (mode === 'topPane') {
      const pb = this.topPaneBottom();
      if (pb != null && pb < b) b = pb;
    } else {
      const pct = Number(settings.get('floorPct'));
      if (Number.isFinite(pct)) b = Math.min(b, ws.top + (bottom - ws.top) * (pct / 100));
    }
    return Math.max(b, ws.top + this.dragInset + 80); // 고양이가 설 수 있는 최소 높이
  }

  // 가운데 편집 영역(루트 분할)에서 맨 위 줄에 있는 창들의 아랫변. 맨 위 줄 = 윗변이 가장 위인 창과 4px 안에 있는 창들 (좌우로 나눈 창도 한 줄이다)
  topPaneBottom() {
    const root = document.querySelector('.workspace-split.mod-root');
    if (!root) return null;
    const rects = [];
    for (const el of root.querySelectorAll('.workspace-tabs')) {
      const r = el.getBoundingClientRect();
      if (r.width >= 50 && r.height >= 50) rects.push(r);
    }
    if (!rects.length) return null;
    const top = Math.min(...rects.map((r) => r.top));
    return Math.min(...rects.filter((r) => r.top <= top + 4).map((r) => r.bottom));
  }

  // 글자 칸(편집기 · 입력 칸)에 포커스가 있나. 소프트 키보드는 그럴 때만 올라온다
  editableFocused() {
    const a = document.activeElement;
    return !!(a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable));
  }

  // 소프트 키보드가 올라와 화면이 줄었나 (모바일 옵시디언만). 올라와 있으면 무대 크기를 건드리지 않는다.
  //  - 글자 칸에 포커스가 있고, 보이는 아래쪽(창 · visualViewport · 작업 영역 아랫변 중 가장 위)이 기준보다 KBD_MIN_PX(48px) 넘게 올라갔을 때만
  //  - 글자 칸에 포커스가 있는 동안은 기준이 내려가지 않는다. 키보드가 한 걸음씩(사건마다 조금씩) 올라오면 기준이 따라 내려가서 못 알아채던 것을 막는다
  keyboardHold() {
    this.kbd = false;
    const on = this.plugin.settings && this.plugin.settings.get('floorKeyboard');
    if (!on || !document.body.classList.contains('is-mobile')) {
      this.stable = null;
      return false;
    }
    const vv = window.visualViewport;
    const wsEl = document.querySelector('.workspace');
    const wsBottom = wsEl && wsEl.getBoundingClientRect ? wsEl.getBoundingClientRect().bottom : Infinity;
    const w = window.innerWidth;
    const h = Math.round(Math.min(window.innerHeight, vv ? vv.height : Infinity, wsBottom));
    const st = this.stable;
    const typing = this.editableFocused();
    if (st && st.w === w && typing && h < st.h - KBD_MIN_PX && this.lastRect) {
      this.kbd = true;
      return true;
    }
    this.stable = typing && st && st.w === w ? { w, h: Math.max(st.h, h) } : { w, h };
    return false;
  }

  computeRect() {
    const ws = document.querySelector('.workspace');
    if (ws) {
      const r = ws.getBoundingClientRect();
      if (r.width > 50 && r.height > 50) {
        const sb = document.querySelector('.status-bar');
        const sr = sb && sb.offsetParent ? sb.getBoundingClientRect() : null;
        // 상태 표시줄이 작업 영역 폭을 거의 다 덮을 때만 그 위가 바닥이다. 요즘 옵시디언은 작업 영역이 창 맨 아래까지 오고
        // 상태 표시줄은 오른쪽 아래에 떠 있는 작은 알약이라, 그 윗변을 바닥으로 삼으면 화면 전체에서 고양이가 뜬다 (이슈 #6)
        const spans = sr && sr.width >= r.width * 0.6;
        const bottom = this.floorBottom(spans && sr.height && sr.top < r.bottom && sr.top > r.top + r.height / 2 ? sr.top : r.bottom, r);
        const top = Math.min(r.top + this.dragInset, bottom - 50);
        // 가로는 가운데 편집 영역(루트 분할)만. 양옆 사이드바와 리본 아래쪽 버튼(볼트 바꾸기·도움말·설정) 위를 걷지 않게 한다.
        // 오른쪽 아래에 떠 있는 상태 표시줄 알약도 비켜 선다. 고양이를 누르려다 그 버튼을 잘못 누르지 않게 (이슈 #22)
        let left = r.left;
        let right = r.right;
        const root = document.querySelector('.workspace-split.mod-root');
        const rr = root && root.getBoundingClientRect ? root.getBoundingClientRect() : null;
        if (rr && rr.width >= MIN_LANE) {
          left = Math.max(left, rr.left);
          right = Math.min(right, rr.right);
        }
        if (!spans && sr && sr.width && sr.height && sr.bottom > bottom - 80 && sr.left > left + MIN_LANE && sr.left < right) right = sr.left - 4;
        return { left, top, width: right - left, height: bottom - top, right, bottom };
      }
    }
    const sb = document.querySelector('.status-bar');
    const h = window.innerHeight - (sb ? sb.getBoundingClientRect().height : 0);
    return { left: 0, top: 0, width: window.innerWidth, height: h, right: window.innerWidth, bottom: h };
  }

  // 작업 영역 윗변에 붙은 창 끄는 자리(탭 바)의 높이. 스타일을 읽어야 해서 마우스가 움직일 때마다가 아니라 fit() 때만 잰다.
  // vault-pet-mobile: 터치 기기에서는 맨 위 탭 바와 노트 머리줄(뒤로 · 앞으로 · 제목 · ⋮)을 덮지 않는다. 친구 카드 · 말풍선이 그 위를 덮으면
  // 탭 닫기 · 메뉴 버튼이 막혀 버린다. 데스크톱은 예전처럼 창 끄는 자리(app-region: drag)만 비킨다
  measureDragInset() {
    const ws = document.querySelector('.workspace');
    if (!ws) return 0;
    const top = ws.getBoundingClientRect().top;
    const touch = this.touchOnly();
    let inset = 0;
    for (const el of ws.querySelectorAll(touch ? '.workspace-tab-header-container, .view-header' : '.workspace-tab-header-container')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (touch) {
        if (r.top > top + 120) continue; // 위쪽 줄의 머리줄만 (아래 창의 머리줄은 아니다)
      } else {
        if (r.top > top + 4) continue;
        if (getComputedStyle(el).webkitAppRegion !== 'drag') continue;
      }
      inset = Math.max(inset, r.bottom - top);
    }
    return inset;
  }

  fit(force = false) {
    if (!this.el) return;
    if (force) {
      this.kbd = false;
      this.stable = null;
    } else if (this.keyboardHold()) return;
    this.dragInset = this.measureDragInset();
    const r = this.computeRect();
    this.lastRect = r;
    const next = { left: `${Math.round(r.left)}px`, top: `${Math.round(r.top)}px`, width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px` };
    const st = this.el.style;
    if (st.left !== next.left || st.top !== next.top || st.width !== next.width || st.height !== next.height) Object.assign(st, next);
  }

  later(fn, ms) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  // 크기가 바뀌는 사건 직후에 바로 맞추고, 레이아웃이 자리 잡은 뒤에 두 번 더 맞춘다 (키보드가 내려갈 때 창들이 제 크기를 늦게 찾는다)
  fitSoon() {
    this.fit();
    this.later(() => this.fit(), 150);
    this.later(() => this.fit(), 500);
  }

  // '레이아웃 진단' 명령이 보여 주는 값. 키보드 · 바닥이 이상할 때 이 숫자를 알려 주면 원인을 찾을 수 있다
  debugInfo() {
    const rr = (r) => (r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null);
    const box = (el) => (el && el.getBoundingClientRect ? rr(el.getBoundingClientRect()) : null);
    const vv = window.visualViewport;
    const cl = document.body.classList;
    const pet = this.frame && this.frame.win && typeof this.frame.win.__kcState === 'function' ? this.frame.win.__kcState() : null;
    return {
      device: ['is-mobile', 'is-tablet', 'is-phone'].filter((c) => cl.contains(c)).join(' ') || 'desktop',
      window: [window.innerWidth, window.innerHeight],
      visualViewport: vv ? [Math.round(vv.width), Math.round(vv.height)] : null,
      workspace: box(document.querySelector('.workspace')),
      overlayApplied: rr(this.lastRect),
      overlayElement: box(this.el),
      overlayIfRefit: rr(this.computeRect()),
      floorMode: this.plugin.settings ? this.plugin.settings.get('floorMode') : null,
      topPaneBottom: this.topPaneBottom(),
      dragInset: this.dragInset,
      keyboardHold: this.kbd,
      keyboardBaseline: this.stable,
      editableFocused: this.editableFocused(),
      touchActive: !!(this.touch && this.touch.tp),
      cat: pet,
    };
  }

  forward(e) {
    if (!this.frame || !this.frame.win || this.hidden) return;
    const r = this.rect();
    this.mouse = { x: e.clientX, y: e.clientY };
    // 펫 창이 직접 받고 있으면 흘려 넣지 않는다 (같은 움직임이 두 번 들어간다)
    if (this.interactive && e.target && e.target.ownerDocument === this.frame.win.document) return;
    const inside = e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
    if (!inside) return this.leave();
    this.outside = false;
    const W = this.frame.win;
    try {
      const ev = new W.MouseEvent('mousemove', {
        clientX: e.clientX - r.left,
        clientY: e.clientY - r.top,
        screenX: e.screenX,
        screenY: e.screenY,
        buttons: e.buttons,
        bubbles: true,
        cancelable: true,
      });
      W.document.dispatchEvent(ev);
    } catch {
      // 펫 창이 막 닫히는 중
    }
  }

  // 마우스가 무대를 벗어났다 (펫 창의 window 'mouseleave')
  // 펫 창이 마우스를 받고 있을 때(고양이 위)는 옵시디언 쪽 mouseleave 가 '펫 창으로 들어갔다'는 뜻이라 흘려 넣지 않는다.
  // 그때는 펫 창이 자기 mouseleave 를 직접 받는다
  leave() {
    if (this.interactive || this.outside || !this.frame || !this.frame.win) return;
    this.outside = true;
    try {
      this.frame.win.dispatchEvent(new this.frame.win.MouseEvent('mouseleave'));
    } catch {
      // 무시
    }
  }

  // 모바일에서 다리가 켜져 있으면 펫 창은 늘 클릭 통과다. 펫 창이 터치를 직접 받으면 다리를 거치지 않아 끌기가 안 된다
  touchOnly() {
    return document.body.classList.contains('is-mobile') && this.touch.enabled();
  }

  setInteractive(v) {
    this.interactive = !!v && !this.touchOnly();
    if (this.frame && this.frame.iframe) this.frame.iframe.style.pointerEvents = this.interactive ? 'auto' : 'none';
  }

  setHidden(v) {
    this.hidden = !!v;
    if (this.el) this.el.style.display = v ? 'none' : '';
    if (v) this.setInteractive(false);
  }

  visible() {
    return !!this.el && !this.hidden;
  }

  // 옵시디언 화면 좌표 (x, y) 에 고양이 · 말풍선 · 물건이 있나. 펜 감지(pen.js)가 고양이를 쓰다듬는 펜을 그림으로 착각하지 않게 묻는다
  catAt(x, y) {
    const W = this.frame && this.frame.win;
    if (!W || this.hidden || typeof W.__kcHit !== 'function') return false;
    const r = this.rect();
    if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return false;
    try {
      return !!W.__kcHit(x - r.left, y - r.top);
    } catch {
      return false;
    }
  }

  lastMouse() {
    return this.mouse || { x: window.innerWidth - 160, y: window.innerHeight - 160 };
  }
}

module.exports = { PetStage };
