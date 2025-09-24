// src/ui/ActiveQuestHUD.js
import UI from './theme.js';
import { getAllNPC } from '../data/QuestDB.js';
import { QuestState } from '../quests/QuestState.js';
import { openQuestsModal, openQuestDetailsModal } from './QuestsModal.js';

const alive = (o) => !!(o && o.scene && !o.destroyed);
const safeClear = (g) => { if (alive(g) && g.clear) g.clear(); };
const safeFillRectR = (g, col, a, x, y, w, h, r) => { if (!alive(g)) return; g.fillStyle?.(col, a); g.fillRoundedRect?.(x, y, w, h, r); };
const safeStrokeRectR = (g, col, a, x, y, w, h, r) => { if (!alive(g)) return; g.lineStyle?.(2, col, a); g.strokeRoundedRect?.(x, y, w, h, r); };
const safeSetText = (t, v) => { if (alive(t) && t.setText) t.setText(v); };
const safeSetColor = (t, v) => { if (alive(t) && t.setColor) t.setColor(v); };
const safeSetPos = (o, x, y) => { if (alive(o) && o.setPosition) o.setPosition(x, y); };
const safeSetAlpha = (o, a) => { if (alive(o) && o.setAlpha) o.setAlpha(a); };
const safeSetVisible = (o, v) => { if (alive(o) && o.setVisible) o.setVisible(v); };
const pin = (o)=>{ try{o?.setScrollFactor?.(0)}catch{} return o; };

