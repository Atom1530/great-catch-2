// src/ui/GearSlots.js
// Слот-бар экипировки без hover/press-затемнения.
// — визуал НЕ меняется при наведении и клике;
// — клики обрабатываются через невидимую hit-зону;
// — опциональная «светлая» волна (ADD) не влияет на фон;
// — аккуратные отступы и тени для читаемости;
// — без утечек: корректные отписки и destroy().

import UI from './theme.js';

const Z_BASE = (UI?.z?.hud ?? 700);
const FNT = UI.fonts?.ui || 'Inter, Arial, sans-serif';

const COLORS = {
  card:   UI.colors?.card        ?? 0x111522,
  stroke: UI.colors?.panelStroke ?? 0xffffff,
  accent: UI.colors?.accent      ?? 0x2bf0ff,
  sub:    '#dfeaff',
};

// ← поставь false, если вообще не хочешь волну при клике
const RIPPLE_ON_CLICK = true;

function fmtKg(v){
  const n = Number(v ?? 0);
  return (Math.round(n * 10) / 10).toString().replace('.', ',');
}

export class GearSlots {
  /**
   * Универсальный конструктор:
   *  A) new GearSlots(scene, gear, onClick?)
   *  B) new GearSlots(scene, slotsBottom:number, gear)
   */
  constructor(scene, a2, a3) {
    this.scene = scene;

    // разобрать аргументы
    let gear, onClick, slotsBottom;
    if (typeof a2 === 'number') { // B
      slotsBottom = a2;
      gear = a3;
      onClick = {};
    } else { // A
      gear = a2;
      onClick = a3 || {};
    }

    this.gear = gear || {};
    this.onClick = onClick || {};
    this.items = ['rod', 'reel', 'line', 'hook', 'bait'];
    this._emoji = { rod:'🎣', reel:'🎛️', line:'🧵', hook:'🪝', bait:'🪱' };

    // метрики
    const W = scene.scale.width;
    const H = scene.scale.height;
    this.MARGIN_X = 16;
    this.GAP = 10;
    this.SIZE = Math.min(96, Math.floor((W - this.MARGIN_X * 2 - this.GAP * 4) / 5));
    this.h = this.SIZE;
    this.yBottom = (typeof slotsBottom === 'number') ? slotsBottom : (H - 12);
    this.yTop = this.yBottom - this.h;
    this.VALUE_BOTTOM_PAD = 18;

    // корень
    this.root = scene.add.container(0, 0).setDepth(Z_BASE);

    // данные для лайаута
    this._elems = [];
    this._prevText = {};

    // построение
    this._build();
    this.update(this.gear);

    // resize
    this._onResize = () => this._relayout();
    scene.scale.on('resize', this._onResize);

    // чистое выключение
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /* ─────────────── build & layout ─────────────── */
  _build() {
    this._calcXs();

    this.items.forEach((key, idx) => {
      const x = this.xs[idx];

      // фон — рисуем один раз и не трогаем при инпуте
      const bg = this.scene.add.graphics().setDepth(Z_BASE);
      this._paintSlotRect(bg, x, this.yTop, this.SIZE, this.SIZE, 14, COLORS.card, 0.90, 2, COLORS.stroke, 0.18);

      // иконка (эмодзи или текстура)
      const iconNode = this._iconNodeFor(key);
      iconNode.setDepth(Z_BASE + 1).setOrigin(0.5, 0);
      const iconTop = this.yTop + Math.max(10, Math.floor(this.SIZE * 0.22));
      iconNode.setPosition(x + this.SIZE/2, iconTop);

      // подпись снизу
      const value = this.scene.add.text(
        x + this.SIZE/2,
        this.yTop + this.SIZE - this.VALUE_BOTTOM_PAD,
        '',
        { fontFamily: FNT, fontSize: '13px', color: COLORS.sub }
      ).setOrigin(0.5, 0).setDepth(Z_BASE + 1);
      value.setShadow?.(0, 0, 'rgba(0,0,0,0.35)', 4, true, true);

      // невидимая hit-зона. ВАЖНО: никаких hover-обработчиков.
      const hit = this.scene.add.zone(x, this.yTop, this.SIZE, this.SIZE)
        .setOrigin(0, 0).setInteractive({ useHandCursor: true }).setDepth(Z_BASE + 2);

      // защищаемся от глобальных «hover-подсветок» (если вдруг где-то подписались)
      // просто гасим всплытие, чтобы чужие обработчики по контейнерам не дергали наши объекты
      const stop = (_, __, ___, ev) => ev?.stopPropagation?.();
      hit.on('pointerover', stop);
      hit.on('pointerout',  stop);

      // клик: НИКАКИХ изменений цвета/альфы карточки
      hit.on('pointerdown', (p) => {
        if (RIPPLE_ON_CLICK) this._ripple(x + this.SIZE/2, this.yTop + this.SIZE/2, this.SIZE);
        const fn = this.onClick?.[key];
        if (typeof fn === 'function') fn(p);
      });

      this.root.add([bg, iconNode, value, hit]);
      this._elems.push({ bg, iconNode, value, hit, key });
    });
  }

  _calcXs() {
    const W = this.scene.scale.width;
    this.SIZE = Math.min(96, Math.floor((W - this.MARGIN_X * 2 - this.GAP * 4) / 5));
    this.h = this.SIZE;
    const H = this.scene.scale.height;
    this.yTop = this.yBottom - this.h;

    this.xs = [];
    for (let i = 0; i < 5; i++) {
      this.xs.push(this.MARGIN_X + i * (this.SIZE + this.GAP));
    }
  }

  _relayout() {
    this._calcXs();
    this._elems.forEach((el, idx) => {
      const x = this.xs[idx];
      el.bg.clear();
      this._paintSlotRect(el.bg, x, this.yTop, this.SIZE, this.SIZE, 14, COLORS.card, 0.90, 2, COLORS.stroke, 0.18);

      const iconTop = this.yTop + Math.max(10, Math.floor(this.SIZE * 0.22));
      el.iconNode.setPosition(x + this.SIZE/2, iconTop);

      el.value.setPosition(x + this.SIZE/2, this.yTop + this.SIZE - this.VALUE_BOTTOM_PAD);
      el.hit.setPosition(x, this.yTop).setSize(this.SIZE, this.SIZE);
    });
  }

  _paintSlotRect(g, x, y, w, h, r, fill, a, lw, sc, sa) {
    g.fillStyle(fill, a).fillRoundedRect(x, y, w, h, r);
    g.lineStyle(lw, sc, sa).strokeRoundedRect(x, y, w, h, r);
  }

  _iconNodeFor(kind) {
    const s = this.scene;
    const tryKeys = [`icon_${kind}`, `gear/${kind}`, `${kind}_icon`, kind];
    const key = tryKeys.find(k => s.textures.exists(k));
    if (key) {
      const img = s.add.image(0, 0, key);
      const max = 36;
      const sc = Math.min(max/(img.width||max), max/(img.height||max));
      img.setScale(sc);
      return img;
    }
    return s.add.text(0, 0, this._emoji[kind] || '📦', {
      fontFamily: FNT, fontSize: '34px', color: '#ffffff'
    });
  }

  _ripple(cx, cy, size) {
    // «светлая» волна: additive (не затемняет, только подсвечивает)
    const g = this.scene.add.graphics().setDepth(Z_BASE + 10);
    g.setBlendMode(Phaser.BlendModes.ADD);
    const r0 = Math.max(18, Math.floor(size*0.4));
    const r1 = Math.floor(size*0.95);
    g.lineStyle(2, COLORS.accent, 0.35).strokeCircle(cx, cy, r0);
    this.scene.tweens.add({
      targets: g, alpha: 0, duration: 260, ease: 'Cubic.Out',
      onUpdate: (tw) => {
        const t = tw.progress;
        g.clear();
        g.setBlendMode(Phaser.BlendModes.ADD);
        g.lineStyle(2, COLORS.accent, 0.35*(1-t)).strokeCircle(cx, cy, r0 + (r1-r0)*t);
      },
      onComplete: () => g.destroy()
    });
  }

  /* ─────────────── public API ─────────────── */
  update(gearIn) {
    const gear = gearIn || this.gear || {};
    this.gear = gear;

    const text = {
      rod:  gear.rod  ? `${fmtKg(gear.rod.capKg)} кг` : '',
      line: gear.line ? `${fmtKg(gear.line.capKg)} кг` : '',
      reel: (gear.reel && (gear.reel.pullBoost != null)) ? `${Math.round((gear.reel.pullBoost)*100)}%` : '',
      hook: (gear.hook && (gear.hook.count != null)) ? `${gear.hook.count} шт` : '',
      bait: `× ${gear.inv?.bait ?? 0}`,
    };

    this._elems.forEach((el, idx) => {
      const newTxt = text[el.key] ?? '';
      if (this._prevText[el.key] !== newTxt) {
        this._prevText[el.key] = newTxt;
        el.value.setText(newTxt);
      }
      // никаких динамических перерисовок bg — он остаётся неизменным
    });
  }

  setVisible(v) {
    this._elems.forEach(({ bg, iconNode, value, hit }) => {
      bg.setVisible(v); iconNode.setVisible(v); value.setVisible(v);
      if (v) hit.setInteractive({ useHandCursor: true });
      else   hit.removeInteractive();
    });
    this.root.setVisible(v);
  }

  setDepth(z) {
    this.root.setDepth(z);
    const base = z;
    this._elems.forEach((el) => {
      el.bg.setDepth(base);
      el.iconNode.setDepth(base + 1);
      el.value.setDepth(base + 1);
      el.hit.setDepth(base + 2);
    });
  }

  setBottomY(yBottom) {
    this.yBottom = yBottom | 0;
    this._relayout();
    return this;
  }

  setGaps({ marginX, gap } = {}) {
    if (typeof marginX === 'number') this.MARGIN_X = marginX | 0;
    if (typeof gap === 'number') this.GAP = gap | 0;
    this._relayout();
    return this;
  }

  setOnClick(map) {
    this.onClick = map || {};
    return this;
  }

  destroy() {
    const s = this.scene;
    try { s.scale.off('resize', this._onResize); } catch {}
    try { this._elems.forEach(el => el.hit?.removeInteractive?.()); } catch {}
    try { this.root?.removeAll(true); } catch {}
    try { this.root?.destroy(); } catch {}
    this._elems = [];
  }
}

export default GearSlots;
