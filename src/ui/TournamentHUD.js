// src/ui/TournamentHUD.js (v4.1, senior refactor + bugfix for closestToWeight)
// — Architecture: small subviews + explicit layout passes + zero GC per frame
// — Public API kept compatible with v3 (showMatching, showRunning, setTick, setLeader, setLast, setScores, showFinish, hide, toggleCollapse, destroy)
// — Fixes in 4.1:
//    • LeaderChip now shows the *best scoring catch* of the current leader, not the last catch → fixes wrong fish name for closestToWeight
//    • Initial leader detection uses task.better(a,b) (not a ≥ b) → works for both max and min targets
//    • Tracks per-player best catch locally without changing manager API
// — Other improvements from v4:
//    • Header/timer alignment, collapsed header, history height, generous hit-areas
//    • Clean disposal on SHUTDOWN; compact subviews; result micro-banner
//    • bindTournamentHUD(hud, mgr) helper

import UI from './theme.js';
import { describeTask, formatTaskScore, speciesRuName, formatKg } from '../tournaments/TournamentTypes.js';
import VM from '../vm.js';

const HUD_Z = ((UI?.z?.wallet ?? 940) + 40) | 0;
const FNT = 'Inter, Arial';
const THEME = Object.freeze({
  panelBg: 0x101826, panelA: 0.92,
  panelStroke: 0xffffff, panelStrokeA: 0.12,
  headBevelA: 0.03,
  txtMain: '#EAF', txtSoft:'#CFE', txtDim:'#8aa1c2', txtWarn:'#ffb3b3',
  gold:'#ffd54f', leaderChipBg:0x0f1626,
  badgeSearch: 0x39c26d, badgeRun: 0x3aa3ff, badgeFinishWin:0x39c26d, badgeFinishDraw:0x8aa1c2, badgeFinishLose:0xff8a65,
  timeFill: 0x3aa3ff
});
const METRICS = Object.freeze({
  wMin: 280, wMax: 428, pad: 12, round: 14,
  rowH: 22, gapY: 8
});

/** Small helper: create text */
function t(scene, size, color, originX=0, originY=0.5, style={}){
  return scene.add.text(0,0,'',{ fontFamily:FNT, fontSize:String(size)+'px', color, ...style }).setOrigin(originX,originY);
}

/** Hit zone maker with generous clickable area */
function mkHitZone(scene, w, h, originX=0.5, originY=0.5){
  return scene.add.zone(0,0,w,h).setOrigin(originX,originY).setInteractive({ useHandCursor:true });
}

// ——————————————————————————————————————————————————————————————————————
// Subview: LeaderChip (self-measuring, clamps to max width)
// ——————————————————————————————————————————————————————————————————————
class LeaderChip {
  constructor(scene){
    this.s = scene;
    this.c = scene.add.container(0,0);
    this.g = scene.add.graphics();
    this.medal = t(scene, 13, THEME.gold, 0, 0.5);
    this.who   = t(scene, 12, THEME.txtMain, 0, 0.5);
    this.line  = t(scene, 12, THEME.txtSoft, 0, 0.5);
    this.c.add([this.g, this.medal, this.who, this.line]);
    this.c.setSize(10, 22);

    this._name='—'; this._suffix=''; this._medal='•';
  }
  set(name, suffix, medal){ this._name=name||'—'; this._suffix=suffix||''; this._medal=medal||'•'; this._paint(); }
  _paint(){
    const padX=8, h=22, R=10;
    this.medal.setText(this._medal);
    this.who.setText(this._name);
    this.line.setText(this._suffix);

    const w = Math.max(120, Math.floor(this.who.width + this.line.width + 32));
    this.g.clear();
    this.g.fillStyle(THEME.leaderChipBg, 1).fillRoundedRect(0,0,w,h,R);
    this.g.lineStyle(2, THEME.panelStroke, 0.10).strokeRoundedRect(0,0,w,h,R);
    this.g.fillStyle(0xffffff,0.04).fillRoundedRect(2,2,w-4,12,R-6);

    this.medal.setPosition(padX, h/2);
    this.who.setPosition(padX+18, h/2);
    this.line.setPosition(padX+18 + this.who.width + 8, h/2);
    this.c.setSize(w,h);
  }
  /** Reduce texts so that width ≤ maxW */
  fit(maxW){
    if (!maxW) return; this._paint(); if (this.c.width <= maxW) return;
    // shrink suffix first
    let s = this.line.text||''; let wNow = this.c.width;
    while (s.length>3 && wNow>maxW){ s = s.slice(0,-2) + '…'; this.line.setText(s); this._paint(); wNow=this.c.width; }
    // then shrink name
    let n = this.who.text||''; wNow = this.c.width;
    while (n.length>3 && wNow>maxW){ n = n.slice(0,-2) + '…'; this.who.setText(n); this._paint(); wNow=this.c.width; }
  }
  setPosition(x,y){ this.c.setPosition(x,y); }
  setDepth(z){ this.c.setDepth(z); }
  setVisible(v){ this.c.setVisible(v); }
  destroy(){ try{ this.c.destroy(true);}catch{} }
}

