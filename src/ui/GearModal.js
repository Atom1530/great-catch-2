// src/ui/GearModal.js
// GearModal v2.1 — полностью надёжные hit-area и никакого «пробивания».
// Ключевые моменты:
//  • Модалка живёт в overlay-сцене и на время работы отключает инпуты базовой сцены.
//  • У каждой кнопки/таба/карточки — собственный прозрачный прямоугольник-хитбокс (rectangle).
//  • Грид, скроллбар и правая панель не перекрывают область категорий и друг друга.
//  • Маска только для области грида. Все интерактивы имеют явные размеры и Contains-хитан.
import UI from './theme.js';
import { GearDB } from '../data/gear.js';

const FNT = UI?.fonts?.ui || 'Inter, Arial, sans-serif';
const Z_BASE = (UI?.z?.modal ?? 2000);

const COLORS = {
  glass:  UI?.colors?.glass  ?? 0x0b1024,
  card:   UI?.colors?.card   ?? 0x151c2b,
  accent: UI?.colors?.accent ?? 0x2bf0ff,
  text:   '#e9fbff',
  sub:    '#a9bacf',
  note:   '#9fb0c8',
  ok:     '#7ddc7a',
  bad:    '#ff7b7b',
  dim:    '#cfd8dc',
};

const clamp  = (x, a, b) => Math.max(a, Math.min(b, x));
const fmtPct = (x = 0) => `${Math.round(x * 100)}%`;
const fmtKg  = (x = 0) => `${x} кг`;

const _memKey = 'backpack.ui.v2.1';
const keep = {
  get() { try { return JSON.parse(localStorage.getItem(_memKey) || '{}'); } catch { return {}; } },
  set(o){ try { localStorage.setItem(_memKey, JSON.stringify(o || {})); } catch {} }
};

const CATS = [
  { key:'rod',   label:'Удочки',  icon:'🎣' },
  { key:'reel',  label:'Катушки', icon:'🎛️' },
  { key:'line',  label:'Лески',   icon:'🧵' },
  { key:'hook',  label:'Крючки',  icon:'🪝' },
  { key:'bait',  label:'Наживка', icon:'🪱' },
];
const ROD_TYPES = [
  { key:'float',  label:'Поплавочные' },
  { key:'spin',   label:'Спиннинги' },
  { key:'bottom', label:'Донные' },
];

function statDiffText(label, cur, next, unit='') {
  const c = cur ?? 0, n = next ?? 0, d = n - c;
  const isPct = (unit === '%' || unit === 'pct');
  const suffix = isPct ? '%' : (unit || '');
  const abs = Math.abs(d).toFixed(isPct ? 0 : 2);
  const delta = d === 0 ? '' : ` (${d > 0 ? '+' : '–'}${abs}${suffix})`;
  const color = d > 0 ? COLORS.ok : d < 0 ? COLORS.bad : COLORS.dim;
  const val = isPct ? `${Math.round(c*100)}% → ${Math.round(n*100)}%` : `${c}${suffix} → ${n}${suffix}`;
  return { text: `${label}: ${val}${delta}`, color };
}

// Публичный класс-обёртка — совместим со старым вызовом.
export class GearModal {
  constructor(scene, kind, list, activeId, onPick, onClose) {
    if (scene.game.scene.isActive('__GEAR_MODAL__')) {
      const uiScene = scene.game.scene.getScene('__GEAR_MODAL__');
      return uiScene.__publicProxy__;
    }
    scene.game.scene.add('__GEAR_MODAL__', new GearModalOverlayScene(), true, {
      base: scene, kind, list, activeId, onPick, onClose
    });
    return scene.game.scene.getScene('__GEAR_MODAL__').__publicProxy__;
  }
}
export default GearModal;

/* ───────────────────────── Overlay-сцена ───────────────────────── */

class GearModalOverlayScene extends Phaser.Scene {
  constructor(){ super({ key:'__GEAR_MODAL__' }); }
  init(d){
    this.base     = d.base;
    this.kind     = d.kind;
    this.list     = d.list || [];
    this.activeId = d.activeId ?? null;
    this.onPick   = d.onPick;
    this.onClose  = d.onClose;
    this.__publicProxy__ = { close: () => this._fadeAndClose() };
  }
  create(){
    // «Жёсткая» блокировка базовой сцены
    this._saved = {
      baseInput:  this.base.input.enabled,
      baseKeys:   this.base.input.keyboard ? this.base.input.keyboard.enabled : undefined,
      uiLock:     this.base.uiLock
    };
    this.base.uiLock = true;
    this.base.input.enabled = false;
    if (this.base.input.keyboard) this.base.input.keyboard.enabled = false;

    this.input.setTopOnly(true);
    this.input.setDefaultCursor('default');

    this.ui = new GearModalUI(this, {
      kind: this.kind, listLegacy: this.list, activeId: this.activeId,
      onPick: (it) => this._equipAndClose(it),
      onClose: () => this._fadeAndClose()
    });

    this._esc = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this._escTick = () => { if (Phaser.Input.Keyboard.JustDown(this._esc)) this._fadeAndClose(); };
    this.events.on('update', this._escTick);
  }
  _equipAndClose(it){ try{ this.onPick && this.onPick(it); }finally{ this._fadeAndClose(); } }
  _fadeAndClose(){
    if (this._closing) return;
    this._closing = true;
    this.tweens.add({
      targets: this.ui.root, alpha:0, scale:0.98, duration:130, ease:'Cubic.In',
      onComplete: () => this._destroySelf()
    });
  }
  _destroySelf(){
    try{
      this.base.input.enabled = !!this._saved.baseInput;
      if (this.base.input.keyboard && this._saved.baseKeys !== undefined) {
        this.base.input.keyboard.enabled = !!this._saved.baseKeys;
      }
      this.base.uiLock = !!this._saved.uiLock;
    }catch{}
    try{ this.events.off('update', this._escTick); }catch{}
    try{ this.ui?.destroy?.(); }catch{}
    try{ this.onClose && this.onClose(); }catch{}
    this.game.scene.remove(this); // убрать overlay-сцену
  }
}

