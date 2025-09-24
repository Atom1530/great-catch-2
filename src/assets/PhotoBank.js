// src/assets/PhotoBank.js
// ЕДИНЫЙ фотобанк: рыба (src/assets/fish/*.png) и лут/мусор (src/assets/pick/*.png)

import { SPAWN_TABLES } from '../data/spawnTables.js';
import { FishCatalog } from '../data/fish.js';
import { LootCatalog } from '../data/loot.js';

// ——— собрать массив id из каталога (поддерживаем и Array, и {items:[]}) ———
function _toIdArray(cat) {
  const arr = Array.isArray(cat?.items) ? cat.items : (Array.isArray(cat) ? cat : []);
  return arr.map(x => x?.id).filter(Boolean);
}

const FISH_IDS = new Set(_toIdArray(FishCatalog));
const PICK_IDS = new Set(_toIdArray(LootCatalog));

// Базовые папки через import.meta.url → стабильный абсолютный URL и в dev, и в build
const ROOT_URL = new URL('./', import.meta.url);
const BASE_URL = {
  fish: new URL('fish/', ROOT_URL),
  pick: new URL('pick/', ROOT_URL),
};

// Алиасы по умолчанию ПУСТЫЕ — используем ровно такие имена, как у файлов.
const ALIAS = { fish: {}, pick: {} };

// Кэши и служебные наборы
const _MISSING   = new Set(); // уже проверяли и не нашли/упали
const _LOADED    = new Set(); // успешно загружены
const _IN_FLIGHT = new Set(); // ключи, поставленные в любой Loader, но ещё не завершены

// Глобальные ожидатели, чтобы сцена B могла дождаться загрузки, начатой сценой A
const _WAITERS = new Map(); // key -> [resolveFns]

function _resolveWaiters(k, value) {
  const list = _WAITERS.get(k);
  if (list && list.length) {
    list.forEach(fn => { try { fn(value); } catch {} });
  }
  _WAITERS.delete(k);
}

function key(kind, id) { return `${kind}_${id}`; }
function file(kind, id) {
  const name = (ALIAS[kind]?.[id]) ?? id;
  return new URL(`${name}.png`, BASE_URL[kind]).href;
}

function idsForLocation(locId) {
  const table = SPAWN_TABLES?.[locId] || {};
  const ids = Object.keys(table);
  return {
    fish: ids.filter(id => FISH_IDS.has(id)),
    pick: ids.filter(id => PICK_IDS.has(id)),
  };
}

// Вешаем слушатели на КОНКРЕТНЫЙ Loader один раз
function _attachLogsOnce(loader) {
  if (!loader || loader._photoBankLogsAttached) return;
  loader._photoBankLogsAttached = true;

  loader.on('filecomplete', (k, type) => {
    if (type === 'image' && (k.startsWith('fish_') || k.startsWith('pick_'))) {
      _MISSING.delete(k);
      _LOADED.add(k);
      _IN_FLIGHT.delete(k);
      _resolveWaiters(k, k);
      const kind = k.startsWith('fish_') ? 'fish' : 'pick';
      console.log(`[${kind} photo OK]`, k);
    }
  });

  loader.on('loaderror', (file) => {
    const k = file?.key ?? '';
    if (file?.type === 'image' && (k.startsWith('fish_') || k.startsWith('pick_'))) {
      _MISSING.add(k);
      _IN_FLIGHT.delete(k);
      _resolveWaiters(k, null);
      console.warn('[photo MISSING]', k, file?.src);
    }
  });
}

// ——— публичные API ———
function queueForScene(sceneOrCtx, locId) {
  // допускаем: Phaser.Scene или объект { load, textures }
  const load = sceneOrCtx.load;
  const textures = sceneOrCtx.textures || sceneOrCtx.sys?.textures;
  if (!load || !textures) return { fish: 0, pick: 0 };

  const { fish, pick } = idsForLocation(locId);
  const oldPath = load.path; load.setPath('');

  let enqFish = 0, enqPick = 0;

  for (const id of fish) {
    const k = key('fish', id);
    if (textures.exists(k) || _LOADED.has(k) || _MISSING.has(k) || _IN_FLIGHT.has(k)) continue;
    load.image(k, file('fish', id));
    _IN_FLIGHT.add(k);
    enqFish++;
  }
  for (const id of pick) {
    const k = key('pick', id);
    if (textures.exists(k) || _LOADED.has(k) || _MISSING.has(k) || _IN_FLIGHT.has(k)) continue;
    load.image(k, file('pick', id));
    _IN_FLIGHT.add(k);
    enqPick++;
  }

  load.setPath(oldPath);
  _attachLogsOnce(load);

  return { fish: enqFish, pick: enqPick };
}

function ensureOne(scene, kind, id) {
  const k = key(kind, id);
  const load = scene.load;
  const textures = scene.textures || scene.sys?.textures;

  if (textures?.exists?.(k)) return Promise.resolve(k);
  if (_MISSING.has(k))       return Promise.resolve(null);

  _attachLogsOnce(load);

  // Уже где-то грузится — просто дождёмся глобального события завершения
  if (_IN_FLIGHT.has(k)) {
    return new Promise((resolve) => {
      const list = _WAITERS.get(k) || [];
      list.push((val) => resolve(val ? k : null));
      _WAITERS.set(k, list);
    });
  }

  // Иначе ставим сами
  return new Promise((resolve) => {
    const url = file(kind, id);

    const list = _WAITERS.get(k) || [];
    list.push((val) => resolve(val ? k : null));
    _WAITERS.set(k, list);

    _IN_FLIGHT.add(k);
    load.image(k, url);
    // Важно: start() безопасно дергать — Loader сам разрулит очередь
    load.start();
  });
}

// ——— НОВОЕ: выгрузка ассетов конкретной локации ———
function unloadForLocation(textures, locId) {
  const { fish, pick } = idsForLocation(locId);
  const keys = [
    ...fish.map(id => key('fish', id)),
    ...pick.map(id => key('pick', id)),
  ];
  for (const k of keys) {
    if (textures.exists(k)) {
      try { textures.remove(k); } catch {}
      _LOADED.delete(k);
      _MISSING.delete(k);
      _IN_FLIGHT.delete(k);
      _WAITERS.delete(k);
    }
  }
}

export default {
  key, file,
  keyFor: key,
  fileFor: file,

  keyForFish: (id) => key('fish', id),
  keyForPick: (id) => key('pick', id),

  idsForLocation,
  queueForScene,
  ensureOne,
  unloadForLocation,
};
