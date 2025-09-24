// src/ui/ActionDock.js (v2 – modal guard + chat DOM blocker)
import UI from './theme.js';
import openMapModal from './MapModal.js';
import { LOCATIONS } from '../data/locations.js';
import { openTournamentsModal } from '../tournaments/TournamentsModal.js';

export class ActionDock {
  constructor(scene, { onBase, onLocationPick, wallet, showPerks = true } = {}) {
    this.s = scene;
    this.onBase = onBase;
    this.onLocationPick = onLocationPick;
    this.showPerks = showPerks;

    // дизайн-токены
    this.padX = UI.rem(scene, 12);
    this.padY = UI.rem(scene, 6);
    this.gap  = UI.rem(scene, 10);
    this.radius = Math.max(10, Math.round(UI.rem(scene, 10)));
    this.bgColor = 0x2a3144;
    this.bgAlpha = 0.95;
    this.strokeColor = 0xffffff;
    this.strokeAlpha = 0.18;

    this.container = scene.add.container(0, 0)
      .setScrollFactor(0)
      .setDepth((UI.z.keepnet ?? 950) + 2);

    this.bg = scene.add.graphics();
    this.container.add(this.bg);

    // ——— внутренний счётчик одновременно открытых модалок
    this._openModals = 0;
    this._domHidden  = false;
    this._unsubMapInfo = null;

    // --- кнопки
    this.btnBase = this._makeTextBtn('🏠  База', () => this.onBase?.());

    this.btnExp  = this._makeTextBtn('🗺️  Экспедиция', () => {
      const curId = this.s.locationMgr?.getCurrentId?.() || this.s.locId || 'lake';
      const room  = this.s.room;

      const makeItems = () =>
        LOCATIONS.map(l => {
          const info = room?.getRoomInfo?.(l.id) || { occupants:0, capacity:100 };
          const unlocked = true;
          return {
            id: l.id,
            title: l.title,
            locked: !unlocked,
            lockReason: unlocked ? '' : 'Откроется с 5 уровня',
            occupants: info.occupants|0,
            capacity:  info.capacity|0,
          };
        });

      // ⬇️ сообщаем системе, что открывается модалка, и прячем DOM чата
      this._onModalOpen();

      const modal = openMapModal(this.s, {
        currentId: curId,
        items: makeItems(),
        onPick: async (locId) => { await this.onLocationPick?.(locId); }
      });

      // лайв-обновления
      this._unsubMapInfo?.();
      const onInfo = () => { modal.update(makeItems()); };
      this._unsubMapInfo = room?.client?.on?.('roomInfo', onInfo) || null;
      if (typeof this._unsubMapInfo !== 'function') this._unsubMapInfo = ()=>{};

      // ⬇️ охраняем DOM: когда модалка закроется, всё восстановим
      this._guardModalLifecycle(modal, () => {
        try { this._unsubMapInfo?.(); } catch {}
        this._unsubMapInfo = null;
      });
    });

    this.btnTourn = this._makeTextBtn('🏁  Турниры', () => {
      // ⬇️ сообщаем системе про открытие и прячем DOM чата
      this._onModalOpen();

      const modal = openTournamentsModal(this.s, {
        getWallet: () => ({ ...(this.s.wallet || { coins:0, gold:0 }) }),
        tryTakeEntry: (coins) => {
          const w = this.s.wallet || (this.s.wallet = { coins:0, gold:0 });
          if ((w.coins|0) < (coins|0)) return false;
          w.coins -= coins|0;
          this.s.topHUD?.setWallet?.(w.coins|0, w.gold|0, 0);
          this.s.onWalletChange?.(w);
          return true;
        },
        onStart1v1: (cfg) => this.s.startTournamentSession?.(cfg),
      });

      // ⬇️ восстановим DOM при закрытии турнирового окна
      this._guardModalLifecycle(modal);
    });

    // --- мини-кошелёк
    const w = wallet || { coins: 0, gold: 0, perks: 0 };
    this.chipCoins = this._makeChip(this._icCoin.bind(this));
    this.chipGold  = this._makeChip(this._icGold.bind(this));
    this.container.add([this.btnBase, this.btnExp, this.btnTourn, this.chipCoins, this.chipGold]);

    if (this.showPerks){
      this.chipPerks = this._makeChip(this._icPerk.bind(this));
      this.container.add(this.chipPerks);
    }

    // разделители
    this.divA = scene.add.rectangle(0, 0, 2, 22, 0xffffff, 0.16);
    this.divB = scene.add.rectangle(0, 0, 2, 22, 0xffffff, 0.16);
    this.divC = scene.add.rectangle(0, 0, 2, 22, 0xffffff, 0.16);
    this.container.add([this.divA, this.divB, this.divC]);

    // значения
    this.setWallet(w.coins|0, w.gold|0, w.perks|0);
    this.layoutInternal();

    // авто-destroy
    this._onShutdown = () => this.destroy();
    this.s.events?.once?.(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);
  }