// ——————————————————————————————————————————————————————————————————————
// Subview: ScoreRow (rank + dot + name + value)
// ——————————————————————————————————————————————————————————————————————
class ScoreRow {
  constructor(scene, label){
    this.s=scene; this.row=scene.add.container(0,0);
    this.rank = t(scene, 14, THEME.gold, 0, 0.5);
    this.dot  = t(scene, 14, THEME.txtDim, 0, 0.5).setText('•');
    this.name = t(scene, 12, '#EAF', 0, 0.5).setText(label||'—');
    this.val  = t(scene, 12, THEME.txtSoft, 1, 0.5).setText('—');
    this.row.add([this.rank, this.dot, this.name, this.val]);
    this.row.setSize(260, METRICS.rowH);
  }
  place(leftX, y, valX){
    this.row.setPosition(leftX, y);
    this.rank.setPosition(leftX, y);
    this.dot.setPosition(leftX+18, y);
    this.name.setPosition(leftX+32, y);
    this.val.setPosition(valX, y);
  }
  setRank(isGold){ this.rank.setText(isGold?'🥇':'🥈'); }
  setValText(txt){ this.val.setText(txt ?? '—'); }
  setLead(v){ this.name.setStyle(v?{color:'#EAF'}:{color:'#b9c7da'}); this.dot.setColor(v?THEME.gold:THEME.txtDim); }
  destroy(){ try{ this.row.destroy(true);}catch{} }
}

// ——————————————————————————————————————————————————————————————————————
// Subview: HistoryList (fixed 3 rows, dedup by key)
// ——————————————————————————————————————————————————————————————————————
class HistoryList {
  constructor(scene, width){
    this.s=scene; this.wrap=scene.add.container(0,0); this.items=[]; this._data=[]; this._seen=new Set();
    this.title=t(scene,12,THEME.txtDim,0,0.5).setText('Последние уловы'); this.wrap.add(this.title);
    for(let i=0;i<3;i++) this.items.push(this._mkRow());
    for(const it of this.items) this.wrap.add(it.row);
    this.width=width|0; this._relayout();
  }
  _mkRow(){
    const row=this.s.add.container(0,0).setVisible(false);
    const chip=this.s.add.graphics();
    const who=t(this.s,11,'#0b1528',0.5,0.5).setText('—');
    const line=t(this.s,11,THEME.txtDim,0,0.5);
    row.add([chip,who,line]);
    return { row, chip, who, line };
  }
  _relayout(){
    this.title.setPosition(0,0);
    for(let i=0;i<3;i++){ const y=18 + i*18; this.items[i].row.setPosition(0,y); }
    const h = 18 + 3*18; this.wrap.setSize(this.width, h);
  }
  clear(){ this._data.length=0; this._seen.clear(); this._paint(); }
  push({ whoId, whoName, speciesId, weightKg }){
    const key = `${whoId}|${speciesId}|${Math.round((weightKg||0)*1000)}`;
    if (this._seen.has(key)) { this._paint(); return; }
    this._seen.add(key);
    const line = `${speciesRuName(speciesId)} ${formatKg(weightKg)} кг`;
    this._data.unshift({ key, whoId, whoName, line });
    if (this._data.length>3){ const r=this._data.pop(); this._seen.delete(r.key); }
    this._paint(true);
  }
  _paint(animate=false){
    for(let i=0;i<3;i++){
      const ui=this.items[i]; const item=this._data[i];
      if (!item){ ui.row.setVisible(false); continue; }
      const isYou=item.whoId==='you';
      const chipW=46, chipH=16, r=8;
      ui.chip.clear(); ui.chip.fillStyle(isYou?0x93f5b9:0x8aa1c2,1).fillRoundedRect(0,0,chipW,chipH,r);
      ui.who.setText(isYou?'Вы':'Соперник').setPosition(chipW/2, chipH/2).setColor('#0b1528');
      ui.line.setText(item.line).setColor(i===0?'#EAF':THEME.txtDim).setPosition(chipW+8, chipH/2);
      ui.row.setSize(this.width, chipH).setVisible(true);
      if (animate && i===0){ ui.row.setAlpha(0).setY(ui.row.y+6); this.s.tweens.add({ targets:ui.row, alpha:1, y:'-=6', duration:160, ease:'Cubic.Out' }); }
    }
  }
  setPosition(x,y){ this.wrap.setPosition(x,y); }
  setVisible(v){ this.wrap.setVisible(v); }
  get bottom(){ return this.wrap.y + 18 + 3*18; }
  destroy(){ try{ this.wrap.destroy(true);}catch{} }
}