/* ───────────────────────── Внутренний UI ───────────────────────── */

class GearModalUI {
  constructor(scene, { kind, listLegacy, activeId, onPick, onClose }){
    this.s = scene;
    this.killed = false;

    const mem = keep.get();
    this.kind        = kind || mem.lastCat || 'rod';
    this.listLegacy  = listLegacy || [];
    this.activeId    = activeId ?? null;
    this.onPick      = onPick;
    this.onClose     = onClose;

    this.curCat      = this.kind;
    this.curRodType  = mem.lastRodType || 'float';
    this.sortMode    = mem.sortMode || 'power';
    this.scrollY     = 0;
    this._lastSelByCat    = mem.lastSelByCat || {};
    this._lastScrollByCat = mem.lastScrollByCat || {};

    this.grid = { cols:4, cell:124, gap:12, innerH:0, viewH:0 };

    this.root = this.s.add.container(0,0).setDepth(Z_BASE).setScrollFactor?.(0);
    this._build();
    this._layout();
    this._refreshGrid();
    this._updateRightPanel(null);

    this.root.setAlpha(0).setScale(0.98);
    this.s.tweens.add({ targets:this.root, alpha:1, scale:1, duration:140, ease:'Cubic.Out' });

    this.s.time.delayedCall(0, () => { if (!this.killed){ this._layout(); this._layoutGrid(); this._updateScrollbar(); } });

    this._onResize = () => { if (!this.killed){ this._layout(); this._layoutGrid(); this._updateScrollbar(); } };
    this.s.scale.on('resize', this._onResize);
  }

  /* ───────────── BUILD ───────────── */

  _build(){
    const s = this.s, W = s.scale.width, H = s.scale.height;

    // Оверлей (интерактивный, но ниже остальных интерактивов)
    this.overlay = s.add.rectangle(0,0,W,H,0x000000,0.65)
      .setOrigin(0,0).setDepth(Z_BASE).setScrollFactor(0)
      .setInteractive(new Phaser.Geom.Rectangle(0,0,W,H), Phaser.Geom.Rectangle.Contains);
    this.overlay.on('pointerdown', () => this._fadeAndClose());
    this.root.add(this.overlay);

    // Подложка панели
    this.panelGlow = s.add.rectangle(0,0,1000,620,COLORS.accent,0.06)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(Z_BASE+1).setScrollFactor(0);
    this.panel = s.add.graphics().setDepth(Z_BASE+2);
    this.root.add(this.panelGlow);
    this.root.add(this.panel);

    // Заголовок / закрыть
    this.title = s.add.text(0,0,'Рюкзак',{ fontFamily:FNT, fontSize:'26px', color:COLORS.text })
      .setOrigin(0,0).setDepth(Z_BASE+3);
    this.btnClose = this._mkIconButton('✕', () => this._fadeAndClose());
    this.btnClose.container.setDepth(Z_BASE+3);
    this.root.add(this.title);
    this.root.add(this.btnClose.container);

    // Левый столбец
    this.leftCol = s.add.container(0,0).setDepth(Z_BASE+3);
    this.root.add(this.leftCol);
    this._buildCategories();

    // Верхняя панель
    this.topBar = s.add.container(0,0).setDepth(Z_BASE+3);
    this.root.add(this.topBar);
    this._buildTopBar();

    // Грид
    this.gridView    = s.add.container(0,0).setDepth(Z_BASE+3);
    this.gridContent = s.add.container(0,0).setDepth(Z_BASE+4);
    this.gridView.add(this.gridContent);
    this.root.add(this.gridView);

    this.gridMaskGfx = s.add.graphics().setDepth(Z_BASE+2); // не интерактивно
    this.gridMask = this.gridMaskGfx.createGeometryMask();
    this.gridMaskGfx.setVisible(false);
    this.gridView.setMask(this.gridMask);

    // Скроллбар
    this._buildScrollbar();

    // Правая колонка
    this.rightCol = s.add.container(0,0).setDepth(Z_BASE+4);
    this.root.add(this.rightCol);
    this._buildRightPanel();

    // Инпуты
    this._bindScroll();

    // Если пусто — найти первую непустую категорию
    this._refreshGrid();
    if (!this._cards?.length){
      for (const c of CATS.map(c=>c.key)){ this.curCat = c; this._refreshTopBar(); this._refreshGrid(); if (this._cards?.length) break; }
    }
  }

  _mkIconButton(symbol, onClick, w=32, h=32){
    const s = this.s;
    const c = s.add.container(0,0);
    const g = s.add.graphics();
    g.lineStyle(2,0xffffff,0.18).strokeRoundedRect(0,0,w,h,8);
    const t = s.add.text(w/2,h/2,symbol,{ fontFamily:FNT, fontSize:'18px', color:COLORS.text }).setOrigin(0.5);

    // ПРОЗРАЧНЫЙ ХИТБОКС НА ВСЮ КНОПКУ
    const hit = s.add.rectangle(w/2,h/2,w,h,0x000000,0)
      .setInteractive({ useHandCursor:true });

    hit.on('pointerover', () => { g.clear(); g.lineStyle(2,COLORS.accent,0.35).strokeRoundedRect(0,0,w,h,8); });
    hit.on('pointerout',  () => { g.clear(); g.lineStyle(2,0xffffff,0.18).strokeRoundedRect(0,0,w,h,8); });
    hit.on('pointerdown', onClick);

    c.add([g,t,hit]); c.setSize(w,h);
    return { container:c, g, t, hit, w, h };
  }

