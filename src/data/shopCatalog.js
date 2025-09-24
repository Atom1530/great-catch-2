// src/data/shopCatalog.js
// Универсальный каталог магазина. Масштабируется без правок логики.
// Совместимые поля сохранены. Новые (durability, goldOnly и др.) безопасно игнорируются.

export const ShopCatalog = {
  categories: ['sets', 'rods', 'reels', 'lines', 'hooks', 'bait'],

  meta: {
    version: 3,
    currency: { coins: 'Монеты', gold: 'Золото' },
  },

  items: {
    // ================== СЕТЫ ==================
    sets: [
      {
        id: 'set_wood',
        name: 'Набор «Деревянный»',
        level: 1,
        price: 65,
        rarity: 'common',
        contains: [
          { kind: 'rods',  id: 'rod_reed_1'  },      // обновлено
          { kind: 'reels', id: 'reel_rusty'  },
          { kind: 'lines', id: 'line_old_1'  },
          { kind: 'hooks', id: 'hook_rusty'  },
          { kind: 'bait',  id: 'worm', qty: 25 }
        ],
        note: 'Бюджетный стартовый комплект',
        tags: ['starter','budget']
      },
      {
        id: 'set_birch',
        name: 'Набор «Берёзовый»',
        level: 3,
        price: 170,
        rarity: 'common',
        contains: [
          { kind: 'rods',  id: 'rod_willow_15' },    // обновлено
          { kind: 'reels', id: 'reel_bronze'  },
          { kind: 'lines', id: 'line_solid_2' },
          { kind: 'hooks', id: 'hook_bronze'  },
          { kind: 'bait',  id: 'worm', qty: 25 }
        ],
        note: 'Повышенная прочность снастей',
        tags: ['balanced']
      },
      {
        id: 'set_pine',
        name: 'Набор «Сосновый»',
        level: 5,
        price: 320,
        rarity: 'uncommon',
        contains: [
          { kind: 'rods',  id: 'rod_stream_2'    },  // обновлено
          { kind: 'reels', id: 'reel_iron'       },
          { kind: 'lines', id: 'line_braided_3'  },
          { kind: 'hooks', id: 'hook_steel'      },
          { kind: 'bait',  id: 'worm', qty: 25  }
        ],
        note: 'Приятный буст по тяге и запасу прочности',
        tags: ['power']
      },
      {
        id: 'set_ash',
        name: 'Набор «Ясень»',
        level: 7,
        price: 520,
        rarity: 'uncommon',
        contains: [
          { kind: 'rods',  id: 'rod_fiber_5A'     }, // 5 кг (вариант A)
          { kind: 'reels', id: 'reel_steel'       },
          { kind: 'lines', id: 'line_braided_4'   },
          { kind: 'hooks', id: 'hook_tempered'    },
          { kind: 'bait',  id: 'worm_premium', qty: 25 }
        ],
        note: 'Стабильность на средних трофеях',
        tags: ['control','midgame']
      },
      {
        id: 'set_maple',
        name: 'Набор «Клён»',
        level: 9,
        price: 760,
        rarity: 'rare',
        contains: [
          { kind: 'rods',  id: 'rod_fiber_5B'   },   // 5 кг (вариант B)
          { kind: 'reels', id: 'reel_chrome'    },
          { kind: 'lines', id: 'line_fluoro_5'  },
          { kind: 'hooks', id: 'hook_chrome'    },
          { kind: 'bait',  id: 'worm_premium', qty: 25 }
        ],
        note: 'Тяга и контроль для крупняка',
        tags: ['big-fish','control']
      },
      {
        id: 'set_fiberglass',
        name: 'Набор «Стеклопластик»',
        level: 11,
        price: 1040,
        rarity: 'rare',
        contains: [
          { kind: 'rods',  id: 'rod_comp_7'     },
          { kind: 'reels', id: 'reel_graphite'  },
          { kind: 'lines', id: 'line_fluoro_6'  },
          { kind: 'hooks', id: 'hook_titanium'  },
          { kind: 'bait',  id: 'worm_premium', qty: 25 }
        ],
        note: 'Лёгкость и запас по прочности',
        tags: ['light','durable']
      },
      {
        id: 'set_carbon',
        name: 'Набор «Carbon Pro»',
        level: 14,
        price: 1420,
        goldPrice: 2,
        rarity: 'epic',
        contains: [
          { kind: 'rods',  id: 'rod_carbon_9'     },
          { kind: 'reels', id: 'reel_carbonpro'   },
          { kind: 'lines', id: 'line_ultra_7'     },
          { kind: 'hooks', id: 'hook_titanium_pro' },
          { kind: 'bait',  id: 'worm_premium', qty: 25 }
        ],
        note: 'Максимум контроля и рывка',
        tags: ['endgame','premium']
      },
    ],

    // ================== УДОЧКИ (обновлены капы и названия) ==================
    rods: [
      { id:'rod_reed_1',   name:'Лозовая',            capKg:1.0,  level:1,  price:30,  rarity:'common',   durability:100, desc:'Простой, но рабочий старт' },
      { id:'rod_willow_15',name:'Ивовый спин',        capKg:1.5,  level:2,  price:70,  rarity:'common',   durability:100, desc:'Гибкая, прощающая ошибки' },
      { id:'rod_stream_2', name:'Речной прут',        capKg:2.0,  level:3,  price:120, rarity:'common',   durability:100, desc:'Надёжный для лёгкой рыбы' },
      { id:'rod_fiber_5A', name:'Фиберглас Base',     capKg:5.0,  level:5,  price:220, rarity:'uncommon', durability:100, desc:'Прыткий бланк для средних' },
      { id:'rod_fiber_5B', name:'Фиберглас Plus',     capKg:5.0,  level:6,  price:280, rarity:'uncommon', durability:100, desc:'Жёстче, точнее, тот же кап' },
      { id:'rod_comp_7',   name:'Композит 7K',        capKg:7.0,  level:8,  price:420, rarity:'rare',     durability:100, desc:'Для уверенной борьбы' },
      { id:'rod_carbon_9', name:'Карбон 9K',          capKg:9.0,  level:12, price:620, rarity:'rare',     durability:100, desc:'Лёгкая, очень отзывчивая' },
      { id:'rod_aero_14',  name:'АэроКарбон 14K',     capKg:14.0, level:15, price:900, rarity:'epic',     durability:100, desc:'Для трофеев и турниров' },
    ],

    // ================== КАТУШКИ (добавлена прочность) ==================
    reels: [
      { id:'reel_rusty',     name:'Ржавая катушка',    pullBoost:0.90, level:1,  price:20,  rarity:'common',   durability:100, desc:'Чуть хуже базовой тяги' },
      { id:'reel_bronze',    name:'Бронзовая катушка', pullBoost:1.10, level:3,  price:70,  rarity:'common',   durability:100, desc:'Плюс к тяге' },
      { id:'reel_iron',      name:'Железная катушка',  pullBoost:1.20, level:5,  price:120, rarity:'uncommon', durability:100, desc:'Надёжная середина' },
      { id:'reel_steel',     name:'Стальная катушка',  pullBoost:1.35, level:7,  price:200, rarity:'uncommon', durability:100, desc:'Ровная тяга' },
      { id:'reel_chrome',    name:'Хромированная',     pullBoost:1.50, level:9,  price:300, rarity:'rare',     durability:100, desc:'Солидный буст' },
      { id:'reel_graphite',  name:'Графитовая',        pullBoost:1.65, level:11, price:420, rarity:'rare',     durability:100, desc:'Лёгкая, тяговитая' },
      { id:'reel_carbonpro', name:'Carbon Pro Spool',  pullBoost:1.85, level:14, price:560, rarity:'epic',     durability:100, desc:'Максимальная тяга' },
    ],

    // ====== ЛЕСКИ и КРЮЧКИ (без изменений логики) ======
    lines: [
      { id:'line_old_1',   name:'Старая леска',      capKg:1.2, level:1,  price:15,  rarity:'common',   desc:'Базовый кап' },
      { id:'line_solid_2', name:'Прочная леска',     capKg:2.1, level:3,  price:55,  rarity:'common',   desc:'Чуть крепче' },
      { id:'line_braided_3', name:'Плетёнка МКIII',  capKg:3.0, level:5,  price:95,  rarity:'uncommon', desc:'Хорошо держит рывки' },
      { id:'line_braided_4', name:'Плетёнка МКIV',   capKg:4.0, level:7,  price:150, rarity:'uncommon', desc:'Сильнее и стабильнее' },
      { id:'line_fluoro_5',  name:'Флюорокарбон X5', capKg:5.0, level:9,  price:210, rarity:'rare',     desc:'Износостойкая' },
      { id:'line_fluoro_6',  name:'Флюорокарбон X6', capKg:6.2, level:11, price:280, rarity:'rare',     desc:'Топ для тяжёлых' },
      { id:'line_ultra_7',   name:'ULTRA Mono 7',    capKg:7.8, level:14, price:360, rarity:'epic',     desc:'Запас для трофеев' },
    ],

    hooks: [
      { id:'hook_rusty',        name:'Ржавый крючок',       control:0.90, level:1,  price:10,  pack:5, rarity:'common',   desc:'Срывы случаются' },
      { id:'hook_bronze',       name:'Бронзовый крючок',    control:1.10, level:3,  price:35,  pack:5, rarity:'common',   desc:'Поплотнее держит' },
      { id:'hook_steel',        name:'Стальной крючок',     control:1.20, level:5,  price:60,  pack:5, rarity:'uncommon', desc:'Чаще досаживает рыбе' },
      { id:'hook_tempered',     name:'Закалённый крючок',   control:1.30, level:7,  price:85,  pack:5, rarity:'uncommon', desc:'Надёжная фиксация' },
      { id:'hook_chrome',       name:'Хромированный крючок',control:1.42, level:9,  price:115, pack:5, rarity:'rare',     desc:'Меньше сходов' },
      { id:'hook_titanium',     name:'Титановый крючок',    control:1.55, level:11, price:160, pack:5, rarity:'rare',     desc:'Лёгкий и злой' },
      { id:'hook_titanium_pro', name:'Titan Pro Hook',      control:1.70, level:14, price:220, pack:5, rarity:'epic',     desc:'Почти «как на липучке»' },
    ],

    // ================== НАЖИВКА (цены ↑ 10–15x, +новые виды) ==================
    bait: [
      // БАЗОВЫЕ (×10)
      { id:'worm',           name:'Червь (25 шт.)',             pack:25, level:1,  price:150,  rarity:'common',   desc:'Базовая наживка', tags:['universal'], size:'S', scent:1, tod:['day','dawn','dusk'] },
      { id:'worm_premium',   name:'Червь премиум (25 шт.)',     pack:25, level:2,  price:250,  rarity:'uncommon', desc:'Дольше живёт',    tags:['universal'], size:'S', scent:1, tod:['any'] },

      // РАСТИТЕЛЬНЫЕ/ТЕСТО (часть ×10, часть ×15)
      { id:'dough_plain',    name:'Тесто обычное (30 шт.)',     pack:30, level:1,  price:140,  rarity:'common',   desc:'Классика по мирной рыбе', tags:['carp','roach','bream'], size:'S', scent:1 },
      { id:'bread_crumbs',   name:'Хлебные крошки (30 шт.)',    pack:30, level:2,  price:180,  rarity:'common',   desc:'Дёшево и сердито',         tags:['roach','bream'], size:'S', scent:1 },
      { id:'corn_can',       name:'Кукуруза консервированная',  pack:28, level:3,  price:390,  rarity:'common',   desc:'Любимая карповых',         tags:['carp','crucian'], size:'M', scent:1 }, // 26→390 (~×15)
      { id:'corn_sweet',     name:'Кукуруза сладкая',           pack:28, level:4,  price:450,  rarity:'uncommon', desc:'Сироп, яркий аромат',      tags:['carp','tench'], size:'M', scent:2 },
      { id:'peas_can',       name:'Горох (варёный)',            pack:24, level:3,  price:420,  rarity:'common',   desc:'Сытная растительная',      tags:['carp','tench'], size:'M', scent:1 }, // 28→420 (~×15)
      { id:'cheese_cube',    name:'Сырные кубики',              pack:18, level:4,  price:540,  rarity:'uncommon', desc:'Аромат привлекает леща',   tags:['bream','barbel'], size:'M', scent:2 }, // 36→540 (×15)
      { id:'barley_pearls',  name:'Перловка (30 шт.)',          pack:30, level:2,  price:160,  rarity:'common',   desc:'Доступная крупа',          tags:['roach','bream'], size:'S', scent:1 },
      { id:'semolina_paste', name:'Манная болтушка',            pack:26, level:2,  price:170,  rarity:'common',   desc:'Нежная консистенция',      tags:['roach'], size:'S', scent:1 },
      { id:'garlic_paste',   name:'Чесночная паста',            pack:22, level:4,  price:480,  rarity:'uncommon', desc:'Яркий аромат',             tags:['carp','bream'], size:'S', scent:2 }, // 32→480 (×15)
      { id:'honey_dough',    name:'Тесто с мёдом',              pack:22, level:4,  price:510,  rarity:'uncommon', desc:'Сладкая приманка',         tags:['carp','crucian'], size:'S', scent:2 }, // 34→510 (×15)

      // ЛИЧИНКИ/НАСЕКОМЫЕ
      { id:'maggot_pack',    name:'Опарыш (30 шт.)',            pack:30, level:2,  price:220,  rarity:'common',   desc:'По мелочи и средним',      tags:['roach','perch'], size:'S', scent:1 },
      { id:'bloodworm_pack', name:'Мотыль (40 шт.)',            pack:40, level:2,  price:240,  rarity:'common',   desc:'Зимой особенно хорош',     tags:['roach','rudd'], size:'XS', scent:1, season:['winter','autumn'] },
      { id:'moth_larva',     name:'Личинка моли (25 шт.)',      pack:25, level:3,  price:270,  rarity:'common',   desc:'По окуню и плотве',        tags:['perch','roach'], size:'S', scent:1 },
      { id:'caddis_larva',   name:'Личинка ручейника',          pack:18, level:5,  price:0,    goldPrice:2, goldOnly:true, rarity:'rare', desc:'Очень уловистая в чистой воде', tags:['chub','grayling'], size:'S', scent:1 }, // 1→2 gold
      { id:'grasshopper',    name:'Кузнечик (15 шт.)',          pack:15, level:4,  price:300,  rarity:'uncommon', desc:'Поверхностные поклёвки',   tags:['chub','ide'], size:'M', scent:0, tod:['day','dawn'] },
      { id:'cricket',        name:'Сверчок (15 шт.)',           pack:15, level:4,  price:300,  rarity:'uncommon', desc:'Ночная альтернатива',      tags:['chub','ide'], size:'M', scent:0, tod:['night'] },

      // ЖИВОЙ КОРМ / ЖИВЕЦ
      { id:'minnow_live',    name:'Малёк (живец)',              pack:12, level:6,  price:900,  rarity:'rare',     desc:'Сильный триггер хищника',  tags:['pike','zander','catfish'], size:'M', scent:2, tod:['dawn','dusk','night'] },

      // ЖИРНЫЕ ЧЕРВИ
      { id:'nightcrawler',   name:'Навозный червь (20 шт.)',    pack:20, level:3,  price:260,  rarity:'common',   desc:'Пожирнее обычного', tags:['tench','eel','perch'], size:'M', scent:2, tod:['night','dusk','dawn'] },
      { id:'nightcrawler_giant', name:'Гигантский выползок',    pack:14, level:6,  price:0,    goldPrice:4, goldOnly:true, rarity:'rare', desc:'Сильный запах, крупная рыба', tags:['catfish','eel'], size:'L', scent:3, tod:['night'] }, // 2→4 gold

      // МЯСНЫЕ/РЫБНЫЕ
      { id:'shrimp_raw',     name:'Креветка (сырая)',           pack:16, level:6,  price:0,    goldPrice:3, goldOnly:true, rarity:'rare', desc:'Аромат моря', tags:['bream','tench','carp'], size:'M', scent:2 }, // 1→3 gold
      { id:'prawn_cooked',   name:'Креветка (варёная)',         pack:16, level:7,  price:0,    goldPrice:3, goldOnly:true, rarity:'rare', desc:'Сладковатый вкус', tags:['carp','barbel'], size:'M', scent:2 },
      { id:'crayfish_tail',  name:'Раковый хвост',              pack:12, level:8,  price:0,    goldPrice:5, goldOnly:true, rarity:'rare', desc:'Деликатес для трофеев', tags:['barbel','tench'], size:'M', scent:2 }, // 2→5 gold
      { id:'fish_cut_small', name:'Рыбные кусочки',              pack:20, level:7,  price:0,    goldPrice:3, goldOnly:true, rarity:'rare', desc:'По хищнику и сомам', tags:['pike','catfish','zander'], size:'M', scent:3, tod:['night','dusk'] }, // 1→3 gold
      { id:'chicken_liver',  name:'Куриная печень',              pack:18, level:6,  price:440,  rarity:'uncommon', desc:'Доступная мясная', tags:['catfish','burbot'], size:'M', scent:3, tod:['night'] }, // 44→440 (×10)
      { id:'chicken_chunk',  name:'Курица (кусок)',              pack:12, level:7,  price:800,  rarity:'uncommon', desc:'Полноценный кусок мяса', tags:['catfish','pike'], size:'L', scent:3, tod:['night'] },
      { id:'squid_strips',   name:'Полоски кальмара',            pack:18, level:9,  price:0,    goldPrice:5, goldOnly:true, rarity:'rare', desc:'Долго держится на крючке', tags:['zander','catfish'], size:'M', scent:2 }, // 2→5 gold

      // БОЙЛЫ/ПЕЛЛЕТС
      { id:'boilie_fruit_s', name:'Бойл фруктовый (S)',          pack:20, level:5,  price:400,  rarity:'uncommon', desc:'Сладкий профиль', tags:['carp','crucian'], size:'S', scent:2 }, // ×10
      { id:'boilie_fish_m',  name:'Бойл рыбный (M)',             pack:20, level:6,  price:520,  rarity:'uncommon', desc:'Протеиновый профиль', tags:['carp'], size:'M', scent:2 }, // ×10
      { id:'boilie_spicy_l', name:'Бойл пряный (L)',             pack:18, level:8,  price:0,    goldPrice:5, goldOnly:true, rarity:'rare', desc:'Для отсева мелочи', tags:['carp','tench'], size:'L', scent:2 }, // 2→5 gold
      { id:'pellet_micro',   name:'Пеллетс микс (микро)',        pack:35, level:6,  price:460,  rarity:'uncommon', desc:'Корм + насадка', tags:['carp','bream'], size:'S', scent:2 }, // ×10
      { id:'pellet_halibut', name:'Пеллетс «ГалIBUT»',           pack:22, level:9,  price:0,    goldPrice:5, goldOnly:true, rarity:'rare', desc:'Маслянистый, трофейный', tags:['carp','barbel'], size:'M', scent:3 }, // 2→5 gold

      // ЭКЗОТИКА/СПЕЦИАЛЬНЫЕ
      { id:'leech_pack',     name:'Пиявка (10 шт.)',             pack:10, level:6,  price:0,    goldPrice:5, goldOnly:true, rarity:'rare', desc:'Держится долго, любит хищник', tags:['burbot','perch','eel'], size:'M', scent:2 }, // 2→5 gold
      { id:'paste_krill',    name:'Паста «Крилль»',              pack:24, level:8,  price:580,  rarity:'rare',     desc:'Мощный морской запах', tags:['carp','bream'], size:'S', scent:3 }, // ×10
      { id:'paste_spice',    name:'Паста пряная',                pack:24, level:7,  price:520,  rarity:'uncommon', desc:'Острый аромат', tags:['carp'], size:'S', scent:2 }, // ×10
      { id:'foam_ball',      name:'Пенопласт шарики',            pack:40, level:3,  price:200,  rarity:'common',   desc:'Отсеивает мелочь, всплывает', tags:['crucian','bream'], size:'S', scent:0 }, // ×10
      { id:'silicone_larva', name:'Силиконовая личинка',         pack:20, level:5,  price:380,  rarity:'uncommon', desc:'Многоразовая условно', tags:['perch','roach'], size:'S', scent:0 },
    ],
  },
};

