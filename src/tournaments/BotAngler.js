// src/tournaments/BotAngler.js (v2.2 "NeverIdle")
// Smarter & reliable bot: task-aware sampling, aggressive fallbacks, adaptive pacing.

import { spawnFish } from '../sim/spawn.js';
import { FishCatalog } from '../data/fish.js';

/** @typedef {{id?:string,name?:string,locId?:string,bait?:string,emptyRate?:number,skill?:number}} BotCfg */

export class BotAngler {
  /**
   * @param {Phaser.Scene} scene
   * @param {BotCfg} [cfg]
   * @param {(catchInfo:{whoId:string,whoName:string,speciesId:string,weightKg:number})=>void} onCatch
   */
  constructor(scene, { id='bot', name='Бот', locId='lake', bait='worm', emptyRate=0.22, skill=0.65 } = {}, onCatch){
    this.s = scene;
    this.id = id; this.name = name;
    this.locId = locId; this.bait = bait;
    this.emptyRate = Phaser.Math.Clamp(emptyRate, 0, 0.9);
    this.skill = Phaser.Math.Clamp(skill, 0, 1);
    this.onCatch = onCatch;

    /** @type {{ getTask?:()=>any, getTimeLeft?:()=>number, getScores?:()=>Map<string,number> }} */
    this._ctx = null;

    this._tickEvt = null;
    this._fightTO = null;

    this._onShutdown = () => this.stop();
    this.s.events?.once?.(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);
  }

  /** Позволяет боту «видеть» задачу/время/счёт без владения состоянием */
  setContext(ctx){ this._ctx = ctx || null; return this; }

  updateConfig({ locId, bait, emptyRate, skill }={}){
    if (locId) this.locId = locId;
    if (bait)  this.bait  = bait;
    if (emptyRate != null) this.emptyRate = Phaser.Math.Clamp(emptyRate, 0, 0.9);
    if (skill != null) this.skill = Phaser.Math.Clamp(skill, 0, 1);
  }

  start(){
    this.stop();
    // Быстрый первый «подход», чтобы матч не казался пустым
    const first = Phaser.Math.Between(3000, 6000);
    this._tickEvt = this.s.time.addEvent({ delay: first, callback: this._tick, callbackScope: this });
  }

  stop(){
    try { this._tickEvt?.remove?.(); } catch {}
    try { this._fightTO?.remove?.(); } catch {}
    this._tickEvt = null; this._fightTO = null;
  }

  // ———————————————————————————— private ————————————————————————————

  _tick(){
    if (!this._scheduleNext()) return;

    const { skipProb } = this._computeBehavior();
    const skip = Math.random() < skipProb;

    if (!skip){
      const task = this._ctx?.getTask?.();
      const tod  = this.s.timeCycle?.getInfo?.().phase || 'day';

      // Сколько кандидатных забросов пробуем за цикл
      const baseCasts = 1 + Math.round(this.skill * 3); // 1..4
      const casts = Phaser.Math.Clamp(baseCasts + (this._isBehind(task) ? 1 : 0), 1, 6);

      const best = this._pickBestCandidate({ casts, tod, task });

      if (best){
        const fightMs = Phaser.Math.Between(1800, 4200);
        const weightKg = +(best.weightKg || (0.4 + Math.random()*1.2)).toFixed(3);
        this._fightTO = this.s.time.delayedCall(fightMs, () => {
          if (!this._tickEvt) return;
          this.onCatch?.({ whoId: this.id, whoName: this.name, speciesId: best.id, weightKg });
        });
      }
    }
  }

  /** Планирование следующего «подхода» */
  _scheduleNext(){
    const { nextDelay } = this._computeBehavior();
    try { this._tickEvt?.remove?.(); } catch {}
    this._tickEvt = this.s.time.addEvent({ delay: nextDelay, callback: this._tick, callbackScope: this });
    return true;
  }

