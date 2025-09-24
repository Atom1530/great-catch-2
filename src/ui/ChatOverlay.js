// src/ui/ChatOverlay.js (v8)
// Canvas-only chat. Без DOM. Автоблок на модалках. Ноль побочных эффектов.
// Исправления: mask graphics не рисуется (visible=false), строгая логика скрытого режима и блокировок.

import UI from './theme.js';

/** @typedef {'left'|'right'} AnchorSide */

/** @typedef {{
 *  anchor?: AnchorSide,
 *  w?: number, h?: number, pad?: number, raise?: number, depth?: number,
 *  maxMessages?: number, subscribe?: boolean, dedupeWindowMs?: number,
 *  startOpen?: boolean
 * }} ChatOpts
 */

const FNT = 'Inter, Arial';
const THEME = Object.freeze({
  panel: 0x101826, panelA: 0.90,
  stroke: 0xffffff, strokeA: 0.16,
  headBevelA: 0.05,
  txtMain:'#EAF', txtSoft:'#CFE', txtDim:'#8aa1c2'
});

const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const T = (s, size, color, ox=0, oy=0.5, extra={}) =>
  s.add.text(0,0,'',{ fontFamily:FNT, fontSize:String(size)+'px', color, ...extra }).setOrigin(ox,oy);
const hit = (s,w,h,ox=0.5,oy=0.5)=> s.add.zone(0,0,w,h).setOrigin(ox,oy).setInteractive({ useHandCursor:true });

