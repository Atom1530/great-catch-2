// src/ui/BottomHUD.js
import UI from './theme.js';
import { GearSlots } from './GearSlots.js';
import { HBar } from './HBar.js';
import { GearModal } from './GearModal.js';

export class BottomHUD {
  constructor(scene, gear, onClick, pullBtnRect) {
    this.s = scene;
    this.gear = gear;
    this.onClick = onClick || {};
    this.pullBtnRect = pullBtnRect || { x: scene.scale.width - 16, width: 128 };

    // геометрия панели
    this._computeGeom();

    // фон под «стекло» (ниже слотов/баров)
    const Z_BG = Math.min(UI?.z?.slots ?? 700, UI?.z?.bars ?? 705) - 1;
    this.bg = scene.add.graphics().setDepth(Z_BG);

    // отрисовать фон
    this._redrawBg();

    // слоты слева
    this.slots = new GearSlots(scene, gear, this.onClick);
    this.slots.yBottom = this.yBottom - 12;
    this.slots.yTop = this.slots.yBottom - this.slots.h;

    // делаем плитки слотов прозрачными поверх общего стеклянного фона панели
    this._forceSlotsTransparent();

    // правее — две полосы
    const { leftX, innerW, barH, y1, y2 } = this._barsFrame();
    this.rodBar  = new HBar(scene, leftX, y1, innerW, barH, 'Удочка', { icon: '🎣', depth: UI?.z?.bars });
    this.lineBar = new HBar(scene, leftX, y2, innerW, barH, 'Леска',   { icon: '🧵', depth: UI?.z?.bars });

    // флаги/состояния
    this._enabled = false;

    // вкладки-удочки (лениво создаём через attachRigTabs)
    this._tabs = null;
    this._gearModal = null;

    // ресайз
    this._boundLayout = this.layout.bind(this);
    scene.scale.on('resize', this._boundLayout);
  }

  /* ================== публичное API ================== */
  openGearModal(kind, list, activeId, onPick, onAfterClose) {
    const s = this.s;
    try { this._gearModal?.close?.(); } catch (_) {}
    s.uiLock = true;
    this._gearModal = new GearModal(
      s,
      kind,
      list,
      activeId,
      (def) => { try { onPick?.(def); } finally {} },
      () => { s.uiLock = false; this._gearModal = null; onAfterClose?.(); }
    );
  }

  setMode(m) {
    const active = (m === 'fight');
    this._enabled = active;
    this.rodBar?.setEnabled?.(active);
    this.lineBar?.setEnabled?.(active);
    if (!active) { this.rodBar?.set?.(0); this.lineBar?.set?.(0); }
  }
  set(rod, line) { this.rodBar?.set?.(rod); this.lineBar?.set?.(line); }
  get yTopBars() { return this.yTop; }

