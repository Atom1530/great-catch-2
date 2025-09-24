// === Start Scene (чистый оркестратор; вся рыболовная логика вынесена в FishLogic) ===
import BottomHUD from '../ui/BottomHUD.js';
import { Progress } from '../progression/progress.js';
import { GearDB, getDefaultGear } from '../data/gear.js';
import { RodView } from '../ui/RodView.js';
import UI from '../ui/theme.js';
import { ModalHost } from '../ui/ModalHost.js';
import { LocationMgr } from '../locations/LocationMgr.js';
import VM from '../vm.js';
import { openKeepnetModal } from '../ui/CatchModals.js';
import TopHUD from '../ui/TopHUD.js';
import { TimeCycle } from '../time/TimeCycle.js';
import LocationEditor from '../locations/LocationEditor.js';
import { setRewardSink } from '../quests/QuestRewards.js';
import { onWalletChange } from '../quests/QuestHooks.js';
import { API, Auth } from '../net/api.js';
import ChatOverlay from '../ui/ChatOverlay.js';
import { openProfileModal } from '../ui/ProfileModal.js';
import { ChatClient, LocalChatClient } from '../net/chat.js';
import RoomService from '../net/RoomService.js';
import GearModal from '../ui/GearModal.js';
import AssetHub from '../assets/AssetHub.js';
import TournamentMgr from '../tournaments/TournamentMgr.js';
import { TournamentHUD } from '../ui/TournamentHUD.js';

// ВАЖНО: новая точка входа для всей логики поплавка/поклёвок/боя
import FishLogic from '../logic/FishLogic.js';

export class Start extends Phaser.Scene {
  constructor() {
    super('Start');
    this.locId = 'lake';
    this._onResizeCastZone = null;
    this._onResizeHUD = null;
    this._onPointerDown = null;
  }

  init(data) {
    if (data?.locId) this.locId = data.locId;
  }

  preload() {
    this.locId = VM.get?.('locationId', this.locId) ?? this.locId;

  }

  // Делает слепок стейта для VM и сервера
  _buildPayloadSync() {
    return {
      wallet: this.wallet,
      keepnet: this.keepnet,
      keepnetCap: this.keepnetCap,
      gear: this.gear,
      rigDepthM: this.rigDepthM,
      locationId: this.locationMgr?.getCurrentId?.() || this.locId,
      // дублируем level на верхний уровень (нужно для старых мест)
      level: this.progress?.level | 0,
      progress: { xp: this.progress?.xp | 0, level: this.progress?.level | 0 },
      inventory: this.inventory,
      activeBaitId: this.activeBaitId,
    };
  }

