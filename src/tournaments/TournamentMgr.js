// src/tournaments/TournamentMgr.js (v2)
// Senior refactor: sturdier flow, task-aware bot context, optional difficulty & draw rules.
// Public events and general behavior stay intact. enter1v1 remains backwards-compatible.
//
// New features:
// • levelId support → adjusts bot skill/emptyRate (configurable mapping below)
// • Bot gets live context (task, time left, scores) via setContext()
// • Optional tie-as-draw payout (cfg.tieIsDraw)
// • Safer timers/cleanup; consistent finish guard; defensive awaits
//
// Events: 'matching', 'start', 'tick', 'update', 'finish', 'error' — unchanged

import { DEFAULTS, buildRandomTask, pickRandomLocationId } from './TournamentTypes.js';
import BotAngler from './BotAngler.js';

// Difficulty presets (feel free to tweak)
const BOT_SKILL = { rookie:0.35, casual:0.5, skilled:0.65, pro:0.8, expert:0.9 };
const BOT_EMPTY = { rookie:0.35, casual:0.30, skilled:0.26, pro:0.22, expert:0.18 };

export class TournamentMgr extends Phaser.Events.EventEmitter {
  constructor(scene, deps = {}) {
    super();
    this.s = scene;
    this.deps = deps;
    this.state = 'idle';

    this._bot = null;
    this._leftSec = 0;
    this._tickEvt = null;
    this._task = null;
    this._locId = null;
    this._score = new Map();
    this._names = new Map();
    this._history = [];
    this._cfg = null; // last run cfg

    this.s.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this._cleanup());
  }

  _cleanup() {
    try { this._tickEvt?.remove?.(); } catch {}
    try { this._bot?.stop?.(); } catch {}
    this._tickEvt = null;
    this._bot = null;
    this._history = [];
    this._score = new Map();
    this._names = new Map();
    this._task = null;
    this._locId = null;
    this._leftSec = 0;
    this._cfg = null;
    this.state = 'idle';
  }

  get running() { return this.state === 'running'; }
  get timeLeftSec() { return Math.max(0, this._leftSec | 0); }
  get task() { return this._task; }
  get locId() { return this._locId; }

  getSnapshot() {
    return {
      state: this.state, locId: this._locId, left: this._leftSec,
      task: this._task, scores: Object.fromEntries(this._score),
      names: new Map(this._names), history: [...this._history]
    };
  }

  abort(reason='aborted') {
    if (this.state === 'running' || this.state === 'matching') {
      this._cleanup();
      this.emit('error', { code: reason });
      return true;
    }
    return false;
  }

  /**
   * Start 1v1. Options are backward compatible and can include:
   * { entryFee, matchTimeoutSec, durationSec, levelId, locId, tieIsDraw }
   */
  async enter1v1({ entryFee, matchTimeoutSec, durationSec, levelId='pro', locId=null, tieIsDraw=false } = {}) {
    if (this.state !== 'idle') { this.emit('error', { code:'busy' }); return false; }

    const cfg = {
      entryFee: entryFee ?? DEFAULTS.entryFee,
      matchTimeoutSec: matchTimeoutSec ?? DEFAULTS.matchTimeoutSec,
      durationSec: durationSec ?? DEFAULTS.durationSec,
      levelId: levelId || 'pro',
      locId: locId || null,
      tieIsDraw: !!tieIsDraw,
    };
    this._cfg = cfg;

    if (!this.deps.tryTakeEntry?.(cfg.entryFee)) {
      this.emit('error', { code: 'no_money' });
      return false;
    }

    // Matching (proto: just a wait)
    this.state = 'matching';
    this.emit('matching', { timeoutSec: cfg.matchTimeoutSec });
    await new Promise(r => this.s.time.delayedCall((cfg.matchTimeoutSec * 1000) | 0, r));
    if (this.state !== 'matching') return false; // aborted during matching

    // Start: pick location and a single shared task
    this._locId = cfg.locId || pickRandomLocationId();
    this._task = buildRandomTask(this._locId);

    if (typeof this.deps.switchLocation === 'function') {
      try { await this.deps.switchLocation(this._locId); } catch {}
    }

    // Scores / names
    const me = this.deps.getPlayer?.() || { id: 'you', name: 'Вы' };
    this._score = new Map([['you', null], ['bot', null]]); // explicit nulls for HUD
    this._names = new Map([[me.id, me.name], ['bot', 'Бот']]);
    this._history = [];

    // Bot with difficulty presets
    const skill = BOT_SKILL[cfg.levelId] ?? 0.8;
    const empty = BOT_EMPTY[cfg.levelId] ?? 0.22;
    this._bot = new BotAngler(
      this.s,
      { id: 'bot', name: 'Бот', locId: this._locId, emptyRate: empty, skill },
      (c) => this.reportCatch(c)
    );
    // Provide live context so the bot adapts during the match
    this._bot.setContext({
      getTask:     () => this._task,
      getTimeLeft: () => this._leftSec,
      getScores:   () => this._score,
    });

    // Timer
    this._leftSec = cfg.durationSec | 0;
    this.state = 'running';
    this.emit('start', {
      locId: this._locId,
      task: this._task,
      endsInSec: this._leftSec,
      scores: Object.fromEntries(this._score),
      names: this._names
    });

    this._tickEvt = this.s.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        if (this.state !== 'running') return; // defensive
        this._leftSec -= 1;
        if (this._leftSec < 0) this._leftSec = 0;
        this.emit('tick', { leftSec: this._leftSec });
        if (this._leftSec <= 0) this._finish(cfg.entryFee);
      }
    });

    this._bot.start();
    return true;
  }

  // Call on any catch (player or bot)
  reportCatch({ whoId = 'you', whoName = 'Вы', speciesId, weightKg }) {
    if (!this.running) return;

    if (whoName) this._names.set(whoId, whoName);

    const s = this._task?.scoreOfCatch?.({ speciesId, weightKg });
    if (s == null) return; // not relevant for current task

    const had = this._score.get(whoId);
    const better = this._task.better(s, had);
    if (better) this._score.set(whoId, s);

    this._history.unshift({ at: this.s.time.now, whoId, speciesId, weightKg });
    if (this._history.length > 8) this._history.pop();

    const leader = this._pickLeader();
    this.emit('update', {
      task: this._task,
      leader,
      leftSec: this._leftSec,
      lastCatch: { whoId, speciesId, weightKg },
      scores: Object.fromEntries(this._score),
      names: this._names
    });
  }

  _pickLeader() {
    let bestId = null, bestVal = null;
    for (const [id, val] of this._score.entries()) {
      if (val == null) continue;
      if (bestId == null) { bestId = id; bestVal = val; continue; }
      const isBetter = this._task.better(val, bestVal);
      if (isBetter) { bestId = id; bestVal = val; }
    }
    if (!bestId) return null;
    return { id: bestId, name: this._names.get(bestId) || bestId, val: bestVal };
  }

  _finish(entryFee) {
    if (this.state === 'finished' || this.state === 'idle') return; // guard double finish

    try { this._bot?.stop?.(); } catch {}
    try { this._tickEvt?.remove?.(); } catch {}
    this._tickEvt = null;
    this.state = 'finished';

    // Decide leader; optional tie-as-draw if both scored and neither better
    const youVal = this._score.get('you');
    const botVal = this._score.get('bot');
    const bothScored = (youVal != null) && (botVal != null);
    const tie = bothScored && !this._task.better(youVal, botVal) && !this._task.better(botVal, youVal);

    let leader = this._pickLeader();
    let draw = false;
    if (this._cfg?.tieIsDraw && tie) { leader = null; draw = true; }

    // Payouts: bank = 2 * entry; draw → refund entry
    if (leader) {
      const youWin = (leader.id === 'you');
      const bank = entryFee * 2;
      const prize = youWin ? bank : 0;
      if (prize && typeof this.deps.addCoins === 'function') this.deps.addCoins(prize);
      this.emit('finish', { leader, prize, bank, draw: false, scores: Object.fromEntries(this._score), task: this._task });
    } else {
      // draw
      const refund = entryFee;
      if (typeof this.deps.addCoins === 'function') this.deps.addCoins(refund);
      this.emit('finish', { leader: null, prize: refund, bank: entryFee * 2, draw: true, scores: Object.fromEntries(this._score), task: this._task });
    }

    // auto cleanup after a short delay
    this.s.time.delayedCall(2500, () => this._cleanup());
  }
}
export default TournamentMgr;
