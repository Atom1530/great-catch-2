// src/rig/rigFacade.js
const clone = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);

function makeRuntime() {
  return {
    state: 'idle',
    bobber: null, biteTimer: null, fish: null, params: null,
    jerkTO: null, slipTO: null,
    hookActive:false, hookStartMs:0, hookMin:250, hookMax:1600, hookSweet:850, hookTO:null,
    rodVal:0, lineVal:0, noPullTime:0, holdAcc:0, baitCharged:false,
    fishTargetX:null, fishSideSpeed:0, sideTimer:null, kickTweening:false,
    _castAnchorX:null, _castAnchorY:null, _waterDepthAtCast:0, _hookDepthAtCast:0, _castDepthM:0,
    _bobberFlying:false, _sonarTouchingBottom:false, hookQ:0, slipGraceUntil:0,
    HOLD_NEED:0.1, SAFE_THR:90, baseSlipChance:0.12, tailPx:0,
  };
}

export function attachRigFacade(scene, initialRigs=null) {
  // 2 рига (слота)
  scene.R = [ makeRuntime(), makeRuntime() ];

  // экипировка по слотам
  const gear0 = clone(scene.gear) || {};
  scene.rigs = initialRigs || [ gear0, null ];

  scene.activeRig = 0; // какой слот «живёт» для логики прямо сейчас
  scene.selRig    = 0; // какой выбран в UI

  // gear -> прокси на rigs[activeRig]
  Object.defineProperty(scene, 'gear', {
    get(){ return scene.rigs[scene.activeRig] || (scene.rigs[scene.activeRig] = {}); },
    set(v){ scene.rigs[scene.activeRig] = v || {}; }
  });

  // перенаправляем самые «живые» поля на R[activeRig]
  const fields = [
    'state','bobber','biteTimer','fish','params','jerkTO','slipTO',
    'hookActive','hookStartMs','hookMin','hookMax','hookSweet','hookTO',
    'rodVal','lineVal','noPullTime','holdAcc','baitCharged',
    'fishTargetX','fishSideSpeed','sideTimer','kickTweening',
    '_castAnchorX','_castAnchorY','_waterDepthAtCast','_hookDepthAtCast','_castDepthM',
    '_bobberFlying','_sonarTouchingBottom','hookQ','slipGraceUntil',
    'HOLD_NEED','SAFE_THR','baseSlipChance','tailPx'
  ];
  fields.forEach(k=>{
    Object.defineProperty(scene, k, {
      get(){ return scene.R[scene.activeRig][k]; },
      set(v){ scene.R[scene.activeRig][k] = v; }
    });
  });

  // утилиты
  scene.withRig = (ri, fn) => {
    const prev = scene.activeRig; scene.activeRig = ri|0;
    try { return fn && fn(); } finally { scene.activeRig = prev; }
  };
  scene._bindRig = (ri, methodName) => () => scene.withRig(ri, () => scene[methodName]?.());

  // helpers для UI вкладок
  scene.switchRig = (i) => {
    i = i|0;
    if (i === scene.selRig) return;
    if (!scene.rigs[i]) { scene.showToast?.('Второй слот пуст'); return; }
    scene.selRig = i;
    scene.activeRig = i;
    scene.bottomHUD?.setRigTab?.(i);
    scene.bottomHUD?.slots?.update(scene.gear);
    // следить за поплавком выбранного слота (если есть)
    scene.rodView?.follow(scene.bobber || null);
    if (scene.state === 'fight') scene.setPullUI?.('fight');
    else if (scene.state === 'bite') scene.setPullUI?.('bite');
    else scene.setPullUI?.('idle');
    scene.bottomHUD?.clearRigMark?.(i);
  };

  scene.markOtherRigBite = (ri) => {
    if ((ri|0) !== (scene.selRig|0)) {
      scene.bottomHUD?.markRigBite?.(ri|0);
      scene.showToast?.(`Клюёт на удочке ${ri+1}!`);
    }
  };
}
