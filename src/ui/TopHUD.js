// src/ui/TopHUD.js
import UI from './theme.js';
import { KeepnetBadge } from './KeepnetBadge.js';
import { ClockHUD } from './ClockHUD.js';
import { PlayerCard } from './PlayerCard.js';
import { DepthSonar } from './DepthSonar.js';
import { DepthCtrl } from './DepthCtrl.js';
import ActionDock from './ActionDock.js';
import { openQuestsModal } from './QuestsModal.js';
import { ActiveQuestHUD } from './ActiveQuestHUD.js';

export class TopHUD {
  constructor(scene, opts = {}) {
    this.s = scene;
    this.opts = opts;
    this.levelOffsetY = opts.levelOffsetY ?? 0;

    this.getSlotsTop   = opts.getSlotsTop || null;
    this.sonarCorner   = opts.sonarCorner || 'left';
    this.rigDepthM     = (typeof opts.rigDepthM === 'number') ? opts.rigDepthM : 1.2;

    this.sonarOffsetY  = opts.sonarOffsetY ?? 12;
    this.sonarOffsetX  = (opts.sonarOffsetX ?? 14) | 0;

    // новый флаг: можно опустить садок к самому низу
    this.keepnetAtBottom = opts.keepnetAtBottom ?? (UI.layout?.keepnet?.atBottom ?? false);

    // слева — карточка игрока
    this.playerCard = new PlayerCard(scene, {
      progress: opts.progress,
      user:     opts.user,
      onOpen:   () => opts.onOpenProfile?.()
    });

    // центр — часы
    this.clock = new ClockHUD(scene, opts.timeCycle, {
      ringR: UI.rem(scene, 12),
      ringTh: Math.max(2, Math.round(UI.rem(scene, 4))),
      depth: (UI.z.wallet ?? 940) - 1
    });

    // справа — садок (перемещаем ниже квестов / в самый низ)
    this.keepnet = new KeepnetBadge(scene, opts.keepnetCapacity ?? 25, opts.onKeepnetClick);

    // комбодок (база/локации/кошелёк/перки)
    this.actionDock = new ActionDock(scene, {
      onBase: () => opts.onGoBase?.(),
      onLocationPick: (locId) => opts.onLocationPick?.(locId),
      wallet: opts.wallet,
      showPerks: true
    });

    // активный квест — теперь главный виджет в ПРАВОМ ВЕРХУ
    this.activeQuest = new ActiveQuestHUD(scene, {
      width: 260,
      onOpen: () => openQuestsModal(scene)
    });

    // сонар + глубина
    this.sonar = new DepthSonar(scene, {
      x: UI.layout.sonar.anchorX,
      y: 0,
      w: UI.layout.sonar.size.w,
      h: UI.layout.sonar.size.h
    });
    this.depthCtrl = new DepthCtrl(scene, this.rigDepthM, { x: 0, y: 0 }, (v) => {
      this.rigDepthM = v; this.onDepthChange?.(v);
    });
    this.sonar.attachDepthCtrl(this.depthCtrl, UI.layout.sonar.depthAttachGap);

    // лэйаут
    this.layout = this.layout.bind(this);
    this.layout();
    scene.scale.on('resize', this.layout);
  }

  // публичное API
  showSonarAt(x, y){ this.sonar?.show(x, y); }
  hideSonar(){ this.sonar?.hide(); }
  setSonarFollowX(v){ this.sonar?.setDotFollowX(!!v); }
  setSonarFight(v){ this.sonar?.setFight(!!v); }
  updateSonarDot(y, opts = {}){ this.sonar?.updateDot(y, opts); }

  setWallet(coins, gold, perks=0){ this.actionDock?.setWallet(coins, gold, perks); }
  setKeepnet(count, cap){ this.keepnet?.set(count|0, cap|0); }

  update(){
    this.clock.update();
    this.activeQuest?.update();
    this.playerCard?.update();
  }

  // ==== ГЛАВНЫЙ ЛЭЙАУТ ====
  layout(){
    const W   = this.s.scale.width;
    const H   = this.s.scale.height;
    const gap = UI.rem(this.s, UI.layout.top.gap);
    const m   = gap;

    // размеры часов (для второй строки)
    this.clock.update(true);
    const ckB = this.clock.getBounds?.() ?? new Phaser.Geom.Rectangle(0,0,180,40);

    // размеры дока (верхний ряд)
    const dockW = this.actionDock.w ?? 360;
    const dockH = this.actionDock.h ?? 40;

    // ===== ПРАВЫЙ СТОЛБЕЦ: квесты (сверху), садок (внизу столбца/или самый низ)
    const rightTopX = W - m;
    const aqMinW = 220, aqMaxW = 360;
    const questW = Phaser.Math.Clamp(this.activeQuest?.w ?? 260, aqMinW, Math.min(aqMaxW, W - 2*m));
    const questH = this.activeQuest?.h ?? 64;

    const questX = rightTopX - questW;
    const questY = m;
    this.activeQuest.setWidth(questW);
    this.activeQuest.setPosition(questX, questY).setVisible(true);

    // садок: под квестом — либо в самый низ
    let keepX = rightTopX - (this.keepnet.w ?? 108);
    let keepY;
    if (this.keepnetAtBottom) {
      keepY = H - m - (this.keepnet.h ?? 64);
    } else {
      const underGap = Math.round(gap * 0.6);
      keepY = questY + questH + underGap;
    }
    // центрируем садок относительно квест-карточки, если он уже шире/уже
    if ((this.keepnet.w ?? 108) < questW) {
      keepX = questX + Math.round((questW - (this.keepnet.w ?? 108)) / 2);
    }
    this.keepnet.setPosition(keepX, keepY);

    // ===== ROW 1: ActionDock (центр), не врезается в правый столбец
    const row1Y = m + Math.round(dockH/2);

    // справа «стена» — левый край правого столбца
    const rightColumnLeft = Math.min(questX, keepX);
    const maxRight = rightColumnLeft - gap; // док не должен залезть в столбец справа
    const minLeft  = m;

    let dockX = Math.round(W/2);
    let left  = dockX - dockW/2;
    let right = dockX + dockW/2;

    if (right > maxRight) { const shift = right - maxRight; dockX -= shift; left -= shift; right -= shift; }
    if (left < minLeft)   { dockX = minLeft + Math.round(dockW/2); left  = dockX - dockW/2; right = dockX + dockW/2; }

    this.actionDock.setPosition(dockX, row1Y);

    // ===== ROW 2: Clock (центр) + PlayerCard (слева)
    const vgap  = Math.round(gap * 0.75);
    const row2Y = row1Y + Math.ceil(dockH/2) + vgap + Math.round(ckB.height/2);

    this.clock.setPosition(Math.round(W/2), row2Y);

    const cardY = Math.max(2, m + this.levelOffsetY);
    this.playerCard.setPosition?.(m, cardY);

    this.placeSonar(m, W);
  }

