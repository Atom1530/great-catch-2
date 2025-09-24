// src/ui/RodView.js
import UI from './theme.js';

export class RodView {
  /**
   * «Живая» удочка:
   * - база у кромки воды, по X пружинно «подруливает» за поплавком;
   * - изгиб зависит от tension + overload;
   * - линия рисуется как кубическая Bezier с контролем «выхода» у вершинки;
   * - динамические эффекты: дрожь при тяжёлой рыбе, лёгкая вибрация лески;
   * - масштаб удочки задаётся через rodScaleMul (см. setRodScaleMul()).
   */
  constructor(scene, opts = {}) {
    this.s = scene;

    // --- настройки поведения/геометрии
    this._edgePad = opts.edgePad ?? 24;         // левый резерв у берега
    this._hudRightPad = opts.hudRightPad ?? 140;// запас справа под HUD
    this._gapToFloat = opts.gapToFloat ?? 80;   // отступ от поплавка
    this._stickSpeed = opts.stickSpeed ?? 480;  // fallback скорость (если без пружины)
    this._stickSmoothTime = opts.stickSmoothTime ?? 0.18; // сглаживание следования (сек)
    this._castPlaying = false;

    // Масштаб удочки (хочешь — крути этим множителем)
    this._rodScaleMul = opts.rodScaleMul ?? 1.12; // ↑ сделал чуть больше по умолчанию

    // Максимальный доп. изгиб (радианы)
    this._maxBendRad = opts.maxBendRad ?? 0.34;

    // Геометрия «выхода» лески из вершинки
    this._tipShiftX = opts.tipShiftX ?? -6;
    this._tipShiftY = opts.tipShiftY ?? 0;
    this._exitAngleDeg = opts.exitAngleDeg ?? 18;
    this._exitRadiusPx = opts.exitRadius ?? 22;

    // Дрожь/вибрация при тяжёлом натяжении
    this._shakeAmpPx = opts.shakeAmpPx ?? 5.0;       // амплитуда по позиции
    this._shakeRotRad = opts.shakeRotRad ?? 0.015;   // амплитуда по вращению
    this._shakeFreqMin = 6;                          // Гц
    this._shakeFreqMax = 11;

    // --- слои
    const Z = (UI?.z?.world ?? 0) + 6;
    this.root = scene.add.container(0, 0).setDepth(Z).setVisible(false);
    this.line = scene.add.graphics().setDepth(Z - 1);

    // --- спрайт удочки
    this.img = scene.add.image(0, 0, '__rod_placeholder__')
      .setOrigin(0.08, 0.94)
      .setVisible(false);
    this.root.add(this.img);

    // --- кончик (UV)
    this.TIP_UX = 0.50;
    this.TIP_UY = 0.02;
    this.TIP_BY_KEY = {
      rod_tier1: { ux: 0.50, uy: 0.02 },
      // rod_tier2: { ux: 0.50, uy: 0.02 },
      // rod_tier3: { ux: 0.50, uy: 0.02 },
    };

    // --- состояние
    this._tension = 0.25;             // 0..1
    this._overload = 0;               // 0..∞ (обычно 0..2)
    this._followGetter = null;        // функция/объект с x/y
    this._baseRot = -0.06;
    this.base = { x: 0, y: 0 };

    // внутренняя механика
    this._idleTween = null;
    this._stickVelX = 0;              // скорость пружины по X
    this._shakePhase = 0;             // фаза дрожи
    this._jitterSeed = Math.random() * 1000;

    // ресайз
    this._boundResize = this.layout.bind(this);
    scene.scale.on('resize', this._boundResize);

    // отладка кончика
    this._debugTip = !!opts.debugTip;
    this._tipDot = scene.add.circle(0, 0, 3, 0xff5252, 1)
      .setDepth(Z + 1)
      .setVisible(this._debugTip);
  }

  getTipWorld() { return this._worldTip(); }
  destroy() {
    this.s.scale.off('resize', this._boundResize);
    this.root?.destroy();
    this.line?.destroy();
    this._tipDot?.destroy();
  }

  // ---------- ПУБЛИЧНОЕ API ----------

  setRod(def) {
    if (!def) {
      this.root.setVisible(false);
      this.line.clear();
      return;
    }
    const key = this._pickTextureKey(def);
    this._ensureTexture(key);
    this.textureKey = key;
    this._applyTipForKey(key);

    this.img.setTexture(key).setVisible(true).setScale(this._computeScaleFromWater());
    this.root.setVisible(true);
    this.root.setRotation(this._baseRot);

    this._updateBase();
    this.root.setPosition(this.base.x, this.base.y);
  }

