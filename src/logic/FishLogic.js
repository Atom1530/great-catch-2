
// src/logic/FishLogic.js
import { Bobber } from '../ui/Bobber.js';
import { spawnFish } from '../sim/spawn.js';
import { calcFightParams } from '../data/balance.js';
import PhotoBank from '../assets/PhotoBank.js';
import { handleCatch } from '../quests/CatchFlow.js';

export class FishLogic {
  constructor(scene) {
    this.s = scene;

    // runtime
    this.bobber = null; this.biteTimer = null; this.toast = null;
    this.fish = null; this.params = null; this.jerkTO = null;

    // боковое движение/цели
    this.fishTargetX = null;
    this.fishSideSpeed = 0;
    this.sideTimer = null;
    this._fightTopClampY = null;

    // контроль
    this.kickTweening = false;
    this.holdAcc = 0; this.HOLD_NEED = 0.1; this.SAFE_THR = 90;
    this.baseSlipChance = 0.12; this.slipTO = null;
    this.baitCharged = false;
    this.pullPressed = false;
    this.state = 'idle';

    // bite-FSM
    this._biteStage = null; // 'windows' | null
    this._biteStartMs = 0;
    this._biteHandles = new Set();
    this.hookActive = false;
    this.hookStartMs = 0;
    this.hookSweet = 0;

    // геометрия поиска по маске
    this.SCAN_STEP_X = 3;
    this.SCAN_STEP_Y = 3;
    this.MAX_SCAN_PX = 180;
    this.EDGE_PAD = 8;
    this.MAX_REPOS_STEP = 24;

    // бой-микромеханики
    this._diveTweenActive = false;
    this.stamina = 1.0;
    this._dazedUntil = 0;
    this._dazeHappened = false;

    this.combo = 0;
    this._lastToggleMs = 0;

    this._nextJumpMs = 0;
    this._jumpTO = null;

    this._snagged = false;
    this._snagTapChain = 0;
    this._lastSnagTapMs = 0;

    this._maxTension = 0;
  }

  // ===== helpers: вода/границы =====
  _canAt(x, y) {
    const { s } = this;
    const top = (s.castTopY ?? 0) + 8;
    const bottom = s.visualBottomY ?? s.castBottomY ?? (s.scale.height - 2);
    if (this.state === 'fight') return (y >= top && y <= bottom);
    if (s.locationMgr?.canCastAt) return !!s.locationMgr.canCastAt(x, y);
    return (y >= top && y <= bottom);
  }

  _waterSpanAtY(y, preferX) {
    const { s } = this;
    const W = s.scale.width;
    let cx = preferX;
    if (!this._canAt(cx, y)) {
      let found = null;
      for (let d = this.SCAN_STEP_X; d <= this.MAX_SCAN_PX; d += this.SCAN_STEP_X) {
        const xl = Math.max(0, Math.round(preferX - d));
        const xr = Math.min(W - 1, Math.round(preferX + d));
        if (this._canAt(xl, y)) { found = xl; break; }
        if (this._canAt(xr, y)) { found = xr; break; }
      }
      if (found == null) return null;
      cx = found;
    }
    let min = cx, max = cx;
    for (let x = cx - this.SCAN_STEP_X; x >= 0; x -= this.SCAN_STEP_X) {
      if (!this._canAt(x, y)) { min = x + this.SCAN_STEP_X; break; }
      min = x;
    }
    for (let x = cx + this.SCAN_STEP_X; x < W; x += this.SCAN_STEP_X) {
      if (!this._canAt(x, y)) { max = x - this.SCAN_STEP_X; break; }
      max = x;
    }
    if (max < min) [min, max] = [max, min];
    return { min, max };
  }

  _nearestWaterPoint(x, y) {
    const { s } = this;
    const top = (s.castTopY ?? 0) + 8;
    const bottom = s.visualBottomY ?? s.castBottomY ?? (s.scale.height - 2);
    let best = null, bestD = Infinity;

    for (let dy = 0; dy <= this.MAX_SCAN_PX; dy += this.SCAN_STEP_Y) {
      const tryY = (yy) => {
        const span = this._waterSpanAtY(yy, x);
        if (!span) return;
        const cx = Phaser.Math.Clamp(x, span.min + this.EDGE_PAD, span.max - this.EDGE_PAD);
        const d = Math.hypot(cx - x, yy - y);
        if (d < bestD) { bestD = d; best = { x: cx, y: yy }; }
      };
      const y1 = Phaser.Math.Clamp(y - dy, top, bottom);
      tryY(y1);
      if (dy > 0) {
        const y2 = Phaser.Math.Clamp(y + dy, top, bottom);
        tryY(y2);
      }
      if (best && bestD <= this.SCAN_STEP_Y) break;
    }
    return best;
  }

