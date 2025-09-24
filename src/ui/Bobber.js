import UI from './theme.js';

export class Bobber {
  constructor(scene, x, y) {
    this.s = scene;

    // КУДА КЛАСТЬ ПОПЛАВОК
    const Z_UNDER_UI = (UI?.z?.world ?? 0) + 5;

    this.c = scene.add.container(x, y).setDepth(Z_UNDER_UI);

    const g = scene.add.graphics();
    g.fillStyle(0xffffff, 1).fillEllipse(0, -8, 10, 20);
    g.fillStyle(0xff3b3b, 1).fillRect(-2, -18, 4, 10);
    this.c.add(g);

    this.minStandingDepth = 0.45;   // м — мельче этого «ложимся»
    this._tweens = new Set();
    this._shallow = false;
    this._hidden = false;
  }
  /** Полёт поплавка по кубической Безье из точки A -> B с «плюхом» на финише. */
  async flyFromTo(ax, ay, bx, by, opts = {}) {
    const dur     = Math.max(300, opts.duration ?? 750);
    const arcH    = Math.max(40,  opts.arcH     ?? 140);   // высота дуги
    const tilt    = opts.tilt ?? true;                     // поворачивать по касательной
    const ease    = opts.ease || 'Sine.out';

    // Контрольные точки дуги: поднимем траекторию на arcH
    const c1x = Phaser.Math.Linear(ax, bx, 0.20);
    const c1y = Math.min(ay, by) - arcH;          // верхняя точка ближе к старту
    const c2x = Phaser.Math.Linear(ax, bx, 0.80);
    const c2y = Math.min(ay, by) - arcH * 0.65;   // чуть ниже — плавное снижение

    // Начальная позиция и видимость
    this.c.setVisible(true).setPosition(ax, ay);

    // Безье по t∈[0..1] через dummy-объект
    const dummy = { t: 0 };
    const bezierPoint = (t) => {
      // кубическая Безье
      const inv = 1 - t;
      const x = inv*inv*inv*ax + 3*inv*inv*t*c1x + 3*inv*t*t*c2x + t*t*t*bx;
      const y = inv*inv*inv*ay + 3*inv*inv*t*c1y + 3*inv*t*t*c2y + t*t*t*by;
      return { x, y };
    };
    const bezierTangent = (t) => {
      // производная кубической Безье: B'(t)
      const inv = 1 - t;
      const dx = 3*inv*inv*(c1x-ax) + 6*inv*t*(c2x-c1x) + 3*t*t*(bx-c2x);
      const dy = 3*inv*inv*(c1y-ay) + 6*inv*t*(c2y-c1y) + 3*t*t*(by-c2y);
      return Math.atan2(dy, dx);
    };

    // Останавливаем фоновые твины на время полёта
    this.stopAllTweens();

    await new Promise((resolve) => {
      const tw = this.s.tweens.add({
        targets: dummy, t: 1,
        duration: dur, ease,
        onUpdate: () => {
          const p = bezierPoint(dummy.t);
          this.c.setPosition(p.x, p.y);
          if (tilt) {
            const ang = bezierTangent(dummy.t);
            this.c.setRotation(ang);
          }
        },
        onComplete: () => resolve()
      });
      this._tweens.add(tw);
    });

    // «Плюх»: лёгкий наскок вниз и возврат
    await new Promise((resolve) => {
      const baseY = by;
      const tw = this.s.tweens.add({
        targets: this.c,
        y: baseY + 8,
        duration: 120,
        yoyo: true,
        ease: 'Sine.out',
        onComplete: () => {
          this.c.setRotation(0); // выровняем после приводнения
          resolve();
        }
      });
      this._tweens.add(tw);
    });
  }

  /** Удобный старт «снизу» (от кромки воды) в точку (bx, by). */
  async flyFromBottomTo(bx, by, opts = {}) {
    const startY = (opts.startY != null) ? opts.startY : (by + 120); // чуть ниже точки падения
    const startX = (opts.startX != null) ? opts.startX : bx;         // по той же колонке X
    await this.flyFromTo(startX, startY, bx, by, opts);
  }

  // удобный сеттер глубины
  setDepth(z) { this.c.setDepth(z); return this; }

  get x() { return this.c.x; } set x(v) { this.c.x = v; }
  get y() { return this.c.y; } set y(v) { this.c.y = v; }
  setPosition(x, y) { this.c.setPosition(x, y); }

  setShallow(on) {
    if (this._shallow === !!on) return;
    this._shallow = !!on;
    const target = on ? Phaser.Math.DegToRad(65) : 0;
    this.s.tweens.killTweensOf(this.c);
    const tw = this.s.tweens.add({
      targets: this.c, rotation: target, duration: 180, ease: 'Sine.out'
    });
    this._tweens.add(tw);
  }

  startIdleBobbing() {
    this.stopAllTweens();
    const tw = this.s.tweens.add({
      targets: this.c,
      y: { from: this.c.y, to: this.c.y + 3 },
      duration: 1000, yoyo: true, repeat: -1, ease: 'Sine.inOut'
    });
    this._tweens.add(tw);
  }

  // Анимация поклёвки; в конце — нырок и скрытие (визуально)
  biteShake() {
    const baseY = this.c.y;
    this.stopAllTweens();
    const tw = this.s.tweens.add({
      targets: this.c,
      y: { from: baseY, to: baseY + 10 },
      duration: 120, yoyo: true, repeat: 5, ease: 'Sine.inOut',
      onComplete: () => {
        if (!this._hidden) this.diveAndHide(220);
      }
    });
    this._tweens.add(tw);
  }

  /** Нырнуть и скрыться (визуально), объект остаётся для логики. */
  diveAndHide(duration = 240) {
    if (this._hidden) return;
    this._hidden = true;
    this.stopAllTweens();
    const baseY = this.c.y;
    const tw = this.s.tweens.add({
      targets: this.c,
      y: baseY + 22, alpha: { from: 1, to: 0 },
      duration,
      ease: 'Sine.in',
      onComplete: () => {
        this.c.setVisible(false);
        this.c.setAlpha(1); // сброс альфы на будущее
      }
    });
    this._tweens.add(tw);
  }

  /** Показать снова (если мы не уничтожили поплавок) */
  showAt(x, y){
    this._hidden = false;
    this.c.setVisible(true).setAlpha(1);
    if (typeof x === 'number') this.c.x = x;
    if (typeof y === 'number') this.c.y = y;
  }

  stopAllTweens(){
    for (const t of this._tweens) { try { t.remove(); } catch {} }
    this._tweens.clear();
    this.s.tweens.killTweensOf(this.c);
  }

  destroy(){
    this.stopAllTweens();
    this.c.destroy();
  }
}

export default Bobber;