export class ActiveQuestHUD {
  constructor(s, opts = {}) {
    this.s = s;
    this.onOpen = typeof opts.onOpen === 'function' ? opts.onOpen : null;

    this.w = Math.max(220, (opts.width | 0) || 280);
    this.h = 64;

    this._col = {
      panel:   (UI.colors?.panelSubBg ?? UI.color?.panel ?? 0x121722),
      stroke:  0x2b3344,
      barBg:   0x0e1422,
      barFg:   0x3aa3ff,
      barFgReady: 0x39c26d,
      text:    '#ffffff',
      sub:     '#a8b0be',
      ok:      '#93f5b9',
      ddRow:   0x121826,
      ddRowHover: 0x1a2333,
      footerBg: 0x0f1521
    };

    // hitPad = 0, чтобы не заезжать на соседние кнопки (Expedition/Турниры)
    this._tune = { barBottom: 18, ddTextTop: 8, rootHitPad: 0 };

    this.isOpen = false;
    this._toggleLock = 0;
    this._ignoreNextUp = false;
    this._lastKey = '';
    this._nextPollT = 0;
    this._lastProgress = { cur: 0, goal: 0, ready: false };
    this._dead = false;

    // ниже ActionDock: keepnet(950)+1 < ActionDock(≈952)
    const baseZ = (UI.z?.keepnet ?? 950) + 1;

    this.root = pin(s.add.container((opts.x|0)||0, (opts.y|0)||0).setSize(this.w, this.h));
    this.root.setDepth(baseZ).setName?.('ActiveQuestHUD');

    this.bg = pin(s.add.graphics()); this._paintPanel();
    this.avatar = pin(s.add.text(18, this.h/2, '🧑‍🦱', { fontSize:'26px' }).setOrigin(0.5));
    this.title = pin(s.add.text(44, 8, '—', { fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif', fontSize:'14px', color:this._col.text }).setOrigin(0,0));
    this.sub   = pin(s.add.text(44, 24,'—', { fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif', fontSize:'12px', color:this._col.sub  }).setOrigin(0,0));
    this.chev  = pin(s.add.text(this.w - 28, 6, '▾', { fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif', fontSize:'14px', color:'#a8b0be' }).setOrigin(0,0).setInteractive({ useHandCursor:true }));
    this.pbar  = pin(s.add.graphics());
    this.ptext = pin(s.add.text(this.w - 10, this.h - 10, '', { fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif', fontSize:'11px', color:this._col.sub }).setOrigin(1,1));

    this.root.add([this.bg, this.avatar, this.title, this.sub, this.pbar, this.ptext, this.chev]);

    // dropdown
    this.ddWrap = pin(s.add.container(0, this.h - 2).setVisible(false).setAlpha(0));
    this.root.add(this.ddWrap);
    this.ddBg = pin(s.add.graphics()); this.ddWrap.add(this.ddBg);
    this._ddRows = [];
    this._ddShadow = null;

    this._updateHitArea();

    // интеракции
    this.root.on('pointerup', () => {
      if (this._ignoreNextUp) { this._ignoreNextUp = false; return; }
      if (this.s.time.now < this._toggleLock) return;
      this._toggleLock = this.s.time.now + 150;
      this._toggleDropdown();
    });

    this.chev.on('pointerup', (p,lx,ly,ev)=>{
      ev?.stopPropagation?.();
      this._ignoreNextUp = true;
      this._toggleDropdown();
    });

    // первый рендер + подписка
    this.refresh(true);
    this._onQuestEvt = () => {
      if (this._dead || !alive(this.root)) return;
      this.refresh(true);
      if (this.ddWrap.visible) this._buildDropdown();
    };
    window.addEventListener('quest-progress', this._onQuestEvt);

    this.s.events?.once?.(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  setPosition(x,y){ if (!this._dead && alive(this.root)) this.root.setPosition(x,y); return this; }
  setVisible(v){ if (!this._dead && alive(this.root)) this.root.setVisible(!!v); return this; }

  setWidth(w){
    if (this._dead || !alive(this.root)) return this;
    const newW = Math.max(220, w|0);
    if (newW === this.w) return this;
    this.w = newW;

    this.root.setSize(this.w, this.h);
    this._updateHitArea();
    this._paintPanel();

    safeSetPos(this.ptext, this.w - 10, this.ptext.y);
    safeSetPos(this.chev, this.w - 28, this.chev.y);
    this.openBtn?.setPosition?.(this.w - 12, 10);

    this._drawProgress(this._lastProgress.cur, this._lastProgress.goal, this._lastProgress.ready);
    if (this.ddWrap.visible) this._buildDropdown();
    return this;
  }

  update(){
    if (this._dead) return;
    const now = this.s.time.now|0;
    if (now < this._nextPollT) return;
    this._nextPollT = now + 500;
    this.refresh(false);
  }

  refresh(force=false){
    if (this._dead || !alive(this.root)) return;

    const pick = _pickTrackedQuest();
    const key = pick
      ? `${pick.npc.id}|${pick.stage.id}|${pick.task?.id||'none'}|${pick.cur}/${pick.goal}|${pick.ready?'1':'0'}`
      : 'none';
    if (!force && key === this._lastKey) return;
    this._lastKey = key;

    if (!pick){
      this._ensureAvatarText();
      safeSetText(this.avatar, '🧩');
      safeSetText(this.title, 'Немає активних квестів');
      safeSetText(this.sub, 'Відкрий «Квести», щоб почати');
      this._drawProgress(0,0,false);
      if (this.ddWrap.visible) this._buildDropdown();
      return;
    }

    // аватар
    if (pick.npc.portraitKey && this.s.textures.exists(pick.npc.portraitKey)){
      if (alive(this.avatar) && this.avatar?.type === 'Text'){
        this.avatar.destroy();
        this.avatar = pin(this.s.add.image(18, this.h/2, pick.npc.portraitKey).setOrigin(0.5));
        this.root.addAt(this.avatar, 1);
      } else if (alive(this.avatar) && this.avatar?.setTexture){
        this.avatar.setTexture(pick.npc.portraitKey);
      }
      const max = 28;
      const w = this.avatar?.width || max, h = this.avatar?.height || max;
      const sc = Math.min(max/w, max/h);
      this.avatar?.setScale?.(sc);
    } else {
      this._ensureAvatarText();
      safeSetText(this.avatar, '🧑‍🦱');
    }

    safeSetText(this.title, pick.npc.name);
    safeSetText(this.sub, pick.task ? pick.task.name : pick.stage.name);
    this._drawProgress(pick.cur, pick.goal, pick.ready);

    if (this.ddWrap.visible) this._buildDropdown();
  }

  /* layout */
  _updateHitArea(){
    if (this._dead || !alive(this.root)) return;
    const rect = new Phaser.Geom.Rectangle(0, 0, this.w, this.h);
    this.root.setSize(this.w, this.h);
    if (this.root.input) this.root.removeInteractive();
    this.root.setInteractive(rect, Phaser.Geom.Rectangle.Contains);
  }

  _paintPanel(){
    if (this._dead || !alive(this.bg)) return;
    safeClear(this.bg);
    safeFillRectR(this.bg, this._col.panel, 1, 0, 0, this.w, this.h, 12);
    safeStrokeRectR(this.bg, this._col.stroke, 1, 0, 0, this.w, this.h, 12);
  }

  _drawProgress(cur, goal, ready=false){
    if (this._dead) return;
    this._lastProgress = { cur:cur|0, goal:goal|0, ready:!!ready };
    const x = 44, w = this.w - x - 96, h = 8, r = 4;
    const y = this.h - this._tune.barBottom;
    const ratio = goal ? Phaser.Math.Clamp(cur/goal, 0, 1) : 0;

    if (alive(this.pbar)) {
      this.pbar.clear();
      safeFillRectR(this.pbar, this._col.barBg, 1, x, y, w, h, r);
      safeFillRectR(this.pbar, ready ? this._col.barFgReady : this._col.barFg, 1,
        x, y, Math.max(2, Math.round(w*ratio)), h, r);
    }

    if (alive(this.ptext)) {
      this.ptext.setOrigin(1,1);
      safeSetPos(this.ptext, this.w - 12 - 88, y + h);
      if (ready) { safeSetText(this.ptext, '✓ Готово'); safeSetColor(this.ptext, this._col.ok); }
      else       { safeSetText(this.ptext, goal ? `${cur}/${goal}` : ''); safeSetColor(this.ptext, this._col.sub); }
    }
  }

  /* dropdown */
  _toggleDropdown(){ this.isOpen ? this._closeDropdown() : this._openDropdown(); }

  _openDropdown(){
    if (this._dead || this.isOpen || !alive(this.ddWrap)) return;
    this._buildDropdown();
    this.ddWrap.setVisible(true).setAlpha(0);
    // интерактив — только когда видим
    this.ddWrap.setInteractive(new Phaser.Geom.Rectangle(0,0,this.ddWrap.width||this.w, this.ddWrap.height||1), Phaser.Geom.Rectangle.Contains);
    this.s.tweens.add({ targets:this.ddWrap, alpha:1, duration:120, ease:'Cubic.Out' });
    this.isOpen = true;
    this.chev?.setText?.('▴');
  }

  _closeDropdown(immediately=false){
    if (this._dead || !this.isOpen || !alive(this.ddWrap)) return;
    const finish = () => {
      this.ddWrap.removeInteractive?.();
      this.ddWrap.setVisible(false).setAlpha(0);
    };
    if (immediately) finish();
    else this.s.tweens.add({ targets:this.ddWrap, alpha:0, duration:120, ease:'Cubic.Out', onComplete:finish });
    this.isOpen = false;
    this.chev?.setText?.('▾');
  }

  _buildDropdown(){
    if (this._dead || !alive(this.ddWrap)) return;

    const pick = _pickTrackedQuest();

    // очистка
    this._ddRows.forEach(r => { try{ r.destroy(); }catch{} });
    this._ddRows.length = 0;
    safeClear(this.ddBg);
    try { this._ddShadow?.destroy?.(); } catch {}
    this._ddShadow = null;

    if (!pick || !pick.stage){
      safeSetVisible(this.ddWrap, false);
      safeSetAlpha(this.ddWrap, 0);
      return;
    }

    const headerTaskId = pick.task?.id || null;
    const tasks = Array.isArray(pick.stage.tasks) ? pick.stage.tasks : [];

    const items = tasks
      .filter(t => (t?.id || 'none') !== headerTaskId)
      .map(t => {
        const { cur, goal, done } = _taskProgress(pick.npc.id, t);
        return { title: t.name || t.id, cur, goal, done, npc: pick.npc, isClaim:false };
      });

    if (QuestState.isStageComplete?.(pick.npc.id)){
      items.unshift({ title:'Стадію завершено — заберіть нагороду', cur:0, goal:0, done:true, npc:pick.npc, isClaim:true });
    }

    const w = this.w, rowH = 40, pad = 10;
    const totalH = (items.length + 1) * rowH + pad*2;

    this._ddShadow = pin(this.s.add.graphics());
    const rrShadow = { tl:0, tr:0, bl:14, br:14 };
    safeFillRectR(this._ddShadow, 0x000000, 0.22, 2, 6, w, totalH, rrShadow);
    this.ddWrap.add(this._ddShadow);

    const rr = { tl:0, tr:0, bl:12, br:12 };
    safeFillRectR(this.ddBg, this._col.panel, 1, 0, 0, w, totalH, rr);
    safeStrokeRectR(this.ddBg, this._col.stroke, 1, 0, 0, w, totalH, rr);

    let y = pad;
    for (const it of items){
      const row = this._makeDDRow(it, w, rowH);
      safeSetPos(row, 0, y);
      this.ddWrap.add(row);
      this._ddRows.push(row);
      y += rowH;
    }

    const openAllRow = this._makeOpenAllRow(w, rowH);
    safeSetPos(openAllRow, 0, y);
    this.ddWrap.add(openAllRow);
    this._ddRows.push(openAllRow);
    y += rowH;

    this.ddWrap.setSize?.(w, totalH);
  }

  _makeDDRow(it, w, h){
    const s = this.s;
    const g = pin(s.add.graphics());
    const baseCol  = it.isClaim ? 0x1d2b21 : this._col.ddRow;
    const hoverCol = it.isClaim ? 0x274a2a : this._col.ddRowHover;
    safeFillRectR(g, baseCol, 1, 4, 2, w-8, h-4, 10);

    const textTop = this._tune.ddTextTop;
    const iconY   = textTop + 6;

    const left = pin(s.add.text(10, iconY, it.isClaim ? '🎁' : (it.done ? '✔' : '•'), {
      fontSize:'14px', color: it.isClaim ? this._col.ok : (it.done ? this._col.ok : '#8aa1c2')
    }).setOrigin(0,0.5));

    const title = pin(s.add.text(24, textTop, it.title, {
      fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif',
      fontSize:'12px', color:'#ffffff', wordWrap:{ width: w - 24 - 60 }
    }).setOrigin(0,0));

    const bar = pin(s.add.graphics());
    if (!it.isClaim){
      const barX = 24, barW = w - 24 - 54, barY = h - 10;
      const ratio = it.goal ? Phaser.Math.Clamp(it.cur/it.goal, 0, 1) : 0;
      safeFillRectR(bar, this._col.barBg, 1, barX, barY, barW, 6, 3);
      safeFillRectR(bar, (it.goal && it.cur>=it.goal) ? this._col.barFgReady : this._col.barFg,
        1, barX, barY, Math.max(2, Math.round(barW*ratio)), 6, 3);
    }

    const right = pin(s.add.text(
      w-10, iconY, it.isClaim ? '✓' : (it.goal ? `${it.cur}/${it.goal}` : ''),
      { fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif', fontSize:'11px', color: it.isClaim ? this._col.ok : this._col.sub }
    ).setOrigin(1,0.5));

    const row = pin(s.add.container(0,0,[g,left,title,bar,right]).setSize(w,h));
    row.setInteractive(new Phaser.Geom.Rectangle(0,0,w,h), Phaser.Geom.Rectangle.Contains)
      .on('pointerover', ()=> safeClear(g) || safeFillRectR(g, hoverCol, 1, 4,2,w-8,h-4,10))
      .on('pointerout',  ()=> safeClear(g) || safeFillRectR(g, baseCol, 1, 4,2,w-8,h-4,10));

    row.on('pointerup', (p,lx,ly,ev)=>{
      ev?.stopPropagation?.();
      this._ignoreNextUp = true;
      this._closeDropdown(true);
      QuestState.setTrackedNpcId?.(it.npc.id);
      openQuestDetailsModal(this.s, it.npc);
    });

    return row;
  }

  _makeOpenAllRow(w, h){
    const s = this.s;
    const g = pin(s.add.graphics());
    const baseCol  = this._col.ddRow;
    const hoverCol = this._col.ddRowHover;
    safeFillRectR(g, baseCol, 1, 4, 2, w-8, h-4, 10);

    const title = pin(s.add.text(14, h/2, 'Відкрити всі квести…', {
      fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif',
      fontSize:'12px', color:'#ffffff'
    }).setOrigin(0,0.5));

    const chevron = pin(s.add.text(w-12, h/2, '›', {
      fontFamily: UI.fonts?.ui || 'Inter, Arial, sans-serif',
      fontSize:'14px', color:this._col.sub
    }).setOrigin(1,0.5));

    const row = pin(s.add.container(0,0,[g,title,chevron]).setSize(w,h));
    row.setInteractive(new Phaser.Geom.Rectangle(0,0,w,h), Phaser.Geom.Rectangle.Contains);
    row.input.cursor = 'pointer';

    row.on('pointerover', () => { safeClear(g); safeFillRectR(g, hoverCol, 1, 4,2,w-8,h-4,10); });
    row.on('pointerout',  () => { safeClear(g); safeFillRectR(g, baseCol, 1, 4,2,w-8,h-4,10); });

    row.on('pointerup', (p,lx,ly,ev) => {
      ev?.stopPropagation?.();
      this._ignoreNextUp = true;
      this._closeDropdown(true);
      openQuestsModal(this.s);
    });

    return row;
  }

  _ensureAvatarText(){
    if (this._dead) return;
    if (this.avatar && this.avatar.type !== 'Text'){
      try { this.avatar.destroy(); } catch {}
      this.avatar = pin(this.s.add.text(18, this.h/2, '🧑‍🦱', { fontSize:'26px' }).setOrigin(0.5));
      this.root.addAt(this.avatar, 1);
    }
  }

  destroy(){
    if (this._dead) return;
    this._dead = true;
    try { window.removeEventListener('quest-progress', this._onQuestEvt); } catch {}
    try { this.ddWrap?.removeInteractive?.(); } catch {}
    try { this.root?.removeAll?.(true); } catch {}
    try { this.root?.destroy?.(); } catch {}
    this.root = null;
  }
}

/* helpers */
function _taskProgress(npcId, task){
  const done = QuestState.isTaskDone(npcId, task);
  if (task.countGoal == null) return { cur:0, goal:0, done };
  const rec = (QuestState.getNPC(npcId).tasks[task.id]) || { count:0 };
  const cur  = Math.min(rec.count|0, task.countGoal|0);
  const goal = task.countGoal|0;
  return { cur, goal, done };
}

function _pickTrackedQuest(){
  const npcs = getAllNPC();
  const tracked = QuestState.getTrackedNpcId?.();
  const scan = tracked ? npcs.filter(n => n.id === tracked) : npcs;

  for (const npc of scan){
    const stage = QuestState.getActiveStage(npc.id);
    if (!stage) continue;

    let task = null, cur = 0, goal = 0;
    if (Array.isArray(stage.tasks) && stage.tasks.length){
      task = stage.tasks.find(t => !QuestState.isTaskDone(npc.id, t)) || stage.tasks[0];
      if (task?.countGoal != null){
        const rec = (QuestState.getNPC(npc.id).tasks[task.id]) || { count:0 };
        cur  = Math.min(rec.count|0, task.countGoal|0);
        goal = task.countGoal|0;
      }
    }

    const ready = QuestState.isStageComplete?.(npc.id) || (goal>0 && cur>=goal);
    return { npc, stage, task, cur, goal, ready };
  }
  return null;
}

export default ActiveQuestHUD;