  /** Умножитель размера удочки. 1.0 — текущий, 1.15 — на 15% больше. */
  setRodScaleMul(m = 1.12) {
    this._rodScaleMul = Math.max(0.5, m);
    if (this.textureKey) this.img.setScale(this._computeScaleFromWater());
    return this;
  }

  /** Ограничить максимальный изгиб (рад). */
  setMaxBendRad(r = 0.34) { this._maxBendRad = Math.max(0.05, r); return this; }

  setTipUV(ux, uy) {
    if (typeof ux === 'number') this.TIP_UX = Phaser.Math.Clamp(ux, 0, 1);
    if (typeof uy === 'number') this.TIP_UY = Phaser.Math.Clamp(uy, 0, 1);
  }

  setVisible(v) {
    this.root.setVisible(!!v);
    if (!v) this.line.clear();
  }

  /** Привязать линию к цели (объект с x/y, контейнер или функция) */
  follow(target) {
    if (!target) { this._followGetter = null; return; }
    if (typeof target === 'function') { this._followGetter = target; return; }

    if (typeof target?.x === 'number' && typeof target?.y === 'number') {
      this._followGetter = () => ({ x: target.x, y: target.y });
      return;
    }
    if (target?.c && typeof target.c.x === 'number' && typeof target.c.y === 'number') {
      this._followGetter = () => ({ x: target.c.x, y: target.c.y });
      return;
    }
    this._followGetter = null;
  }

  /** 0..1: 1 — максимально натянуто (почти прямая) */
  setTension(t) { this._tension = Phaser.Math.Clamp(t ?? 0, 0, 1); }

  /** r: отношение веса рыбы к пределу снасти (0..∞). */
  setOverload(r) {
    this._overload = Math.max(0, r || 0);
    return this;
  }

  /** Сместить старт линии относительно вершинки (в пикселях мировых) */
  setTipShift(dx = 0, dy = 0) { this._tipShiftX = dx | 0; this._tipShiftY = dy | 0; return this; }

  /** Настроить «выход» лески: угол (в градусах) и радиус (px) первого сегмента */
  setLineExit(angleDeg = 18, radiusPx = 22) {
    this._exitAngleDeg = angleDeg;
    this._exitRadiusPx = Math.max(0, radiusPx | 0);
    return this;
  }

  /** Лёгкая покачка в ожидании */
  setIdleSway(on) {
    if (on) {
      if (this._idleTween) return;
      const baseRot = this._baseRot;
      this._idleTween = this.s.tweens.add({
        targets: this.root,
        rotation: { from: baseRot - 0.03, to: baseRot + 0.03 },
        y: { from: this.base.y, to: this.base.y - 3 },
        duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.inOut'
      });
    } else {
      if (this._idleTween) { this._idleTween.stop(); this._idleTween = null; }
      this.resetPose();
    }
  }

  /** Обновить зазоры / скорость «прилипания» к поплавку */
  setLayoutPads({ edge, hudRightPad, gapToFloat, stickSpeed, stickSmoothTime } = {}) {
    if (edge != null) this._edgePad = edge;
    if (hudRightPad != null) this._hudRightPad = hudRightPad;
    if (gapToFloat != null) this._gapToFloat = gapToFloat;
    if (stickSpeed != null) this._stickSpeed = stickSpeed;
    if (stickSmoothTime != null) this._stickSmoothTime = Math.max(0.03, stickSmoothTime);
    this.layout();
  }

  /** Back-compat: в новой версии всегда «near». */
  setMovementPolicy(/* mode */) { /* no-op */ }

  /** Back-compat алиас для старого имени */
  setMovementMargins(opts) { this.setLayoutPads(opts); }

  /** Возврат к базовой позе на текущей базе */
  resetPose() {
    this.s.tweens.add({
      targets: this.root,
      x: this.base.x, y: this.base.y, rotation: this._baseRot,
      duration: 220, ease: 'Sine.out'
    });
  }

  /** Ручная поза «слегка в сторону точки» (без перемещения базы) */
  onCastTowards(pt) {
    if (!pt) return;
    const nudge = 0.10;
    const toX = this.base.x + (pt.x - this.base.x) * nudge;
    const toY = this.base.y + (pt.y - this.base.y) * nudge * 0.25;
    const ang = Phaser.Math.Angle.Between(this.base.x, this.base.y, pt.x, pt.y) - Phaser.Math.DegToRad(90);
    this.s.tweens.add({
      targets: this.root,
      x: toX, y: toY, rotation: ang * 0.33 + this._baseRot * 0.67,
      duration: 220, ease: 'Sine.out'
    });
  }

