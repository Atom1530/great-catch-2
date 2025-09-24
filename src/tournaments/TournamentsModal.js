// src/tournaments/TournamentsModal.js
//
// NIGHT HUD v3 — LEVEL 1v1 (grid layout, wrapped chips, sticky footer)
// — Чёткая сетка: слева секция «Настройки», справа «Предпросмотр».
// — Чипы переносятся по строкам, больше не выступают за края.
// — Футер — отдельная тёмная полоса внутри модалки, кнопки всегда внутри.
// — Акцент уровня красит CTA и числа. ES2018, без ?. и ??.
//
import UI from '../ui/theme.js';
import { ModalHost } from '../ui/ModalHost.js';
import { DEFAULTS } from './TournamentTypes.js';

function Z(){ try{ return (UI && UI.z && UI.z.modal) || 2000; } catch(e){ return 2000; } }
function nf(n){ try{ return new Intl.NumberFormat('ru-RU').format(n|0); } catch(e){ return String(n|0); } }

var THEME = {
  panel: 0x0f1522, panelA: 0.95,
  stroke: 0xffffff, strokeA: 0.12,
  bevelA: 0.035,
  txtMain: '#eaf2ff', txtSoft: '#cfe3ff', txtDim:'#93a1b8', txtWarn:'#ffb3b3',
  chipIdle:0x151c2e, chipHover:0x1a2338, chipActive:0x2b6be6,
  card:0x121a28, cardA:0.98,
  footer:0x101725, footerA:0.98
};

var LEVELS = [
  { id:'rookie',  name:'Новичок',  icon:'🐣', color:0x93f5b9, durationSec:60,  matchTimeoutSec:10, target:'Простые виды, 0.5–1 кг' },
  { id:'casual',  name:'Любитель', icon:'🎣', color:0x90caf9, durationSec:120, matchTimeoutSec:12, target:'Озёра, 1–2 кг' },
  { id:'skilled', name:'Опытный',  icon:'🐟', color:0xffe082, durationSec:180, matchTimeoutSec:12, target:'Реки, 2–4 кг' },
  { id:'pro',     name:'Профи',    icon:'🦈', color:0xffb74d, durationSec:240, matchTimeoutSec:15, target:'Течение, 4–7 кг' },
  { id:'expert',  name:'Эксперт',  icon:'👑', color:0xff8a65, durationSec:300, matchTimeoutSec:15, target:'Редкие трофеи, 7+ кг' }
];

var STAKES = [0,100,500,1000,5000];

export function openTournamentsModal(scene, opts){
  opts = opts || {};
  var host = scene.modals || (scene.modals = new ModalHost(scene, Z()));
  return host.open(function(c, ctrl){ return new LX1v1(scene, c, ctrl, opts); });
}

class LX1v1 {
  constructor(scene, container, ctrl, opts){
    this.s=scene; this.c=container; this.ctrl=ctrl; this.opts=opts||{};

    var saved=this._load()||{};
    this.levelId=saved.levelId||'pro';
    this.stake=(typeof saved.stake==='number')?saved.stake:((DEFAULTS&&DEFAULTS.entryFee)|0)||0;

    this._computeWH();

    // clip
    this.maskG=this.s.add.graphics().setDepth(Z()+1).setScrollFactor(0);
    this.mask=new Phaser.Display.Masks.GeometryMask(this.s,this.maskG);
    this.c.add(this.maskG);

    // root
    this.root=this.s.add.container(0,0).setDepth(Z()+2).setScrollFactor(0);
    this.root.setMask(this.mask);
    this.c.add(this.root);

    // main bg
    this.bg=this.s.add.graphics().setScrollFactor(0); this.root.add(this.bg);

    // header
    this._buildHeader();

    // LEFT settings card
    this.leftCardBg=this.s.add.graphics(); this.root.add(this.leftCardBg);
    this._buildSettings();

    // RIGHT preview card
    this.preview=this._mkPreviewCard(); this.root.add(this.preview);

    // footer (sticky)
    this.footerBg=this.s.add.graphics(); this.root.add(this.footerBg);
    this._buildFooter();

    // render
    this._layout(); this._paintPanel(); this._updateWallet();
    this._updatePreview(); this._validate(); this._intro();

    // keys
    var K=Phaser.Input.Keyboard.KeyCodes;
    this.keyEnter=this.s.input.keyboard.addKey(K.ENTER);
    this.keyEnter.on('down', this._tryStart, this);

    // 1–5 levels
    var LKS=[K.ONE,K.TWO,K.THREE,K.FOUR,K.FIVE]; this._levelKeys=[];
    for(var i=0;i<LKS.length;i++){ var k=this.s.input.keyboard.addKey(LKS[i]); this._levelKeys.push(k);
      (function(ix,self){ k.on('down', function(){ if(LEVELS[ix]) self._selectLevel(LEVELS[ix].id); });})(i,this);
    }
    // Q/W/E/R/T stakes
    var SK=[K.Q,K.W,K.E,K.R,K.T]; this._stakeKeys=[];
    for(var j=0;j<SK.length;j++){ var kk=this.s.input.keyboard.addKey(SK[j]); this._stakeKeys.push(kk);
      (function(ix,self){ kk.on('down', function(){ if(ix<STAKES.length) self._selectStake(String(STAKES[ix])); });})(j,this);
    }

    this.s.scale.on('resize', this._onResize, this);
    if(this.ctrl&&this.ctrl.onEsc) this.ctrl.onEsc(this.close.bind(this));
  }

