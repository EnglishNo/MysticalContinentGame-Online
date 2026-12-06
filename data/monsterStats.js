// ============================================================================
// [data/monsterStats.js] 신비의 대륙 v2.1 — 몬스터 원형 템플릿(Prefab) & 스탯 결합 모듈
//  - 유니티 프리팹 + 인스펙터 오버라이드 구조:
//    1) MONSTER_TEMPLATES: 몬스터 종·티어별 기본 외형·패턴·스탯·드랍을 1회만 정의
//    2) data/monsters.js: 각 맵에는 { id, template, zone, x, y, animPhase }만 배치하고
//       예외가 필요한 개체만 별도 수치를 오버라이드
//  - 밸런스 패치 시 템플릿 1줄만 수정하면 해당 템플릿을 쓰는 모든 스폰 개체에 일괄 반영됩니다.
// ============================================================================

const MONSTER_TEMPLATES = {
  // 1) 집 앞 (emerald_forest) — Lv.1~2
  slime_meadow: { name: '집 앞 초원 슬라임', kind: 'slime', faction: 'slime', r: 19, pattern: 'melee', isBoss: false, lv: 1, hp: 107, atk: 26, def: 3, spd: 80, exp: 41, gold: 23, drop: 'potion_hp', bonusDrops: [] },
  slime_blue: { name: '집 앞 푸른 슬라임', kind: 'slime', faction: 'slime', r: 19, pattern: 'melee', isBoss: false, lv: 1, hp: 117, atk: 28, def: 5, spd: 82, exp: 41, gold: 23, drop: 'potion_hp', bonusDrops: [] },
  slime_king: { name: '집 앞 왕방울 슬라임', kind: 'slime', faction: 'slime', r: 19, pattern: 'melee', isBoss: false, lv: 2, hp: 140, atk: 32, def: 6, spd: 86, exp: 50, gold: 27, drop: 'potion_hp', bonusDrops: [] },

  // 2) 고블린 전초기지 1구역 (ancient_ruins) — Lv.3~4
  goblin_dagger: { name: '고블린 단검 납치병', kind: 'goblin', faction: 'goblin', r: 20, pattern: 'melee', isBoss: false, lv: 3, hp: 235, atk: 46, def: 10, spd: 108, exp: 72, gold: 41, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.65 }] },
  goblin_archer: { name: '고블린 독화살 궁수', kind: 'goblin_archer', faction: 'goblin', r: 20, pattern: 'ranged_arrow', isBoss: false, lv: 3, hp: 220, atk: 48, def: 9, spd: 102, exp: 77, gold: 43, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.65 }] },
  goblin_brute: { name: '고블린 중갑 돌격병', kind: 'goblin_brute', faction: 'goblin', r: 22, pattern: 'heavy_slam', isBoss: false, lv: 4, hp: 310, atk: 53, def: 15, spd: 100, exp: 86, gold: 50, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.65 }] },
  goblin_assassin: { name: '고블린 단검 암살병', kind: 'goblin', faction: 'goblin', r: 20, pattern: 'melee', isBoss: false, lv: 4, hp: 270, atk: 51, def: 12, spd: 115, exp: 81, gold: 47, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.65 }] },
  goblin_shaman: { name: '고블린 주술사', kind: 'goblin_shaman', faction: 'goblin', r: 20, pattern: 'shaman_bolt', isBoss: false, lv: 4, hp: 255, atk: 54, def: 11, spd: 98, exp: 90, gold: 54, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.65 }] },

  // 3) 고블린 심층 야영지 2구역 (goblin_depths) — Lv.4~5
  goblin_sniper: { name: '정예 고블린 저격수', kind: 'goblin_archer', faction: 'goblin', r: 20, pattern: 'ranged_arrow', isBoss: false, lv: 4, hp: 295, atk: 55, def: 14, spd: 106, exp: 90, gold: 52, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.7 }] },
  goblin_high_shaman: { name: '고블린 대주술사', kind: 'goblin_shaman', faction: 'goblin', r: 21, pattern: 'shaman_bolt', isBoss: false, lv: 5, hp: 340, atk: 60, def: 16, spd: 104, exp: 104, gold: 61, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.7 }] },
  goblin_crusher: { name: '고블린 철퇴 분쇄병', kind: 'goblin_brute', faction: 'goblin', r: 23, pattern: 'heavy_slam', isBoss: false, lv: 5, hp: 395, atk: 64, def: 20, spd: 104, exp: 108, gold: 65, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.7 }] },
  goblin_captain: { name: '고블린 친위 대장', kind: 'goblin', faction: 'goblin', r: 21, pattern: 'melee', isBoss: false, lv: 5, hp: 365, atk: 62, def: 18, spd: 118, exp: 104, gold: 63, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.7 }] },

  // 4) 오크 전투협곡 1구역 (orc_canyon_1) — Lv.6~7
  orc_axeman: { name: '오크 부족 도끼전사', kind: 'elite_orc', faction: 'orc', r: 24, pattern: 'melee', isBoss: false, lv: 6, hp: 550, atk: 75, def: 26, spd: 105, exp: 135, gold: 81, drop: 'potion_hp', bonusDrops: [{ item: 'guardian_plate', chance: 0.12 }] },
  orc_berserker: { name: '오크 피의 광전사', kind: 'orc_berserker', faction: 'orc', r: 24, pattern: 'melee', isBoss: false, lv: 6, hp: 520, atk: 80, def: 24, spd: 118, exp: 149, gold: 86, drop: 'potion_hp', bonusDrops: [{ item: 'iron_blade', chance: 0.12 }] },
  orc_dark_shaman: { name: '오크 흑마술사', kind: 'orc_shaman', faction: 'orc', r: 23, pattern: 'dark_bolt', isBoss: false, lv: 7, hp: 575, atk: 86, def: 28, spd: 100, exp: 162, gold: 99, drop: 'potion_elixir', bonusDrops: [] },
  orc_juggernaut: { name: '오크 중갑 방패병', kind: 'orc_juggernaut', faction: 'orc', r: 26, pattern: 'heavy_slam', isBoss: false, lv: 7, hp: 670, atk: 84, def: 34, spd: 96, exp: 171, gold: 104, drop: 'potion_hp', bonusDrops: [{ item: 'guardian_plate', chance: 0.14 }] },

  // 5) 오크 철혈 요새 2구역 (orc_stronghold_2) — Lv.8~9
  iron_orc_berserker: { name: '철혈 오크 광전사', kind: 'orc_berserker', faction: 'orc', r: 24, pattern: 'melee', isBoss: false, lv: 8, hp: 720, atk: 96, def: 36, spd: 120, exp: 189, gold: 117, drop: 'potion_hp', bonusDrops: [{ item: 'gyro_boots', chance: 0.12 }] },
  iron_orc_shaman: { name: '철혈 오크 대주술사', kind: 'orc_shaman', faction: 'orc', r: 23, pattern: 'dark_bolt', isBoss: false, lv: 8, hp: 695, atk: 101, def: 35, spd: 102, exp: 198, gold: 122, drop: 'potion_elixir', bonusDrops: [] },
  orc_steel_crusher: { name: '오크 강철 분쇄자', kind: 'orc_juggernaut', faction: 'orc', r: 27, pattern: 'heavy_slam', isBoss: false, lv: 9, hp: 865, atk: 108, def: 45, spd: 100, exp: 225, gold: 140, drop: 'potion_elixir', bonusDrops: [{ item: 'guardian_plate', chance: 0.15 }] },
  balrog_guard_captain: { name: '발록 친위 오크대장', kind: 'elite_orc', faction: 'orc', r: 25, pattern: 'melee', isBoss: false, lv: 9, hp: 805, atk: 106, def: 42, spd: 112, exp: 221, gold: 135, drop: 'potion_hp', bonusDrops: [{ item: 'mithril_sword', chance: 0.1 }] },

  // 6) 발록의 제단 (abyssal_altar) — 1부 보스 발록 (Lv.12)
  boss_balrog: { name: '오크 부족의 대장 발록', kind: 'boss_dragon', faction: 'orc', bossType: 'balrog', r: 42, pattern: 'flame_breath', isBoss: true, enraged: false, patIdx: 0, lv: 12, hp: 9000, atk: 175, def: 105, spd: 118, exp: 900, gold: 900, drop: 'potion_elixir', bonusDrops: [{ item: 'abyss_crown', chance: 0.5 }, { item: 'dragonscale_armor', chance: 0.35 }] },

  // 7) 해변으로 향하는 길 1~3 (coastal_road_1 ~ 3) — Lv.5~10
  coastal_goblin_archer: { name: '해안 고블린 명궁수', kind: 'goblin_archer', faction: 'goblin', r: 20, pattern: 'ranged_arrow', isBoss: false, lv: 5, hp: 350, atk: 64, def: 18, spd: 108, exp: 108, gold: 63, drop: 'potion_hp', bonusDrops: [] },
  coastal_goblin_brute: { name: '해안 고블린 돌격병', kind: 'goblin_brute', faction: 'goblin', r: 22, pattern: 'heavy_slam', isBoss: false, lv: 5, hp: 405, atk: 67, def: 21, spd: 104, exp: 113, gold: 68, drop: 'potion_hp', bonusDrops: [{ item: 'broken_goblin_weapon', chance: 0.5 }] },
  coastal_orc_scout: { name: '해안 오크 정찰병', kind: 'elite_orc', faction: 'orc', r: 24, pattern: 'melee', isBoss: false, lv: 6, hp: 540, atk: 77, def: 26, spd: 110, exp: 135, gold: 81, drop: 'potion_hp', bonusDrops: [] },
  reef_goblin_shaman: { name: '암초 고블린 주술사', kind: 'goblin_shaman', faction: 'goblin', r: 21, pattern: 'shaman_bolt', isBoss: false, lv: 7, hp: 600, atk: 87, def: 30, spd: 105, exp: 158, gold: 95, drop: 'potion_elixir', bonusDrops: [] },
  coastal_orc_berserker: { name: '해안 오크 광전사', kind: 'orc_berserker', faction: 'orc', r: 24, pattern: 'melee', isBoss: false, lv: 8, hp: 710, atk: 98, def: 36, spd: 118, exp: 185, gold: 113, drop: 'potion_hp', bonusDrops: [{ item: 'gyro_boots', chance: 0.12 }] },
  coastal_orc_shaman: { name: '해안 오크 흑마술사', kind: 'orc_shaman', faction: 'orc', r: 23, pattern: 'dark_bolt', isBoss: false, lv: 8, hp: 675, atk: 101, def: 35, spd: 104, exp: 194, gold: 117, drop: 'potion_elixir', bonusDrops: [] },
  deepsea_orc_shield: { name: '심해 오크 강철방패병', kind: 'orc_juggernaut', faction: 'orc', r: 26, pattern: 'heavy_slam', isBoss: false, lv: 9, hp: 850, atk: 111, def: 43, spd: 102, exp: 225, gold: 140, drop: 'potion_hp', bonusDrops: [{ item: 'guardian_plate', chance: 0.15 }] },
  wave_orc_berserker: { name: '파도학살 오크 광전사', kind: 'orc_berserker', faction: 'orc', r: 25, pattern: 'melee', isBoss: false, lv: 10, hp: 920, atk: 114, def: 47, spd: 120, exp: 252, gold: 158, drop: 'potion_hp', bonusDrops: [{ item: 'iron_blade', chance: 0.15 }] },
  deepsea_orc_shaman: { name: '심해 오크 대주술사', kind: 'orc_shaman', faction: 'orc', r: 24, pattern: 'dark_bolt', isBoss: false, lv: 10, hp: 880, atk: 116, def: 46, spd: 106, exp: 261, gold: 167, drop: 'potion_elixir', bonusDrops: [] },

  // 8) 플라워 아일랜드 : 화단길 01~02 (flower_island_1 ~ 2) — Lv.13~15
  pirate_raider: { name: '해적 갑판 칼잡이', kind: 'pirate_raider', faction: 'pirate', r: 22, pattern: 'melee', isBoss: false, lv: 13, hp: 1195, atk: 152, def: 61, spd: 112, exp: 350, gold: 210, drop: 'potion_hp', bonusDrops: [{ item: 'pirate_cutlass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.05 }, { item: 'important_photo', chance: 0.15, questId: 'main_9' }] },
  pirate_gunner: { name: '해적 단총 저격수', kind: 'pirate_gunner', faction: 'pirate', r: 21, pattern: 'ranged_arrow', isBoss: false, lv: 13, hp: 1135, atk: 155, def: 58, spd: 106, exp: 360, gold: 220, drop: 'potion_hp', bonusDrops: [{ item: 'pirate_compass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.05 }, { item: 'important_photo', chance: 0.15, questId: 'main_9' }] },
  pirate_brawler: { name: '해적 닻 분쇄병', kind: 'pirate_brawler', faction: 'pirate', r: 24, pattern: 'heavy_slam', isBoss: false, lv: 14, hp: 1400, atk: 163, def: 70, spd: 102, exp: 391, gold: 240, drop: 'potion_elixir', bonusDrops: [{ item: 'pirate_coat', chance: 0.1 }, { item: 'pirate_junk', chance: 0.05 }, { item: 'important_photo', chance: 0.15, questId: 'main_9' }] },
  pirate_duelist: { name: '해적 쌍검 돌격병', kind: 'pirate_duelist', faction: 'pirate', r: 22, pattern: 'melee', isBoss: false, lv: 14, hp: 1300, atk: 159, def: 65, spd: 118, exp: 402, gold: 245, drop: 'potion_hp', bonusDrops: [{ item: 'pirate_cutlass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.05 }, { item: 'important_photo', chance: 0.15, questId: 'main_9' }] },
  pirate_bomber: { name: '해적 화약 투척수', kind: 'pirate_bomber', faction: 'pirate', r: 22, pattern: 'shaman_bolt', isBoss: false, lv: 15, hp: 1415, atk: 174, def: 70, spd: 106, exp: 443, gold: 270, drop: 'potion_elixir', bonusDrops: [{ item: 'pirate_compass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.05 }, { item: 'important_photo', chance: 0.15, questId: 'main_9' }] },

  // 9) 비어 케이브 : 맥주 냄새가 나는 동굴 통로 01~03 (beer_cave_1 ~ 3) — Lv.16~18
  viking_axeman: { name: '바이킹 도끼보병', kind: 'viking_axeman', faction: 'viking', r: 24, pattern: 'melee', isBoss: false, lv: 16, hp: 1765, atk: 188, def: 82, spd: 110, exp: 494, gold: 300, drop: 'potion_hp', bonusDrops: [{ item: 'viking_battleaxe', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },
  viking_thrower: { name: '바이킹 맥주통 투척병', kind: 'viking_thrower', faction: 'viking', r: 23, pattern: 'ranged_arrow', isBoss: false, lv: 16, hp: 1690, atk: 192, def: 80, spd: 106, exp: 505, gold: 310, drop: 'potion_elixir', bonusDrops: [{ item: 'viking_horn_ring', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },
  viking_shieldbearer: { name: '바이킹 강철방패병', kind: 'viking_shieldbearer', faction: 'viking', r: 26, pattern: 'heavy_slam', isBoss: false, lv: 16, hp: 2015, atk: 186, def: 90, spd: 100, exp: 515, gold: 315, drop: 'potion_elixir', bonusDrops: [{ item: 'viking_armor', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },
  viking_berserker: { name: '바이킹 성난 광전사', kind: 'viking_berserker', faction: 'viking', r: 24, pattern: 'melee', isBoss: false, lv: 17, hp: 2050, atk: 192, def: 90, spd: 120, exp: 556, gold: 340, drop: 'potion_hp', bonusDrops: [{ item: 'viking_battleaxe', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },
  viking_runepriest: { name: '바이킹 북풍 주술사', kind: 'viking_runepriest', faction: 'viking', r: 23, pattern: 'dark_bolt', isBoss: false, lv: 17, hp: 1945, atk: 196, def: 87, spd: 105, exp: 566, gold: 350, drop: 'potion_elixir', bonusDrops: [{ item: 'viking_horn_ring', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },

  // 10) 에리크의 방 (erik_room) — 보스 붉은 바이킹 전사 에리크 (Lv.19)
  boss_erik: { name: '붉은 바이킹 전사 에리크', kind: 'boss_erik', faction: 'viking', bossType: 'erik', r: 38, pattern: 'erik_axe_throw', isBoss: true, enraged: false, patIdx: 0, patternCooldown: 7, lv: 19, hp: 28000, atk: 246, def: 155, spd: 122, exp: 1854, gold: 1600, drop: 'potion_elixir', bonusDrops: [{ item: 'erik_red_leather_armor', chance: 0.1 }, { item: 'erik_red_beard', chance: 0.3 }] },

  // 11) 해적들의 길목 01~02 (pirate_path_1 ~ 2) — Lv.19~21
  black_robe_assassin: { name: '검은 로브의 단검자객', kind: 'black_robe_assassin', faction: 'shadow_cult', r: 22, pattern: 'melee', isBoss: false, lv: 19, hp: 2570, atk: 204, def: 105, spd: 120, exp: 700, gold: 430, drop: 'potion_hp', bonusDrops: [{ item: 'suspicious_rock', chance: 0.15 }] },
  black_robe_warlock: { name: '검은 로브의 암흑마도사', kind: 'black_robe_warlock', faction: 'shadow_cult', r: 22, pattern: 'dark_bolt', isBoss: false, lv: 19, hp: 2495, atk: 206, def: 102, spd: 106, exp: 716, gold: 440, drop: 'potion_elixir', bonusDrops: [{ item: 'suspicious_rock', chance: 0.15 }] },
  black_robe_enforcer: { name: '검은 로브의 사슬처형자', kind: 'black_robe_enforcer', faction: 'shadow_cult', r: 25, pattern: 'heavy_slam', isBoss: false, lv: 20, hp: 2950, atk: 224, def: 115, spd: 104, exp: 752, gold: 465, drop: 'potion_elixir', bonusDrops: [{ item: 'suspicious_rock', chance: 0.15 }] },
  black_robe_marksman: { name: '검은 로브의 그림자사수', kind: 'black_robe_marksman', faction: 'shadow_cult', r: 22, pattern: 'ranged_arrow', isBoss: false, lv: 20, hp: 2720, atk: 222, def: 108, spd: 112, exp: 742, gold: 460, drop: 'potion_hp', bonusDrops: [{ item: 'suspicious_rock', chance: 0.15 }] },

  // 12) 해적의 대형 선박 내부 01~02 (pirate_ship_1 ~ 2) — Lv.22~24
  elite_pirate_boatswain: { name: '상급 해적 갑판장', kind: 'elite_pirate_boatswain', faction: 'pirate_elite', r: 24, pattern: 'melee', isBoss: false, lv: 22, hp: 3565, atk: 236, def: 128, spd: 116, exp: 886, gold: 550, drop: 'potion_elixir', bonusDrops: [{ item: 'pirate_cutlass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.1 }, { item: 'office_key', chance: 0.15, questId: 'main_17' }] },
  elite_pirate_sharpshooter: { name: '상급 해적 쌍권총사수', kind: 'elite_pirate_sharpshooter', faction: 'pirate_elite', r: 23, pattern: 'ranged_arrow', isBoss: false, lv: 22, hp: 3400, atk: 238, def: 125, spd: 112, exp: 901, gold: 560, drop: 'potion_hp', bonusDrops: [{ item: 'pirate_compass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.1 }, { item: 'office_key', chance: 0.15, questId: 'main_17' }] },
  elite_pirate_cannoneer: { name: '상급 해적 중포병', kind: 'elite_pirate_cannoneer', faction: 'pirate_elite', r: 26, pattern: 'heavy_slam', isBoss: false, lv: 23, hp: 4010, atk: 244, def: 138, spd: 106, exp: 958, gold: 600, drop: 'potion_elixir', bonusDrops: [{ item: 'pirate_coat', chance: 0.1 }, { item: 'pirate_junk', chance: 0.1 }, { item: 'office_key', chance: 0.15, questId: 'main_17' }] },
  elite_pirate_royalguard: { name: '세라피리아 친위 검객', kind: 'elite_pirate_royalguard', faction: 'pirate_elite', r: 24, pattern: 'melee', isBoss: false, lv: 23, hp: 3765, atk: 246, def: 131, spd: 124, exp: 973, gold: 610, drop: 'potion_elixir', bonusDrops: [{ item: 'pirate_cutlass', chance: 0.1 }, { item: 'pirate_junk', chance: 0.1 }, { item: 'office_key', chance: 0.15, questId: 'main_17' }] },

  // 13) vs 해적 여왕 (vs_pirate_queen) — 최종 보스 『해왕』 세라피리아 더 파이럿 (Lv.27)
  boss_seraphiria: { name: '해적들의 여왕 『해왕』 세라피리아 더 파이럿', kind: 'boss_seraphiria', faction: 'pirate_elite', bossType: 'seraphiria', r: 40, pattern: 'stealth_ambush', isBoss: true, enraged: false, phase2Triggered: false, stealthed: false, stealthTimer: 0, dashComboLeft: 0, patIdx: 0, patternCooldown: 7, lv: 27, hp: 56000, atk: 348, def: 190, spd: 132, exp: 3605, gold: 3200, drop: 'potion_elixir', bonusDrops: [{ item: 'sea_king_sword', chance: 0.1 }, { item: 'seraphiria_emblem', chance: 0.3 }] },

  // =========================================================================
  // [3부 테크노리아 몬스터 원형 템플릿] (Lv.20 ~ Lv.35)
  // =========================================================================
  // [유적지 기계 계열] Lv.20 ~ Lv.25
  mech_slime_lv20: { name: '기계 슬라임', kind: 'mech_slime', faction: 'technoria_mech', r: 21, pattern: 'melee', isBoss: false, lv: 20, hp: 2800, atk: 222, def: 110, spd: 97, exp: 805, gold: 495, element: 'steel', elixirChance: 0.15, drop: 'potion_elixir', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
  mech_slime_lv21: { name: '강화 기계 슬라임', kind: 'mech_slime', faction: 'technoria_mech', r: 22, pattern: 'melee', isBoss: false, lv: 21, hp: 3100, atk: 228, def: 117, spd: 99, exp: 865, gold: 535, element: 'steel', elixirChance: 0.15, drop: 'potion_elixir', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },
  mech_slime_lv22: { name: '중장갑 기계 슬라임', kind: 'mech_slime', faction: 'technoria_mech', r: 23, pattern: 'heavy_slam', isBoss: false, lv: 22, hp: 3420, atk: 235, def: 124, spd: 102, exp: 940, gold: 585, element: 'steel', elixirChance: 0.15, drop: 'potion_elixir', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
  mech_mosquito_lv23: { name: '메카닉 모스키토', kind: 'mech_mosquito', faction: 'technoria_mech', r: 21, pattern: 'melee', isBoss: false, lv: 23, hp: 3760, atk: 242, def: 131, spd: 127, exp: 1030, gold: 645, element: 'steel', elixirChance: 0.175, drop: 'potion_elixir', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },
  mech_mosquito_lv24: { name: '고속 메카닉 모스키토', kind: 'mech_mosquito', faction: 'technoria_mech', r: 22, pattern: 'melee', isBoss: false, lv: 24, hp: 4140, atk: 250, def: 138, spd: 133, exp: 1130, gold: 705, element: 'steel', elixirChance: 0.175, drop: 'potion_elixir', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_plate', chance: 0.01 }] },
  boss_hemodrone: { name: '고대의 기술을 흡수하고 자란 헤모드론 퀸', kind: 'boss_hemodrone', faction: 'technoria_mech', bossType: 'hemodrone', r: 38, pattern: 'hemodrone_boss', isBoss: true, enraged: false, patternCd: 5, lv: 25, hp: 46000, atk: 310, def: 175, spd: 134, exp: 3360, gold: 2900, element: 'steel', elixirChance: 0.5, drop: 'potion_elixir', bonusDrops: [{ item: 'hemodrone_emblem', chance: 0.3 }, { item: 'hemodrone_mask', chance: 0.1 }] },

  // [녹광석 보관실 독 계열] Lv.26 ~ Lv.30
  verdant_zombie_lv26: { name: '녹광 좀비', kind: 'verdant_zombie', faction: 'technoria_verdant', r: 22, pattern: 'melee', isBoss: false, lv: 26, hp: 4950, atk: 278, def: 150, spd: 103, exp: 1340, gold: 830, element: 'poison', elixirChance: 0.2, drop: 'potion_elixir', bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
  verdant_zombie_lv27: { name: '강화 녹광 좀비', kind: 'verdant_zombie', faction: 'technoria_verdant', r: 23, pattern: 'melee', isBoss: false, lv: 27, hp: 5400, atk: 285, def: 157, spd: 106, exp: 1460, gold: 900, element: 'poison', elixirChance: 0.2, drop: 'potion_elixir', bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },
  verdant_zombie_mutated_lv28: { name: '변형된 녹광 좀비', kind: 'verdant_zombie_mutated', faction: 'technoria_verdant', r: 24, pattern: 'heavy_slam', isBoss: false, lv: 28, hp: 5880, atk: 292, def: 164, spd: 111, exp: 1600, gold: 990, element: 'poison', elixirChance: 0.2, drop: 'potion_elixir', bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_amulet', chance: 0.01 }] },
  verdant_zombie_eroded_lv29: { name: '침식된 녹광 좀비', kind: 'verdant_zombie_eroded', faction: 'technoria_verdant', r: 25, pattern: 'heavy_slam', isBoss: false, lv: 29, hp: 6400, atk: 300, def: 171, spd: 115, exp: 1775, gold: 1100, element: 'poison', elixirChance: 0.2, drop: 'potion_elixir', bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_amulet', chance: 0.01 }] },
  boss_abomination: { name: '고대의 인간이었으나 녹광석에 완전히 침식된 베놈 어보미네이션', kind: 'boss_abomination', faction: 'technoria_verdant', bossType: 'abomination', r: 40, pattern: 'abomination_boss', isBoss: true, enraged: false, patternCd: 5, lv: 30, hp: 74000, atk: 368, def: 215, spd: 126, exp: 5460, gold: 4800, element: 'poison', elixirChance: 0.5, drop: 'potion_elixir', bonusDrops: [{ item: 'abomination_emblem', chance: 0.3 }, { item: 'abomination_pendant', chance: 0.1 }] },

  // [골렘 제조실 & 발전소 통제실] Lv.31 ~ Lv.35
  agg_d1: { name: 'AGG-D1', kind: 'agg_d1', faction: 'technoria_golem', r: 25, pattern: 'heavy_slam', isBoss: false, lv: 31, hp: 7500, atk: 362, def: 185, spd: 105, exp: 2190, gold: 1345, element: 'steel', elixirChance: 0.225, drop: 'potion_elixir', bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_hammer', chance: 0.01 }] },
  agg_d2: { name: 'AGG-D2', kind: 'agg_d2', faction: 'technoria_golem', r: 26, pattern: 'heavy_slam', isBoss: false, lv: 32, hp: 8150, atk: 372, def: 193, spd: 108, exp: 2460, gold: 1505, element: 'steel', elixirChance: 0.225, drop: 'potion_elixir', bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_hammer', chance: 0.01 }] },
  agg_d3: { name: 'AGG-D3', kind: 'agg_d3', faction: 'technoria_golem', r: 27, pattern: 'heavy_slam', isBoss: false, lv: 33, hp: 8850, atk: 382, def: 201, spd: 112, exp: 2805, gold: 1725, element: 'steel', elixirChance: 0.225, drop: 'potion_elixir', bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
  boss_agg_d0: { name: '테크노리아를 수호하는 고대의 거대 골렘 AGG-D0', kind: 'boss_agg_d0', faction: 'technoria_golem', bossType: 'agg_d0', r: 118, pattern: 'agg_d0_boss', isBoss: true, stationary: true, noKnockback: true, invincible: true, phase: 1, enraged: false, patternCd: 4.5, rockTimer: 10, lv: 35, hp: 115000, atk: 470, def: 250, spd: 0, exp: 9975, gold: 8800, element: 'steel', elixirChance: 0.5, drop: 'potion_elixir', bonusDrops: [{ item: 'aggd0_emblem', chance: 0.3 }, { item: 'aggd0_breaker', chance: 0.05 }, { item: 'aggd0_reinforced_armor', chance: 0.05 }, { item: 'aggd0_gear_ring', chance: 0.05 }] },
  boss_agg_d0_arm: { name: 'AGG-D0의 왼팔', kind: 'boss_agg_d0_arm_left', faction: 'technoria_golem', bossPartOf: 'boss_agg_d0', armSide: 'left', r: 68, pattern: 'arm', isBoss: false, stationary: true, noKnockback: true, lv: 34, hp: 32000, atk: 455, def: 230, spd: 0, exp: 0, gold: 0, element: 'steel', noReward: true, drop: 'potion_hp', bonusDrops: [] }
};

// 구버전 호환용 별칭 (기존 외부 참조가 있을 경우 안전 폴백)
const MONSTER_STAT_TABLE = {};

// 템플릿 ID로 원형 템플릿 조회 (전 구역 통합: 1부·2부·테크노리아)
function getMonsterTemplate(templateId) {
  if (!templateId) return null;
  if (typeof MONSTER_TEMPLATES !== 'undefined' && MONSTER_TEMPLATES[templateId]) {
    return MONSTER_TEMPLATES[templateId];
  }
  if (typeof TECHNORIA_MONSTER_TEMPLATES !== 'undefined' && TECHNORIA_MONSTER_TEMPLATES[templateId]) {
    return TECHNORIA_MONSTER_TEMPLATES[templateId];
  }
  return null;
}

// 몬스터 스폰 객체에 원형 템플릿(Prefab)을 적용하고 개체별 오버라이드(Inspector)를 병합하는 헬퍼 함수
function applyMonsterStatConfig(spawnObj) {
  const tpl = getMonsterTemplate(spawnObj.template) || {};
  const legacyCfg =
    (typeof MONSTER_STAT_TABLE !== 'undefined' && MONSTER_STAT_TABLE[spawnObj.id]) ||
    (typeof TECHNORIA_MONSTER_STATS !== 'undefined' && TECHNORIA_MONSTER_STATS[spawnObj.id]) ||
    {};
  const merged = { ...tpl, ...legacyCfg, ...spawnObj };
  const hpVal = merged.hp ?? 100;
  const rawBonusDrops = Array.isArray(spawnObj.bonusDrops)
    ? spawnObj.bonusDrops
    : (Array.isArray(legacyCfg.bonusDrops)
      ? legacyCfg.bonusDrops
      : (Array.isArray(tpl.bonusDrops) ? tpl.bonusDrops : []));
  return {
    ...merged,
    lv: merged.lv ?? 1,
    hp: hpVal,
    maxHp: merged.maxHp ?? hpVal,
    atk: merged.atk ?? 20,
    def: merged.def ?? 0,
    spd: merged.spd ?? 100,
    exp: merged.exp ?? 30,
    gold: merged.gold ?? 20,
    element: merged.element ?? 'none',
    elixirChance: merged.elixirChance ?? null,
    noReward: Boolean(merged.noReward),
    statusEffects: {},
    drop: merged.drop !== undefined ? merged.drop : 'potion_hp',
    bonusDrops: rawBonusDrops.map(d => ({ ...d }))
  };
}