// ———————————————————————————————————————————————————————————————
// Хелпер: мягко влить определения в GearDB, чтобы слоты знали про новые id
export function ensureCatalogInGearDB(GearDB){
  const add = (arrName, obj, key='id') => {
    GearDB[arrName] = GearDB[arrName] || [];
    const exists = GearDB[arrName].some(x => x[key] === obj[key]);
    if (!exists) GearDB[arrName].push(obj);
  };

  // В снарягу льём только то, что реально нужно UI слотов/мерджа:
  for (const r of ShopCatalog.items.rods)   add('rods',  { id:r.id,  name:r.name,  capKg:r.capKg });
  for (const r of ShopCatalog.items.lines)  add('lines', { id:r.id,  name:r.name,  capKg:r.capKg });
  for (const r of ShopCatalog.items.hooks)  add('hooks', { id:r.id,  name:r.name,  control:r.control });
  for (const r of ShopCatalog.items.reels)  add('reels', { id:r.id,  name:r.name,  pullBoost:r.pullBoost });

  // В инвентарь наживок твоей логике достаточно pack/id/name
  for (const b of ShopCatalog.items.bait)   add('bait',  { id:b.id, name:b.name, pack:b.pack });
}

// (опционально) мини-утилиты — удобно для будущего ShopModal и событий:
export function getItemById(kind, id){
  const list = ShopCatalog.items[kind] || [];
  return list.find(x => x.id === id) || null;
}

export function listByCategory(kind){
  return [...(ShopCatalog.items[kind] || [])];
}

// Вернуть список покупаемых предметов по уровню и кошельку
export function listAffordable(kind, wallet = {coins:0,gold:0}, level = 1){
  const items = listByCategory(kind);
  return items
    .filter(it => level >= (it.level|0))
    .filter(it => {
      if (it.goldOnly) return (it.goldPrice|0) <= (wallet.gold|0);
      const canCoins = (it.price|0) <= (wallet.coins|0);
      const canGold  = (it.goldPrice|0) <= (wallet.gold|0) && (it.goldPrice|0) > 0;
      return canCoins || canGold;
    });
}

// Ротация ассортимента на день (например, витрина «Акции дня»)
export function dailyRotation(kind, seedInt = 0){
  const items = listByCategory(kind);
  const rng = (n)=> {
    let s = (seedInt * 9301 + 49297) % 233280;
    s = (s + n*1013) % 233280;
    return s / 233280;
  };
  const pick = new Set();
  let i = 0;
  while (pick.size < Math.min(6, items.length) && i < 999) {
    const idx = Math.floor(rng(i++) * items.length);
    pick.add(items[idx]);
  }
  return [...pick];
}