  /* ===== header ===== */
  _buildHeader(){
    this.hIco=this.s.add.text(0,0,'🏆',{ fontFamily:'Inter, Arial', fontSize:'22px', color:'#fff' }).setOrigin(0,0.5);
    this.hTitle=this.s.add.text(0,0,'1v1 Турнир',{ fontFamily:'Inter, Arial', fontSize:'20px', color:THEME.txtMain }).setOrigin(0,0.5);
    this.wallet=this._mkWallet();
    this.btnClose=this._mkRoundIcon('✕', this.close.bind(this));
    this.root.add([this.hIco,this.hTitle,this.wallet,this.btnClose]);
  }
  _mkWallet(){
    var wrap=this.s.add.container(0,0);
    function mk(draw){
      var W=120,H=28,R=12,g=this.s.add.graphics();
      g.fillStyle(0x111a28,1).fillRoundedRect(0,0,W,H,R);
      g.lineStyle(2,THEME.stroke,0.10).strokeRoundedRect(0,0,W,H,R);
      var ic=this.s.add.graphics({x:10,y:H/2}); draw(ic,0,0);
      var t=this.s.add.text(34,H/2,'0',{ fontFamily:'Inter, Arial', fontSize:'14px', color:THEME.txtSoft }).setOrigin(0,0.5);
      var c=this.s.add.container(0,0,[g,ic,t]).setSize(W,H); c.txt=t; return c;
    }
    var coin=function(g,x,y){ g.fillStyle(0xf6d463,1).fillCircle(x,y,8); g.lineStyle(2,0xffffff,0.16).strokeCircle(x,y,8); g.fillStyle(0xffffff,0.52).fillCircle(x-2.6,y-2.6,2.1); };
    var star=function(g,x,y){ var R1=8,R2=3.6,pts=[]; for(var i=0;i<10;i++){ var a=-Math.PI/2+i*Math.PI/5; var r=i%2?R2:R1; pts.push({x:x+Math.cos(a)*r,y:y+Math.sin(a)*r}); }
      g.fillStyle(0xffe47a,1).fillPoints(pts,true); g.lineStyle(2,0xffffff,0.16).strokePoints(pts,true); };
    this.walletCoins=mk.call(this,coin); this.walletGold=mk.call(this,star); this.walletGold.x=this.walletCoins.width+10;
    wrap.add([this.walletCoins,this.walletGold]); wrap.setSize(this.walletGold.x+this.walletGold.width,this.walletCoins.height); return wrap;
  }

  /* ===== settings (left card) ===== */
  _buildSettings(){
    var L=(t)=> this.s.add.text(0,0,t,{ fontFamily:'Inter, Arial', fontSize:'14px', color:THEME.txtSoft }).setOrigin(0,0.5);

    // Уровень
    this.lblLevel=L('Уровень');
    var levelItems=[]; for(var i=0;i<LEVELS.length;i++) levelItems.push({ id:LEVELS[i].id, label:LEVELS[i].icon+'  '+LEVELS[i].name, tint:LEVELS[i].color });
    this.rowLevel=this._mkChipRow(levelItems, this.levelId, this._selectLevel.bind(this), true);

    // Ставка
    this.lblStake=L('Ставка');
    var stakeItems=[]; for(var j=0;j<STAKES.length;j++) stakeItems.push({ id:String(STAKES[j]), label:nf(STAKES[j]) });
    this.rowStake=this._mkChipRow(stakeItems, String(this.stake), this._selectStake.bind(this), false);

    this.bankHint=this.s.add.text(0,0,'',{ fontFamily:'Inter, Arial', fontSize:'12px', color:THEME.txtDim }).setOrigin(0,0.5);

    this.root.add([this.lblLevel,this.rowLevel,this.lblStake,this.rowStake,this.bankHint]);
  }