  _maskClamp(x, y) {
    const { s } = this;
    const top = (s.castTopY ?? 0) + 8;
    const bottom = s.visualBottomY ?? s.castBottomY ?? (s.scale.height - 2);
    let ny = Phaser.Math.Clamp(y, top, bottom);
    let nx = x;

    if (this._canAt(nx, ny)) return { x: nx, y: ny };

    const span = this._waterSpanAtY(ny, this.bobber?.x ?? nx);
    if (span) {
      const desiredX = Phaser.Math.Clamp(nx, span.min + this.EDGE_PAD, span.max - this.EDGE_PAD);
      nx = this._stepTowards(this.bobber?.x ?? nx, desiredX, this.MAX_REPOS_STEP);
      return { x: nx, y: ny };
    }

    const near = this._nearestWaterPoint(nx, ny);
    if (near) {
      nx = this._stepTowards(this.bobber?.x ?? nx, near.x, this.MAX_REPOS_STEP);
      ny = this._stepTowards(this.bobber?.y ?? ny, near.y, this.MAX_REPOS_STEP);
      return { x: nx, y: ny };
    }

    nx = this.bobber?.x ?? nx;
    return { x: nx, y: ny };
  }

  _stepTowards(cur, target, maxStep) {
    const d = target - cur;
    if (Math.abs(d) <= maxStep) return target;
    return cur + Math.sign(d) * maxStep;
  }

  // ===== поплавок/оснастка =====
  _shouldLieByRig(actualDepth) {
    const minStand = this.bobber?.minStandingDepth ?? 0.45;
    if (actualDepth < minStand) return true;
    const EPS = 0.10;
    return (this.s.rigDepthM > actualDepth + EPS);
  }
  _applyRigToBobber() {
    if (!this.bobber) return;
    const { s } = this;
    const useY = (this.state === 'fight') ? this.bobber.y : (s._castAnchorY ?? this.bobber.y);
    const d = s.locationMgr.getDepthAtXY(this.bobber.x, useY);
    this.bobber.setShallow(this._shouldLieByRig(d));
  }

  // ===== публичные «ручки» =====
  setPull(v) {
    this.pullPressed = !!v;
    if (this.state === 'fight') this.s.pullBtnBg?.setFillStyle(v ? 0x1573cc : 0x1e90ff, 1);
    if (this.state !== 'fight') return;

    const now = this.s.time.now;

    // ритм-комбо
    if (v) {
      const dt = now - (this._lastToggleMs || now);
      if (dt > 260 && dt < 520) {
        this.combo = Math.min(this.combo + 1, 9);
        if (this.combo === 3 || this.combo === 6 || this.combo === 9) {
          this.s.showToast('Ритм x' + this.combo);
        }
      } else {
        this.combo = Math.max(0, this.combo - 1);
      }
      this._lastToggleMs = now;
    }

    // «снятие» зацепа 3 быстрыми тапами
    if (this._snagged && v) {
      const dt2 = now - (this._lastSnagTapMs || 0);
      this._lastSnagTapMs = now;
      this._snagTapChain = (dt2 < 280) ? (this._snagTapChain + 1) : 1;
      if (this._snagTapChain >= 3) {
        this._snagged = false;
        this._snagTapChain = 0;
        this.s.showToast('Снял с коряги');
      }
    }
  }

  // ===== старт заброса =====
  async castLine(x, y) {
    const s = this.s;
    if (!s.locationMgr.canCastAt(x, y)) { s.showToast('Сюда забросить нельзя'); return; }
    if ((s.gear.inv.bait ?? 0) <= 0) { s.showToast('Нужна наживка (червь)'); return; }
    if (this.state === 'casting' || s.uiLock) return;

    // сброс прошлого захода
    this.clearAttempt();

    this.state = 'casting';
    s.bottomHUD.setMode('idle');
    s.setPullUI('idle');

    s._castAnchorX = x; s._castAnchorY = y;

    // анимация
    s.rodView?.teleportBaseToCast(x);
    await s.rodView?.playCastSequence({ x, y }, { duration: 0 });

    // Bobber
    const startX = s.rodView?.root?.x ?? x;
    const startY = (s.visualBottomY ?? s.scale.height - 10) + 18;
    this.bobber = new Bobber(s, startX, startY);
    s.rodView?.follow(this.bobber);
    this._bobberFlying = true;
    s.rodView?.setTension(0.85);
    s.rodView?.setIdleSway(false);

    await this.bobber.flyFromTo(startX, startY, x, y, {
      duration: Phaser.Math.Between(560, 760),
      arcH: Phaser.Math.Clamp(80 + Math.abs(x - startX) * 0.25, 80, 180),
      tilt: true
    });

    this._bobberFlying = false;
    this.bobber.startIdleBobbing();
    s.rodView?.setTension(0.05);
    s.rodView?.setIdleSway(true);

    // сонар
    s.hud.showSonarAt(x, y);
    s.hud.setSonarFollowX(false);
    const sonar = s.hud?.sonar;
    if (sonar) {
      sonar.show(x, y);
      sonar.setDotFollowX(false);
      sonar.onProbe = ({ isTouchingBottom }) => {
        this._sonarTouchingBottom = isTouchingBottom;
        this.bobber?.setShallow(isTouchingBottom);
        if (this.state === 'fight') this.bobber?.setShallow(isTouchingBottom);
      };
      sonar.updateDot(y);
    }

    // глубина
    const waterDepth = s.locationMgr.getDepthAtXY(x, y);
    const hookDepth = Math.min(s.rigDepthM ?? 0, waterDepth);
    this._waterDepthAtCast = waterDepth;
    this._hookDepthAtCast = hookDepth;
    this._castDepthM = hookDepth;
    this._applyRigToBobber();

    // ожидание
    this.state = 'waiting';
    s.bottomHUD.setMode('idle');
    s.setPullUI('idle');

    const delay = Phaser.Math.Between(1000, 8000);
    this.biteTimer = s.time.delayedCall(delay, () => this.onBite());
  }