// ——————————————————————————————————————————————————————————————————————
// Subview: TimeRail (vertical progress bar + knob, single paint entry)
// ——————————————————————————————————————————————————————————————————————
class TimeRail {
  constructor(scene){ this.s=scene; this.g = scene.add.graphics().setScrollFactor(0); this.ratio=0; this.enabled=true; }
  _geom(panel){
    const padX=6, padTop=40, padBottom=10;
    const x = panel.x + panel.w - padX - 4;
    const y = panel.y + padTop;
    const h = Math.max(34, panel.y + panel.h - padBottom - y);
    return { x, y, w:4, h };
  }
  paint(panel, ratio){ this.ratio = Phaser.Math.Clamp(ratio||0,0,1); const {x,y,w,h}=this._geom(panel);
    const fillH = Math.max(2, Math.round(h*this.ratio)); const fy=y; const ky=fy+fillH; const r=5;
    this.g.clear();
    this.g.fillStyle(0x0e1422,1).fillRoundedRect(x,y,w,h,3);
    this.g.lineStyle(1, THEME.panelStroke, 0.12).strokeRoundedRect(x,y,w,h,3);
    this.g.fillStyle(THEME.timeFill, 0.95).fillRoundedRect(x,fy,w,fillH,3);
    // knob (two circles)
    this.g.fillStyle(THEME.timeFill, 0.22).fillCircle(x+w/2, ky, r+3);
    this.g.fillStyle(0xffffff, 1).fillCircle(x+w/2, ky, r);
    this.g.lineStyle(2, THEME.timeFill, 1).strokeCircle(x+w/2, ky, r);
    this.g.setVisible(this.enabled);
  }
  setEnabled(v){ this.enabled = !!v; this.g.setVisible(this.enabled); }
  destroy(){ try{ this.g.destroy(); }catch{} }
}

// ——————————————————————————————————————————————————————————————————————
// Main view: TournamentHUD
// ——————————————————————————————————————————————————————————————————————
export class TournamentHUD {
  /** @param {Phaser.Scene} scene */
  constructor(scene, opts={}){
    this.s=scene; this.opts=opts;
    this.state='hidden';

    // metrics/theme
    this.w = Phaser.Math.Clamp((opts.width ?? 304), METRICS.wMin, METRICS.wMax);
    this.pad = METRICS.pad;
    this.offsetX = opts.offsetX ?? 14;
    this.offsetY = opts.offsetY ?? 6;
    this.z = opts.z ?? HUD_Z;
    this.topSafeFn = (typeof opts.topSafeFn==='function') ? opts.topSafeFn : ()=>12;

    // root + bg + mask
    this.root = scene.add.container(0,0).setDepth(this.z).setScrollFactor(0).setVisible(false).setAlpha(0);
    this.bg = scene.add.graphics().setScrollFactor(0); this.root.add(this.bg);
    this._maskG = scene.add.graphics().setScrollFactor(0).setVisible(false);
    this._mask = new Phaser.Display.Masks.GeometryMask(scene, this._maskG); this.root.setMask(this._mask);

    // header
    this.icon  = t(scene,18,'#fff',0,0.5).setText('🏆');
    this.title = t(scene,14,'#EAF',0,0.5).setText('1v1 Турнир');
    this.badge = t(scene,11,'#101826',1,0.5,{ fontStyle:'600' }).setText('—');
    this.btnCollapse = this._mkIconBtn('▸', ()=>this.toggleCollapse());
    this.root.add([this.icon,this.title,this.badge,this.btnCollapse.g]);

    // task + info-row
    this.task  = t(scene,12,'#CFE',0,0,{ wordWrap:{ width:this.w - this.pad*2 } }).setText('—');
    this.matchText = t(scene,12,THEME.txtDim,0,0.5);
    this.timer = t(scene,20,'#fff',1,0.5).setText('00:00');

    // leader chip (single)
    this.leaderChip = new LeaderChip(scene); this.leaderChip.setDepth(this.z+1);
    this.root.add([this.task,this.matchText,this.timer,this.leaderChip.c]);

    // scores
    this.scoreWrap = scene.add.container(0,0); this.sYou = new ScoreRow(scene,'Вы'); this.sBot = new ScoreRow(scene,'Соперник');
    this.scoreWrap.add([this.sYou.row, this.sBot.row]); this.root.add(this.scoreWrap);

    // history
    this.history = new HistoryList(scene, this.w - this.pad*2); this.root.add(this.history.wrap);

    // time rail
    this.timeRail = new TimeRail(scene); this.root.add(this.timeRail.g);

    // fx layer
    this.fxLayer = scene.add.container(0,0).setDepth(this.z+2).setScrollFactor(0); this.root.add(this.fxLayer);

    // state data
    this._collapsed = !!VM?.get?.('tourHudCollapsed');
    this._histLastKey = null;
    this._leaderId = null;
    this._lastCatchById = { you:null, bot:null };
    this._bestCatchById = { you:null, bot:null }; // NEW: track best-scoring catch per player
    this._leaderSnap = null; // { whoId, name, line }

    this._taskRef = null; // NEW: current task, used to evaluate catches locally
    this._runTotal = 0; this._matchTotal = 0; this._left = 0;
    this._matchTickEvt = null; this._urgencyTween = null; this._resultCard=null;

    this._panel = { x:0,y:0,w:this.w,h:140 }; this._boxMemo = null; this._ratioMemo = 0;

    // initial layout
    this._layout(true); this._paintPanel(true); this.timeRail.paint(this._panel, 0);

    // events
    scene.scale.on('resize', this._onResize, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, ()=>this.destroy());
  }