  _mkChipRow(items, activeId, onSelect, colorful){
    var wrap=this.s.add.container(0,0), self=this; wrap._chips=[]; wrap._activeId=String(activeId);
    function mk(it){
      // измеряем подпись
      var tmp=self.s.add.text(0,0,it.label,{ fontFamily:'Inter, Arial', fontSize:'13px' }).setVisible(false);
      var W=Math.max(116, Math.min(192, Math.floor(tmp.width)+28)); var H=32,R=10; tmp.destroy();
      var g=self.s.add.graphics();
      function draw(active,hover){
        g.clear();
        var base=active?THEME.chipActive:(hover?THEME.chipHover:THEME.chipIdle);
        g.fillStyle(base,1).fillRoundedRect(0,0,W,H,R);
        g.lineStyle(2,THEME.stroke,active?0.22:0.10).strokeRoundedRect(0,0,W,H,R);
        g.fillStyle(0xffffff,active?0.07:0.04).fillRoundedRect(2,2,W-4,14,R-6);
        if(colorful&&it.tint&&active) g.lineStyle(2,it.tint,0.38).strokeRoundedRect(1,1,W-2,H-2,R-6);
      }
      var t=self.s.add.text(W/2,H/2,it.label,{ fontFamily:'Inter, Arial', fontSize:'13px', color:THEME.txtMain }).setOrigin(0.5);
      var hit=self.s.add.zone(0,0,W,H).setOrigin(0,0).setInteractive({useHandCursor:true});
      var c=self.s.add.container(0,0,[g,t,hit]).setSize(W,H); c.it=it; c._draw=draw; c._hover=false;
      hit.on('pointerover',function(){ c._hover=true; c._draw(String(it.id)===wrap._activeId,true); });
      hit.on('pointerout', function(){ c._hover=false; c._draw(String(it.id)===wrap._activeId,false); });
      hit.on('pointerdown',function(){ onSelect(it.id); });
      wrap._chips.push(c); wrap.add(c); return c;
    }
    for(var i=0;i<items.length;i++) mk(items[i]);
    this._relayoutChips(wrap, 1); // временно, реальная ширина будет на layout()
    return wrap;
  }

  _relayoutChips(row, maxW){
    // упаковываем по строкам в пределах maxW
    var gap=10, x=0, y=0, lineH=0;
    for(var i=0;i<row._chips.length;i++){
      var c=row._chips[i], W=c.width, H=c.height;
      if(x>0 && x+W>maxW){ x=0; y+=lineH+8; lineH=0; }
      c.setPosition(x,y); x+=W+gap; if(H>lineH) lineH=H;
      c._draw(String(c.it.id)===row._activeId,c._hover);
    }
    row.setSize(maxW, y+lineH);
  }

  _redrawRow(row){ for(var i=0;i<row._chips.length;i++){ var c=row._chips[i]; c._draw(String(c.it.id)===row._activeId,c._hover); } }

  _selectLevel(id){
    this.levelId=id; this.rowLevel._activeId=String(id);
    this._redrawRow(this.rowLevel); this._updatePreview(); this._save(); this._tintPrimary(this.btnStart,this._accent());
  }
  _selectStake(id){
    var v=parseInt(id,10); if(isNaN(v)) v=0; this.stake=v; this.rowStake._activeId=String(v);
    this._redrawRow(this.rowStake); this._updatePreview(); this._validate(); this._save();
  }

