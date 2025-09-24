// Единая функция экипировки для любого места проекта
export function equipItem(scene, it) {
  if (!scene) return;
  scene.gear ||= {};

  // запишем предмет
  switch (it?._kind) {
    case 'rod':  scene.gear.rod  = { id: it.id,  capKg: it.capKg,  type: it.type || 'float' }; break;
    case 'line': scene.gear.line = { id: it.id,  capKg: it.capKg,  material: it.material }; break;
    case 'reel': scene.gear.reel = { id: it.id,  pullBoost: it.pullBoost }; break;
    case 'hook': scene.gear.hook = { id: it.id,  control: it.control, size: it.size, count: it.count }; break;
    case 'bait': {
      // активируем наживку (в наличии должна быть)
      const bag = scene.inventory?.bait || {};
      if (!bag[it.id]) { scene.showToast?.('Нет в наличии'); return; }
      scene.activeBaitId = it.id;
      scene.gear.inv ||= {};
      scene.gear.inv.bait = bag[it.id] | 0;
      break;
    }
    default: return;
  }

  // UI/сейв/ивенты
  scene.slots?.update(scene.gear);
  scene.events?.emit('gear:changed', scene.gear, scene.inventory);
  scene.showToast?.(
    (it?._kind === 'bait')
      ? `Наживка активна: ${it.name || it.id}`
      : `Экипировано: ${it?.name || it?.id}`
  );
  scene.commitState?.(); // если определён — сохранит в VM
}

export default { equipItem };
