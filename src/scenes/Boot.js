// src/scenes/Boot.js
import { Auth } from '../net/api.js';
import VM from '../vm.js';

export default class Boot extends Phaser.Scene {
  constructor(){ super('Boot'); }

  async create(){
    try { await Auth.ensure(); } catch {}
    const uid = Auth?.user?.id || 'guest';

    VM.init({ persist: true, key: `rf.vm.u:${uid}` });
    if (!VM.get?.('locationId')) VM.set?.('locationId', 'lake');

    // Всегда идём в глобальный прелоад, он сам решит, куда дальше
    this.scene.start('PreloadGlobal');
  }
}