  /* ===== preview (right card) ===== */
  _mkPreviewCard(){
    var g=this.s.add.graphics();
    var title=this.s.add.text(0,0,'Предпросмотр',{ fontFamily:'Inter, Arial', fontSize:'15px', color:THEME.txtSoft }).setOrigin(0,0.5);
    function mk(label,big){ return [ this.s.add.text(0,0,label,{ fontFamily:'Inter, Arial', fontSize:'13px', color:THEME.txtDim }).setOrigin(0,0.5),
      this.s.add.text(0,0,'—',{ fontFamily:'Inter, Arial', fontSize:big?'20px':'18px', color:THEME.txtMain }).setOrigin(1,0.5) ]; }
    var a=mk.call(this,'Банк:',true), lblBank=a[0], txtBank=a[1];
    var b=mk.call(this,'Приз победителю:',true), lblPrize=b[0], txtPrize=b[1];
    var c=mk.call(this,'Матч:',false), lblDur=c[0], txtDur=c[1];
    var d=mk.call(this,'Поиск:',false), lblWait=d[0], txtWait=d[1];

    var badgeBg=this.s.add.graphics();
    var badgeTxt=this.s.add.text(0,0,'',{ fontFamily:'Inter, Arial', fontSize:'12px', color:'#0d1321' }).setOrigin(0.5);

    var rulesTitle=this.s.add.text(0,0,'Правила уровня',{ fontFamily:'Inter, Arial', fontSize:'13px', color:THEME.txtDim }).setOrigin(0,0.5);
    var rulesText=this.s.add.text(0,0,'',{ fontFamily:'Inter, Arial', fontSize:'13px', color:THEME.txtSoft, wordWrap:{ width:380 } }).setOrigin(0,0);

    var card=this.s.add.container(0,0,[g,title,lblBank,txtBank,lblPrize,txtPrize,lblDur,txtDur,lblWait,txtWait,badgeBg,badgeTxt,rulesTitle,rulesText]);
    card.bg=g; card.title=title; card.lblBank=lblBank; card.txtBank=txtBank; card.lblPrize=lblPrize; card.txtPrize=txtPrize;
    card.lblDur=lblDur; card.txtDur=txtDur; card.lblWait=lblWait; card.txtWait=txtWait; card.badgeBg=badgeBg; card.badgeTxt=badgeTxt;
    card.rulesTitle=rulesTitle; card.rulesText=rulesText; return card;
  }
  _paintPreview(card,w,h){
    card.bg.clear();
    card.bg.fillStyle(THEME.card, THEME.cardA).fillRoundedRect(0,0,w,h,16);
    card.bg.lineStyle(2,THEME.stroke,0.10).strokeRoundedRect(0,0,w,h,16);
    card.bg.fillStyle(0xffffff,THEME.bevelA).fillRoundedRect(2,2,w-4,46,12);
    card.bg.lineStyle(2,0x3aa3ff,0.06).strokeRoundedRect(2,2,w-4,h-4,14);

    card.title.setPosition(14,18);
    var y=58, step=38, lx=14, rx=w-14;
    card.lblBank.setPosition(lx,y);  card.txtBank.setPosition(rx,y);  y+=step;
    card.lblPrize.setPosition(lx,y); card.txtPrize.setPosition(rx,y); y+=step;
    card.lblDur.setPosition(lx,y);   card.txtDur.setPosition(rx,y);   y+=step;
    card.lblWait.setPosition(lx,y);  card.txtWait.setPosition(rx,y);  y+=step;

    // badge
    var badgeW=132, badgeH=22, R=10;
    card.badgeBg.clear();
    card.badgeBg.fillStyle(0x000000,0.25).fillRoundedRect(w-badgeW-10,10,badgeW,badgeH,R);
    card.badgeBg.lineStyle(2,0xffffff,0.08).strokeRoundedRect(w-badgeW-10,10,badgeW,badgeH,R);
    card.badgeTxt.setPosition(w-badgeW/2-10,10+badgeH/2);

    card.rulesTitle.setPosition(lx,y+4);
    card.rulesText.setPosition(lx,y+26);

    card._W=w; card._H=h;
  }

  _accent(){ var L=this._level(); return L ? L.color : 0x3aa3ff; }
  _level(){ for(var i=0;i<LEVELS.length;i++) if(LEVELS[i].id===this.levelId) return LEVELS[i]; return LEVELS[0]; }