  // ——— публичное API
  setPosition(x, y){ this.container.setPosition(x, y); }
  setDepth(z){ this.container.setDepth(z); }
  getBounds(){ return new Phaser.Geom.Rectangle(this.container.x - this.w/2, this.container.y - this.h/2, this.w, this.h); }
  setWallet(coins, gold, perks=0){
    this._setChipValue(this.chipCoins, coins);
    this._setChipValue(this.chipGold,  gold);
    if (this.chipPerks) this._setChipValue(this.chipPerks, perks);
    this.layoutInternal();
  }

  destroy(){
    try { this._unsubMapInfo?.(); } catch {}
    try { this.s.events?.off?.(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown); } catch {}
    try { this.container?.removeAll?.(true); } catch {}
    try { this.container?.destroy?.(); } catch {}
    this.container = null;
  }

  // ——— вёрстка
  layoutInternal(){
    const bH = Math.max(this.btnBase.hit.height, this.btnExp.hit.height, this.btnTourn.hit.height);
    const chipH = 28;
    const contentH = Math.max(bH, chipH);

    const wBase = this.btnBase.hit.width;
    const wExp  = this.btnExp.hit.width;
    const wTour = this.btnTourn.hit.width;
    const wChip = (chip) => chip.bg.width;
    const coinsW = wChip(this.chipCoins);
    const goldW  = wChip(this.chipGold);
    const perksW = this.chipPerks ? wChip(this.chipPerks) : 0;

    const chipGroupW = coinsW + this.gap + goldW + (this.chipPerks ? (this.gap + perksW) : 0);
    this.w = this.padX
      + wBase + this.gap + 2 + this.gap
      + wExp  + this.gap + 2 + this.gap
      + wTour + this.gap + 2 + this.gap
      + chipGroupW
      + this.padX;

    this.h = this.padY*2 + contentH;

    this.bg.clear();
    this.bg.fillStyle(this.bgColor, this.bgAlpha);
    this.bg.lineStyle(2, this.strokeColor, this.strokeAlpha);
    this.bg.fillRoundedRect(-this.w/2, -this.h/2, this.w, this.h, this.radius);
    this.bg.strokeRoundedRect(-this.w/2, -this.h/2, this.w, this.h, this.radius);

    let x = -this.w/2 + this.padX;

    this.btnBase.setPosition(x + wBase/2, 0); x += wBase + this.gap;
    this.divA.setPosition(x + 1, 0);         x += 2 + this.gap;

    this.btnExp.setPosition(x + wExp/2, 0);  x += wExp + this.gap;
    this.divB.setPosition(x + 1, 0);         x += 2 + this.gap;

    this.btnTourn.setPosition(x + wTour/2, 0); x += wTour + this.gap;
    this.divC.setPosition(x + 1, 0);           x += 2 + this.gap;

    const cy = 0;
    this._placeChip(this.chipCoins, x, cy); x += coinsW + this.gap;
    this._placeChip(this.chipGold,  x, cy); x += goldW  + (this.chipPerks ? this.gap : 0);
    if (this.chipPerks) this._placeChip(this.chipPerks, x, cy);
  }

  // ——— кнопка-текст
  _makeTextBtn(label, onClick){
    const g = this.s.add.container(0,0);

    const t = this.s.add.text(0,0, label, {
      fontFamily: 'Inter, Arial, sans-serif',
      fontSize: '18px',
      color: '#ffffff'
    }).setOrigin(0.5);

    const hitW = t.width + UI.rem(this.s, 24);
    const hitH = Math.max(36, t.height + UI.rem(this.s, 8));
    const hit = this.s.add.rectangle(0, 0, hitW, hitH, 0x000000, 0)
      .setInteractive({ useHandCursor: true });

    hit.on('pointerover', ()=> t.setAlpha(0.9));
    hit.on('pointerout',  ()=> t.setAlpha(1));
    hit.on('pointerdown', ()=> onClick?.());

    g.t = t; g.hit = hit;
    g.add([t, hit]); // hit сверху
    this.container.add(g);
    return g;
  }

  // ——— компактный «чип» валюты
  _makeChip(drawIcon){
    const c = this.s.add.container(0,0);
    const w = 76; const h = 28;
    const bg = this.s.add.rectangle(0,0,w,h,0x1e2636,1)
      .setOrigin(0.5)
      .setStrokeStyle(2, 0xffffff, 0.12);
    const ic = this.s.add.graphics({ x: -w/2 + 10, y: 0 });
    drawIcon(ic, 0, 0);

    const val = this.s.add.text(ic.x + 16, 0, '0', {
      fontFamily:'Inter, Arial, sans-serif', fontSize:'16px', color:'#eaf2ff'
    }).setOrigin(0,0.5);

    c.bg = bg; c.val = val;
    c.add([bg, ic, val]);
    return c;
  }
  _placeChip(chip, leftX, cy){ chip.setPosition(leftX + chip.bg.width/2, cy); }
  _setChipValue(chip, v){
    const txt = String(v|0);
    chip.val.setText(txt);
    const minW = 64;
    const needW = Math.max(minW, chip.val.width + 28);
    chip.bg.width = needW;
    chip.bg.setSize(needW, chip.bg.height);
  }