  /** Мгновенно переставить базу в колонку заброса и скрыть линию на время каста */
  teleportBaseToCast(castX) {
    this._updateBase(); // по воде
    const { left, right } = this._calcBounds();
    const bx = Phaser.Math.Clamp(castX, left + this._gapToFloat, right - this._gapToFloat);

    this._castPlaying = true;
    this.line.clear();

    this.base.x = bx;
    this.root.setVisible(true).setPosition(this.base.x, this.base.y).setRotation(this._baseRot);
  }

  /** Проиграть «замах → бросок → стабилизация» */
  async playCastSequence(pt, opts = {}) {
    const dur = Math.max(600, opts.duration ?? 2200);
    const d1 = Math.floor(dur * 0.25);
    const d2 = Math.floor(dur * 0.55);
    const d3 = Math.max(160, dur - d1 - d2);

    const swingBackRot = this._baseRot - 0.28;
    const swingBackY = this.base.y - 8;
    const ang = Phaser.Math.Angle.Between(this.base.x, this.base.y, pt.x, pt.y) - Phaser.Math.DegToRad(90);
    const castRot = ang * 0.45 + this._baseRot * 0.55;

    await this._tweenAsync({ targets: this.root, rotation: swingBackRot, y: swingBackY, duration: d1, ease: 'Sine.out' });
    await this._tweenAsync({ targets: this.root, rotation: castRot, y: this.base.y - 4, duration: d2, ease: 'Sine.in' });
    await this._tweenAsync({ targets: this.root, rotation: this._baseRot, y: this.base.y, duration: d3, ease: 'Sine.out' });

    this._castPlaying = false; // можно рисовать леску
  }

  /** Короткий «тычок» удочки (под рывки рыбы) */
  pulseKick(scale = 1.0, duration = 140) {
    const add = Phaser.Math.Clamp(0.05 * scale, 0.02, 0.12);
    this.s.tweens.add({
      targets: this.root,
      rotation: this.root.rotation - add,
      y: this.root.y - 4 * scale,
      yoyo: true, duration, ease: 'Sine.inOut'
    });
  }

  /** Мгновенная «отдача» (короче и резче) */
  pulseRecoil(scale = 1.0) {
    const a = Phaser.Math.Clamp(0.03 * scale, 0.015, 0.08);
    this.s.tweens.add({ targets: this.root, rotation: this.root.rotation + a, duration: 60, yoyo: true, ease: 'Sine.out' });
  }

  /** вызывать из Scene.update */
  update() {
    if (!this.root.visible) { this.line.clear(); return; }

    const dt = this.s.game.loop.delta / 1000;

    // 1) целевая колонка (конец лески)
    let end = null;
    if (!this._castPlaying && this._followGetter) {
      end = this._followGetter();
    }

    // 2) обновим базу по воде и пружиной подрулим к цели
    if (!this._castPlaying) {
      // границы
      const { left, right } = this._calcBounds();
      let targetX = this.base.x;
      if (end && typeof end.x === 'number') {
        targetX = Phaser.Math.Clamp(end.x, left + this._gapToFloat, right - this._gapToFloat);
      }
      // критически демпфированная пружина (SmoothDamp)
      const res = this._smoothDamp(this.base.x, targetX, this._stickVelX, this._stickSmoothTime, this._stickSpeed, dt);
      this.base.x = res.value;
      this._stickVelX = res.vel;
    }

    // 3) базовый изгиб от tension + overload
    const t = Phaser.Math.Clamp(this._tension, 0, 1);
    const ol = Phaser.Math.Clamp(this._overload, 0, 2);
    let bend = Phaser.Math.Linear(0, 0.22, Math.pow(t, 0.85)) + 0.06 * Math.min(ol, 1.6);
    bend = Phaser.Math.Clamp(bend, -this._maxBendRad, this._maxBendRad);

    // 4) «стресс» и дрожь (чем больше t/overload — тем активнее)
    const stress = Phaser.Math.Clamp(0.65 * t + 0.55 * Phaser.Math.Clamp(ol - 0.6, 0, 1), 0, 1);
    const freq = Phaser.Math.Linear(this._shakeFreqMin, this._shakeFreqMax, stress);
    this._shakePhase += dt * freq * Math.PI * 2;

    const wob = (a) => Math.sin(this._shakePhase + a) + 0.33 * Math.sin(2.7 * this._shakePhase + a * 1.7 + this._jitterSeed);
    const jx = this._shakeAmpPx * Math.pow(stress, 1.6) * 0.6 * wob(0) * (this._castPlaying ? 0 : 1);
    const jy = this._shakeAmpPx * Math.pow(stress, 1.6) * 0.35 * wob(1.2);
    const jrot = this._shakeRotRad * Math.pow(stress, 1.6) * wob(0.6);

    // 5) применить позу
    const viewX = this.base.x + jx;
    const viewY = this.base.y + jy;
    this.root.x = viewX;
    this.root.y = viewY;
    this.root.rotation = this._baseRot + bend + jrot;

    // 6) линия
    this._drawLine(end);
  }