  _updatePreview(){
    var L=this._level(), bank=(this.stake|0)*2, hex=this._accent();
    var css='#'+('000000'+hex.toString(16)).slice(-6);
    this.preview.txtBank.setColor(css); this.preview.txtPrize.setColor(css);
    this.preview.txtBank.setText(nf(bank)); this.preview.txtPrize.setText(nf(bank));
    this.preview.txtDur.setText((L.durationSec|0)+' сек'); this.preview.txtWait.setText((L.matchTimeoutSec|0)+' сек');

    var title=(L.icon||'')+' '+L.name; this.preview.badgeTxt.setText(title);
    var w=Math.max(120, Math.floor(this.preview.badgeTxt.width)+20);
    this.preview.badgeBg.clear();
    this.preview.badgeBg.fillStyle(hex,0.25).fillRoundedRect(this.preview._W-w-10,10,w,22,10);
    this.preview.badgeBg.lineStyle(2,hex,0.35).strokeRoundedRect(this.preview._W-w-10,10,w,22,10);

    this.preview.rulesText.setText('Сложность: '+L.name+'\nРекомендовано: '+L.target+'\nЛокация: текущая / подходящие');

    this.bankHint.setText('В банке: '+nf(bank)+' (из двух ставок)');
  }

  /* ===== footer ===== */
  _buildFooter(){
    this.err=this.s.add.text(0,0,'',{ fontFamily:'Inter, Arial', fontSize:'12px', color:THEME.txtWarn }).setOrigin(0.5,0.5);
    this.btnCancel=this._mkBtnSecondary('Отмена', this.close.bind(this));
    this.btnStart=this._mkBtnPrimary('Старт 1v1', this._tryStart.bind(this));
    this.root.add([this.err,this.btnCancel,this.btnStart]);
  }
  _tintPrimary(btn,color){ if(!btn||!btn._draw) return; btn._draw(1,color); }

  /* ===== layout & paint ===== */
  _computeWH(){
    this.W=this.s.scale.width; this.H=this.s.scale.height;
    this.compact=(this.W<1040);
    this.w=this.compact?Math.min(820,this.W-40):Math.min(1040,this.W-120);
    this.h=Math.min(600, Math.max(460, this.H-140));
    this.cx=(this.W/2)|0; this.cy=(this.H/2)|0;
  }

  _layout(){
    var x=this.cx-this.w/2, y=this.cy-this.h/2, pad=22, headerY=y+36;

    // header
    this.hIco.setPosition(x+pad, headerY);
    this.hTitle.setPosition(this.hIco.x+28, headerY);
    this.btnClose.setPosition(x+this.w-pad-16, headerY);
    this.wallet.setPosition(this.btnClose.x-12-this.wallet.width, y+22);

    // GRID
    var gap=16;
    var footerH=64;
    var contentTop=y+78;              // под шапкой
    var contentH=this.h - (contentTop - y) - footerH - 10; // оставшаяся высота под две колонки

    // колонки
    var leftW = this.compact ? (this.w - pad*2) : Math.floor((this.w - pad*2 - gap) * 0.54);
    var rightW= this.compact ? (this.w - pad*2) : (this.w - pad*2 - gap - leftW);

    // LEFT card background
    var leftX=x+pad, leftY=contentTop;
    this._paintLeftCard(leftX,leftY,leftW,contentH);

    // размещаем элементы в левой карточке
    var innerPad=16, curX=leftX+innerPad, curY=leftY+innerPad;

    this.lblLevel.setPosition(curX, curY);
    curY += 18;
    this._relayoutChips(this.rowLevel, leftW - innerPad*2);
    this.rowLevel.setPosition(curX, curY);
    curY += this.rowLevel.height + 18;

    this.lblStake.setPosition(curX, curY);
    curY += 18;
    this._relayoutChips(this.rowStake, leftW - innerPad*2);
    this.rowStake.setPosition(curX, curY);
    curY += this.rowStake.height + 10;

    this.bankHint.setPosition(curX, curY);

    // правый предпросмотр
    var pvX = this.compact ? leftX : (leftX + leftW + gap);
    var pvY = this.compact ? (leftY + contentH + 12) : leftY;
    var pvW = this.compact ? (this.w - pad*2) : rightW;
    var pvH = this.compact ? 276 : contentH;
    this.preview.setPosition(pvX, pvY);
    this._paintPreview(this.preview, pvW, pvH);

    // footer sticky
    var fy = y + this.h - footerH;
    this._paintFooter(x, fy, this.w, footerH);
    this.err.setPosition(x+this.w/2, fy - 18);
    this.btnStart.setPosition(x+this.w-22-210, fy + (footerH-46)/2);
    this.btnCancel.setPosition(x+22,          fy + (footerH-46)/2);

    // общий фон/маска
    this._paintPanel();
  }