  _buildCategories(){
    const s = this.s;
    const makeBtn = (cat) => {
      const w = 168, h = 44; // Чуть короче по ширине для явного зазора справа
      const cont = s.add.container(0,0);
      const g = s.add.graphics();
      g.fillStyle(0x1b2233,0.98).fillRoundedRect(0,0,w,h,10);
      g.lineStyle(2,0xffffff,0.16).strokeRoundedRect(0,0,w,h,10);
      const text = s.add.text(14,h/2,`${cat.icon}  ${cat.label}`,{ fontFamily:FNT, fontSize:'16px', color:'#e4effa' }).setOrigin(0,0.5);

      // ПОЛНОРАЗМЕРНЫЙ ХИТБОКС
      const hit = s.add.rectangle(w/2,h/2,w,h,0x000000,0).setInteractive({ useHandCursor:true });
      hit.on('pointerover', () => g.clear()
        .fillStyle(0x212b40,0.98).fillRoundedRect(0,0,w,h,10)
        .lineStyle(2,0xffffff,0.20).strokeRoundedRect(0,0,w,h,10));
      hit.on('pointerout',  () => g.clear()
        .fillStyle(this.curCat===cat.key?0x2a3a5b:0x1b2233,0.98).fillRoundedRect(0,0,w,h,10)
        .lineStyle(2,0xffffff,this.curCat===cat.key?0.30:0.16).strokeRoundedRect(0,0,w,h,10));
      hit.on('pointerdown', () => {
        this._saveScrollForCat();
        this.curCat = cat.key;
        if (this.curCat!=='rod') this.curRodType = 'float';
        this._restoreScrollForCat();
        this._refreshTopBar(); this._refreshGrid(); this._selectSavedOrActive(); this._updateRightPanel(this._selectedItem||null);
        // подсветка «активной»
        this._catButtons.forEach(btn=>{
          const on = (btn.key===this.curCat);
          btn.g.clear().fillStyle(on?0x2a3a5b:0x1b2233,0.98).fillRoundedRect(0,0,btn.w,btn.h,10)
            .lineStyle(2,0xffffff,on?0.30:0.16).strokeRoundedRect(0,0,btn.w,btn.h,10);
        });
      });

      cont.add([g,text,hit]); cont.setSize(w,h); cont.key = cat.key;
      return { c:cont, g, hit, w, h, key:cat.key };
    };

    this._catButtons = CATS.map(makeBtn);
    this._catButtons.forEach(b => this.leftCol.add(b.c));
  }

  _buildTopBar(){
    const s = this.s;

    // СОРТИРОВКА
    const sortW = 204, sortH = 34;
    const cont = s.add.container(0,0);
    const g = s.add.graphics();
    g.fillStyle(0x1a2030,0.96).fillRoundedRect(0,0,sortW,sortH,8);
    g.lineStyle(2,0xffffff,0.14).strokeRoundedRect(0,0,sortW,sortH,8);
    this.sortLbl = s.add.text(12,sortH/2,'Сортировать: Сила',{ fontFamily:FNT, fontSize:'14px', color:'#dde8ff' }).setOrigin(0,0.5);

    const hit = s.add.rectangle(sortW/2,sortH/2,sortW,sortH,0x000000,0).setInteractive({ useHandCursor:true });
    hit.on('pointerover', () => g.setAlpha(1));
    hit.on('pointerout',  () => g.setAlpha(0.96));
    hit.on('pointerdown', () => {
      this.sortMode = this.sortMode==='power' ? 'name' : this.sortMode==='name' ? 'rarity' : 'power';
      const label = this.sortMode==='power'?'Сила':this.sortMode==='name'?'Название':'Редкость';
      this.sortLbl.setText('Сортировать: '+label);
      this._refreshGrid(); this._selectSavedOrActive(); this._layoutGrid(); this._updateScrollbar();
    });

    cont.add([g,this.sortLbl,hit]); cont.setSize(sortW,sortH);
    this.topBar.add(cont);

    // ТАБЫ УДОЧЕК
    this.rodTabs = ROD_TYPES.map((r)=>{
      const w = 140, h = 28;
      const tab = s.add.container(0,0);
      const tg = s.add.graphics();
      tg.fillStyle(0x202a42,0.96).fillRoundedRect(0,0,w,h,8);
      tg.lineStyle(2,0xffffff,0.12).strokeRoundedRect(0,0,w,h,8);
      const tt = s.add.text(w/2,h/2,r.label,{ fontFamily:FNT, fontSize:'13px', color:'#dfeaff' }).setOrigin(0.5);
      const hit2 = s.add.rectangle(w/2,h/2,w,h,0x000000,0).setInteractive({ useHandCursor:true });
      hit2.on('pointerdown', () => {
        if (this.curCat!=='rod') return;
        this._saveScrollForCat();
        this.curRodType = r.key;
        this._refreshGrid(); this._selectSavedOrActive(); this._restoreScrollForCat();
        this._refreshRodTabs(); this._layoutGrid(); this._updateScrollbar();
      });
      tab.add([tg,tt,hit2]); tab._gfx=tg; tab._txt=tt; tab.key=r.key; tab.setSize(w,h);
      this.topBar.add(tab);
      return tab;
    });

    this._refreshTopBar();
  }

