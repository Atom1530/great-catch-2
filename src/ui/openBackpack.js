// Унифицированная точка входа для инвентаря
import GearModal from './GearModal.js';
import { equipItem } from '../data/equip.js';

export function openBackpack(scene, opts = {}) {
  // opts: { cat?, list?, activeId?, allowWorldInput?, overlayAlpha? }
  // cat: 'rod'|'reel'|'line'|'hook'|'bait'
  const { cat, list, activeId, allowWorldInput = false, overlayAlpha } = opts;

  const modal = new GearModal(
    scene,
    cat,              // совместимо со старым конструктором
    list || null,
    activeId ?? null,
    (it) => equipItem(scene, it),           // единая логика экипировки
    () => scene.events?.emit('ui:backpack:closed')
  );

  // тонкая настройка без ломки сигнатуры GearModal:
  if (overlayAlpha != null) modal.overlay?.setAlpha(overlayAlpha);
  if (allowWorldInput && modal.overlay?.disableInteractive) {
    modal.overlay.disableInteractive();     // рюкзак открыт, мир кликается
  }

  scene.events?.emit('ui:backpack:opened');
  return modal;
}

export default openBackpack;