  _paintLeftCard(x,y,w,h){
    this.leftCardBg.clear();
    this.leftCardBg.fillStyle(THEME.card, 0.92).fillRoundedRect(x,y,w,h,16);
    this.leftCardBg.lineStyle(2, THEME.stroke, 0.08).strokeRoundedRect(x,y,w,h,16);
  }

  _paintFooter(x,y,w,h){
    this.footerBg.clear();
    this.footerBg.fillStyle(THEME.footer, THEME.footerA).fillRoundedRect(x,y,w,h,{ tl:0,tr:0,bl:16,br:16 });
    this.footerBg.lineStyle(2, THEME.stroke, 0.08).strokeRoundedRect(x,y,w,h,{ tl:0,tr:0,bl:16,br:16 });
    // верхняя разделительная линия
    this.footerBg.lineStyle(2, 0xffffff, 0.06).beginPath();
    this.footerBg.moveTo(x+12, y+2); this.footerBg.lineTo(x+w-12, y+2); this.footerBg.strokePath();
  }

  _paintPanel(){
    var x=this.cx-this.w/2, y=this.cy-this.h/2, r=22;
    this.bg.clear();
    this.bg.fillStyle(0x000000,0.28).fillRoundedRect(x+4,y+8,this.w,this.h,r+2);
    this.bg.fillStyle(THEME.panel,THEME.panelA).fillRoundedRect(x,y,this.w,this.h,r);
    this.bg.lineStyle(2,THEME.stroke,THEME.strokeA).strokeRoundedRect(x,y,this.w,this.h,r);
    this.bg.fillStyle(0xffffff,THEME.bevelA).fillRoundedRect(x+2,y+2,this.w-4,60,r-8);

    this.maskG.clear();
    this.maskG.fillStyle(0xffffff,1).fillRoundedRect(x,y,this.w,this.h,r);
  }

  /* ===== state & flow ===== */
  _updateWallet(){
    var w=(this.opts&&typeof this.opts.getWallet==='function')?this.opts.getWallet():{coins:0,gold:0};
    w=w||{coins:0,gold:0}; this.walletCoins.txt.setText(nf(w.coins|0)); this.walletGold.txt.setText(nf(w.gold|0));
  }
  _validate(){
    var w=(this.opts&&typeof this.opts.getWallet==='function')?this.opts.getWallet():{coins:0}; w=w||{coins:0};
    var ok=(w.coins|0)>=(this.stake|0); this.err.setText(ok?'':'Недостаточно монет для ставки');
    if(this.btnStart&&this.btnStart.setEnabled) this.btnStart.setEnabled(ok); return ok;
  }
  _intro(){ this.root.alpha=0; this.root.y+=10; this.s.tweens.add({ targets:this.root, alpha:1, y:'-=10', duration:170, ease:'Cubic.Out' }); }

  _tryStart=()=>{
    this._updateWallet(); if(!this._validate()){ this._shake(this.btnStart); return; }
    var ok=(this.opts&&typeof this.opts.tryTakeEntry==='function')?this.opts.tryTakeEntry(this.stake|0):true;
    if(!ok){ this._updateWallet(); this.err.setText('Не удалось списать ставку'); this._shake(this.btnStart); return; }
    var L=this._level(), self=this, pv=this.preview, w=pv._W||260, h=pv._H||200;
    var scan=this.s.add.rectangle(pv.x+6,pv.y+30,1,h-60,this._accent(),0.28).setOrigin(0,0).setScrollFactor(0); this.c.add(scan);
    this.s.tweens.add({ targets:scan, width:w-12, duration:300, ease:'Sine.Out', yoyo:true,
      onComplete:function(){ try{ scan.destroy(); }catch(e){}
        if(self.opts&&typeof self.opts.onStart1v1==='function'){
          self.opts.onStart1v1({ entryFee:self.stake|0, matchTimeoutSec:L.matchTimeoutSec|0, durationSec:L.durationSec|0, levelId:L.id });
        }
        self.close();
      }});
  }

  _save(){ try{ localStorage.setItem('tour:levels:v3', JSON.stringify({ levelId:this.levelId, stake:this.stake|0 })); }catch(e){} }
  _load(){ try{ var raw=localStorage.getItem('tour:levels:v3'); return raw?JSON.parse(raw):null; }catch(e){ return null; } }