  // ===== поклёвка (логика «нырков») =====
  _regBiteHandle(h) { if (!h) return; this._biteHandles.add(h); return h; }
  _killBiteFlow() {
    for (const h of this._biteHandles) {
      try { if (h.remove) h.remove(); else if (h.stop) h.stop(); else if (h.destroy) h.destroy(); } catch { }
    }
    this._biteHandles.clear();
    this._biteStage = null;
    this.hookActive = false;
  }

  onBite() {
    const { s } = this;
    if (!this.bobber) return;

    const tinfo = s.timeCycle?.getInfo?.() || { phase: 'day' };
    const picked = spawnFish({
      bait: s._getActiveBaitId?.() ?? s.activeBaitId ?? 'worm',
      timeOfDay: (s._spawnTimeFromPhase?.(tinfo.phase) ?? tinfo.phase ?? 'day'),
      locationId: s.locationMgr.getCurrentId?.() || s.locationMgr.current || 'lake',
      depthM: this._hookDepthAtCast ?? this._castDepthM ?? 0,
      cast: { x: this.bobber.x, y: this.bobber.y },
      getAreaMods: (x, y) =>
        s.locationMgr.getSpeciesAreaModsAt?.(x, y) ||
        s.locationMgr.getSpotModsAt?.(x, y) || null
    });

    if (!picked) {
      s.showToast('Здесь не клюёт. Попробуй другую глубину/наживку.');
      this.state = 'waiting';
      const delay = Phaser.Math.Between(4000, 9000);
      this.biteTimer = s.time.delayedCall(delay, () => this.onBite());
      return;
    }

    this.fish = picked;
    this.state = 'bite';
    s.setPullUI('bite');
    s.showToast('Присматривайся к поплавку...');

    this._biteStage = 'windows';
    this._biteStartMs = s.time.now;
    this.hookActive = false;

    // важно: во время поклёвки никаких фоновых покачиваний
    this.bobber.stopAllTweens();
    if (this.bobber?.c) this.bobber.c.setRotation(0).setAlpha(1).setScale(1, 1);

    // 2–5 чётких нырков
    const windowsCount = Phaser.Math.Between(2, 5);
    let done = 0;

    const diveOnce = () => {
      if (this.state !== 'bite' || this._biteStage !== 'windows' || !this.bobber) return;

      // Между нырками пауза чуть длиннее и рандомнее
      const wait = Phaser.Math.Between(320, 1050);
      this._regBiteHandle(s.time.delayedCall(wait, () => {
        if (this.state !== 'bite' || this._biteStage !== 'windows' || !this.bobber?.c) return;

        const y0 = this.bobber.y;
        const depth = Phaser.Math.Between(12, 20);
        const downDur = Phaser.Math.Between(140, 200); // плавнее старт, но всё ещё резвый

        // окно подсечки с «сладкой точкой» к пику нырка
        this.hookActive = true;
        this.hookStartMs = s.time.now;
        this.hookSweet = downDur;

        this._diveTweenActive = true;
        const tw = s.tweens.add({
          targets: this.bobber.c,
          y: { from: y0, to: y0 + depth },
          alpha: { from: 1, to: 0.35 },
          scaleY: { from: 1, to: 0.9 },        // лёгкая «деформация» при погружении
          duration: downDur,
          ease: 'Sine.inOut',                  // один плавный вниз-вверх
          yoyo: true,
          hold: 0,                             // без зависаний внизу — «чистый» нырок
          onComplete: () => {
            this.hookActive = false;
            this._diveTweenActive = false;
            // жёстко вернуть точные визуальные параметры (на случай прерываний)
            if (this.bobber?.c) {
              this.bobber.c.setAlpha(1).setScale(1, 1);
              this.bobber.c.y = y0; // ровно на базу — без дрейфа пикселя
            }
            done += 1;
            if (done < windowsCount) {
              diveOnce();
            } else {
              this.fishEscape('Не подсекли — рыба ушла');
            }
          }
        });
        this._regBiteHandle(tw);
      }));
    };

    // старт первого нырка
    this._regBiteHandle(s.time.delayedCall(Phaser.Math.Between(260, 520), diveOnce));
  }