  // ——— Public API ———
  showMatching(timeoutSec=10){
    this.state='matching'; this._ensureVisible();
    this._setBadge('поиск', THEME.badgeSearch, '#101826');
    this.task.setText('Ищем соперника…');
    this.history.clear();
    this._leaderId=null; this._leaderSnap=null; this._runTotal=0; this._matchTotal=Math.max(1,timeoutSec|0);
    this._taskRef=null; this._bestCatchById={ you:null, bot:null }; this._lastCatchById={ you:null, bot:null };
    this._setTimer(timeoutSec); this._startCountdown('matching', timeoutSec);
    this._applyScores(null,null,null);
    this._refreshLeaderChip(); this._layout();
  }

  showRunning(task, scores, names, endsInSec){
    this.state='running'; this._killCountdown(); this._ensureVisible();
    this._setBadge('идёт матч', THEME.badgeRun, '#101826');
    this._taskRef = task; // NEW: remember task
    this.task.setText(describeTask(task) || '—'); this.matchText.setText(''); this.history.clear();
    this._runTotal=Math.max(1, endsInSec|0); this._setTimer(endsInSec);
    this._applyScores(scores, names, task); this._refreshLeaderChip(); this._layout();
  }

  setTick(sec){ this._setTimer(sec); this._updateTimeVisuals(sec); }

  setLeader(leader, task){
    if (!task) return; this._taskRef = task; // keep in sync
    this._leaderId = leader?.id || null;
    const val = (leader && leader.val != null) ? leader.val : null;
    this._applyLeader(this._leaderId, task, val); this._reorderScoreRows(); this._refreshLeaderChip();
  }

  setLast(lastCatch, names){
    if (!lastCatch) return;
    if (lastCatch?.whoId) this._lastCatchById[lastCatch.whoId] = lastCatch;
    const whoName = names?.get?.(lastCatch?.whoId) || names?.[lastCatch?.whoId] || (lastCatch?.whoId==='you'?'Вы':'Соперник');
    this.history.push({ whoId:lastCatch.whoId, whoName, speciesId:lastCatch.speciesId, weightKg:lastCatch.weightKg });

    // NEW: update best catch snapshot locally using current task
    if (this._taskRef?.scoreOfCatch){
      const s = this._taskRef.scoreOfCatch({ speciesId:lastCatch.speciesId, weightKg:lastCatch.weightKg });
      if (s != null){
        const prev = this._bestCatchById[lastCatch.whoId];
        const isBetter = !prev ? true : (this._taskRef.better?.(s, prev.val) ?? false);
        if (isBetter){ this._bestCatchById[lastCatch.whoId] = { speciesId:lastCatch.speciesId, weightKg:lastCatch.weightKg, val:s }; }
      }
    }
    this._refreshLeaderChip();
  }