  _shake(t){ if(!t) return; this.s.tweens.add({ targets:t, x:'+=6', duration:40, yoyo:true, repeat:4, onComplete:function(){ t.x-=6; } }); }

  /* ===== resize / close ===== */
  _onResize=()=>{ this._computeWH(); this._layout(); }
  close=()=>{
    var self=this;
    this.s.tweens.add({ targets:this.root, alpha:0, y:'+=6', duration:140, ease:'Cubic.In', onComplete:function(){ self.ctrl&&self.ctrl.close&&self.ctrl.close(); }});
    try{ this.s.scale&&this.s.scale.off&&this.s.scale.off('resize',this._onResize,this);}catch(e){}
    try{ this.keyEnter&&this.keyEnter.destroy&&this.keyEnter.destroy(); }catch(e){}
    try{ if(this._levelKeys) for(var i=0;i<this._levelKeys.length;i++) this._levelKeys[i]&&this._levelKeys[i].destroy&&this._levelKeys[i].destroy();
         if(this._stakeKeys) for(var j=0;j<this._stakeKeys.length;j++) this._stakeKeys[j]&&this._stakeKeys[j].destroy&&this._stakeKeys[j].destroy(); }catch(e){}
  }

  /* ===== primitives ===== */
  _mkRoundIcon(label,onClick){
    var t=this.s.add.text(0,0,label,{ fontFamily:'Inter, Arial', fontSize:'16px', color:THEME.txtSoft }).setOrigin(0.5);
    var bg=this.s.add.circle(0,0,16,0x283248,1).setStrokeStyle(2,THEME.stroke,0.12);
    var hit=this.s.add.zone(0,0,32,32).setOrigin(0.5).setInteractive({ useHandCursor:true });
    hit.on('pointerover',function(){ bg.setAlpha(0.96); }); hit.on('pointerout',function(){ bg.setAlpha(1); }); hit.on('pointerdown', onClick);
    return this.s.add.container(0,0,[bg,t,hit]);
  }
  _mkBtnPrimary(label,onClick){
    var W=210,H=46,R=14,g=this.s.add.graphics(),self=this;
    function draw(a,tint){ a=a==null?1:a; tint=tint||self._accent(); g.clear();
      g.fillStyle(tint,a).fillRoundedRect(0,0,W,H,R);
      g.lineStyle(2,0xffffff,0.16).strokeRoundedRect(0,0,W,H,R);
      g.fillStyle(0xffffff,0.06).fillRoundedRect(2,2,W-4,18,R-6);
    }
    draw(1,this._accent());
    var t=this.s.add.text(W/2,H/2,label,{ fontFamily:'Inter, Arial', fontSize:'16px', color:'#0d1321' }).setOrigin(0.5);
    var hit=this.s.add.zone(0,0,W,H).setOrigin(0,0).setInteractive({useHandCursor:true});
    hit.on('pointerover',function(){ draw(0.96); }); hit.on('pointerout',function(){ draw(1); }); hit.on('pointerdown', onClick);
    var c=this.s.add.container(0,0,[g,t,hit]); c._draw=draw; c.setEnabled=function(v){ c.alpha=v?1:0.55; if(v) hit.setInteractive({useHandCursor:true}); else hit.disableInteractive(); }; return c;
  }
  _mkBtnSecondary(label,onClick){
    var W=148,H=46,R=14,g=this.s.add.graphics();
    function draw(a){ a=a==null?1:a; g.clear(); g.fillStyle(0x141b2a,a).fillRoundedRect(0,0,W,H,R); g.lineStyle(2,THEME.stroke,0.10).strokeRoundedRect(0,0,W,H,R); }
    draw(1);
    var t=this.s.add.text(W/2,H/2,label,{ fontFamily:'Inter, Arial', fontSize:'16px', color:THEME.txtMain }).setOrigin(0.5);
    var hit=this.s.add.zone(0,0,W,H).setOrigin(0,0).setInteractive({useHandCursor:true});
    hit.on('pointerover',function(){ draw(0.96); }); hit.on('pointerout',function(){ draw(1); }); hit.on('pointerdown', onClick);
    return this.s.add.container(0,0,[g,t,hit]);
  }
}
export default openTournamentsModal;
