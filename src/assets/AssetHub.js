// src/assets/AssetHub.js
// Единая точка управления ассетами: глобальные и по-локациям.
// - Глобальные грузим один раз в PreloadGlobal.
// - По локации: греем/грузим по запросу (Auth/LoadLoc), кэшируем, считаем refcount.
// - Можно ограничить количество хранимых локаций (LRU) через configure({ keepLocations }).

import PhotoBank from './PhotoBank.js';
import { LocationMgr } from '../locations/LocationMgr.js';

class _AssetHub {
  constructor() {
    this.initialized = false;
    this.keepLocations = Infinity;           // сколько последних локаций держать в памяти
    this.refs = new Map();                   // locId -> refcount
    this.lru = [];                           // свежие справа
    this.cachedLocs = new Set();             // locIds, для которых ассеты уже прогреты/загружены
    this.debug = false;
  }

  configure(opts = {}) {
    if (opts.keepLocations != null) this.keepLocations = Math.max(1, opts.keepLocations | 0);
    if (opts.debug != null) this.debug = !!opts.debug;
  }

  // ——— Глобальные ассеты (UI/иконки/шрифты) ———
  // Используем отдельную сцену PreloadGlobal — тут просто на случай, если понадобится ручной вызов.
  warmGlobals(scene, enqueueFn) {
    const warm = new Phaser.Loader.LoaderPlugin(scene);
    if (typeof enqueueFn === 'function') enqueueFn(warm);
    warm.start();
    return new Promise((resolve) => warm.once('complete', resolve));
  }

  // ——— Тёплая догрузка ассетов конкретной локации (без прогресса) ———
  async warmForLocation(scene, locId) {
    const warm = new Phaser.Loader.LoaderPlugin(scene);
    LocationMgr.loadAssets({ load: warm }, locId);
    PhotoBank.queueForScene({ load: warm, textures: scene.textures }, locId);
    warm.start();
    await new Promise((resolve) => warm.once('complete', resolve));
    this._markCached(locId);
    if (this.debug) console.log('[AssetHub] warmed', locId);
  }

  // ——— Полная загрузка локации с прогрессом (для сцены LoadLoc) ———
  ensureLocation(scene, locId, { onProgress, onFile, onError } = {}) {
    // Важно: сцена LoadLoc уже в preload вызывает .load.*, так что пользуемся ЕЁ лоадером
    LocationMgr.loadAssets(scene, locId);
    PhotoBank.queueForScene(scene, locId);

    if (onProgress) scene.load.on('progress', onProgress);
    if (onFile)     scene.load.on('fileprogress', onFile);
    if (onError)    scene.load.on('loaderror', onError);

    return new Promise((resolve) => {
      scene.load.once('complete', () => {
        if (onProgress) scene.load.off('progress', onProgress);
        if (onFile)     scene.load.off('fileprogress', onFile);
        if (onError)    scene.load.off('loaderror', onError);
        this._markCached(locId);
        if (this.debug) console.log('[AssetHub] ensureLocation complete', locId);
        resolve();
      });
    });
  }

  // ——— Управление «владением» локации сценами (refcount + LRU) ———
  retainLocation(locId) {
    const n = (this.refs.get(locId) || 0) + 1;
    this.refs.set(locId, n);
    this._touchLRU(locId);
    if (this.debug) console.log('[AssetHub] retain', locId, '→', n);
  }
  releaseLocation(scene, locId) {
    const cur = this.refs.get(locId) || 0;
    const n = Math.max(0, cur - 1);
    if (n === 0) this.refs.delete(locId);
    else this.refs.set(locId, n);
    if (this.debug) console.log('[AssetHub] release', locId, '→', n);
    this._maybeEvict(scene);
  }

  // Принудительно очистить самые старые, если превышен лимит keepLocations
  _maybeEvict(scene) {
    if (!isFinite(this.keepLocations)) return;
    const active = Array.from(this.refs.keys());
    const keep = new Set(active); // активные локи точно нельзя удалять

    while (this.cachedLocs.size > this.keepLocations) {
      // ищем слева (самые старые) локи, которых нет в активных
      const victim = this.lru.find(id => !keep.has(id));
      if (!victim) break;
      this._evictLocation(scene, victim);
    }
  }

  _evictLocation(scene, locId) {
    // Выгрузка PhotoBank
    PhotoBank.unloadForLocation(scene.textures, locId);
    // Если LocationMgr умеет — попросим выгрузить его ассеты (фон, вода, шейдеры/текстуры)
    try { LocationMgr.unloadAssets?.(scene, locId); } catch {}
    this.cachedLocs.delete(locId);
    this.lru = this.lru.filter(x => x !== locId);
    if (this.debug) console.log('[AssetHub] evicted', locId);
  }

  _markCached(locId) {
    this.cachedLocs.add(locId);
    this._touchLRU(locId);
  }
  _touchLRU(locId) {
    this.lru = this.lru.filter(x => x !== locId);
    this.lru.push(locId);
  }
}

const AssetHub = new _AssetHub();
export default AssetHub;
