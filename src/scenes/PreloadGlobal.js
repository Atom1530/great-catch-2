// src/scenes/PreloadGlobal.js
// Грузим один раз все "вечные" ассеты (иконки, общий UI).

import AssetHub from '../assets/AssetHub.js';
import VM from '../vm.js';
import { Auth } from '../net/api.js';

export default class PreloadGlobal extends Phaser.Scene {
  constructor(){ super('PreloadGlobal'); }

  preload(){
    // пример: общий UI/иконки (положи реальные пути)
    this.load.image('ui_coin', 'src/assets/ui/coin.png');
    this.load.image('ui_gold', 'src/assets/ui/gold.png');
    this.load.image('rod_tier1', 'src/assets/ui/rods/tir1.png'); // переносим сюда из Start
    // ...добавляй сюда ещё, всё что нужно везде...
  }

  async create(){
    // конфиг AssetHub (сколько локаций держим в памяти)
    AssetHub.configure({ keepLocations: 3, debug: false });

    // мягкий warmup стартовой локации "на фоне" — пусть прогреется к Auth/Start
    const locId = VM.get?.('locationId') || 'lake';
    AssetHub.warmForLocation(this, locId).catch(()=>{});

    // Переход к Auth/Start
    try { await Auth.ensure(); } catch {}
    this.scene.start(Auth.isAuthed ? 'Start' : 'Auth');
  }
}
