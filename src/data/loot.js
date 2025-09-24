export const LootCatalog = [
  // ——— Сокровища / награды ———
  {
    id: 'loot_coins_small',
    kind: 'loot',
    name: 'Кошелёк монет',
    rarity: 'uncommon',
    habitats: ['lake','river','pond'],
    prefers: { baits: ['worm','bread'], time: ['day','evening'], depth: [1, 3] },
    rewardInstant: { coins: [30, 90] } // помягче, не ломает ранний баланс
  },
  {
    id: 'chest_wood',
    kind: 'loot',
    name: 'Деревянный ящик',
    rarity: 'rare',
    habitats: ['lake'],
    prefers: { baits: ['worm','bread','corn','fish'], time: ['dawn','day','evening','night'], depth: [3, 5] },
    rewardTable: {
      // «содержимое» при открытии (а не сразу!)
      rolls: 2, // 2 броска по таблице
      entries: [
        { w: 5,   coins: [200, 400] },
        { w: 3,   coins: [500, 900] },
        { w: 1.5, coins: [1200, 1800] },
        { w: 0.6, gold: 1 },
        { w: 0.4, item: { kind: 'bait', id: 'boilie_fruit_s', qty: 1 } },
        { w: 0.4, item: { kind: 'bait', id: 'pellet_micro',   qty: 1 } },
        { w: 0.2, item: { kind: 'hooks', id: 'hook_chrome',    qty: 1 } }
      ]
    }
  },

  // ——— Побочная живность ———
  {
    id: 'crayfish', kind: 'bycatch', name: 'Рак', rarity: 'uncommon',
    habitats: ['lake','river'],
    prefers: { baits: ['worm'], time: ['evening','night'], depth: [1, 3] },
    sell: { price: 8 }
  },
  {
    id: 'frog', kind: 'bycatch', name: 'Жаба', rarity: 'common',
    habitats: ['pond','lake'],
    prefers: { baits: ['worm','bread'], time: ['evening','night'], depth: [0, 1] },
    sell: { price: 4 }
  },

  // ——— Атмосферный мусор ———
  {
    id: 'rusty_can', kind: 'trash', name: 'Ржавая банка', rarity: 'common',
    habitats: ['lake','river'],
    prefers: { baits: ['worm','bread'], time: ['day','evening'], depth: [0, 1] },
    rewardInstant: { coins: [0, 3] }
  },
  {
    id: 'stick', kind: 'trash', name: 'Палка', rarity: 'common',
    habitats: ['lake'],
    prefers: { baits: ['worm','bread'], time: ['day','evening'], depth: [0, 1] },
    rewardInstant: { coins: [0, 2] }
  },

  // ——— На будущее ———
  {
    id: 'grass_snake', kind: 'bycatch', name: 'Уж', rarity: 'rare',
    habitats: ['lake','river'],
    prefers: { baits: ['fish','worm'], time: ['day'], depth: [0, 1] },
    sell: { price: 12 }
  }
];