  // ——— иконки
  _icCoin(g,x,y){ g.fillStyle(0xf6d463,1).fillCircle(x,y,7); g.fillStyle(0xffffff,0.6).fillCircle(x-2.5,y-2.5,2); g.lineStyle(2,0xffffff,0.18).strokeCircle(x,y,7); }
  _icGold(g,x,y){
    const R1=7,R2=3.2,pts=[]; for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?R2:R1;pts.push({x:x+Math.cos(a)*r,y:y+Math.sin(a)*r});}
    g.fillStyle(0xffe47a,1).fillPoints(pts,true); g.lineStyle(2,0xffffff,0.18).strokePoints(pts,true);
  }
  _icPerk(g,x,y){ g.lineStyle(2,0xb9d7ff,1); g.strokeCircle(x,y,7); g.beginPath(); g.moveTo(x-5,y); g.lineTo(x+5,y); g.moveTo(x,y-5); g.lineTo(x,y+5); g.strokePath(); }

  // ————————————————————————————————————————————
  // Modal guard helpers
  // ————————————————————————————————————————————
  _onModalOpen(){
    this._openModals++;
    this.s.events?.emit?.('ui:modal:open');
    // 1) если чат поддерживает API setBlocked – используем его
    if (this.s.chatUI?.setBlocked) { this.s.chatUI.setBlocked(true); return; }
    // 2) иначе попробуем скрыть его DOM напрямую (если есть)
    if (this.s.chatUI?.dom?.setVisible) { this.s.chatUI.dom.setVisible(false); return; }
    // 3) жёсткий fallback: спрятать ВСЕ DOM игры на время модалки
    const dc = this.s.sys?.game?.domContainer;
    if (dc && !this._domHidden) { dc.style.display = 'none'; this._domHidden = true; }
  }

  _onModalClose(){
    if (this._openModals > 0) this._openModals--;
    if (this._openModals > 0) return; // ещё есть открытые модалки
    this.s.events?.emit?.('ui:modal:close');
    if (this.s.chatUI?.setBlocked) { this.s.chatUI.setBlocked(false); return; }
    if (this.s.chatUI?.dom?.setVisible) { this.s.chatUI.dom.setVisible(true); return; }
    const dc = this.s.sys?.game?.domContainer;
    if (dc && this._domHidden) { dc.style.display = ''; this._domHidden = false; }
  }

  /**
   * Ставит «крючок» на закрытие модалки (поддерживает разные реализации):
   *  - modal.onClose(cb)
   *  - modal.on('close'|'hide'|'destroy' …)
   *  - modal.root/container с событиями destroy
   *  - подмена modal.destroy()
   */
  _guardModalLifecycle(modal, extraCleanup){
    const finish = () => {
      try { extraCleanup?.(); } catch {}
      this._onModalClose();
    };
    let wired = false;

    const tryWire = (obj) => {
      if (!obj || wired) return;
      // прямой onClose(cb)
      if (typeof obj.onClose === 'function') { try { obj.onClose(finish); wired = true; } catch{} }
      // стандартный EventEmitter
      const ee = obj.events || obj;
      if (!wired && ee?.once) {
        ['close','hide','cancel','dispose','destroy','removed','finish'].forEach(ev=>{
          try { ee.once(ev, finish); wired = true; } catch {}
        });
      }
      // Phaser контейнер
      const root = obj.root || obj.container || obj.panel || obj.c;
      if (!wired && root?.once) {
        try { root.once(Phaser.GameObjects.Events.DESTROY, finish); wired = true; } catch {}
        if (!wired) { try { root.once('destroy', finish); wired = true; } catch {} }
      }
      // подмена destroy
      if (!wired && typeof obj.destroy === 'function') {
        const orig = obj.destroy.bind(obj);
        obj.destroy = (...a)=>{ try { finish(); } catch {} return orig(...a); };
        wired = true;
      }
    };

    tryWire(modal);
    tryWire(modal?.root);

    // если не удалось привязаться — всё равно что-то открыли → закроем по таймеру-предохранителю (на случай очень коротких всплывашек)
    if (!wired) {
      this.s.time.delayedCall(50, () => {
        // если через кадр модалки нет — снимем блок
        if (this._openModals > 0) finish();
      });
    }
  }
}

export default ActionDock;