  _buildRightPanel(){
    const s = this.s; const w = 304, h = 464;
    this.rightBg = s.add.graphics();
    const drawRight = () => {
      this.rightBg.clear();
      this.rightBg.fillStyle(0x000000,0.22).fillRoundedRect(0,3,w,h,12);
      this.rightBg.fillStyle(COLORS.glass,0.20).fillRoundedRect(0,0,w,h,12);
      const shineH = Math.max(10,Math.floor(h*0.30));
      this.rightBg.fillStyle(0xffffff,0.06).fillRoundedRect(0,0,w,shineH,12);
      this.rightBg.lineStyle(2,0xffffff,0.14).strokeRoundedRect(0,0,w,h,12);
    };
    drawRight(); this.rightCol.add(this.rightBg);

    const common = { fontFamily:FNT, color:COLORS.dim, fontSize:'14px' };
    this.rightTitle = s.add.text(0,0,'Предмет',{ ...common, fontSize:18, color:COLORS.text }).setOrigin(0,0);
    this.rightIcon  = s.add.text(0,0,'🎒',{ ...common, fontSize:42, color:'#ffffff' }).setOrigin(0.5,0);
    this.statTextA  = s.add.text(0,0,'',{ ...common, lineSpacing:4 }).setOrigin(0,0);
    this.statTextB  = s.add.text(0,0,'',{ ...common, lineSpacing:4 }).setOrigin(0,0);
    this.statTextC  = s.add.text(0,0,'',{ ...common, lineSpacing:4, color:'#a7b6cc' }).setOrigin(0,0);
    this.flavor     = s.add.text(0,0,'',{ fontFamily:FNT, fontSize:'13px', color:'#98a8bd', wordWrap:{ width:w-40, useAdvancedWrap:true }, lineSpacing:2 }).setOrigin(0,0);
    this.rightCol.add([this.rightTitle,this.rightIcon,this.statTextA,this.statTextB,this.statTextC,this.flavor]);

    // Кнопка «Экипировать» — хитбокс на всю ширину
    const btnW = w - 40, btnH = 40;
    this.btnEquip = s.add.container(0,0);
    const bg = s.add.graphics();
    const redraw = (hover=false) => {
      bg.clear();
      bg.fillStyle(COLORS.accent, hover?0.95:1).fillRoundedRect(0,0,btnW,btnH,10);
      bg.lineStyle(2,0xffffff,0.18).strokeRoundedRect(0,0,btnW,btnH,10);
    };
    redraw();
    const label = s.add.text(btnW/2,btnH/2,'Экипировать',{ fontFamily:FNT, fontSize:'16px', color:'#ffffff' }).setOrigin(0.5);
    const hit = s.add.rectangle(btnW/2,btnH/2,btnW,btnH,0x000000,0).setInteractive({ useHandCursor:true });
    hit.on('pointerover', () => redraw(true));
    hit.on('pointerout',  () => redraw(false));
    hit.on('pointerdown', () => this._equipSelected());
    this.btnEquip.add([bg,label,hit]);
    this.rightCol.add(this.btnEquip);

    this.selected = null;
    this._selectedItem = null;
    this._redrawRight = () => redraw(false);
  }

  _buildScrollbar(){
    const s = this.s;
    this.scrollBar = s.add.container(0,0).setDepth(Z_BASE+5);
    this.gridView.add(this.scrollBar);

    this.scrollTrack = s.add.graphics();
    this.scrollThumb = s.add.graphics();
    this.scrollBar.add([this.scrollTrack,this.scrollThumb]);

    // ВНИМАНИЕ: хитзона только внутри gridView (ребёнок gridView)
    this.scrollHit = s.add.rectangle(3,0,6,100,0x000000,0).setOrigin(0,0)
      .setInteractive({ useHandCursor:true });
    this.scrollBar.add(this.scrollHit);

    this._sbDrag = { active:false, anchorY:0, anchorScroll:0 };
    this.scrollHit.on('pointerdown',(p)=>{ this._sbDrag.active=true; this._sbDrag.anchorY=p.worldY; this._sbDrag.anchorScroll=this.scrollY; this.s.input.setDefaultCursor('ns-resize'); });
    const stopDrag = ()=>{ this._sbDrag.active=false; this.s.input.setDefaultCursor('default'); };
    this.scrollHit.on('pointerup',stopDrag);
    this.scrollHit.on('pointerout',stopDrag);
    this.scrollHit.on('pointermove',(p)=>{
      if(!this._sbDrag.active) return;
      const { viewH, innerH } = this.grid; if (innerH <= viewH+1) return;
      const trackH=viewH, thumbH=Math.max(24,Math.round((viewH/innerH)*trackH)), travel=trackH-thumbH; if(travel<=0) return;
      const dyPx=p.worldY - this._sbDrag.anchorY;
      const dyScroll=(dyPx/travel)*(innerH-viewH);
      this.scrollY = clamp(this._sbDrag.anchorScroll + dyScroll, 0, innerH - viewH);
      this._layoutGrid(); this._updateScrollbar(true);
    });

    this.scrollBar.setVisible(false).setAlpha(0);
  }

  /* ───────────── LAYOUT ───────────── */