  setScores(scores, names, task){ this._taskRef = task || this._taskRef; this._applyScores(scores, names, this._taskRef); }

  showFinish({ leader, prize, bank, draw, scores, task }){
    this.state='finished'; this._taskRef = task || this._taskRef;
    const youWin = (!!leader && leader.id==='you');
    const txt = draw ? `Ничья · возврат ${prize}` : (youWin ? `Победа · приз ${prize}` : `Поражение · банк ${bank}`);
    this._setBadge('финиш', youWin?THEME.badgeFinishWin:(draw?THEME.badgeFinishDraw:THEME.badgeFinishLose), '#101826');
    this.task.setText(`${describeTask(this._taskRef)||'—'} · ${txt}`);
    this.matchText.setText('');
    this._applyScores(scores, null, this._taskRef); this._updateTimeVisuals(0, true); this._stopUrgencyPulse(); this._layout();
    this._celebrateFinish({ youWin, draw, prize, bank }); this._showResultCard({ youWin, draw, prize, bank });
  }

  hide(){ this._fade(false); this.state='hidden'; }
  toggleCollapse(){ this._collapsed=!this._collapsed; VM?.set?.('tourHudCollapsed', this._collapsed); this.btnCollapse.t.setText(this._collapsed?'▾':'▸'); this._layout(true); }

  destroy(){
    try{ this.s.scale?.off?.('resize', this._onResize, this);}catch{}
    this._killCountdown(); this._stopUrgencyPulse();
    try{ this.root?.clearMask?.(true);}catch{}
    try{ this._maskG?.destroy?.(); }catch{}
    try{ this.fxLayer?.destroy?.(); }catch{}
    try{ this.leaderChip?.destroy?.(); }catch{}
    try{ this.sYou?.destroy?.(); this.sBot?.destroy?.(); }catch{}
    try{ this.history?.destroy?.(); }catch{}
    try{ this.timeRail?.destroy?.(); }catch{}
    try{ this.root?.destroy?.(); }catch{}
  }

  // ——— UI bits ———
  _mkIconBtn(label, onClick){
    const t0 = t(this.s,14,'#CFE',1,0.5).setText(label);
    const hit = mkHitZone(this.s, 28, 28, 1, 0.5);
    const g = this.s.add.container(0,0,[t0,hit]);
    hit.on('pointerover',()=> t0.setAlpha(0.9)); hit.on('pointerout',()=> t0.setAlpha(1)); hit.on('pointerdown', onClick);
    return { g, t: t0, hit };
  }

  // ——— State helpers ———
  _ensureVisible(){ this._fade(true); }
  _fade(v){ if (v){ this.root.setVisible(true); this.s.tweens.add({ targets:this.root, alpha:1, duration:140, ease:'Cubic.Out' }); }
             else    this.s.tweens.add({ targets:this.root, alpha:0, duration:140, ease:'Cubic.Out', onComplete:()=>this.root.setVisible(false) }); }

  _setBadge(text, bgCol, fg){
    this.badge.setText(text).setColor(fg||'#101826');
    if (!this._badgeBg){ this._badgeBg=this.s.add.graphics(); this.root.addAt(this._badgeBg, this.root.getIndex(this.badge)); }
    const w = this.badge.width + 8, h=18, r=6;
    this._badgeBg.clear(); this._badgeBg.fillStyle(bgCol ?? THEME.badgeRun,1).fillRoundedRect(0,0,w,h,r);
  }

  _setTimer(sec){ const s = Math.max(0, sec|0); const mm=String((s/60|0)).padStart(2,'0'); const ss=String(s%60).padStart(2,'0'); this.timer.setText(`${mm}:${ss}`); this._layout(); }

  _startCountdown(kind,totalSec){ this._killCountdown(); let left=Math.max(0,totalSec|0);
    const tick=()=>{ if (this.state!==kind) return; left=Math.max(0,left-1); this._setTimer(left); this._updateTimeVisuals(left); if (left<=0) return; this._matchTickEvt=this.s.time.delayedCall(1000,tick); };
    this._updateTimeVisuals(left); tick();
  }
  _killCountdown(){ try{ this._matchTickEvt?.remove?.(); }catch{} this._matchTickEvt=null; }

  _applyLeader(whoId, task, val){
    const youLead = (whoId==='you'), botLead=(whoId==='bot');
    this.sYou.setLead(youLead); this.sBot.setLead(botLead);
    this.sYou.setRank(youLead); this.sBot.setRank(botLead);
    const leaderValTxt = formatTaskScore(task, val);
    if (youLead && leaderValTxt) this.sYou.setValText(leaderValTxt);
    if (botLead && leaderValTxt) this.sBot.setValText(leaderValTxt);
  }