  // Нажатие «Подсечь»
  attemptHook() {
    const { s } = this;

    if (this.state === 'bite') {
      if (!this.hookActive) {
        return this.fishEscape('Слишком рано/поздно — поплавок был на виду');
      }
      const dt = s.time.now - (this.hookStartMs || s.time.now);
      const half = Math.max(60, (this.hookSweet || 140));  // чуть шире «центр»
      const miss = Math.min(Math.abs(dt - half), half) / half;
      const hookQ = 1 - miss; // 0..1

      // гарантируем возврат альфы
      if (this.bobber?.c) this.bobber.c.setAlpha(1);

      this._killBiteFlow();
      return this._enterFightWithHookQ(hookQ);
    }

    if (this.state !== 'fight') return;
    // в бою «Подсечь» не используется
  }

  _enterFightWithHookQ(hookQ) {
    const { s } = this;
    this.hookQ = hookQ;
    this.slipGraceUntil = s.time.now + 2500;

    this.hookActive = false;
    this.bobber?.stopAllTweens();

    // rig/env/difficulty → в баланс
    const rigDeltaM = Math.abs(
      (this._hookDepthAtCast ?? this._castDepthM ?? 0) - (this.s.rigDepthM ?? 0)
    );
    const env = {
      current: this.s.locationMgr?.env?.current ?? 0,
      waves:   this.s.locationMgr?.env?.waves   ?? 0,
      vegetation: this.s.locationMgr?.env?.veg  ?? 0
    };
    const difficulty = Math.min(1, Math.max(0, ((this.s.progress?.level ?? 1) - 1) / 49));

    this.params = calcFightParams(this.s.gear, this.fish, hookQ, {
      env, rigDeltaM, difficulty
    });

    // динамический шанс срыва
    if (this.params?.baseSlipChance != null) {
      this.baseSlipChance = this.params.baseSlipChance;
    }

    // визуальный «оверлоад» удочки
    const fishKg = Math.max(0.2, this.fish?.weightKg ?? this.fish?.avgKg ?? 1);
    const rodCap = Math.max(0.1, s.gear?.rod?.capKg ?? 1);
    const lineCap = Math.max(0.1, s.gear?.line?.capKg ?? 1);
    const weakestCap = Math.min(rodCap, lineCap);
    s.rodView?.setOverload(fishKg / weakestCap);

    this.bobber?.diveAndHide(220);

    // упрощение боя для не-рыбы
    if (this.fish?.kind && this.fish.kind !== 'fish') {
      const K = ({ loot: 0.35, trash: 0.25, bycatch: 0.50 }[this.fish.kind] ?? 0.35);
      this.params.rodUp = (this.params.rodUp ?? 18) * K;
      this.params.lineUp = (this.params.lineUp ?? 22) * K;
      this.params.down = (this.params.down ?? 12) * 0.6;
      this.params.fishPullSpeed = (this.params.fishPullSpeed ?? 70) * K;
      this.params.pullSpeed = (this.params.pullSpeed ?? 120) * 1.0;
      this.params.escapeLimit = Math.max(2.0, (this.params.escapeLimit ?? 3.2) * 1.6);
      const j = this.params.jerk || { add: 4, chance: 0.4, minMs: 900, maxMs: 1600 };
      j.add = (j.add ?? 4) * (0.35 * K + 0.15);
      j.chance = Math.min(0.15, (j.chance ?? 0.4) * 0.35);
      j.minMs = Math.max(900, (j.minMs ?? 900) * 1.5);
      j.maxMs = Math.max(j.minMs + 200, (j.maxMs ?? 1600) * 1.6);
      this.params.jerk = j;
    }

    this.fishSideSpeed = this.params.fishPullSpeed * 0.75;
    this.fishTargetX = this.bobber.x;

    // локальные боковые цели X строго внутри коридора воды
    if (this.sideTimer) this.sideTimer.remove();
    this.sideTimer = s.time.addEvent({
      delay: Phaser.Math.Between(700, 1200),
      loop: true,
      callback: () => {
        const y = this.bobber?.y ?? (s.castTopY + 40);
        const span = this._waterSpanAtY(y, this.bobber?.x ?? (s.scale.width / 2));
        if (!span) return;
        const half = Math.max(12, Math.min(120, (span.max - span.min) * 0.5));
        const raw = (this.bobber?.x ?? (s.scale.width / 2)) + Phaser.Math.Between(-half, half);
        this.fishTargetX = Phaser.Math.Clamp(raw, span.min + this.EDGE_PAD, span.max - this.EDGE_PAD);
      }
    });

    this.state = 'fight';
    s.hud.setSonarFollowX(true);
    s.hud.setSonarFight?.(true);

    this.tailPx = 0;
    this.rodVal = 0; this.lineVal = 0;
    this.pullPressed = false; this.noPullTime = 0; this.holdAcc = 0; this.baitCharged = false;
    s.hud?.update();

    s.bottomHUD.setMode('fight');
    s.setPullUI('fight');

    // «kick» только по Y
    const dist = s.logicShoreY - this.bobber.y;
    if (dist < 28) {
      const KICK_Y = Math.min(12, dist * 0.5);
      const targetY = Math.max(s.castTopY + 16, this.bobber.y - KICK_Y);
      this.kickTweening = true;
      s.tweens.add({
        targets: this.bobber, y: targetY,
        duration: 140, ease: 'Sine.out',
        onComplete: () => { this.kickTweening = false; }
      });
    }
    // запрет утащить поплавок слишком высоко
    this._fightTopClampY = Math.max(
      this.s.castTopY + 24,
      (this.bobber?.y ?? (this.s.castTopY + 24)) - 80
    );

    // стамина/комбо/прыжок/зацеп
    const w = Math.max(0.2, this.fish?.weightKg ?? this.fish?.avgKg ?? 1);
    const cap = Math.max(0.3, Math.min(this.s.gear?.rod?.capKg ?? 1, this.s.gear?.line?.capKg ?? 1));
    this.stamina = 1.0 + Phaser.Math.Clamp(w / cap, 0.0, 1.5);
    this._dazedUntil = 0;
    this._dazeHappened = false;

    this.combo = 0;
    this._lastToggleMs = this.s.time.now;

    this._snagged = false;
    this._snagTapChain = 0;

    this._maxTension = 0;

    this.scheduleNextJump();
    this.queueSlip();
    this.scheduleNextJerk();
  }