  // ——— вкладки 1/2 ———
  attachRigTabs({ getActive, onSelect } = {}) {
    if (this._tabs) return this._tabs;
    const s = this.s;
    const mk = (i) => {
      const w = 44, h = 28;
      const r = s.add.rectangle(0, 0, w, h, 0x1a2236, 0.95)
        .setOrigin(0, 0.5).setStrokeStyle(2, 0xffffff, 0.18).setDepth((UI?.z?.slots ?? 700) + 2)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => {
          if (typeof onSelect === 'function') onSelect(i);
          tabs.setActive(i);
        });
      const t = s.add.text(0, 0, String(i + 1), {
        fontFamily: 'Arial, sans-serif', fontSize: '16px', color: '#e9fbff'
      }).setOrigin(0.5).setDepth(r.depth + 1);
      const dot = s.add.circle(0, 0, 5, 0xff3b30, 1).setVisible(false).setDepth(r.depth + 2);
      return { r, t, dot };
    };
    const tabs = {
      el: [mk(0), mk(1)],
      layout: () => {
        const topY = this.yTop - 12; // над панелью
        const x0 = this.x + 12;
        const pad = 8;
        tabs.el.forEach((e, i) => {
          const x = x0 + i * (e.r.width + pad);
          e.r.setPosition(x, topY);
          e.t.setPosition(x + e.r.width / 2, topY);
          e.dot.setPosition(x + e.r.width - 6, topY - e.r.height / 2 + 6);
        });
        tabs.setActive(typeof getActive === 'function' ? getActive() | 0 : 0, true);
      },
      setActive: (i, silent = false) => {
        tabs.el.forEach((e, j) => {
          const on = j === i;
          e.r.setFillStyle(on ? 0x26406a : 0x1a2236, 0.98);
          e.r.setStrokeStyle(2, on ? 0x2bf0ff : 0xffffff, on ? 0.35 : 0.18);
        });
        if (!silent && typeof onSelect === 'function') onSelect(i);
      },
      mark:  (i) => { tabs.el[i]?.dot?.setVisible(true); },
      clear: (i) => { tabs.el[i]?.dot?.setVisible(false); },
      destroy: () => { tabs.el.forEach(e => { e.r.destroy(); e.t.destroy(); e.dot.destroy(); }); }
    };
    this._tabs = tabs;
    tabs.layout();
    const relayout = () => tabs.layout();
    this._tabsRelayout = relayout;
    this.s.scale.on('resize', relayout);
    return tabs;
  }
  setRigTab(i)      { this._tabs?.setActive(i, true); }
  markRigBite(i)    { this._tabs?.mark(i); }
  clearRigMark(i)   { this._tabs?.clear(i); }

  destroy() {
    this.s.scale.off('resize', this._boundLayout);
    if (this._tabsRelayout) this.s.scale.off('resize', this._tabsRelayout);
    this._tabs?.destroy?.();
    this.bg?.destroy();
    this.rodBar?.destroy?.();
    this.lineBar?.destroy?.();
    // this.slots?.destroy?.(); // оставляем слоты жить до смены сцены
    try { this._gearModal?.close?.(); } catch(_) {}
  }

  /* ================== внутреннее ================== */
  _computeGeom() {
    const W = this.s.scale.width;
    this.h = Math.min(96, Math.floor(W * 0.12));  // высота панели
    this.yBottom = this.s.scale.height - 12;
    this.yTop = this.yBottom - this.h;
    this.x = 12; this.w = W - 24;                 // «естественная» ширина (до выреза под кнопку)
  }

  _rightSafeX() {
    const W = this.s.scale.width;
    const px = (this.pullBtnRect?.x ?? (W - 16));
    const half = (this.pullBtnRect?.width ?? 0) / 2;
    const gap = (UI?.layout?.pull?.outerPad ?? 18);
    return Math.max(this.x + 160, Math.round(px - half - gap)); // не сжимаем панель меньше 160
  }

  _redrawBg() {
    const r = UI?.radius ?? 12;
    const safeRight = this._rightSafeX();
    const drawW = Math.max(160, Math.min(this.w, safeRight - this.x)); // вырез справа

    this.bg.clear();

    // тень
    this.bg.fillStyle(0x000000, 0.18);
    this.bg.fillRoundedRect(this.x, this.yTop + 3, drawW, this.h, r);

    // стекло
    const GLASS = 0x0c1220;
    this.bg.fillStyle(GLASS, 0.16);
    this.bg.fillRoundedRect(this.x, this.yTop, drawW, this.h, r);

    // верхний блик
    const shineH = Math.max(10, Math.floor(this.h * 0.35));
    this.bg.fillStyle(0xffffff, 0.06);
    this.bg.fillRoundedRect(this.x, this.yTop, drawW, shineH, r);

    // внутренний хайлайт
    this.bg.lineStyle(2, 0xffffff, 0.08);
    this.bg.strokeRoundedRect(this.x + 1, this.yTop + 1, drawW - 2, this.h - 2, Math.max(1, r - 1));

    // лёгкая внешняя обводка
    this.bg.lineStyle(2, 0x000000, 0.10);
    this.bg.strokeRoundedRect(this.x, this.yTop, drawW, this.h, r);
  }

  _barsFrame() {
    const leftX = this.slots?.xs?.[4] != null
      ? (this.slots.xs[4] + this.slots.SIZE + 16)
      : (this.x + 5 * 64 + 16);

    const rightX = this._rightSafeX();
    const innerW = Math.max(160, rightX - leftX);

    const barH = 18, spacing = 14;
    const y1 = this.yBottom - 16 - (barH + spacing);
    const y2 = this.yBottom - 16;
    return { leftX, innerW, barH, y1, y2 };
  }

  // делаем карточки слотов прозрачными СЕЙЧАС и в конце кадра (после возможного перерисования GearSlots)
  _forceSlotsTransparent() {
    if (!this.slots) return;

    // если когда-нибудь в GearSlots появится публичный API — используем его
    this.slots.setTransparentBackground?.(true);

    // надёжный бэкап: чистим графику фонов напрямую
    const clear = () => {
      try {
        this.slots._elems?.forEach(({ bg }) => { bg?.clear?.(); });
      } catch(_) {}
    };
    clear();
    // на случай, если обработчик resize у слотов сработал ПОСЛЕ нашего layout()
    this.s.time.delayedCall(0, clear);
  }

  layout() {
    this._computeGeom();
    this._redrawBg();

    // слоты
    if (this.slots) {
      this.slots.yBottom = this.yBottom - 12;
      this.slots.yTop = this.slots.yBottom - this.slots.h;
    }

    // всегда повторно убираем фон у слотов (после их внутреннего relayout)
    this._forceSlotsTransparent();

    // полосы
    const { leftX, innerW, y1, y2 } = this._barsFrame();
    if (typeof this.rodBar?.setPosition === 'function') {
      this.rodBar.setPosition(leftX, y1);
      if (typeof this.rodBar.setWidth === 'function') this.rodBar.setWidth(innerW);
    }
    if (typeof this.lineBar?.setPosition === 'function') {
      this.lineBar.setPosition(leftX, y2);
      if (typeof this.lineBar.setWidth === 'function') this.lineBar.setWidth(innerW);
    }

    // вкладки
    if (this._tabs) this._tabs.layout();
  }
}

export default BottomHUD;