  _reorderScoreRows(){
    const topY=this.sYou.row.y, botY=this.sBot.row.y; const youFirst=(this._leaderId==='you');
    const youTargetY = youFirst ? topY : botY; const botTargetY = youFirst ? botY : topY;
    this.s.tweens.add({ targets:this.sYou.row, y:youTargetY, duration:180, ease:'Cubic.Out' });
    this.s.tweens.add({ targets:this.sBot.row, y:botTargetY, duration:180, ease:'Cubic.Out' });
    this.sYou.setLead(youFirst); this.sBot.setLead(!youFirst);
  }

  _applyScores(scores, names, task){
    if (names){ const youName = names.get?.('you') ?? names['you'] ?? 'Вы'; const botName = names.get?.('bot') ?? names['bot'] ?? 'Соперник'; this.sYou.name.setText(youName); this.sBot.name.setText(botName); }
    const ent=(o,k)=> (o?.get?.(k)) ?? (o?.[k]);
    const youVal = scores ? ent(scores,'you') : null; const botVal = scores ? ent(scores,'bot') : null;
    this.sYou.setValText(youVal==null?'—':formatTaskScore(task,youVal));
    this.sBot.setValText(botVal==null?'—':formatTaskScore(task,botVal));

    // Initial leader detection MUST respect task.better (not ≥)
    if (!this._leaderId && youVal!=null && botVal!=null && task?.better){
      if (task.better(youVal, botVal)) this._leaderId='you';
      else if (task.better(botVal, youVal)) this._leaderId='bot';
      else this._leaderId='you'; // tie → stable priority to 'you'
      this._applyLeader(this._leaderId, task, this._leaderId==='you'?youVal:botVal);
      this._reorderScoreRows();
    }
  }

  _bestSnapshotFor(id){
    // Prefer best-scoring catch; fallback to last catch of that player
    return this._bestCatchById[id] || this._lastCatchById[id] || null;
  }

  _refreshLeaderChip(){
    const whoId=this._leaderId||null;
    const best = whoId ? this._bestSnapshotFor(whoId) : null; // NEW
    let name = (whoId==='you')? (this.sYou.name.text||'Вы') : (whoId==='bot')? (this.sBot.name.text||'Соперник') : 'Нет лидера';
    let line='';
    if (best && best.speciesId!=null && best.weightKg!=null){ line = ' — ' + speciesRuName(best.speciesId) + ' ' + formatKg(best.weightKg) + ' кг'; }
    else if (whoId) { line=' — лидирует'; }
    this._leaderSnap = { whoId, name, line };
    this.leaderChip.set(name, line, whoId?'🥇':'•');
    // clamped in layout
  }

  // ——— Layout ———
  _onResize=()=>{ this._layout(true); };
  _layout(force=false){
    const W = this.s.scale.width, H=this.s.scale.height; const topSafe = Math.max(8, (this.topSafeFn?this.topSafeFn():8));
    const x = Math.max(8, W - this.offsetX - this.w); const y = Math.max(topSafe + this.offsetY, 8);

    // header
    const headY = y + this.pad + 8;
    this.icon.setPosition(x + this.pad, headY);
    this.title.setPosition(x + this.pad + 24, headY);

    const badgeW = Math.max(46, this.badge.width + 8); const badgeX = x + this.w - this.pad; const badgeY=headY;
    this._badgeBg && this._badgeBg.setPosition(badgeX - badgeW, badgeY - 9);
    this.badge.setPosition(badgeX - 4, badgeY);
    this.btnCollapse.g.setPosition(x + this.w - this.pad - badgeW - 6, headY);

    // task
    const taskY = Math.round(headY + 18);
    this.task.setWordWrapWidth(this.w - this.pad*2); this.task.setPosition(x + this.pad, taskY);

    // info-row: matchText (left), chip (left), timer (right)
    const infoY = Math.round(taskY + this.task.height + 10);
    const leftX = x + this.pad; const rightX = x + this.w - this.pad - 10;
    this.matchText.setPosition(leftX, infoY);
    this.timer.setPosition(rightX, infoY);

    // chip on the same baseline, clamped to remaining space
    const lcX = leftX; const lcY = infoY - this.leaderChip.c.height/2 + 11; this.leaderChip.setPosition(lcX, lcY);
    const maxLeaderW = Math.max(120, this.timer.x - 16 - lcX); this.leaderChip.fit(maxLeaderW);

    // scores (two rigid rows under info)
    const scoreYTop = Math.round(infoY + 22); const rowGap = METRICS.rowH;
    const valX = x + this.w - this.pad - 16;
    this.sYou.place(leftX, scoreYTop, valX); this.sBot.place(leftX, scoreYTop + rowGap, valX);

    // history
    const histY = Math.round(scoreYTop + rowGap + 26); this.history.setPosition(leftX, histY);

    // visibility per state
    const contentVisible = !this._collapsed; this.scoreWrap.setVisible(contentVisible); this.history.setVisible(contentVisible); this.matchText.setVisible(this.state==='matching');

    // bottom edge calc
    const historyBottom = this.history.bottom; const innerBottomExpanded = Math.min(H - this.pad, historyBottom + this.pad);
    const innerBottomCollapsed = infoY + 32; // header line only
    const innerBottom = contentVisible ? innerBottomExpanded : innerBottomCollapsed;

    const h = Math.max(96, Math.round(innerBottom - y) + this.pad); this._panel = { x, y, w:this.w, h };
    this._paintPanel(force); this.timeRail.paint(this._panel, this._ratioMemo);
  }