  // ===== «слёзы» и рывки =====
  queueSlip() {
    const { s } = this;
    if (this.slipTO) this.slipTO.remove();
    const delay = Phaser.Math.Between(2000, 2800);
    this.slipTO = s.time.delayedCall(delay, () => this.trySlip());
  }
  trySlip() {
    const { s } = this;
    if (this.state !== 'fight') return;
    let chance = this.baseSlipChance / (s.gear.hook?.control ?? 1.0);
    chance *= this.pullPressed ? 0.5 : 1.1;
    if (this.combo > 0) chance *= (1 - Math.min(0.06 * this.combo, 0.40));
    if (s.time.now < this._dazedUntil) chance *= 0.35;
    if (this._snagged) chance *= 1.8;
    if (this.rodVal >= 90 || this.lineVal >= 90) chance *= 1.25;
    if (Math.random() < chance) this.fishEscape('Рыба сошла');
    else this.queueSlip();
  }

  scheduleNextJerk() {
    if (!this.params?.jerk) return;
    const { minMs, maxMs } = this.params.jerk;
    const delay = Phaser.Math.Between(minMs, maxMs);
    this.jerkTO = this.s.time.delayedCall(delay, () => { this.applyJerk(); this.scheduleNextJerk(); });
  }

  // прыжок рыбы
  scheduleNextJump() {
    const base = Phaser.Math.Between(4000, 7000);
    this._nextJumpMs = this.s.time.now + base;
  }

  triggerJump() {
    if (this.state !== 'fight' || this._snagged) { this.scheduleNextJump(); return; }
    const shoreY = (this.s.logicShoreY ?? this.s.castBottomY ?? this.s.scale.height);
    if (this.bobber && (shoreY - this.bobber.y) < 24) { this.scheduleNextJump(); return; }

    this.s.showToast('Прыжок! Отпусти!');
    if (this.bobber?.c) {
      const by = this.bobber.c.y;
      this.s.tweens.add({ targets: this.bobber.c, y: by - 10, duration: 120, yoyo: true, ease: 'Sine.out' });
    }
    this._jumpTO = this.s.time.delayedCall(320, () => {
      const tension = Math.max(this.rodVal | 0, this.lineVal | 0);
      if (this.pullPressed && tension > 35) {
        const bump = 22 + Math.random() * 8;
        this.rodVal = Phaser.Math.Clamp(this.rodVal + bump, 0, 100);
        this.lineVal = Phaser.Math.Clamp(this.lineVal + bump, 0, 100);
        this.s.rodBar?.set(this.rodVal); this.s.lineBar?.set(this.lineVal);
        this.s.rodView?.setTension(Math.max(this.rodVal, this.lineVal) / 100);
      } else {
        if (this.bobber) this.bobber.y += 6;
      }
    });
    this.scheduleNextJump();
  }