  /** при ресайзе/смене воды */
  layout() {
    this._updateBase();
    if (!this._followGetter) this.root.setPosition(this.base.x, this.base.y).setRotation(this._baseRot);
    if (this.textureKey) this.img.setScale(this._computeScaleFromWater());
  }

  // ---------- ВНУТРЕННЕЕ ----------

  _applyTipForKey(key) {
    const t = this.TIP_BY_KEY?.[key];
    if (t) { this.TIP_UX = Phaser.Math.Clamp(t.ux, 0, 1); this.TIP_UY = Phaser.Math.Clamp(t.uy, 0, 1); }
    else { this.TIP_UX = 0.50; this.TIP_UY = 0.02; }
  }

  _updateBase() {
    const area = this.s.locationMgr?.getWaterArea?.();
    const bottom = area?.bottom ?? (this.s.scale.height - 16);
    const { left, right, W } = this._calcBounds();
    this.base.y = Math.round(bottom - 10);
    const defX = Math.round(W * 0.54);
    const curX = (this.root?.x ?? defX);
    this.base.x = Phaser.Math.Clamp(curX, left, right);
  }

  _computeScaleFromWater() {
    const area = this.s.locationMgr?.getWaterArea?.();
    const top = area?.top ?? Math.floor(this.s.scale.height * 0.46);
    const bottom = area?.bottom ?? (this.s.scale.height - 2);
    const waterH = Math.max(60, bottom - top);

    const src = this.img.texture?.getSourceImage?.();
    const texH = src?.height || this.img.height || 1000;

    // Было ~0.46, сделаем выше и подмножим rodScaleMul
    const targetH = waterH * 0.50;
    const baseScale = targetH / texH;
    return Phaser.Math.Clamp(baseScale * this._rodScaleMul, 0.34, 0.72);
  }

  _calcBounds() {
    const W = this.s.scale.width;
    const left = this._edgePad;
    const right = Math.max(left + 50, W - (this._edgePad + this._hudRightPad));
    return { left, right, W };
  }

  _drawLine(endPoint) {
    this.line.clear();
    if (this._castPlaying) return;
    if ((!this._followGetter && !endPoint) || !this.img?.texture) return;

    const end = endPoint ?? this._followGetter?.();
    if (!end) return;

    const start = this._worldTip();

    if (this._debugTip) {
      this._tipDot.setPosition(start.x, start.y).setVisible(true);
    }

    // Геометрия
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy);
    const t = Phaser.Math.Clamp(this._tension, 0, 1);
    const ol = Phaser.Math.Clamp(this._overload, 0, 2);
    const stress = Phaser.Math.Clamp(0.65 * t + 0.55 * Phaser.Math.Clamp(ol - 0.6, 0, 1), 0, 1);

    // 1) Первый «руль» у вершинки — небольшой угол от направления к поплавку
    const dirAngle = Math.atan2(dy, dx);
    const signedExit = dirAngle + Phaser.Math.DegToRad((dx >= 0 ? 1 : -1) * Math.abs(this._exitAngleDeg));
    const c1x = start.x + Math.cos(signedExit) * this._exitRadiusPx;
    const c1y = start.y + Math.sin(signedExit) * this._exitRadiusPx;

    // 2) Провис — даже при близкой дистанции есть минимальная дуга
    const baseSlack = Phaser.Math.Linear(60, 6, t);     // 0→60px, 1→6px
    const distK = Phaser.Math.Clamp(dist / 240, 0.7, 2);
    let slack = Math.max(12, baseSlack * distK);

    // небольшая вибрация «провиса» под стрессом
    if (stress > 0.2) {
      const vib = Math.sin(this._shakePhase * 1.7) * 3.5 * (1 - t) * Math.pow(stress, 1.2);
      slack += vib;
    }

    // 3) Вторая управляющая точка — около середины, опущена на «slack»
    const midX = (start.x + end.x) * 0.5;
    const midY = (start.y + end.y) * 0.5 + slack;

    // Сдвигаем её чуть в сторону поплавка, чтобы дуга была плавнее
    const c2x = Phaser.Math.Linear(midX, end.x, 0.25);
    const c2y = Phaser.Math.Linear(midY, end.y, 0.25);