  _paintPanel(force=false){ const {x,y,w,h}=this._panel; const memo=`${x},${y},${w},${h}`; if (!force && this._boxMemo===memo) return; this._boxMemo=memo;
    const rr = METRICS.round;
    this.root.setPosition(0,0); this.bg.clear();
    this.bg.fillStyle(THEME.panelBg,THEME.panelA).fillRoundedRect(x,y,w,h,rr);
    this.bg.lineStyle(2, THEME.panelStroke, THEME.panelStrokeA).strokeRoundedRect(x,y,w,h,rr);
    this.bg.fillStyle(0xffffff,THEME.headBevelA).fillRoundedRect(x+2,y+2,w-4,54,rr-4);
    this._maskG.clear(); this._maskG.fillStyle(0xffffff,1).fillRoundedRect(x,y,w,h,rr);
  }

  _updateTimeVisuals(leftSec, finalize=false){
    const total = (this.state==='matching') ? (this._matchTotal||0) : ((this.state==='running'||this.state==='finished') ? (this._runTotal||0) : 0);
    const left = Math.max(0, leftSec|0);
    const ratio = total>0 ? (1 - (left/total)) : (finalize?1:0);
    this._ratioMemo = Phaser.Math.Clamp(ratio,0,1);
    this.timeRail.paint(this._panel, this._ratioMemo);
    if ((this.state==='running' || this.state==='matching') && left>0 && left<=10) this._startUrgencyPulse(); else this._stopUrgencyPulse();
  }

  _startUrgencyPulse(){ if (this._urgencyTween) return; this._urgencyTween = this.s.tweens.add({ targets:[this.timer], scale:1.05, yoyo:true, repeat:-1, duration:260, ease:'Sine.inOut' }); this.timer.setColor('#ffe082'); }
  _stopUrgencyPulse(){ try{ this._urgencyTween?.stop?.(); }catch{} this._urgencyTween=null; this.timer.setScale(1).setColor('#ffffff'); }

  // ——— Finish FX + Result Card ———
  _celebrateFinish({ youWin, draw, prize, bank }){
    const baseX=this.timer.x, baseY=this.timer.y - 6; const txt = draw ? 'Ничья' : (youWin?`+${prize} монет`:`−${bank} банк`);
    const col = draw ? '#cfd8dc' : (youWin ? '#93f5b9' : '#ffab91');
    const label = this.s.add.text(baseX, baseY, txt, { fontFamily:FNT, fontSize:'16px', color:col })
      .setOrigin(1,1).setDepth(this.z+3).setScrollFactor(0).setAlpha(0);
    this.fxLayer.add(label);
    this.s.tweens.add({ targets:label, y:baseY-12, alpha:1, duration:220, ease:'Cubic.Out', onComplete:()=>{
      this.s.tweens.add({ targets:label, alpha:0, y:baseY-32, delay:900, duration:300, onComplete:()=>{ try{label.destroy();}catch{} } });
    }});

    // lightweight coins burst (texture cached by key)
    const coinKey='__hud_coin_tex'; if (!this.s.textures.exists(coinKey)){
      const gg=this.s.add.graphics(); gg.fillStyle(0xf6d463,1).fillCircle(8,8,8); gg.fillStyle(0xffffff,0.6).fillCircle(5.5,5.5,2.8); gg.lineStyle(2,0xffffff,0.18).strokeCircle(8,8,8); gg.generateTexture(coinKey,16,16); gg.destroy();
    }
    const count = youWin?24:12;
    for (let i=0;i<count;i++){
      const spr=this.s.add.image(baseX-8, baseY-4, coinKey).setDepth(this.z+2).setScrollFactor(0); this.fxLayer.add(spr);
      const ang = Phaser.Math.DegToRad(Phaser.Math.Between(200,340)); const dist = Phaser.Math.Between(48, 120);
      const dx=Math.cos(ang)*dist, dy=Math.sin(ang)*dist;
      this.s.tweens.add({ targets:spr, x:spr.x+dx, y:spr.y+dy, angle:Phaser.Math.Between(-140,140), scale:{from:1,to:0.2}, alpha:{from:1,to:0}, duration:Phaser.Math.Between(700,1000), ease:'Cubic.Out', onComplete:()=>{ try{spr.destroy();}catch{} } });
    }
    this.s.tweens.add({ targets:this.root, x:'+=2', y:'+=1', yoyo:true, repeat:4, duration:30, ease:'Sine.inOut' });
  }