  _layout(){
    const s=this.s, W=s.scale.width, H=s.scale.height;
    const PAD=20, leftW=180;

    const PW = clamp(Math.floor(W-120), 860, 1180);
    const PH = clamp(Math.floor(H-120), 540, 700);

    this.panelGlow.setSize(PW+22,PH+22).setPosition(W/2,H/2);

    this.panel.clear();
    this.panel.fillStyle(0x000000,0.22).fillRoundedRect(W/2-PW/2, H/2-PH/2+3, PW, PH, 14);
    this.panel.fillStyle(COLORS.glass,0.20).fillRoundedRect(W/2-PW/2, H/2-PH/2, PW, PH, 14);
    this.panel.fillStyle(0xffffff,0.06).fillRoundedRect(W/2-PW/2, H/2-PH/2, PW, Math.max(10,Math.floor(PH*0.25)), 14);
    this.panel.lineStyle(2,0xffffff,0.14).strokeRoundedRect(W/2-PW/2, H/2-PH/2, PW, PH, 14);

    this.title.setPosition(W/2-PW/2+PAD, H/2-PH/2+PAD);
    this.btnClose.container.setPosition(W/2+PW/2-PAD-this.btnClose.w, H/2-PH/2+PAD-2);

    // Левый столбец (кнопки точно помещаются в leftW=180, ширина кнопки 168)
    const leftX = W/2 - PW/2 + PAD;
    const leftY = H/2 - PH/2 + 58;
    this.leftCol.setPosition(leftX,leftY);
    let y=0; this._catButtons.forEach(b=>{ b.c.setPosition(0,y); y += b.h + 10; });

    // Верхняя панель
    const topX = leftX + leftW + PAD;
    const topW = PW - leftW - PAD*3 - 304; // минус правая колонка
    const topY = H/2 - PH/2 + 58;
    this.topBar.setPosition(topX, topY);

    // Табам место
    let tabX = 214;
    (this.rodTabs || []).forEach(t => { t.setPosition(tabX,3); tabX += (t.width + 8); });

    // Грид
    const gridX=topX, gridY=topY+42, gridW=topW, gridH=PH-42-58-PAD;
    this.gridView.setPosition(gridX,gridY);
    this.gridMaskGfx.clear().fillStyle(0xffffff,1).fillRect(gridX,gridY,gridW,gridH);
    this.grid.viewH = gridH;
    // важно: интерактив ровно по ширине/высоте
    this.gridView.removeInteractive?.();
    this.gridView.setSize(gridW,gridH).setInteractive(
      new Phaser.Geom.Rectangle(0,0,gridW,gridH),
      Phaser.Geom.Rectangle.Contains
    );

    const cell = clamp(Math.floor((gridW+12)/124)*124 - 12, 116, 160);
    const cols = Math.max(3, Math.floor((gridW+12)/(cell+12)));
    this.grid.cols = cols; this.grid.cell = clamp(cell,116,160); this.grid.gap=12;

    // Правая колонка
    const rightW=304, rightH=Math.min(480,gridH);
    const rightX=W/2+PW/2-PAD-rightW, rightY=gridY;
    this.rightCol.setPosition(rightX,rightY);
    this._redrawRight?.();
    this.rightTitle.setPosition(PAD,PAD);
    this.rightIcon.setPosition(rightW/2, this.rightTitle.y+30);
    this.statTextA.setPosition(PAD, this.rightIcon.y+56);
    this.statTextB.setPosition(PAD, this.statTextA.y+this.statTextA.height+8);
    this.statTextC.setPosition(PAD, this.statTextB.y+this.statTextB.height+6);
    this.flavor.setWordWrapWidth(rightW-2*PAD);
    this.flavor.setPosition(PAD, this.statTextC.y + this.statTextC.height + 10);
    this.btnEquip.setPosition(PAD, rightH - PAD - 40);

    // Скроллбар чётко внутри gridView
    this.scrollBar.setPosition(this.gridView.width - 9, 0);
    this.scrollHit.setSize(6, this.grid.viewH).setPosition(3,0);

    this._layoutGrid();
    this._updateScrollbar();
  }

  _layoutGrid(){
    const { cols, cell, gap } = this.grid;
    const cards = this._cards || [];
    cards.forEach((c,i)=>{
      const col=i%cols, row=Math.floor(i/cols);
      const x=col*(cell+gap), y=row*(cell+gap);
      c.container.setPosition(x, y - this.scrollY);
    });
    const rows = Math.ceil(cards.length / Math.max(cols,1));
    const contentH = rows * (cell + gap) - gap;
    this.grid.innerH = Math.max(0, contentH);
  }

  _refreshTopBar(){
    const onRod = this.curCat==='rod';
    (this.rodTabs||[]).forEach(t=>t.setVisible(onRod));
    if (onRod) this._refreshRodTabs();
    const label = this.sortMode==='power'?'Сила':this.sortMode==='name'?'Название':'Редкость';
    this.sortLbl?.setText('Сортировать: '+label);
  }
  _refreshRodTabs(){
    (this.rodTabs||[]).forEach(t=>{
      const on = (t.key===this.curRodType);
      t._gfx.clear();
      t._gfx.fillStyle(on?0x2a3a5b:0x202a42,0.96).fillRoundedRect(0,0,t.width,t.height,8);
      t._gfx.lineStyle(2,0xffffff,on?0.28:0.12).strokeRoundedRect(0,0,t.width,t.height,8);
      t._txt.setColor(on?'#ffffff':'#dfeaff');
    });
  }

  /* ───────────── DATA / GRID ───────────── */

  _buildListFor(cat){
    const s=this.s, inv=s.base?.inventory || s.inventory || {};
    const own=(k)=>(inv[k+'s']||[]).map(id=>this._defById(k,id)).filter(Boolean);
    if (cat===this.kind && this.listLegacy?.length) return this.listLegacy.map(x=>({ ...x, _kind:cat }));
    switch(cat){
      case 'rod':  return own('rod').map(x=>({ ...x, _kind:'rod', _rodType:(x.type||'float') }));
      case 'reel': return own('reel').map(x=>({ ...x, _kind:'reel' }));
      case 'line': return own('line').map(x=>({ ...x, _kind:'line' }));
      case 'hook': return own('hook').map(x=>({ ...x, _kind:'hook' }));
      case 'bait': { const bag=inv.bait||{}; return Object.keys(bag).map(id=>({ id, name:id, _kind:'bait', count:bag[id]|0, icon:'🪱' })); }
      default: return [];
    }
  }
  _defById(kind,id){ const arr=GearDB[kind+'s']||[]; return arr.find(x=>x.id===id)||null; }
  _powerOf(it){
    switch (it._kind){
      case 'rod':
      case 'line': return it.capKg||0;
      case 'reel': return (it.pullBoost||1)*100;
      case 'hook': return (it.control||1)*100;
      case 'bait': return (it.count||0);
      default: return 0;
    }
  }

  _refreshGrid(){
    const all=this._buildListFor(this.curCat);
    const filtered=(this.curCat==='rod') ? all.filter(x=>(x._rodType||'float')===this.curRodType) : all;

    let items=filtered.slice();
    if (this.sortMode==='name') items.sort((a,b)=>(a.name||'').localeCompare(b.name||''));
    else if (this.sortMode==='rarity') items.sort((a,b)=>((b.rarity||0)-(a.rarity||0)) || (this._powerOf(b)-this._powerOf(a)));
    else items.sort((a,b)=>this._powerOf(b)-this._powerOf(a));

    this._destroyCards();
    this._cards = items.map(it=>this._makeCard(it));
    this._cards.forEach(c=>this.gridContent.add(c.container));

    this.gridContent.setPosition(0,0);
    this._restoreScrollForCat();
    this._layoutGrid();

    if (!this._cards.length){
      if (!this._emptyNote){
        this._emptyNote=this.s.add.text(0,0,'Здесь пока пусто',{ fontFamily:FNT, fontSize:'16px', color:COLORS.note }).setOrigin(0.5);
        this.gridView.add(this._emptyNote);
      }
      this._emptyNote.setPosition(Math.floor((this.gridView.width||400)/2), Math.floor((this.grid.viewH||200)/2));
    } else if (this._emptyNote){ this._emptyNote.destroy(); this._emptyNote=null; }

    this._updateScrollbar();
  }