  applyJerk() {
    if (this.state !== 'fight' || !this.params?.jerk) return;
    const { add, chance } = this.params.jerk;
    if (Math.random() > chance) return;
    const k = this.pullPressed ? 1.0 : 1.15;
    const bump = add * (0.85 + Math.random() * 0.3) * k;
    this.rodVal = Phaser.Math.Clamp((this.rodVal ?? 0) + bump, 0, 100);
    this.lineVal = Phaser.Math.Clamp((this.lineVal ?? 0) + bump, 0, 100);
    this.s.rodBar?.set(this.rodVal);
    this.s.lineBar?.set(this.lineVal);
    this.s.rodView?.setTension(Math.max(this.rodVal, this.lineVal) / 100);
    if (this.bobber) this.bobber.y = Math.max(this.s.castTopY + 8, this.bobber.y - 4);
  }

  // ===== апдейт цикла =====
  update(delta) {
    const s = this.s;
    const dt = (delta || 16) / 1000;

    // время суток + HUD
    const ti = s.timeCycle?.getInfo?.();
    if (ti) { s.timeOfDay = ti.phase; s.hud?.clock?.update?.(); }
    s.hud?.update?.();

    // стадия bite
    if (this.state === 'bite') {
      s.hud?.updateSonarDot?.(this.bobber?.y);

      // во время нырка не клампим Y, чтобы не «драться» с твином
      if (!this._diveTweenActive && this.bobber) {
        const clamped = this._maskClamp(this.bobber.x, this.bobber.y);
        this.bobber.x = clamped.x;
        // this.bobber.y = clamped.y; // специально не трогаем
      }

      s.rodView?.setTension(0.20);
      s.rodView?.update?.();
      return;
    }

    // ожидание/нет боя — держим поплавок в воде и обновляем леску
    if (this.state !== 'fight' || !this.params) {
      if (this.bobber) {
        s.hud?.updateSonarDot?.(s._castAnchorY ?? this.bobber.y);
        const clamped = this._maskClamp(this.bobber.x, this.bobber.y);
        this.bobber.x = clamped.x; this.bobber.y = clamped.y;
        s.rodView?.setTension(0.05);
        this._applyRigToBobber();
      } else {
        s.rodView?.follow(null);
        s.rodView?.setTension(0);
        s.rodView?.setIdleSway(false);
      }
      s.rodView?.update();
      return;
    }

    // ====== БОЙ ======
    const P = this.params || {};
    const rodUp = +P.rodUp || 0;
    const lineUp = +P.lineUp || 0;
    const down = +P.down || 0;
    const fishPullSpeed = +P.fishPullSpeed || 0;
    const escapeLimit = +P.escapeLimit || 9999;

    // бусты от комбо и «оглушения»
    let pullYSpeed = +P.pullSpeed || 0;
    let fishYSpeed = +P.fishPullSpeed || 0;

    if (this.combo > 0) pullYSpeed *= (1 + Math.min(this.combo * 0.05, 0.35));

    const now = s.time.now;
    const dazed = (now < this._dazedUntil);
    if (dazed) { pullYSpeed *= 1.4; fishYSpeed *= 0.55; }

    // зацеп
    if (this._snagged) {
      pullYSpeed *= 0.20;
      this.rodVal = Phaser.Math.Clamp(this.rodVal + 18 * dt, 0, 100);
      this.lineVal = Phaser.Math.Clamp(this.lineVal + 18 * dt, 0, 100);
    }

    // плановый «прыжок»
    if (now >= this._nextJumpMs && !this._snagged) this.triggerJump();

    const tension = Math.max(this.rodVal | 0, this.lineVal | 0) / 100;
    s.hud?.updateSonarDot?.(this.bobber?.y, { tension, reeling: this.pullPressed, allowXDrift: true });

    if (this.kickTweening) {
      if (this.pullPressed) { this.rodVal += rodUp * dt; this.lineVal += lineUp * dt; }
      else { this.rodVal -= down * dt; this.lineVal -= down * dt; }
      this.rodVal = Phaser.Math.Clamp(this.rodVal, 0, 100);
      this.lineVal = Phaser.Math.Clamp(this.lineVal, 0, 100);
      s.rodBar?.set(this.rodVal); s.lineBar?.set(this.lineVal);
      s.rodView?.setTension(Math.max(this.rodVal, this.lineVal) / 100);
      this._maxTension = Math.max(this._maxTension, Math.max(this.rodVal, this.lineVal));
      return;
    }

    // напряжение
    if (this.pullPressed) { this.rodVal += rodUp * dt; this.lineVal += lineUp * dt; }
    else { this.rodVal -= down * dt; this.lineVal -= down * dt; }
    this.rodVal = Phaser.Math.Clamp(this.rodVal, 0, 100);
    this.lineVal = Phaser.Math.Clamp(this.lineVal, 0, 100);
    s.rodBar?.set(this.rodVal); s.lineBar?.set(this.lineVal);
    s.rodView?.setTension(Math.max(this.rodVal, this.lineVal) / 100);
    this._maxTension = Math.max(this._maxTension, Math.max(this.rodVal, this.lineVal));

    // поломки
    if (this.rodVal >= 100 && this.lineVal >= 100) return (Math.random() < 0.5 ? this.breakRod() : this.breakLine());
    if (this.rodVal >= 100) return this.breakRod();
    if (this.lineVal >= 100) return this.breakLine();

    // движение по Y
    const distToShore = (s.logicShoreY ?? s.castBottomY ?? s.scale.height) - this.bobber.y;
    const nearShoreFactor = Phaser.Math.Clamp(distToShore / 160, 0.50, 1.0);
    let desiredY = this.bobber.y;
    if (this.pullPressed) {
      this.noPullTime = 0;
      desiredY += pullYSpeed * nearShoreFactor * dt;
    } else {
      this.noPullTime += dt;
      const topEdge = (s.castTopY ?? 0) + 8;
      const distTop = this.bobber.y - topEdge;
      const slow = Phaser.Math.Clamp(distTop / 60, 0.25, 1);
      desiredY -= fishYSpeed * slow * dt;
    }

    if (this._fightTopClampY != null) desiredY = Math.max(desiredY, this._fightTopClampY);

    // движение по X — строго внутри коридора воды
    let desiredX = this.bobber.x;
    if (this.fishTargetX != null) {
      const dx = this.fishTargetX - this.bobber.x;
      let sideMult = this.pullPressed ? 0.35 : 1.0;
      if (this.bobber.y >= (s.logicShoreY ?? s.castBottomY ?? s.scale.height) - 6) sideMult *= 0.25;
      const step = (this.fishSideSpeed || (fishPullSpeed * 0.75)) * dt * sideMult;
      const move = Phaser.Math.Clamp(dx, -step, step);
      desiredX += move;
    }

    // кламп
    const clamped = this._maskClamp(desiredX, desiredY);
    this.bobber.x = clamped.x; this.bobber.y = clamped.y;

    // стамина и «оглушение»
    const drain = this.pullPressed ? 0.22 : -0.06;
    this.stamina = Phaser.Math.Clamp(this.stamina - drain * dt, 0, 2.4);

    if (this.stamina <= 0 && !dazed) {
      this._dazedUntil = s.time.now + 900;
      this._dazeHappened = true;
      this.s.showToast('Вымотал! Тяни!');
      if (this.bobber) this.bobber.y += 8;
      this.stamina = 0.25;
    }

    // редкий зацеп у «дна»
    const atBottom = (s.logicShoreY ?? s.castBottomY ?? s.scale.height) - this.bobber.y < 10;
    if (!this._snagged && atBottom && Math.random() < 0.005) {
      this._snagged = true; this._snagTapChain = 0;
      this.s.showToast('Зацеп! Ослабь и подёргай');
    }

    // Побег
    if (this.noPullTime > escapeLimit || this.bobber.y <= (s.castTopY ?? 0) + 8) {
      return this.fishEscape('Рыба сорвалась');
    }

    s.rodView?.update();

    // Зачёт у берега
    const atShore = (this.bobber.y >= (s.logicShoreY ?? s.castBottomY ?? s.scale.height) - 6);
    const safe = Math.max(this.rodVal, this.lineVal) < (this.SAFE_THR + 10);
    if (atShore && safe) {
      const k = this.pullPressed ? 1.0 : 0.6;
      this.holdAcc += dt * k;
      if (this.holdAcc >= (this.HOLD_NEED ?? 0.1)) return this.landFish();
    } else {
      this.holdAcc = 0;
    }
  }