  _isBehind(task){
    try{
      const scores = this._ctx?.getScores?.(); if (!scores || !task?.better) return false;
      const you = scores.get?.('you') ?? scores['you'] ?? null;
      const bot = scores.get?.('bot') ?? scores['bot'] ?? null;
      if (you==null && bot==null) return false;
      if (you==null) return false;
      if (bot==null) return true;
      return task.better(you, bot); // если у игрока лучше — мы отстаём
    }catch{ return false; }
  }

  /** Динамика паузы и пустых проводок */
  _computeBehavior(){
    const timeLeft = this._ctx?.getTimeLeft?.() ?? 60;
    const losing = this._isBehind(this._ctx?.getTask?.());

    // Базовые паузы
    let minBase = 11000, maxBase = 22000;          // ускорили базу
    const skillShift = (1 - this.skill) * 3000;    // новичок медленнее
    let nextDelay = Phaser.Math.Between((minBase - skillShift)|0, (maxBase - skillShift)|0);

    // Эндшпиль: ускоряемся
    if (timeLeft <= 20) nextDelay = Phaser.Math.Between(5000, 10000);
    if (timeLeft <= 10) nextDelay = Phaser.Math.Between(3500, 8000);

    // Проигрываем → ещё быстрее
    if (losing) nextDelay = Math.round(nextDelay * 0.85);

    // Вероятность пустой проводки
    let skipProb = this.emptyRate;
    if (losing) skipProb *= 0.65; else skipProb *= 1.05;
    if (timeLeft <= 15) skipProb *= 0.7;
    skipProb = Phaser.Math.Clamp(skipProb, 0, 0.7); // верхний потолок по «пустым»

    return { skipProb, nextDelay };
  }

  /**
   * Пробуем несколько спавнов и выбираем лучший по задаче.
   * Всегда возвращаем «рыбу»:
   *  1) лучший по задаче (если есть),
   *  2) любой fish из найденных,
   *  3) синтетический fish из каталога (fallback) — чтобы матч не простаивал.
   */
  _pickBestCandidate({ casts, tod, task }){
    let best=null, bestScore=null, anyFish=null;

    // 1) основная серия попыток (строгая)
    for (let i=0;i<casts;i++){
      const depth = +(0.4 + Math.random()*4.2).toFixed(2);
      const it = spawnFish({ locationId:this.locId, bait:this.bait, timeOfDay:tod, depthM:depth });
      if (!it || it.kind!=='fish') continue;
      anyFish = anyFish || it;

      if (task?.scoreOfCatch && task?.better){
        const s = task.scoreOfCatch({ speciesId: it.id, weightKg: it.weightKg });
        if (s==null) continue;
        if (!best) { best=it; bestScore=s; continue; }
        if (task.better(s, bestScore)) { best=it; bestScore=s; }
      } else {
        // нет задачи — берём первого попавшегося
        return it;
      }
    }

    if (best) return best;

    // 2) расширенная серия попыток (расслабленная): пробуем больше глубин
    if (!anyFish){
      for (let i=0;i<12;i++){
        const depth = +(0.2 + Math.random()*5.0).toFixed(2);
        const it = spawnFish({ locationId:this.locId, bait:this.bait, timeOfDay:tod, depthM:depth });
        if (it && it.kind==='fish'){ anyFish = it; break; }
      }
    }
    if (anyFish) return anyFish;

    // 3) последний рубеж: синтетическая рыба из каталога локации
    const fake = this._fabricateFallbackFish();
    return fake;
  }

  /** Синтезируем правдоподобный улов из каталога, если спавн ничего не дал */
  _fabricateFallbackFish(){
    try{
      const pool = FishCatalog.filter(f => !f.habitats || f.habitats.includes(this.locId));
      const spec = (pool.length ? pool : FishCatalog)[(Math.random()* (pool.length?pool.length:FishCatalog.length))|0];
      const [minW,maxW] = spec.baseWeight || [0.2, 2.0];
      const w = +(minW + Math.random()*(maxW-minW)).toFixed(3);
      return { kind:'fish', id:spec.id, weightKg:w };
    }catch{
      // совсем уж на крайний случай
      return { kind:'fish', id:'roach', weightKg:+(0.25 + Math.random()*0.6).toFixed(3) };
    }
  }
}

export default BotAngler;
