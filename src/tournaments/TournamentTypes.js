// src/tournaments/TournamentTypes.js
import { LOCATIONS } from '../data/locations.js';
import { FishCatalog } from '../data/fish.js';

export const DEFAULTS = { entryFee: 100, matchTimeoutSec: 10, durationSec: 60 };

export function pickRandomLocationId() {
  const ids = LOCATIONS.map(l => l.id);
  return ids[(Math.random()*ids.length)|0] || 'lake';
}

export function speciesRuName(id){
  const f = FishCatalog.find(x => x.id === id);
  return f?.name || id; // в каталоге name — русское имя
}

export function pickRandomSpeciesId(locId='lake') {
  const pool = FishCatalog.filter(f => !f.habitats || f.habitats.includes(locId));
  const list = (pool.length ? pool : FishCatalog);
  return list[(Math.random()*list.length)|0].id;
}

export function formatKg(x){ return (Math.round((+x||0)*1000)/1000).toFixed(3); }

// ——— описание задачи для HUD
export function describeTask(task){
  if (!task) return '—';
  if (task.kind === 'biggestOfSpecies') {
    return `Самый тяжёлый: ${speciesRuName(task.speciesId)}`;
  }
  if (task.kind === 'closestToWeight') {
    return `Ближе к ${formatKg(task.targetKg)} кг`;
  }
  return '—';
}

// ——— форматирует «значение» для счёта/лидера
export function formatTaskScore(task, val){
  if (val == null) return '—';
  return (task?.kind === 'closestToWeight')
    ? `Δ=${formatKg(val)} кг`
    : `${formatKg(val)} кг`;
}

// ---- Описание задач
export const TASKS = {
  biggestOfSpecies: {
    id: 'biggestOfSpecies',
    build(locId) {
      const speciesId = pickRandomSpeciesId(locId);
      return {
        kind: 'biggestOfSpecies',
        speciesId,
        title: describeTask({ kind:'biggestOfSpecies', speciesId }),
        scoreOfCatch(c) {
          if (c.speciesId !== speciesId) return null;
          return +(formatKg(c.weightKg)); // округляем до 3 знаков
        },
        better(a,b){ return (a||0) > (b||0); },
      };
    }
  },

  closestToWeight: {
    id: 'closestToWeight',
    build(_locId) {
      const target = +(0.4 + Math.random()*2.4).toFixed(3); // 0.4..2.8
      return {
        kind: 'closestToWeight',
        targetKg: target,
        title: describeTask({ kind:'closestToWeight', targetKg: target }),
        scoreOfCatch(c){
          // расстояние до цели, округлим для стабильности UI
          const d = Math.abs((+c.weightKg || 0) - target);
          return +(formatKg(d));
        },
        better(a,b){ if (a==null) return false; if (b==null) return true; return a < b; },
      };
    }
  },
};

export function buildRandomTask(locId='lake'){
  const keys = Object.keys(TASKS);
  const k = keys[(Math.random()*keys.length)|0];
  const t = TASKS[k].build(locId);
  t.title ||= describeTask(t);
  return t;
}