  // ===== поломки/сходы/финал =====
  breakRod() {
    const s = this.s;
    s.showToast('Удочка сломалась!');
    s.gear.rod.durability = Math.max(0, (s.gear.rod.durability ?? 100) - 20);
    this.chargeBaitOnce();
    s.slots?.update(s.gear);
    this.endFight('break');
  }
  breakLine() {
    const s = this.s;
    s.showToast('Леска порвалась!');
    s.gear.line.durability = Math.max(0, (s.gear.line.durability ?? 100) - 25);
    const hid = s.gear.hook?.id;
    if (hid) {
      const cur = s.gear.hook.count | 0;
      s.gear.hook.count = Math.max(0, cur - 1);
      const stacks = s.inventory.hookPacks || (s.inventory.hookPacks = {});
      stacks[hid] = Math.max(0, (stacks[hid] | 0) - 1);
      if (stacks[hid] === 0) s.showToast('Крючки закончились');
    }
    this.chargeBaitOnce();
    s.slots?.update(s.gear);
    this.endFight('break');
  }
  fishEscape(msg = 'Рыба ушла') {
    this.s.showToast(msg);
    this.chargeBaitOnce();
    this.endFight('escape');
  }

  async landFish() {
    const s = this.s;
    this.chargeBaitOnce();
    const pick = this.fish;
    // Турнир: сообщаем менеджеру про свой улов (до модалок), только если это рыба
if (pick?.kind === 'fish') {
  this.s.tour?.reportCatch({
    whoId: 'you',
    whoName: this.s.user?.name || 'Вы',
    speciesId: pick.id,
    weightKg: +(pick.weightKg ?? pick.avgKg ?? 0)
  });
}


    // Perfect-косметика
    const wasPerfect = (this._maxTension <= 86) && this._dazeHappened;
    if (wasPerfect) this.s.showToast('Perfect!');

    s.bottomHUD.setMode('idle');
    s.setPullUI('idle');

    const questCtx = {
      locationId: s.locationMgr.getCurrentId?.() || s.locationMgr.current || s.locId || 'lake',
      depthM: this._hookDepthAtCast ?? this._castDepthM ?? s.rigDepthM,
      bait: s._getActiveBaitId?.() ?? s.activeBaitId ?? 'worm'
    };

    pick.imageKey = pick.imageKey || (pick.kind === 'fish' ? PhotoBank.key('fish', pick.id)
      : PhotoBank.key('pick', pick.id));

    const prevLock = s.uiLock;
    this.state = 'result';
    s.uiLock = true;

    const action = await handleCatch(s, pick, questCtx);

    s.uiLock = prevLock;
    this.state = 'idle';

    if (pick.kind !== 'fish') {
      const coins = pick?.reward?.coins | 0;
      if (action === 'take' && coins > 0) {
        s.wallet.coins = (s.wallet.coins | 0) + coins;
        s.hud.setWallet(s.wallet.coins | 0, s.wallet.gold | 0);
        s.commitState?.();
      }
      s.setPullUI('idle');
      this.clearAttempt();
      return;
    }

    const award = (released) => {
      const base = s.progress.xpForFish(pick);
      const res = s.progress.grantCatchXP(pick, { released });
      s.hud?.level?.update?.();
      if (res.leveled > 0) s.hud?.level?.pulse?.();
      s.showToast(`+${released ? base * 2 : base} XP`);
    };

    if (action === 'keep' && s.keepnet.length < s.keepnetCap) {
      s.keepnet.push(pick);
      s.hud.setKeepnet(s.keepnet.length, s.keepnetCap);
      s.commitState?.();
      award(false);
    } else {
      award(true);
    }

    this.clearAttempt();
    this.state = 'idle';
  }