  _makeCard(it){
    const s=this.s, w=this.grid.cell, h=this.grid.cell;
    const g=s.add.graphics();
    g.fillStyle(COLORS.card,0.96).fillRoundedRect(0,0,w,h,12);
    g.lineStyle(2,0xffffff,0.10).strokeRoundedRect(0,0,w,h,12);

    const icon=this._iconNodeFor(it); icon.setOrigin(0.5,0).setPosition(w/2,10);
    const name=s.add.text(w/2,56,it.name||it.id||'—',{ fontFamily:FNT, fontSize:'13px', color:COLORS.text, align:'center', wordWrap:{ width:w-16 } }).setOrigin(0.5,0);
    const sub=s.add.text(w/2,h-30,this._subtitleFor(it),{ fontFamily:FNT, fontSize:'12px', color:COLORS.sub }).setOrigin(0.5,0);

    const isActive = (it.id && this._activeIdForKind(it._kind)===it.id);
    if (isActive) g.lineStyle(2,COLORS.accent,0.55).strokeRoundedRect(0,0,w,h,12);
    if (it.rarity!=null){
      const col = it.rarity>=4?0xffd166:it.rarity>=3?0x6ee7b7:0xffffff;
      g.lineStyle(2,col,0.18).strokeRoundedRect(0,0,w,h,12);
    }

    const c=s.add.container(0,0,[g,icon,name,sub]); c.setSize(w,h);

    // ПОЛНОРАЗМЕРНЫЙ ХИТБОКС КАРТОЧКИ
    const hit=s.add.rectangle(w/2,h/2,w,h,0x000000,0).setInteractive({ useHandCursor:true });
    hit.on('pointerover', ()=>{ g.setAlpha(1); g.lineStyle(2,COLORS.accent,0.22).strokeRoundedRect(0,0,w,h,12); });
    hit.on('pointerout',  ()=>{ g.setAlpha(0.98); g.lineStyle(2,0xffffff,0.10).strokeRoundedRect(0,0,w,h,12); });
    hit.on('pointerdown', (p)=>{
      this._lastDownTs=p.time;
      this._selectCardByItem(it);
      this._cards.forEach(k=>{ k._selected=false; k._gfx.lineStyle(2,0xffffff,0.10).strokeRoundedRect(0,0,k.w,k.h,12); });
      g.lineStyle(2,0x6bc1ff,0.5).strokeRoundedRect(0,0,w,h,12);
      card._selected=true;
    });
    hit.on('pointerup', (p)=>{ if (this._lastDownTs && (p.time - this._lastDownTs) < 300) this._equipSelected(); });

    c.add(hit);

    const card={ container:c, _gfx:g, w,h, it, _selected:false, _name:name };
    return card;
  }

  _iconNodeFor(it){
    const s=this.s, tryKeys=[];
    if (it.iconKey) tryKeys.push(it.iconKey);
    tryKeys.push(`gear/${it.id}`,`icon_${it.id}`,`icon_${it._kind}`,`${it._kind}_icon`);
    const key=tryKeys.find(k=>s.textures.exists(k));
    if (key){
      const img=s.add.image(0,0,key); const max=34; const sc=Math.min(max/(img.width||max), max/(img.height||max)); img.setScale(sc); return img;
    }
    const emoji = it._kind==='rod'?'🎣' : it._kind==='reel'?'🎛️' : it._kind==='line'?'🧵' : it._kind==='hook'?'🪝' : it._kind==='bait'?(it.icon||'🪱'):'📦';
    return s.add.text(0,0,emoji,{ fontFamily:FNT, fontSize:'34px', color:'#ffffff' });
  }

  _destroyCards(){ if (!this._cards) return; this._cards.forEach(c=>c.container.destroy()); this._cards=null; }
  _subtitleFor(it){
    switch (it._kind){
      case 'rod':  return `Прочность: ${fmtKg(it.capKg)}`;
      case 'line': return `Прочность: ${fmtKg(it.capKg)}`;
      case 'reel': return `Тяга: ${fmtPct(it.pullBoost)}`;
      case 'hook': return `Контроль: ${fmtPct(it.control)}`;
      case 'bait': return `× ${it.count|0}`;
      default: return '';
    }
  }
  _activeIdForKind(k){ const g=(this.s.base?.gear || this.s.gear || {}); return g[k]?.id ?? null; }

  _selectSavedOrActive(){
    const cat=this.curCat, saved=this._lastSelByCat?.[cat] ?? null, target=saved || (this.activeId ?? null);
    if (!this._cards?.length){ this._selectedItem=null; return; }
    if (!target){ this._selectedItem=null; this._updateRightPanel(null); return; }
    const idx=this._cards.findIndex(c=>c.it.id===target);
    if (idx>=0){
      this._cards.forEach(c=>{ c._selected=false; c._gfx.lineStyle(2,0xffffff,0.10).strokeRoundedRect(0,0,c.w,c.h,12); });
      const card=this._cards[idx]; card._selected=true;
      card._gfx.lineStyle(2,0x6bc1ff,0.5).strokeRoundedRect(0,0,card.w,card.h,12);
      this._selectedItem=card.it; this._updateRightPanel(card.it); this._ensureVisibleIndex(idx);
    }else{ this._selectedItem=null; this._updateRightPanel(null); }
  }
  _selectCardByItem(it){ this._selectedItem=it||null; if (it?.id) this._lastSelByCat[this.curCat]=it.id; this._updateRightPanel(it); }
  _ensureVisibleIndex(idx){
    const { cols, cell, gap, viewH } = this.grid;
    const row=Math.floor(idx/Math.max(1,cols)), yTop=row*(cell+gap), yBot=yTop+cell;
    let need=this.scrollY; if (yTop<this.scrollY) need=yTop; if (yBot - this.scrollY > viewH) need=yBot - viewH;
    const maxY=Math.max(0,this.grid.innerH - viewH), newY=clamp(need,0,maxY);
    if (newY!==this.scrollY){ this.scrollY=newY; this._layoutGrid(); this._updateScrollbar(); }
  }