  getRow1Bottom(){
    const W   = this.s.scale.width;
    const H   = this.s.scale.height;
    const gap = UI.rem(this.s, UI.layout.top.gap);
    const m   = gap;

    const dockH = this.actionDock.h ?? 40;
    const row1Y = m + Math.round(dockH/2);

    // низ первой смысловой «полки» интерфейса:
    const questBottom = m + (this.activeQuest?.h ?? 64);
    const dockBottom  = row1Y + Math.ceil(dockH/2);
    // если садок под квестами — тоже учитываем его
    const keepBottom  = this.keepnetAtBottom ? dockBottom : (this.keepnet?.y ?? 0) + (this.keepnet?.h ?? 64);

    return Math.max(questBottom, dockBottom, keepBottom);
  }

  _placeBanner() {
    if (!this._banner) return;
    const ck = this.clock?.getBounds?.()
      || new Phaser.Geom.Rectangle(Math.round(this.s.scale.width/2)-90, 10, 180, 40);

    const centerX = Math.round(ck.centerX);
    const y = Math.round(ck.bottom + 6);
    const gap = 6;

    const { g, t1, t2 } = this._banner;
    const totalW = t1.width + gap + t2.width;
    const startX = centerX - Math.round(totalW / 2);

    g.setScrollFactor?.(0);
    t1.setScrollFactor?.(0);
    t2.setScrollFactor?.(0);

    t1.setPosition(startX, y);
    t2.setPosition(startX + t1.width + gap, y);
    g.setDepth((UI.z.wallet ?? 940) + 50);
  }

  placeSonar(m, W){
    if (!this.sonar?.setPosition) return;

    const baselineY = (typeof this.getSlotsTop === 'function')
      ? (this.getSlotsTop() ?? Math.round(this.s.scale.height * 0.72))
      : Math.round(this.s.scale.height * 0.72);

    const raise  = UI.rem(this.s, UI.layout.sonar.raiseRem);
    const sonarY = Math.round(baselineY - raise + (this.sonarOffsetY|0));

    const sizeW  = UI.layout.sonar.size?.w ?? 240;
    const xLeft  = UI.layout.sonar.anchorX|0;
    const xRight = Math.max(m, W - sizeW - m);
    const extraX = this.sonarOffsetX|0;

    let x = (this.sonarCorner === 'right')
      ? Math.min(W - sizeW - m, xRight + extraX)
      : Math.max(m,                 xLeft  - extraX);

    this.sonar.setPosition(x, Math.round(sonarY));
  }

  showShareText(prefix, highlight, opts = {}) {
    const s = this.s;
    const duration = opts.duration ?? 5000;
    const fontSize = String(opts.fontSize ?? 14) + 'px';

    if (this._banner) {
      try { this._banner.tween?.stop(); } catch {}
      this._banner.g?.destroy();
      this._banner = null;
    }

    const g  = s.add.container(0, 0);
    const t1 = s.add.text(0, 0, String(prefix || ''), { fontFamily:'Arial, sans-serif', fontSize, color:'#ffeb3b' }).setOrigin(0, 0.5).setAlpha(0).setShadow(1, 1, '#000', 2);
    const t2 = s.add.text(0, 0, String(highlight || ''), { fontFamily:'Arial, sans-serif', fontSize, color:'#ff5252' }).setOrigin(0, 0.5).setAlpha(0).setShadow(1, 1, '#000', 2);

    g.setScrollFactor(0); t1.setScrollFactor(0); t2.setScrollFactor(0);

    g.add([t1, t2]);
    this._banner = { g, t1, t2 };

    this._placeBanner();

    s.tweens.add({ targets: [t1, t2], duration: 140, alpha: 1 });
    const tween = s.tweens.add({
      targets: g, delay: duration, duration: 250, alpha: 0,
      onComplete: () => { g.destroy(); this._banner = null; }
    });
    this._banner.tween = tween;
  }

  showShareBanner(title, accent, ms) { this.showShareText(title, accent, { duration: ms }); }
  showAlert(prefixText, highlightText, opts = {}) { this.showShareText(prefixText, highlightText, opts); }

  destroy(){
    this.s.scale.off('resize', this.layout);
    try { this._banner?.tween?.stop(); } catch {}
    this._banner?.g?.destroy?.();
    this._banner = null;

    this.activeQuest?.destroy();
    this.playerCard?.destroy();
    this.actionDock?.destroy?.();
  }
}

export default TopHUD;