  endFight() {
    const s = this.s;
    s.hud.setSonarFollowX(false);
    s.hud.setSonarFight?.(false);
    s.rodView?.setIdleSway(false);
    this.clearAttempt();
    s.rodView?.setOverload(0);
    s.rodView?.follow(null);
    s.rodView?.resetPose();
    s.bottomHUD.setMode('idle');
    s.setPullUI('idle');
    this.state = 'idle';
    this.tailPx = 0;
  }

  // ===== наживка =====
  chargeBaitOnce() {
    if (this.baitCharged) return;
    const n = this.s._getBaitCount?.() ?? 0;
    if (n <= 0) return;
    this.baitCharged = true;
    this.s._setBaitCount?.(n - 1);
  }

  // ===== очистка =====
  clearAttempt() {
    const s = this.s;
    this._killBiteFlow();
    this._fightTopClampY = null;

    if (this.hookTO) { this.hookTO.remove(); this.hookTO = null; }
    if (this.slipTO) { this.slipTO.remove(); this.slipTO = null; }
    if (this.jerkTO) { this.jerkTO.remove(); this.jerkTO = null; }
    if (this._jumpTO) { this._jumpTO.remove(); this._jumpTO = null; }
    this.hookActive = false;
    s.rodView?.setOverload(0);

    if (this.sideTimer) { this.sideTimer.remove(); this.sideTimer = null; }
    this.fishTargetX = null; this.fishSideSpeed = 0;

    if (this.biteTimer) { this.biteTimer.remove(); this.biteTimer = null; }

    if (this.bobber) {
      this.bobber.stopAllTweens();
      if (this.bobber.c) this.bobber.c.setVisible(true).setAlpha(1);
      this.bobber.destroy();
      this.bobber = null;
    }

    s.hud.hideSonar();
    s.hud.setSonarFight?.(false);
    s.rodView?.follow(null);
    s.rodView?.resetPose();
    s.rodView?.setIdleSway(false);

    this.fish = null; this.params = null;
    this.kickTweening = false;
    this.holdAcc = 0;
    this.baitCharged = false;

    // сброс флагов микромеханик
    this._snagged = false; this._snagTapChain = 0; this._lastSnagTapMs = 0;
    this._dazedUntil = 0; this._dazeHappened = false;
    this.combo = 0; this._lastToggleMs = 0;
    this._maxTension = 0;
    this._nextJumpMs = 0;
  }
}

export default FishLogic;