  _showResultCard({ youWin, draw, prize, bank }){
    if (this._resultCard?.destroy) { try{ this._resultCard.destroy(); }catch{} this._resultCard=null; }
    const g=this.s.add.graphics().setScrollFactor(0).setDepth(this.z+4);
    const txt = draw ? 'Ничья' : (youWin?`Победа · +${prize}`:`Поражение · −${bank}`);
    const t0 = this.s.add.text(0,0, txt, { fontFamily:FNT, fontSize:'16px', color:'#0d1321' }).setOrigin(0.5);
    const W=Math.max(220, t0.width+40), H=40, R=12; const col = draw?0xcfd8dc:(youWin?0x93f5b9:0xffab91);
    g.fillStyle(0x000000,0.28).fillRoundedRect(0,0,W,H,R+2); g.fillStyle(col,1).fillRoundedRect(0,0,W,H,R); g.lineStyle(2,0xffffff,0.18).strokeRoundedRect(0,0,W,H,R);
    const c=this.s.add.container(0,0,[g,t0]).setSize(W,H).setScrollFactor(0).setDepth(this.z+4).setAlpha(0).setPosition(this._panel.x + this._panel.w/2 - W/2, this._panel.y - H - 8);
    t0.setPosition(W/2,H/2);
    const hit = mkHitZone(this.s, W, H, 0.5, 0.5); c.add(hit); hit.on('pointerdown', ()=> this.s.tweens.add({ targets:c, alpha:0, y:c.y-10, duration:160, onComplete:()=>{ try{c.destroy();}catch{} } }));
    this.s.tweens.add({ targets:c, alpha:1, y:c.y+10, duration:200, ease:'Cubic.Out', onComplete:()=>{ this.s.tweens.add({ targets:c, alpha:0, delay:1400, duration:220, onComplete:()=>{ try{c.destroy();}catch{} } }); } });
    this._resultCard=c;
  }
}

export default TournamentHUD;

// ——————————————————————————————————————————————————————————————————————
// Helper: bind hud to tournament manager (keeps old external glue tidy)
// Usage: bindTournamentHUD(hud, mgr)
// ——————————————————————————————————————————————————————————————————————
export function bindTournamentHUD(hud, mgr){
  if (!hud || !mgr) return () => {};
  const onMatching = ({ timeoutSec }) => hud.showMatching(timeoutSec);
  const onStart = ({ task, scores, names, endsInSec }) => hud.showRunning(task, scores, names, endsInSec);
  const onTick = ({ leftSec }) => hud.setTick(leftSec);
  const onUpdate = ({ task, leader, lastCatch, scores, names, leftSec }) => { if (leader) hud.setLeader(leader, task); if (lastCatch) hud.setLast(lastCatch, names); if (scores) hud.setScores(scores, names, task); if (typeof leftSec==='number') hud.setTick(leftSec); };
  const onFinish = (payload) => hud.showFinish(payload);
  const onError = (_e) => hud.hide();

  mgr.on('matching', onMatching);
  mgr.on('start', onStart);
  mgr.on('tick', onTick);
  mgr.on('update', onUpdate);
  mgr.on('finish', onFinish);
  mgr.on('error', onError);

  return () => {
    try{ mgr.off('matching', onMatching); mgr.off('start', onStart); mgr.off('tick', onTick); mgr.off('update', onUpdate); mgr.off('finish', onFinish); mgr.off('error', onError);}catch{}
  };
}