  /* ───────────── RIGHT PANEL ───────────── */

  _updateRightPanel(it){
    this.selected=it||null;
    if (!it){
      this.rightTitle.setText('Предмет');
      this.rightIcon.setText('🎒');
      this.statTextA.setText('Выберите предмет слева').setColor(COLORS.dim);
      this.statTextB.setText(''); this.statTextC.setText(''); this.flavor.setText('');
      this._setEquipEnabled(false);
      return;
    }
    this.rightTitle.setText(it.name || it.id || 'Предмет');
    this.rightIcon.setText(this._iconTextFor(it));
    this.flavor.setText(this._flavorFor(it));

    const cur=(this.s.base?.gear || this.s.gear || {})[it._kind] || null;

    const a = (() => {
      if (it._kind==='rod' || it._kind==='line'){ const d=statDiffText('Прочность',cur?.capKg??0,it.capKg??0,' кг'); return { txt:d.text, col:d.color }; }
      if (it._kind==='reel'){ const d=statDiffText('Тяга',cur?.pullBoost??1,it.pullBoost??1,'pct'); return { txt:d.text, col:d.color }; }
      if (it._kind==='hook'){ const d=statDiffText('Контроль',cur?.control??1,it.control??1,'pct'); return { txt:d.text, col:d.color }; }
      if (it._kind==='bait'){ const curV=(this.s.base?.inventory?.bait?.[it.id]|0)??0; const newV=it.count|0; return { txt:`В наличии: ${curV} → ${newV}`, col:COLORS.dim }; }
      return { txt:'', col:COLORS.dim };
    })();
    const b = (() => {
      if (it._kind==='rod'){ const type=it.type||this.curRodType||'float'; return { txt:`Тип: ${type==='float'?'Поплавочная':type==='spin'?'Спиннинг':'Донная'}`, col:COLORS.dim }; }
      if (it._kind==='line') return { txt:`Материал: ${it.material||'—'}`, col:COLORS.dim };
      if (it._kind==='reel') return { txt:`Модель: ${it.id||'—'}`, col:COLORS.dim };
      if (it._kind==='hook') return { txt:`Размер: ${it.size||'—'}`, col:COLORS.dim };
      if (it._kind==='bait') return { txt:`Приманка: ${it.name||it.id}`, col:COLORS.dim };
      return { txt:'', col:COLORS.dim };
    })();
    const c = { txt: it.rarity!=null ? `Редкость: ${it.rarity}` : '', col:'#a7b6cc' };

    this.statTextA.setText(a.txt).setColor(a.col);
    this.statTextB.setText(b.txt).setColor(b.col);
    this.statTextC.setText(c.txt).setColor(c.col);

    this.btnEquip.list?.[1]?.setText(it._kind==='bait' ? 'Сделать активной' : 'Экипировать'); // label
    this._setEquipEnabled(true);
  }

  _iconTextFor(it){ return it._kind==='rod'?'🎣':it._kind==='reel'?'🎛️':it._kind==='line'?'🧵':it._kind==='hook'?'🪝':it._kind==='bait'?(it.icon||'🪱'):'📦'; }
  _flavorFor(it){
    switch (it?._kind){
      case 'rod':  return 'Удочка — главный лимитер по «весу». Подбирай под ожидаемую рыбу.';
      case 'reel': return 'Катушка ускоряет подтяжку и задаёт темп.';
      case 'line': return 'Леска — вторая «прочность» снасти: рвётся при перегрузе.';
      case 'hook': return 'Контроль крючка снижает сходы и улучшает подсечку.';
      case 'bait': return 'Наживка влияет на шанс клюнуть определённым видам.';
      default: return '';
    }
  }
  _setEquipEnabled(on){
    const bg=this.btnEquip.list?.[0], label=this.btnEquip.list?.[1];
    bg?.setAlpha(on?1:0.6); label?.setAlpha(on?1:0.6);
    const hit=this.btnEquip.list?.[2]; if (hit?.input) hit.input.enabled=!!on;
  }
  _equipSelected(){
    const it=this.selected||this._selectedItem; if(!it) return;
    if (it._kind==='bait'){
      const base=this.s.base||this.s, bag=base.inventory?.bait || {}, has=(bag[it.id]|0)>0;
      if (!has){ base.showToast?.('Нет в наличии'); return; }
      base.activeBaitId=it.id; base.gear=base.gear||{}; base.gear.inv=base.gear.inv||{};
      base.gear.inv.bait=bag[it.id]|0; base.slots?.update(base.gear);
      base.showToast?.(`Наживка: ${it.name||it.id}`); base.commitState?.(); return;
    }
    try{ this.onPick && this.onPick(it); }finally{ this._fadeAndClose(); }
  }

  /* ───────────── INPUT / SCROLL ───────────── */