  async create() {
    await Auth.ensure();
    if (!Auth.isAuthed) { this.scene.start('Auth'); return; }

    // --- 1) Локальный стейт из VM (дефолты) ---
    const d = VM.defaults();
    this.uiLock = false;                // глобальный «замок» UI (модалки и т.п.)
    this.SAFE_THR = 90;                 // порог «красной зоны» на барах (виджетам нужен)

    this.inventory = VM.get('inventory') ?? d.inventory;
    this.activeBaitId = VM.get('activeBaitId', 'worm');
    this.gear = VM.get('gear') ?? getDefaultGear();
    this.gear.inv ||= {};
    this.gear.inv.bait = this.inventory?.bait?.[this.activeBaitId] | 0;

    this.keepnet = VM.get('keepnet', d.keepnet);
    this.wallet = VM.get('wallet') ?? d.wallet;
    this.rigDepthM = VM.get('rigDepthM', d.rigDepthM);
    this.keepnetCap = VM.get('keepnetCap', d.keepnetCap ?? 25);
    this.locId = VM.get?.('locationId', this.locId) ?? this.locId;
    // HUD турнира (правый верх, аккуратный виджет)

    // Progress (XP/level) с корректным восстановлением из старых сейвов
    const savedProgress = VM.get('progress');
    const savedLevel = VM.get('level', 1);
    this.progress = new Progress(this);
    if (savedProgress?.xp != null) this.progress.xp = savedProgress.xp | 0;
    if (savedProgress?.level != null) this.progress.level = savedProgress.level | 0;
    else this.progress.level = savedLevel | 0;
    // --- 2) Чат / комнаты ---
    const client = (window.API_BASE && window.io)
      ? new ChatClient(window.io, window.API_BASE)
      : new LocalChatClient();

    this.room = new RoomService(client, {
      onInfo: ({ occupants, capacity }) => this.hud?.setRoomPresence?.(occupants, capacity),
      onMessage: (msg) => this.chatUI?.push?.(msg),
      onError: () => this.showToast?.('Ошибка чата')
    });

    // --- 3) Серверная синхронизация поверх локального стейта ---
    let st = null;
    try { st = window.API_BASE ? await API.loadState() : null; }
    catch (e) { console.warn('loadState failed', e); }
    if (st) {
      this.wallet = st.wallet ?? this.wallet;
      this.keepnet = st.keepnet ?? this.keepnet;
      this.keepnetCap = st.keepnetCap ?? this.keepnetCap;
      this.gear = st.gear ?? this.gear;
      this.rigDepthM = st.rigDepthM ?? this.rigDepthM;
      this.locId = st.locationId || this.locId;
      this.inventory = st.inventory ?? this.inventory;
      this.activeBaitId = st.activeBaitId ?? this.activeBaitId;
      this.gear.inv ||= {};
      this.gear.inv.bait = this.inventory?.bait?.[this.activeBaitId] | 0;
      if (st.progress?.xp != null) this.progress.xp = st.progress.xp | 0;
      if (st.progress?.level != null) this.progress.level = st.progress.level | 0;
    }

    // --- 4) Автосейв: VM + сервер (debounce) ---
    let _saveTO = null;
    this.commitState = () => {
      const payload = this._buildPayloadSync();
      this._lastPayload = payload;

      if (VM.setMany) VM.setMany(payload);
      else {
        VM.set('wallet', payload.wallet);
        VM.set('keepnet', payload.keepnet);
        VM.set('keepnetCap', payload.keepnetCap);
        VM.set('gear', payload.gear);
        VM.set('rigDepthM', payload.rigDepthM);
        VM.set('locationId', payload.locationId);
        VM.set('inventory', payload.inventory);
        VM.set('activeBaitId', payload.activeBaitId);
        VM.set('progress', payload.progress);
        VM.set('level', payload.progress?.level | 0);
      }

      clearTimeout(_saveTO);
      _saveTO = setTimeout(() => {
        if (window.API_BASE) API.saveState(this._lastPayload).catch(() => { });
      }, 400);
    };

    window.addEventListener('beforeunload', () => {
      try {
        if (!window.API_BASE) return;
        const snap = this._lastPayload || this._buildPayloadSync();
        API.saveState?.(snap);
      } catch { }
    });

    let ok = false;
    try {
      const p = AssetHub.ensureLocation(this, this.locId);
      this.load.start();            // ВАЖНО: запускаем Loader вручную в create()
      await p;
      ok = true;
    } catch { ok = false; }

    if (!ok) {
      this.scene.start('LoadLoc', { locId: this.locId });
      return;
    }


    // --- 5) Локация/время/фон ---
    this.locationMgr = new LocationMgr(this, this.locId);
    this.locationMgr.applyBackground();

    this.rodView = new RodView(this);
    this.rodView.setRod(this.gear?.rod || null);
    this.rodView.setTipUV(0.533, 0.04);
    this.rodView?.setMovementPolicy('near');

    const onPhaseChange = (phase) => {
      const ti = this.timeCycle?.getInfo?.(); const t = ti?.t ?? 0;
      this.locationMgr?.setPhaseBlend?.(phase, t);
      this.timeOfDay = phase; // для спавна
    };
    this.cameras.main.roundPixels = true;
    this.timeCycle = new TimeCycle(this, {}, onPhaseChange);
    { const ti = this.timeCycle.getInfo(); this.locationMgr?.setPhaseBlend?.(ti.phase, ti.t); this.timeOfDay = ti.phase; }

    // --- 6) UI: инвентарь, HUD, слоты, бары ---
    this.initInventory();
    this.createHUD();        // создаёт кнопку «Тянуть» и пр.

    this._onResizeCastZone = () => {
      if (!this.scene.isActive()) return;
      this.computeCastZone();
    };
    this.scale.on('resize', this._onResizeCastZone);

    this.rodView?.layout();

    AssetHub.retainLocation(this.locId);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      // если держим мало локаций — можно разрешить сброс старых
      AssetHub.releaseLocation(this, this.locId);
    });

    // Нижний HUD (слоты + бары)
    this.bottomHUD = new BottomHUD(
      this,
      this.gear,
      {
        rod: () => this.openInventory('rod'),
        reel: () => this.openInventory('reel'),
        line: () => this.openInventory('line'),
        hook: () => this.openInventory('hook'),
        bait: () => this.openInventory('bait'),
      },
      { x: this.pullBtnBg.x, width: this.pullBtnSize }
    );
    this.rodBar = this.bottomHUD.rodBar;
    this.lineBar = this.bottomHUD.lineBar;
    this.slots = this.bottomHUD.slots;   // чтобы остальной код (HUD/лейаут) жил по-старому
    this.positionPullButtonAtSlotsLevel();

    this.rodBar.setThreshold(this.SAFE_THR);
    this.lineBar.setThreshold(this.SAFE_THR);
    this.bottomHUD.setMode('idle');
    this.rodBar?.setEnabled(false);
    this.lineBar?.setEnabled(false);

    this.modals = new ModalHost(this, UI.z.modal);

    // Эффекты воды / редактор локации (dev)
    this.locationMgr.enableWaterFX({ amp: 2, waveLen: 56, speed: 22 });
    this.locEditor = new LocationEditor(this, this.locId || 'lake');
    this.locEditor.bindHotkeys();

    // Верхний HUD
    this.rigDepthM = this.rigDepthM ?? 1.20;
    this.hud = new TopHUD(this, {
      user: Auth?.user,
      wallet: this.wallet,
      progress: this.progress,
      keepnetCapacity: this.keepnetCap ?? 25,

      timeCycle: this.timeCycle,

      onOpenProfile: () => {
        openProfileModal(this, {
          user: Auth?.user,
          progress: this.progress,
          wallet: this.wallet,
          keepnetCount: this.keepnet?.length ?? 0,
          keepnetCap: this.keepnetCap ?? 25,
          achievements: VM.get('achievements', []),
        });
      },

      // даём HUD-у доступ к слепку состояния (для быстрой синхронизации)
      _buildPayloadSync: () => ({
        wallet: this.wallet, keepnet: this.keepnet, keepnetCap: this.keepnetCap,
        gear: this.gear, rigDepthM: this.rigDepthM,
        locationId: this.locationMgr?.getCurrentId?.() || this.locId,
        level: this.progress?.level,
        progress: { xp: this.progress?.xp, level: this.progress?.level },
        inventory: this.inventory, activeBaitId: this.activeBaitId
      }),

      onKeepnetClick: async () => {
        if (!this.keepnet?.length) { this.showToast?.('Садок пуст'); return; }
        const res = await openKeepnetModal(this, this.keepnet, 0);
        if (res?.action === 'release') {
          this.hud.setKeepnet(this.keepnet.length, this.keepnetCap);
          this.commitState?.();
          onWalletChange(this.wallet);
        }
      },

      onLocationPick: async (locId) => {
        if (this.fishing?.state === 'fight') { this.showToast('Нельзя менять локацию во время вываживания'); return; }
        this.abortFishingDueToLocationChange();
        VM.snapshotFromStart?.(this);
        this.commitState();
        try { await this.room?.leave?.(this.currentRoomId); } catch { }
        this.scene.start('LoadLoc', { locId });
      },

      onGoBase: () => {
        if (this.fishing?.state === 'fight') { this.showToast('Нельзя на базу во время вываживания'); return; }
        this.abortFishingDueToLocationChange();
        VM.snapshotFromStart?.(this);
        this.commitState();
        this.scene.start('Base');
      },

      getSlotsTop: () => this.slots?.yTop,
      rigDepthM: this.rigDepthM,
      // ПРИМЕЧАНИЕ: лучше сделать публичный метод fishing.applyRigToBobber();
      onDepthChange: (v) => { this.rigDepthM = v; this.fishing?._applyRigToBobber?.(); },
      sonarCorner: 'left',
      sonarAtTop: true,
    });
    // HUD турнира (правый док-виджет)
    this.tourHUD = new TournamentHUD(this, {
      topSafeFn: () => this.hud?.getRow1Bottom?.() || 60 // чтобы не наезжать на квесты/садок
    });

    // Менеджер турниров
    this.tour = new TournamentMgr(this, {
      getWallet: () => this.wallet,
      tryTakeEntry: (coins) => {
        if ((this.wallet.coins | 0) < (coins | 0)) return false;
        this.wallet.coins -= coins | 0;
        this.topHUD?.setWallet?.(this.wallet.coins | 0, this.wallet.gold | 0, 0);
        this.onWalletChange?.(this.wallet);
        return true;
      },
      addCoins: (n) => {
        this.wallet.coins += (n | 0);
        this.topHUD?.setWallet?.(this.wallet.coins | 0, this.wallet.gold | 0, 0);
        this.onWalletChange?.(this.wallet);
      },
      switchLocation: async (locId) => {
        await this.onLocationPick?.(locId);
      },
      getPlayer: () => ({ id: 'you', name: (this.user?.name || 'Вы') }),
    });

    // турнирные события → мини-HUD справа
    this.tour.on('matching', ({ timeoutSec }) => {
      this.tourHUD.showMatching(timeoutSec);
    });

    this.tour.on('start', ({ task, endsInSec, scores, names }) => {
      this.tourHUD.showRunning(task, scores, names, endsInSec);
    });

    this.tour.on('tick', ({ leftSec }) => {
      this.tourHUD.setTick(leftSec);
    });

    this.tour.on('update', ({ leader, leftSec, lastCatch, scores, names }) => {
      this.tourHUD.setTick(leftSec);
      this.tourHUD.setLeader(leader, this.tour.task);
      this.tourHUD.setLast(lastCatch, names);
      this.tourHUD.setScores(scores, names, this.tour.task);
    });

    this.tour.on('finish', ({ leader, prize, bank, draw, scores, task }) => {
      this.tourHUD.showFinish({ leader, prize, bank, draw, scores, task });
      this.time.delayedCall(2500, () => this.tourHUD.hide());
    });

    this.tour.on('error', ({ code }) => {
      if (code === 'no_money') this.topHUD?.showAlert?.('Турнир: ', 'недостаточно монет', { duration: 2800 });
      if (code === 'busy') this.topHUD?.showAlert?.('Турнир: ', 'заняты другим матчем', { duration: 2800 });
    });

    // API для ActionDock → модалки
    this.startTournamentSession = (cfg) => this.tour.enter1v1(cfg);

    // Связка SONAR ↔ DepthCtrl
    const sonar = this.hud?.sonar;
    const depthCtrl = this.hud?.depthCtrl;
    if (sonar && depthCtrl) {
      sonar.attachDepthCtrl(depthCtrl);
      sonar.setDotFollowX(false);
      sonar.epsBottom = 0.06; // «касаемся дна» (6 см)
    }

    // Инициализация чисел HUD
    this.hud.setWallet(this.wallet.coins | 0, this.wallet.gold | 0);
    this.hud.setKeepnet(this.keepnet.length | 0, this.keepnetCap | 0);

    // Геометрия воды по текущему лэйауту
    this.computeCastZone();
    this.positionPullButtonAtSlotsLevel();

    // --- 7) FishLogic: создаём контроллер ПОСЛЕ инициализации HUD/баров ---
    this.fishing = new FishLogic(this);

    // --- 8) Чаты/комнаты ---
    {
      const roomId = this.locationMgr.getCurrentId?.() || this.locId || 'lake';
      this.currentRoomId = roomId;

      const res = await this.room.switchTo(roomId);
      if (!res.ok) {
        if (res.reason === 'full') this.showToast('Комната переполнена (100/100). Попробуй позже.');
        else this.showToast('Не удалось войти в комнату');
      }

      this.chatUI = new ChatOverlay(this, this.room.client, roomId, {
        anchor: 'left', w: 250, h: 240, raise: 100,subscribe: false
      });

      
      
      this.chatUI.loadHistory(null, 40);

      const info = this.room.getRoomInfo?.(roomId) || {};
      this.hud?.setRoomPresence?.(info.occupants ?? 0, info.capacity ?? 100);
    }

    // --- 9) Экономика / инпут ---
    this.marketCfg = { kgPrice: 1, valuableThreshold: 0.75, recordThreshold: 0.95, pieceMult: 3.0 };

    // ЕДИНСТВЕННОЕ место для старта заброса: делегируем в FishLogic
    this.input.on('pointerdown', (p) => {
      if (this.uiLock) return;
      if (this.fishing?.state === 'fight' || this.fishing?.state === 'result' || this.fishing?.state === 'casting') return;
      this.fishing.castLine(p.worldX, p.worldY);
    });

    // Награды от квестов/ивентов (кошелёк + перки)
    setRewardSink((reward) => {
      if (!reward) return;
      const w = (this.wallet ||= { coins: 0, gold: 0, perks: 0 });
      if (reward.wallet?.coins) w.coins = (w.coins | 0) + (reward.wallet.coins | 0);
      if (reward.wallet?.gold) w.gold = (w.gold | 0) + (reward.wallet.gold | 0);
      if (reward.perks?.skillPoints) w.perks = (w.perks | 0) + (reward.perks.skillPoints | 0);
      this.updateWalletHUD?.();
      this.commitState?.();
      const parts = [];
      if (reward.wallet?.coins) parts.push(`🪙 +${reward.wallet.coins}`);
      if (reward.wallet?.gold) parts.push(`⭐ +${reward.wallet.gold}`);
      if (reward.perks?.skillPoints) parts.push(`💡 +${reward.perks.skillPoints}`);
      if (parts.length) this.showToast?.(`Награда: ${parts.join(' ')}`);
    });

    // // Прогрев ассетов ближайших локаций
    // this.time.delayedCall(200, () => {
    //   const nextIds = ['lake'];
    //   const warm = new Phaser.Loader.LoaderPlugin(this);
    //   nextIds.forEach(id => {
    //     LocationMgr.loadAssets({ load: warm }, id);
    //     PhotoBank.queueForScene({ load: warm, textures: this.textures }, id);
    //   });
    //   warm.start();
    // });




    // --- 11) Стартовое состояние UI ---
    this.setPullUI('idle');


    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this._onResizeCastZone) this.scale.off('resize', this._onResizeCastZone);
      if (this._onResizeHUD) this.scale.off('resize', this._onResizeHUD);
      this.input.off('pointerdown'); // на всякий случай
      try { this.clockHUD?.destroy?.(); } catch { }
      this.clockHUD = null;
    });
  }

  // --- Нормализация фазы (визуальные 4 → логические 3) ---
  _spawnTimeFromPhase(phase) {
    switch (phase) {
      case 'night': return 'night';
      case 'dusk': return 'evening';
      case 'dawn': return 'dawn';
      case 'day':
      default: return 'day';
    }
  }

  // --- Инвентарь/синхронизация (копия из VM/дефолт) ---
  initInventory() {
    const invFromVM = VM.get?.('inventory');
    if (invFromVM) {
      this.inventory = JSON.parse(JSON.stringify(invFromVM));
    } else {
      this.inventory = {
        rods: ['rod_wood_1'],
        reels: ['reel_rusty'],
        lines: ['line_old_1'],
        hooks: ['hook_rusty'],
        bait: { worm: (this.gear?.inv?.bait ?? 25) }
      };
    }
    this.gear.inv = this.gear.inv || {};
    this.gear.inv.bait = (this.inventory?.bait?.worm | 0);
  }

  // === Gear helpers ===
  getDefById(kind, id) {
    const arr = GearDB[kind + 's'] || [];
    return arr.find(x => x.id === id) || null;
  }
  buildOwnedList(kind) {
    const ids = this.inventory[kind + 's'] || [];
    return ids.map(id => this.getDefById(kind, id)).filter(Boolean);
  }
  mergeGearKeepingRuntime(kind, def) {
    if (!def) return;
    const slot = this.gear[kind] || (this.gear[kind] = {});
    if (kind === 'rod') {
      slot.id = def.id; slot.name = def.name; slot.capKg = def.capKg;
      if (slot.durability == null) slot.durability = 100;
      return;
    }
    if (kind === 'line') {
      slot.id = def.id; slot.name = def.name; slot.capKg = def.capKg;
      if (slot.durability == null) slot.durability = 100;
      return;
    }
    if (kind === 'reel') {
      slot.id = def.id; slot.name = def.name; slot.pullBoost = def.pullBoost;
      return;
    }
    if (kind === 'hook') {
      const prevId = slot.id;
      slot.id = def.id; slot.name = def.name; slot.control = def.control;
      if (prevId !== def.id) {
        const stacks = this.inventory.hookPacks || {};
        slot.count = Math.max(0, stacks[def.id] | 0);
      } else {
        if (slot.count == null || slot.count <= 0) {
          const stacks = this.inventory.hookPacks || {};
          slot.count = Math.max(0, stacks[def.id] | 0);
        }
      }
      return;
    }
  }

  // --- модалка выбора снастей ---
  // --- универсальный открыватель рюкзака/инвентаря ---
  // внутри class Start { ... }

  // Универсальный открыватель «Рюкзака»
  openInventory(kind = 'rod') {
    if (this.fishing?.state === 'fight') {
      this.showToast('Нельзя менять снасти во время вываживания');
      return;
    }

    // Список нужен только для совместимости со старым конструктором.
    // Для bait — можно передать пусто: GearModal сам прочитает scene.inventory.bait.
    const list = (kind === 'bait') ? [] : this.buildOwnedList(kind);
    const activeId = (kind === 'bait')
      ? (this.activeBaitId ?? null)
      : (this.gear?.[kind]?.id ?? null);

    // Создаём новый «Рюкзак»
    if (this._backpack) try { this._backpack.close(); } catch { }
    this._backpack = new GearModal(
      this,
      kind,
      list,
      activeId,
      // onPick (применяется только для rod/reel/line/hook; bait обрабатывает сама модалка)
      (def) => {
        this.mergeGearKeepingRuntime(kind, def);
        this.slots?.update(this.gear);
        if (kind === 'rod') this.rodView?.setRod(def);
        this.computeCastZone();
        this.showToast(`${def.name} экипирована`);
        this.commitState?.();
      },
      // onClose
      () => { this._backpack = null; }
    );
  }

  // Алиас для старых вызовов
  openGearModal(kind) { return this.openInventory(kind); }



  // --- HUD: квадратная кнопка «Тянуть/Подсечь» ---
  createHUD() {
    const W = this.scale.width, H = this.scale.height;
    this.pullBtnSize = 128;
    const btnW = this.pullBtnSize, btnH = this.pullBtnSize;
    const PAD = UI?.layout?.pull?.outerPad ?? 24;

    const tempX = W - PAD - btnW / 2;
    const tempY = H - PAD - btnH / 2;

    this.pullEnabled = false;

    this.pullBtnBg = this.add.rectangle(tempX, tempY, btnW, btnH, 0x3a3a3a, 1)
      .setStrokeStyle(2, 0xffffff, 0.5)
      .setInteractive()
      .setDepth(810);

    this.pullBtnLabel = this.add.text(tempX, tempY, '', {
      fontFamily: 'Arial, sans-serif', fontSize: '22px', color: '#ffffff'
    }).setOrigin(0.5).setDepth(811);

    // ВАЖНО: делегируем действия в FishLogic
    this.pullBtnBg.on('pointerdown', () => {
      if (!this.pullEnabled) return;
      if (this.fishing?.state === 'bite') { this.fishing.attemptHook(); return; }
      if (this.fishing?.state === 'fight') { this.fishing.setPull(true); }
    });
    this.pullBtnBg.on('pointerup', () => { if (this.pullEnabled) this.fishing?.setPull(false); });
    this.pullBtnBg.on('pointerout', () => { if (this.pullEnabled) this.fishing?.setPull(false); });

    // после того как известны размеры кнопки «Тянуть», ограничим движение удочки относительно HUD
    this.rodView?.setMovementMargins({
      hudRightPad: (UI.layout?.pull?.outerPad ?? 24) + (this.pullBtnSize ?? 128) + 20,
      edge: 24,
      gapToFloat: 90
    });

    // при ресайзе пересчёт геометрии и отступов
    this._onResizeHUD = () => {
      if (!this.scene.isActive()) return;
      this.computeCastZone();
      this.positionPullButtonAtSlotsLevel();
      this.rodView?.setMovementMargins({
        hudRightPad: (UI.layout?.pull?.outerPad ?? 24) + (this.pullBtnSize ?? 128) + 20,
        edge: 24,
        gapToFloat: 90
      });
    };
    this.scale.on('resize', this._onResizeHUD);
  }

  // Управление визуальным состоянием кнопки и баров
  setPullUI(mode) {
    this.tweens.killTweensOf(this.pullBtnBg);
    this.tweens.killTweensOf(this.pullBtnLabel);

    if (mode === 'idle') {
      this.pullEnabled = false;
      this.pullBtnBg.setFillStyle(0x3a3a3a, 1).setAlpha(0.35);
      this.pullBtnLabel.setText('');
      this.rodView?.setIdleSway(false);
      this.rodView?.setTension(0);
      this.rodBar?.setEnabled(false);
      this.lineBar?.setEnabled(false);
    }
    if (mode === 'bite') {
      this.pullEnabled = true;
      this.rodView?.setIdleSway(true);
      this.pullBtnBg.setFillStyle(0xff8c00, 1).setAlpha(1);
      this.pullBtnLabel.setText('Подсечь');
      this.tweens.add({
        targets: [this.pullBtnBg, this.pullBtnLabel],
        alpha: { from: 1, to: 0.65 }, duration: 500, yoyo: true, repeat: -1, ease: 'Sine.inOut'
      });
      this.rodView?.setTension(0.20);
      this.rodBar?.setEnabled(true);
      this.lineBar?.setEnabled(true);
    }
    if (mode === 'fight') {
      this.pullEnabled = true;
      this.pullBtnBg.setFillStyle(0x1e90ff, 1).setAlpha(1);
      this.pullBtnLabel.setText('Тянуть');
      this.rodView?.setIdleSway(false);
      this.rodBar?.setEnabled(true);
      this.lineBar?.setEnabled(true);
    }
  }

  // Сброс текущей попытки рыбной сессии при смене локации/сцены
  abortFishingDueToLocationChange() {
    this.fishing?.clearAttempt();
    this.bottomHUD.setMode('idle');
    this.setPullUI('idle');
  }

  positionPullButtonAtSlotsLevel() {
    const size = this.pullBtnSize;
    const PAD = UI?.layout?.pull?.outerPad ?? 24;
    const x = this.scale.width - PAD - size / 2;
    const y = this.slots.yTop + (this.slots.h / 2);
    this.pullBtnBg.setPosition(x, y);
    this.pullBtnLabel.setPosition(x, y);
  }



  setBarsVisible(v) {
    this.rodBar.setVisible(v);
    this.lineBar.setVisible(v);
  }

  // Геометрия воды/берега по текущему layout’у
  computeCastZone() {
    const area = this.locationMgr?.getWaterArea?.();
    const H = this.scale.height;
    const top = area?.top ?? Math.max(120, Math.floor(H * 0.46));
    const bottom = area?.bottom ?? (H - 2);
    this.castTopY = top;
    this.castBottomY = bottom;
    this.logicShoreY = bottom;
    this.visualBottomY = bottom;
  }

  // Обновление сцены: делегируем всю «рыбную» часть в FishLogic
  update(_, delta) {
    this.fishing?.update(delta);
  }

  updateWalletHUD() {
    this.hud?.setWallet(this.wallet.coins | 0, this.wallet.gold | 0, this.wallet.perks | 0);
  }

  // ——— Наживка (FishLogic вызывает эти методы через this.s.*) ———
  _getActiveBaitId() {
    return this.activeBaitId || 'worm';
  }
  _getBaitCount() {
    const id = this._getActiveBaitId();
    return this.inventory?.bait?.[id] | 0;
  }
  _setBaitCount(v) {
    const id = this._getActiveBaitId();
    const bag = this.inventory.bait || (this.inventory.bait = {});
    bag[id] = Math.max(0, v | 0);
    this.gear.inv.bait = bag[id];
    this.slots?.update(this.gear);
  }


  showToast(text) {
    const W = this.scale.width, H = this.scale.height;
    if (this.toast) this.toast.destroy();
    const t = this.add.text(W / 2, H - 20, text, {
      fontFamily: 'Arial, sans-serif', fontSize: '18px', color: '#ffffff'
    }).setOrigin(0.5, 1);
    this.toast = t;
    this.tweens.add({ targets: t, alpha: 0, duration: 1500, delay: 900, onComplete: () => t.destroy() });
  }
}

export default Start;