export default class ChatOverlay {
  /**
   * @param {Phaser.Scene} scene
   * @param {*} client   // интерфейс: { on(event,fn), off?(), join(roomId), send(text), loadHistory(n) }
   * @param {string} roomId
   * @param {ChatOpts} opts
   */
  constructor(scene, client, roomId, opts = {}) {
    this.s = scene;
    this.client = client;
    this.roomId = roomId;

    // ===== options / layout
    /** @type {AnchorSide} */
    this.anchor = (opts.anchor === 'right') ? 'right' : 'left';
    this.w = clamp(opts.w ?? 320, 240, 560);
    this.h = clamp(opts.h ?? 240, 160, 520);
    this.pad = opts.pad ?? 14;
    this.raise = opts.raise ?? 0;
    this.depth = opts.depth ?? (UI.z.chat ?? 1500);
    this.maxMessages = clamp(opts.maxMessages ?? 400, 50, 2000);
    this._subscribe = (opts.subscribe ?? true);
    this._dedupeWin = opts.dedupeWindowMs ?? 2000;
    this._collapsedH = 36;

    // ===== state
    this.isOpen = (opts.startOpen ?? true);   // раскрыт (лог виден)
    this._visible = true;                     // весь виджет виден
    this._blocked = false;                    // модалка
    this._focused = false;                    // фокус ввода
    this._text = '';
    this._caretTO = null;
    this._raw = [];
    this._lines = [];
    this._scroll = 0;
    this._recent = new Map();
    this.usersCount = 0;

    // ===== root
    this.root = scene.add.container(0,0).setDepth(this.depth).setScrollFactor(0);

    // ==== panel bg (интерактив — отлавливаем колёсо и гасим клики)
    this.bg = scene.add.graphics();
    this.root.add(this.bg);
    this.bg.setInteractive(new Phaser.Geom.Rectangle(0,0,1,1), Phaser.Geom.Rectangle.Contains);
    // анти-пробой: клики по панели не должны «проваливаться» в мир
    this.bg.on('pointerdown', (pointer, _x, _y, ev)=>{ ev?.stopPropagation?.(); ev?.stopImmediatePropagation?.(); });

    // ==== header
    this.ic = T(scene,16,'#fff',0,0.5).setText('💬');
    this.title = T(scene,14,'#cfe2ff',0,0.5).setText('Чат');
    this._cntBg = scene.add.graphics();
    this.cnt = T(scene,12,THEME.txtMain,1,0.5).setText('0');
    this.togT = T(scene,16,THEME.txtSoft,1,0.5).setText(this.isOpen ? '▾' : '▸');
    this.togH = hit(scene,26,22,1,0.5).on('pointerdown',()=>this.toggle());
    this.root.add([this.ic,this.title,this._cntBg,this.cnt,this.togT,this.togH]);

    // ==== body container (скрывается целиком при закрытии)
    this.body = scene.add.container(0,0);
    this.root.add(this.body);

    // ==== log + geometry mask
    this.log = T(scene,13,'#EAF',0,0).setText('').setAlign('left');
    this.body.add(this.log);
    this._maskG = scene.add.graphics();
    // КРИТИЧЕСКОЕ: сам graphics-маска не должна рисоваться!
    this._maskG.setVisible(false);
    const mask = new Phaser.Display.Masks.GeometryMask(scene, this._maskG);
    this.log.setMask(mask);

    // ==== input row (в отдельном контейнере)
    this.inputRow = scene.add.container(0,0);
    this.body.add(this.inputRow);

    this.inputBg = scene.add.graphics();
    this.inputHit = hit(scene,10,10,0,0.5).on('pointerdown',()=>this._focus());
    this.inputTxt = T(scene,14,'#fff',0,0.5).setText('');
    this.placeholder = T(scene,14,'#8aa1c2',0,0.5).setText('Написать…').setAlpha(0.7);
    this.caret = scene.add.rectangle(0,0,1,16,0xffffff,1).setOrigin(0,0.8).setVisible(false);

    this.sendBg = scene.add.graphics();
    this.sendTxt = T(scene,14,'#EAF',0.5,0.5).setText('Send');
    this.sendHit = hit(scene,10,10,0.5,0.5).on('pointerdown',()=>this._send());

    this.inputRow.add([this.inputBg,this.inputHit,this.inputTxt,this.placeholder,this.caret,this.sendBg,this.sendTxt,this.sendHit]);

    // ==== wheel scroll
    this._onWheel = (_p,_x,_y,dx,dy)=>this.__onWheel(dy||dx||0);
    this.bg.on('wheel', this._onWheel);
    this.log.setInteractive();
    this.log.on('wheel', this._onWheel);

    // ==== layout
    this._repaintAll();
    this._onResize = ()=>this._repaintAll();
    scene.scale.on('resize', this._onResize, this);

    // ==== keyboard
    this._bindKeys();

    // ==== client subscriptions
    if (this._subscribe) this.offMessage = this.client?.on?.('message', (m)=>this.push(m));
    this.offUsers = this.client?.on?.('users', (p)=>this.setUsers(p?.count|0));
    this.offStatus = this.client?.on?.('status', ()=>this._refreshHeader());
    try { this.client?.join?.(this.roomId); } catch {}
    this._refreshHeader();

    // ==== modal guard (от ModalHost)
    this._onModalOpen = ()=>this.setBlocked(true);
    this._onModalClose = ()=>this.setBlocked(false);
    scene.events.on('ui:modal:open', this._onModalOpen);
    scene.events.on('ui:modal:close', this._onModalClose);

    // ==== cleanup
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, ()=>this.destroy());
  }

  // =========================================================================================
  // Public API
  // =========================================================================================

  /** Сворачивает/разворачивает панель (скрытый режим = только шапка) */
  toggle(){
    this.isOpen=!this.isOpen;
    this.togT.setText(this.isOpen?'▾':'▸');
    if (!this.isOpen) this._blur();
    this._repaintAll();
  }

  /** Полностью скрыть/показать виджет (не путать с toggle) */
  setHidden(v){
    this._visible = !v;
    this.root.setVisible(!v);
    if (v) this._blur();
  }

  /** Загрузить историю (опционально) */
  loadHistory(limit=60){
    (async()=>{ try{
      const arr=await this.client?.loadHistory?.(limit);
      if(Array.isArray(arr)) arr.forEach(m=>this.push(m));
    }catch{} })();
  }

  /** Обновить число юзеров */
  setUsers(n){ this.usersCount=n|0; this._refreshHeader(); }

  /** Поменять заголовок комнаты */
  setRoomTitle(v){ this._roomTitle=String(v||'Чат'); this._refreshHeader(); }

  /** Заблокировать ввод (например, при открытии модалки). Лог остаётся виден. */
  setBlocked(v){
    this._blocked=!!v;
    if (v) this._blur();
    this._applyInputInteractivity();
    this._repaintAll();
  }

  /** Внешний фид сообщений, если subscribe:false */
  push(msg){ this._push(msg); }

  /** Полная очистка (подписки, таймеры, графика) */
  destroy(){
    try{ this.s.scale.off('resize', this._onResize, this);}catch{}
    try{ this.bg.off('wheel', this._onWheel); this.log.off('wheel', this._onWheel);}catch{}
    try{ this._unbindKeys(); }catch{}
    try{ this.offMessage?.(); this.offUsers?.(); this.offStatus?.(); }catch{}
    try{ this.s.events.off('ui:modal:open', this._onModalOpen); this.s.events.off('ui:modal:close', this._onModalClose);}catch{}
    try{ this.root?.destroy(true); }catch{}
    this.root=this.bg=this.log=this._maskG=null;
  }

  // =========================================================================================
  // Internals: messages and dedupe
  // =========================================================================================

  _nick = (u)=>u?.username||u?.name||u?.email||u?.id||'player';

  _lineFor(msg){
    const time=msg?.ts?new Date(msg.ts):null,
          hh=time?String(time.getHours()).padStart(2,'0'):'--',
          mm=time?String(time.getMinutes()).padStart(2,'0'):'--';
    if (msg?.kind==='catch'){
      const p=msg.payload||{}, who=this._nick(msg.user);
      const w=(p.weightKg!=null)?`, ${(+p.weightKg).toFixed(2)} кг`:''; const len=(p.lengthCm!=null)?`, ${p.lengthCm|0} см`:'';
      return `[${hh}:${mm}] 🎣 ${who}: поймал ${p.name||p.fishId}${w}${len}`;
    }
    if (msg?.kind==='system') return `[${hh}:${mm}] ✳ ${msg.text||''}`;
    return `[${hh}:${mm}] ${this._nick(msg.user)}: ${msg?.text||''}`;
  }

  _keyFor(msg){
    const u=msg?.user||{}, p=msg?.payload||{};
    return [msg?.ts||'t', msg?.kind||'k', u.id||u.name||'u', msg?.text||'', p.fishId||p.name||'', p.weightKg||''].join('|');
  }

  _pruneRecent(now){
    for (const [k,t] of this._recent) if (now - t > this._dedupeWin) this._recent.delete(k);
    if (this._recent.size>512){
      let drop = this._recent.size - 512, i=0;
      for (const k of this._recent.keys()){ this._recent.delete(k); if (++i>=drop) break; }
    }
  }

  _push(msg){
    const now = this.s.time?.now ?? performance.now();
    this._pruneRecent(now);
    const key = this._keyFor(msg);
    if (this._recent.has(key)) return;
    this._recent.set(key, now);

    const line = this._lineFor(msg); if (!line) return;
    this._raw.push(line);
    if (this._raw.length > this.maxMessages) this._raw.splice(0, this._raw.length - this.maxMessages);
    if (this._scroll === 0 && this.isOpen) this._rebuildVisible();

    // небольшая подсветка обновления
    this.log.alpha = 0.92;
    this.s.tweens.add({ targets:this.log, alpha:1, duration:160, ease:'Cubic.Out' });
  }

  // =========================================================================================
  // Internals: layout, paint, input
  // =========================================================================================

  _refreshHeader(){
    const rn=this._roomTitle||this.roomId||'room';
    this.title.setText(`Чат: ${rn}`);
    this.cnt.setText(String(this.usersCount|0));
    this._layoutHeader();
  }

  _rebuildVisible(){
    if (!this.isOpen) return;
    const n=this._calcMaxLines();
    const start=Math.max(0, this._raw.length - n - this._scroll);
    const end=Math.max(0, this._raw.length - this._scroll);
    this._lines=this._raw.slice(start,end);
    this.log.setText(this._lines.join('\n'));
  }

  _calcMaxLines(){
    const footerH = this._inputVisible()? (44 + this.pad*1.2) : 8;
    const textH=this.isOpen ? (this._box.h - 30 - 10 - footerH) : 0;
    return Math.max(1, Math.floor(textH / 18));
  }

  __onWheel(dy){
    // прокрутка заблокирована при модалке и в закрытом состоянии
    if (!this.isOpen || this._raw.length===0 || this._blocked) return;
    const step = (dy>0)? 1 : -1;
    this._scroll = clamp(this._scroll + step, 0, Math.max(0, this._raw.length - this._calcMaxLines()));
    this._rebuildVisible();
  }

  _bindKeys(){
    const kb=this.s.input.keyboard; if (!kb) return;
    this._onKeyDown = (e)=>{
      if (!this._focused || this._blocked || !this.isOpen || !this._visible) return;
      if (e.key==='Enter'){ if(!e.shiftKey){ e.preventDefault(); this._send(); } return; }
      if (e.key==='Backspace'){ e.preventDefault(); if (this._text) this._text=this._text.slice(0,-1); this._renderInput(); return; }
      if (e.key==='Escape'){ this._blur(); return; }
      if (e.key && e.key.length===1){ if (this._text.length<240){ this._text += e.key; this._renderInput(); } }
    };
    kb.on('keydown', this._onKeyDown);
  }

  _unbindKeys(){
    try{ this.s.input.keyboard?.off('keydown', this._onKeyDown); }catch{}
    if (this._caretTO) { clearInterval(this._caretTO); this._caretTO=null; }
  }

  _focus(){
    if (this._blocked || !this.isOpen || !this._visible) return;
    this._focused = true;
    this.placeholder.setVisible(this._text.length===0);
    this.caret.setVisible(true);
    if (this._caretTO) clearInterval(this._caretTO);
    this._caretTO = setInterval(()=> this.caret.setVisible(!this.caret.visible), 420);
    this._renderInput();
  }

  _blur(){
    this._focused = false;
    if (this._caretTO) { clearInterval(this._caretTO); this._caretTO=null; }
    this.caret.setVisible(false);
  }

  _renderInput(){
    this.inputTxt.setText(this._text);
    this.placeholder.setVisible(!this._text && !this._focused && this._inputVisible());
    const x = this.inputTxt.x + this.inputTxt.width + 3;
    const y = this.inputTxt.y - 8;
    this.caret.setPosition(x,y);
  }

  _send(){
    const text = (this._text||'').trim();
    if (!text) return;
    try { this.client?.send?.(text); } catch {}
    this._text=''; this._renderInput();
    this._scroll=0; this._rebuildVisible();
  }

  // ---------------- Layout ----------------

  _calcBox(){
    const W=this.s.scale.width, H=this.s.scale.height;
    const x=(this.anchor==='right') ? (W - this.w - this.pad) : this.pad;
    const openH=this.isOpen ? this.h : this._collapsedH;
    const yBase = H - openH - this.pad;
    const y = Math.max(0, yBase - this.raise);
    return (this._box = { x, y, w:this.w, h:openH });
  }

  _layoutHeader(){
    const b=this._box, x=b.x+this.pad, y=b.y+Math.round(this._collapsedH/2);
    this.ic.setPosition(x,y);
    this.title.setPosition(x+20,y);

    const badgeW=Math.max(22, this.cnt.width + 12);
    const cx=b.x + b.w - this.pad - 22, cy=y;
    this._cntBg.clear();
    this._cntBg.fillStyle(0xffffff,0.08).fillRoundedRect(cx - badgeW, cy - 10, badgeW, 20, 6);
    this._cntBg.lineStyle(1,0xffffff,0.14).strokeRoundedRect(cx - badgeW, cy - 10, badgeW, 20, 6);
    this.cnt.setPosition(cx - 6, cy);
    this.togT.setPosition(b.x + b.w - this.pad, cy);
    this.togH.setPosition(b.x + b.w - this.pad, cy);
  }

  _inputVisible(){ return this.isOpen && !this._blocked; }

  _applyInputInteractivity(){
    const enabled = this._inputVisible() && this._visible;
    const ih=this.inputHit.input; if (ih) ih.enabled=enabled;
    const sh=this.sendHit.input;  if (sh) sh.enabled=enabled;
    if (!enabled) { this._blur(); }
  }

  _layoutBody(){
    const b=this._box;
    this.body.setVisible(this.isOpen);

    // если закрыт — маску не перерисовываем
    if (!this.isOpen) return;

    const logX=b.x+this.pad, logY=b.y+this._collapsedH+6, logW=b.w-this.pad*2;
    const footerH = this._inputVisible() ? (44+this.pad) : 8;
    const logH=Math.max(20, b.h - this._collapsedH - footerH);

    this.log.setPosition(logX,logY).setWordWrapWidth(logW);

    // перерисовка геометрии маски (сама graphics НЕ видима)
    this._maskG.clear();
    // Важно: fillAlpha не влияет, т.к. graphics скрыт; геометрия нужна маске
    this._maskG.fillStyle(0xffffff,1).fillRoundedRect(logX,logY-6,logW,logH+12,(UI.radius||14)-8);

    // input row
    const compY=b.y+b.h-this.pad;
    const inputH=32, sendW=68, sendH=32, inputW=logW-(sendW+8);

    const showInput = this._inputVisible();
    this.inputRow.setVisible(showInput);

    if (showInput) {
      this.inputBg.clear();
      this.inputBg.fillStyle(0x0f1626,0.92).fillRoundedRect(logX,compY-inputH,inputW,inputH,10);
      this.inputBg.lineStyle(2,0xffffff,0.14).strokeRoundedRect(logX,compY-inputH,inputW,inputH,10);
      this.inputHit.setPosition(logX,compY-inputH/2).setSize(inputW,inputH);
      this.inputTxt.setPosition(logX+10,compY-inputH/2);
      this.placeholder.setPosition(logX+10,compY-inputH/2);
      this._renderInput();

      const bx=logX+inputW+8, by=compY-inputH/2;
      this.sendBg.clear();
      this.sendBg.fillStyle(0x23324d,1).fillRoundedRect(bx,compY-inputH,sendW,sendH,10);
      this.sendBg.lineStyle(2,0xffffff,0.14).strokeRoundedRect(bx,compY-inputH,sendW,sendH,10);
      this.sendTxt.setPosition(bx+sendW/2,by);
      this.sendHit.setPosition(bx+sendW/2,by).setSize(sendW,sendH);
    } else {
      this.inputBg.clear(); this.sendBg.clear();
      this.caret.setVisible(false);
      this.placeholder.setVisible(false);
    }
  }

  _paintPanel(){
    const b=this._calcBox(), rr=UI.radius||14;

    this.bg.clear();
    this.bg.fillStyle(THEME.panel, this._blocked ? 0.72 : THEME.panelA).fillRoundedRect(b.x,b.y,b.w,b.h,rr);
    this.bg.lineStyle(2, THEME.stroke, THEME.strokeA).strokeRoundedRect(b.x,b.y,b.w,b.h,rr);

    // верхняя «шапка»
    this.bg.fillStyle(0xffffff, THEME.headBevelA).fillRoundedRect(b.x+2,b.y+2,b.w-4,this._collapsedH+10,rr-6);

    // переставим хит-зону панели под реальный размер
    this.bg.input?.hitArea?.setTo(b.x,b.y,b.w,b.h);
  }

  _repaintAll(){
    this._applyInputInteractivity();
    this._paintPanel();
    this._layoutHeader();
    this._layoutBody();
    if (this.isOpen) this._rebuildVisible();
  }
}