  _bindScroll(){
    const s=this.s;
    this._wheelHandler = (_0,_1,_2,dy)=>{ this._scrollBy(dy*0.8); };
    s.input.on('wheel', this._wheelHandler);

    this.gridDrag={ active:false, lastY:0 };
    // отдельный ХИТБОКС ГРИДА: вся area gridView уже интерактивная, используем её
    this.gridView.on('pointerdown',(p)=>{ this.gridDrag.active=true; this.gridDrag.lastY=p.worldY; s.input.setDefaultCursor('grabbing'); });
    this.gridView.on('pointermove',(p)=>{ if(!this.gridDrag.active) return; const dy=(p.worldY - this.gridDrag.lastY); this.gridDrag.lastY=p.worldY; this._scrollBy(-dy); });
    const stop=()=>{ this.gridDrag.active=false; s.input.setDefaultCursor('default'); };
    this.gridView.on('pointerup',stop); this.gridView.on('pointerout',stop);

    // Клавиатура
    this._keyEnter = s.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER);
    this._keyLeft  = s.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT);
    this._keyRight = s.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this._keyUp    = s.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP);
    this._keyDown  = s.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN);

    this._kbUpdate = ()=>{
      if (Phaser.Input.Keyboard.JustDown(this._keyEnter)) { this._equipSelected(); return; }
      if (!this._cards?.length) return;
      const cols=this.grid.cols; let idx=this._cards.findIndex(c=>c._selected); if (idx<0) idx=0;
      const move=(d)=>{ let ni=Phaser.Math.Clamp(idx+d,0,this._cards.length-1); const card=this._cards[ni];
        this._cards.forEach(c=>{ c._selected=false; c._gfx.lineStyle(2,0xffffff,0.10).strokeRoundedRect(0,0,c.w,c.h,12); });
        card._selected=true; card._gfx.lineStyle(2,0x6bc1ff,0.5).strokeRoundedRect(0,0,card.w,card.h,12);
        this._selectCardByItem(card.it); this._ensureVisibleIndex(ni);
      };
      if (Phaser.Input.Keyboard.JustDown(this._keyLeft))  move(-1);
      if (Phaser.Input.Keyboard.JustDown(this._keyRight)) move(+1);
      if (Phaser.Input.Keyboard.JustDown(this._keyUp))    move(-cols);
      if (Phaser.Input.Keyboard.JustDown(this._keyDown))  move(+cols);
    };
    s.events.on('update', this._kbUpdate);
  }

  _scrollBy(dy){
    if (!this._cards) return;
    const { viewH }=this.grid, maxY=Math.max(0,this.grid.innerH - viewH);
    this._velY=(this._velY||0)+dy*0.25;
    const step=()=>{
      if (this.killed) return;
      this._velY*=0.88;
      if (Math.abs(this._velY)<0.2){ this._velY=0; return; }
      this.scrollY=clamp(this.scrollY+this._velY,0,maxY);
      this._layoutGrid(); this._updateScrollbar(true);
      this.s.time.delayedCall(16, step);
    };
    step();
  }

  _updateScrollbar(showNow=false){
    const { viewH, innerH }=this.grid;
    const visible=innerH>viewH+1;
    if (!visible){
      if (this.scrollBar.visible) this.s.tweens.add({ targets:this.scrollBar, alpha:0, duration:120, onComplete:()=>this.scrollBar.setVisible(false) });
      return;
    }
    if (!this.scrollBar.visible){ this.scrollBar.setVisible(true).setAlpha(0); this.s.tweens.add({ targets:this.scrollBar, alpha:1, duration:120 }); }
    if (showNow) this.scrollBar.setAlpha(1);

    const trackW=6, trackH=viewH;
    this.scrollTrack.clear().fillStyle(0xffffff,0.08).fillRoundedRect(0,0,trackW,trackH,3);

    const thumbH=Math.max(24,Math.round((viewH/innerH)*trackH));
    const maxTravel=trackH-thumbH, ratio=clamp(this.scrollY/(innerH-viewH),0,1), thumbY=Math.round(ratio*maxTravel);

    this.scrollThumb.clear().fillStyle(COLORS.accent,0.75).fillRoundedRect(0,thumbY,trackW,thumbH,3);
    this.scrollHit.setSize(trackW, trackH);
  }

  _saveScrollForCat(){ this._lastScrollByCat[this.curCat]=this.scrollY|0; }
  _restoreScrollForCat(){
    const y=(this._lastScrollByCat?.[this.curCat]|0)??0, maxY=Math.max(0,this.grid.innerH - this.grid.viewH);
    this.scrollY=clamp(y,0,maxY);
  }

  /* ───────────── CLOSE / DESTROY ───────────── */

  _refreshRodTabs(){} // переопределяется выше; оставлено для читабельности

  _fadeAndClose(){
    if (this._fading) return; this._fading=true;
    this.s.tweens.add({ targets:this.root, alpha:0, scale:0.98, duration:120, ease:'Cubic.In', onComplete:()=>this.close() });
  }
  close(){
    if (this.killed) return; this.killed=true;
    keep.set({ lastCat:this.curCat, lastRodType:this.curRodType, sortMode:this.sortMode, lastSelByCat:this._lastSelByCat, lastScrollByCat:this._lastScrollByCat });

    try{ this.s.tweens.killTweensOf(this.root); }catch{}
    try{ this.gridView?.clearMask(true); }catch{}

    try{ this._destroyCards(); }catch{}
    try{ this.overlay?.destroy(); }catch{}
    try{ this.panelGlow?.destroy(); }catch{}
    try{ this.panel?.destroy(); }catch{}
    try{ this.title?.destroy(); }catch{}
    try{ this.btnClose?.container?.destroy(); }catch{}
    try{ this.leftCol?.destroy(); }catch{}
    try{ this.topBar?.destroy(); }catch{}
    try{ this.gridMaskGfx?.destroy(); }catch{}
    try{ this.gridView?.destroy(); }catch{}
    try{ this.rightCol?.destroy(); }catch{}
    try{ this.scrollBar?.destroy(); }catch{}
    try{ this._emptyNote?.destroy(); }catch{}
    try{ this.root?.destroy(); }catch{}

    try{ this.s.scale.off('resize', this._onResize); }catch{}
    try{ this.s.input.off('wheel', this._wheelHandler); }catch{}
    try{ this.s.events.off('update', this._kbUpdate); }catch{}

    try{ this.onClose && this.onClose(); }catch{}
  }

  destroy(){ this.close(); }
}