    // Толщина/цвет по натяжению
    const width = Phaser.Math.Clamp(1.6 + 1.2 * t + 0.8 * Math.min(ol, 1.3), 1.6, 3.4);
    const color = this._lineColorByTension(t);

    this.line.lineStyle(width, color, 0.98);
    this.line.beginPath();
    this.line.moveTo(start.x, start.y);

    if (typeof this.line.bezierCurveTo === 'function') {
      this.line.bezierCurveTo(c1x, c1y, c2x, c2y, end.x, end.y); // кубическая Bezier
    } else if (typeof this.line.quadraticBezierTo === 'function') {
      // запасной вариант на две квадратичные
      this.line.quadraticBezierTo(c1x, c1y, (start.x + midX) * 0.5, (start.y + midY) * 0.5);
      this.line.quadraticBezierTo(c2x, c2y, end.x, end.y);
    } else {
      this.line.lineTo(end.x, end.y);
    }
    this.line.strokePath();
  }

  _lineColorByTension(t) {
    // 0..1: белый → жёлтый → оранжевый → красный
    const lerp = (a, b, k) => (a + (b - a) * Phaser.Math.Clamp(k, 0, 1)) | 0;
    const pack = (r, g, b) => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);

    if (t < 0.6) return 0xffffff;
    if (t < 0.8) {
      const k = (t - 0.6) / 0.2; // 0..1
      const r = lerp(255, 255, k), g = lerp(255, 224, k), b = lerp(255, 102, k);
      return pack(r, g, b); // к жёлтому
    }
    if (t < 0.9) {
      const k = (t - 0.8) / 0.1;
      const r = lerp(255, 255, k), g = lerp(224, 166, k), b = lerp(102, 77, k);
      return pack(r, g, b); // к оранжевому
    }
    const k = (t - 0.9) / 0.1;
    const r = lerp(255, 255, k), g = lerp(166, 77, k), b = lerp(77, 77, k);
    return pack(r, g, b); // к красному
  }

  _worldTip() {
    const im = this.img;
    if (!im || !im.texture) {
      return new Phaser.Math.Vector2(this.root.x || 0, this.root.y || 0);
    }
    const tl = im.getTopLeft(undefined, true);
    const tr = im.getTopRight(undefined, true);
    const bl = im.getBottomLeft(undefined, true);

    const ux = Phaser.Math.Clamp(this.TIP_UX ?? 0.5, 0, 1);
    const uy = Phaser.Math.Clamp(this.TIP_UY ?? 0.02, 0, 1);

    let x = tl.x + (tr.x - tl.x) * ux + (bl.x - tl.x) * uy;
    let y = tl.y + (tr.y - tl.y) * ux + (bl.y - tl.y) * uy;

    // лёгкий сдвиг старта линии «левее/выше» вершинки
    x += this._tipShiftX;
    y += this._tipShiftY;

    return new Phaser.Math.Vector2(x, y);
  }

  _tweenAsync(cfg) {
    return new Promise(res => {
      this.s.tweens.add({ ...cfg, onComplete: () => { try { cfg.onComplete?.(); } catch { } res(); } });
    });
  }

  _pickTextureKey(def) {
    const id = def?.id || '';
    if (id.includes('wood') || id.includes('1')) return 'rod_tier1';
    if (id.includes('2')) return 'rod_tier2';
    if (id.includes('3')) return 'rod_tier3';
    return 'rod_tier1';
  }

  _ensureTexture(key) {
    if (this.s.textures.exists(key)) return;
    const PATHS = {
      rod_tier1: 'src/assets/ui/rods/tir1.png',
      rod_tier2: 'src/assets/ui/rods/tir1.png',
      // rod_tier3: 'src/assets/ui/rods/tir3.png',
    };
    const url = PATHS[key];
    if (!url) return;
    const loader = new Phaser.Loader.LoaderPlugin(this.s);
    loader.image(key, url);
    loader.start();
  }

  /** Unity-like SmoothDamp по X */
  _smoothDamp(current, target, currentVel, smoothTime, maxSpeed, dt) {
    // защитные
    smoothTime = Math.max(0.0001, smoothTime);
    const omega = 2 / smoothTime;

    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

    let change = current - target;
    const maxChange = (maxSpeed ?? 9999) * smoothTime;
    change = Phaser.Math.Clamp(change, -maxChange, maxChange);
    const temp = (currentVel + omega * change) * dt;
    const newVel = (currentVel - omega * temp) * exp;
    const newVal = target + (change + temp) * exp;

    return { value: newVal, vel: newVel };
  }
}

export default RodView;
