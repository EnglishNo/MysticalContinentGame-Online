// ============================================================================
// [data/monsters.js] 신비의 대륙 v2.1 — 전 구역 몬스터 월드 스폰 배치 DB
//  - 모든 몬스터(1부·2부·테크노리아)의 원형 스탯·외형·패턴·드랍은
//    [data/monsterStats.js]의 MONSTER_TEMPLATES에서 통합 관리합니다.
//  - 이 파일은 각 구역별 스폰 위치(zone, x, y, animPhase), 템플릿 ID(template),
//    그리고 개체별 예외 오버라이드만 간결하게 관리합니다.
// ============================================================================

function createInitialMonsters() {
  const rawSpawns = [
    // [emerald_forest]
    { id: 'm_s1', template: 'slime_meadow', zone: 'emerald_forest', x: 350, y: 195, animPhase: 0.2 },
    { id: 'm_s2', template: 'slime_meadow', zone: 'emerald_forest', x: 490, y: 275, animPhase: 1.4 },
    { id: 'm_s3', template: 'slime_blue', zone: 'emerald_forest', x: 440, y: 410, animPhase: 2.5 },
    { id: 'm_s4', template: 'slime_king', zone: 'emerald_forest', x: 625, y: 205, animPhase: 3.6 },
    { id: 'm_s5', template: 'slime_king', zone: 'emerald_forest', x: 655, y: 380, animPhase: 4.8 },

    // [ancient_ruins]
    { id: 'm_g1', template: 'goblin_dagger', zone: 'ancient_ruins', x: 280, y: 235, animPhase: 0.5 },
    { id: 'm_g2', template: 'goblin_archer', zone: 'ancient_ruins', x: 430, y: 195, animPhase: 1.7 },
    { id: 'm_g3', template: 'goblin_brute', zone: 'ancient_ruins', x: 360, y: 400, animPhase: 2.9 },
    { id: 'm_g4', template: 'goblin_assassin', zone: 'ancient_ruins', x: 580, y: 290, animPhase: 4.1 },
    { id: 'm_g5', template: 'goblin_shaman', zone: 'ancient_ruins', x: 685, y: 385, animPhase: 5 },

    // [goblin_depths]
    { id: 'm_gd1', template: 'goblin_sniper', zone: 'goblin_depths', x: 290, y: 250, animPhase: 0.4 },
    { id: 'm_gd2', template: 'goblin_high_shaman', zone: 'goblin_depths', x: 450, y: 210, animPhase: 1.6 },
    { id: 'm_gd3', template: 'goblin_crusher', zone: 'goblin_depths', x: 480, y: 410, animPhase: 2.8 },
    { id: 'm_gd4', template: 'goblin_captain', zone: 'goblin_depths', x: 675, y: 290, animPhase: 3.9 },

    // [orc_canyon_1]
    { id: 'm_o1', template: 'orc_axeman', zone: 'orc_canyon_1', x: 290, y: 240, animPhase: 0.8 },
    { id: 'm_o2', template: 'orc_berserker', zone: 'orc_canyon_1', x: 450, y: 390, animPhase: 2.1 },
    { id: 'm_o3', template: 'orc_dark_shaman', zone: 'orc_canyon_1', x: 590, y: 210, animPhase: 3.4 },
    { id: 'm_o4', template: 'orc_juggernaut', zone: 'orc_canyon_1', x: 685, y: 370, animPhase: 4.9 },

    // [orc_stronghold_2]
    { id: 'm_os1', template: 'iron_orc_berserker', zone: 'orc_stronghold_2', x: 310, y: 240, animPhase: 0.7 },
    { id: 'm_os2', template: 'iron_orc_shaman', zone: 'orc_stronghold_2', x: 470, y: 195, animPhase: 1.9 },
    { id: 'm_os3', template: 'orc_steel_crusher', zone: 'orc_stronghold_2', x: 520, y: 400, animPhase: 3.1 },
    { id: 'm_os4', template: 'balrog_guard_captain', zone: 'orc_stronghold_2', x: 695, y: 295, animPhase: 4.4 },

    // [abyssal_altar]
    { id: 'boss', template: 'boss_balrog', zone: 'abyssal_altar', x: 540, y: 300, animPhase: 0 },

    // [coastal_road_1]
    { id: 'm_cr1_1', template: 'coastal_goblin_archer', zone: 'coastal_road_1', x: 310, y: 220, animPhase: 0.3 },
    { id: 'm_cr1_2', template: 'coastal_goblin_brute', zone: 'coastal_road_1', x: 470, y: 365, animPhase: 1.5 },
    { id: 'm_cr1_3', template: 'coastal_orc_scout', zone: 'coastal_road_1', x: 650, y: 270, animPhase: 2.7 },

    // [coastal_road_2]
    { id: 'm_cr2_1', template: 'reef_goblin_shaman', zone: 'coastal_road_2', x: 290, y: 260, animPhase: 0.9 },
    { id: 'm_cr2_2', template: 'coastal_orc_berserker', zone: 'coastal_road_2', x: 480, y: 220, animPhase: 2.2 },
    { id: 'm_cr2_3', template: 'coastal_orc_shaman', zone: 'coastal_road_2', x: 660, y: 345, animPhase: 3.5 },

    // [coastal_road_3]
    { id: 'm_cr3_1', template: 'deepsea_orc_shield', zone: 'coastal_road_3', x: 310, y: 270, animPhase: 1.1 },
    { id: 'm_cr3_2', template: 'wave_orc_berserker', zone: 'coastal_road_3', x: 510, y: 210, animPhase: 2.4 },
    { id: 'm_cr3_3', template: 'deepsea_orc_shaman', zone: 'coastal_road_3', x: 675, y: 350, animPhase: 3.8 },

    // [flower_island_1]
    { id: 'm_fi1_1', template: 'pirate_raider', zone: 'flower_island_1', x: 310, y: 250, animPhase: 0.4 },
    { id: 'm_fi1_2', template: 'pirate_gunner', zone: 'flower_island_1', x: 460, y: 340, animPhase: 1.6 },
    { id: 'm_fi1_3', template: 'pirate_brawler', zone: 'flower_island_1', x: 590, y: 250, animPhase: 2.8 },
    { id: 'm_fi1_4', template: 'pirate_duelist', zone: 'flower_island_1', x: 680, y: 340, animPhase: 3.9 },

    // [flower_island_2]
    { id: 'm_fi2_1', template: 'pirate_gunner', zone: 'flower_island_2', x: 290, y: 255, animPhase: 0.7, lv: 14, hp: 1280, atk: 161, def: 65, spd: 108, exp: 397, gold: 240 },
    { id: 'm_fi2_2', template: 'pirate_brawler', zone: 'flower_island_2', x: 450, y: 245, animPhase: 1.9, lv: 15, hp: 1565, atk: 171, def: 75, spd: 104, exp: 433, gold: 265 },
    { id: 'm_fi2_3', template: 'pirate_bomber', zone: 'flower_island_2', x: 520, y: 345, animPhase: 3.1 },
    { id: 'm_fi2_4', template: 'pirate_duelist', zone: 'flower_island_2', x: 675, y: 295, animPhase: 4.3, lv: 15, hp: 1465, atk: 169, def: 71, spd: 120, exp: 438, gold: 268 },

    // [beer_cave_1]
    { id: 'm_bc1_1', template: 'viking_axeman', zone: 'beer_cave_1', x: 350, y: 240, animPhase: 0.5 },
    { id: 'm_bc1_2', template: 'viking_thrower', zone: 'beer_cave_1', x: 510, y: 380, animPhase: 1.7 },
    { id: 'm_bc1_3', template: 'viking_shieldbearer', zone: 'beer_cave_1', x: 675, y: 260, animPhase: 2.9 },

    // [beer_cave_2]
    { id: 'm_bc2_1', template: 'viking_berserker', zone: 'beer_cave_2', x: 300, y: 250, animPhase: 0.8 },
    { id: 'm_bc2_2', template: 'viking_runepriest', zone: 'beer_cave_2', x: 470, y: 210, animPhase: 2 },
    { id: 'm_bc2_3', template: 'viking_shieldbearer', zone: 'beer_cave_2', x: 660, y: 360, animPhase: 3.3, lv: 17, hp: 2270, atk: 192, def: 98, spd: 102, exp: 577, gold: 355 },

    // [beer_cave_3]
    { id: 'm_bc3_1', template: 'viking_axeman', zone: 'beer_cave_3', x: 290, y: 250, animPhase: 0.6, lv: 18, hp: 2230, atk: 198, def: 96, spd: 112, exp: 618, gold: 380 },
    { id: 'm_bc3_2', template: 'viking_thrower', zone: 'beer_cave_3', x: 460, y: 380, animPhase: 1.8, lv: 18, hp: 2125, atk: 200, def: 93, spd: 108, exp: 628, gold: 390 },
    { id: 'm_bc3_3', template: 'viking_berserker', zone: 'beer_cave_3', x: 600, y: 220, animPhase: 3, r: 25, lv: 18, hp: 2485, atk: 204, def: 102, spd: 122, exp: 644, gold: 400, drop: 'potion_elixir' },
    { id: 'm_bc3_4', template: 'viking_runepriest', zone: 'beer_cave_3', x: 695, y: 365, animPhase: 4.2, lv: 18, hp: 2195, atk: 202, def: 96, spd: 108, exp: 639, gold: 395, bonusDrops: [{ item: 'viking_armor', chance: 0.05 }, { item: 'viking_beard', chance: 0.05 }] },

    // [erik_room]
    { id: 'boss_erik', template: 'boss_erik', zone: 'erik_room', x: 450, y: 240, animPhase: 0 },

    // [pirate_path_1]
    { id: 'm_pp1_1', template: 'black_robe_assassin', zone: 'pirate_path_1', x: 310, y: 230, animPhase: 0.4 },
    { id: 'm_pp1_2', template: 'black_robe_warlock', zone: 'pirate_path_1', x: 470, y: 380, animPhase: 1.6 },
    { id: 'm_pp1_3', template: 'black_robe_enforcer', zone: 'pirate_path_1', x: 610, y: 220, animPhase: 2.8 },
    { id: 'm_pp1_4', template: 'black_robe_marksman', zone: 'pirate_path_1', x: 695, y: 365, animPhase: 4 },

    // [pirate_path_2]
    { id: 'm_pp2_1', template: 'black_robe_assassin', zone: 'pirate_path_2', x: 295, y: 245, animPhase: 0.9, lv: 20, hp: 2760, atk: 224, def: 108, spd: 122, exp: 757, gold: 465 },
    { id: 'm_pp2_2', template: 'black_robe_warlock', zone: 'pirate_path_2', x: 465, y: 205, animPhase: 2.1, lv: 21, hp: 2990, atk: 230, def: 115, spd: 108, exp: 803, gold: 495 },
    { id: 'm_pp2_3', template: 'black_robe_enforcer', zone: 'pirate_path_2', x: 525, y: 395, animPhase: 3.3, lv: 21, hp: 3250, atk: 234, def: 121, spd: 106, exp: 819, gold: 510 },
    { id: 'm_pp2_4', template: 'black_robe_marksman', zone: 'pirate_path_2', x: 690, y: 295, animPhase: 4.5, lv: 21, hp: 3060, atk: 228, def: 116, spd: 114, exp: 809, gold: 500 },

    // [pirate_ship_1]
    { id: 'm_ps1_1', template: 'elite_pirate_boatswain', zone: 'pirate_ship_1', x: 310, y: 235, animPhase: 0.5 },
    { id: 'm_ps1_2', template: 'elite_pirate_sharpshooter', zone: 'pirate_ship_1', x: 470, y: 380, animPhase: 1.7 },
    { id: 'm_ps1_3', template: 'elite_pirate_cannoneer', zone: 'pirate_ship_1', x: 615, y: 220, animPhase: 2.9 },
    { id: 'm_ps1_4', template: 'elite_pirate_royalguard', zone: 'pirate_ship_1', x: 695, y: 365, animPhase: 4.1 },

    // [pirate_ship_2]
    { id: 'm_ps2_1', template: 'elite_pirate_boatswain', zone: 'pirate_ship_2', x: 295, y: 240, animPhase: 0.8, lv: 23, hp: 3805, atk: 244, def: 134, spd: 118, exp: 963, gold: 605, bonusDrops: [{ item: 'pirate_coat', chance: 0.1 }, { item: 'pirate_junk', chance: 0.1 }, { item: 'office_key', chance: 0.15, questId: 'main_17' }] },
    { id: 'm_ps2_2', template: 'elite_pirate_sharpshooter', zone: 'pirate_ship_2', x: 465, y: 205, animPhase: 2, lv: 24, hp: 4010, atk: 250, def: 138, spd: 114, exp: 1020, gold: 645 },
    { id: 'm_ps2_3', template: 'elite_pirate_cannoneer', zone: 'pirate_ship_2', x: 525, y: 395, animPhase: 3.2, lv: 24, hp: 4415, atk: 256, def: 147, spd: 108, exp: 1040, gold: 660 },
    { id: 'm_ps2_4', template: 'elite_pirate_royalguard', zone: 'pirate_ship_2', x: 690, y: 295, animPhase: 4.4, lv: 24, hp: 4130, atk: 254, def: 141, spd: 126, exp: 1051, gold: 670 },

    // [vs_pirate_queen]
    { id: 'boss_seraphiria', template: 'boss_seraphiria', zone: 'vs_pirate_queen', x: 540, y: 300, animPhase: 0 },

    // =========================================================================
    // [3부 테크노리아 몬스터 스폰 배치] (Lv.20 ~ Lv.35)
    // =========================================================================
    // [technoria_ruins_road]
    { id: 'm_tr_1', template: 'mech_slime_lv20', zone: 'technoria_ruins_road', x: 460, y: 280, animPhase: 0.2 },
    { id: 'm_tr_5', template: 'mech_slime_lv20', zone: 'technoria_ruins_road', x: 780, y: 360, animPhase: 0.9, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_plate', chance: 0.01 }] },
    { id: 'm_tr_2', template: 'mech_slime_lv21', zone: 'technoria_ruins_road', x: 1120, y: 245, animPhase: 1.5, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_plate', chance: 0.01 }] },
    { id: 'm_tr_6', template: 'mech_slime_lv21', zone: 'technoria_ruins_road', x: 1460, y: 365, animPhase: 2.1 },
    { id: 'm_tr_3', template: 'mech_slime_lv21', zone: 'technoria_ruins_road', x: 1800, y: 255, animPhase: 2.8 },
    { id: 'm_tr_7', template: 'mech_slime_lv22', zone: 'technoria_ruins_road', x: 2140, y: 350, animPhase: 3.4 },
    { id: 'm_tr_4', template: 'mech_slime_lv22', zone: 'technoria_ruins_road', x: 2420, y: 250, animPhase: 4 },
    { id: 'm_tr_8', template: 'mech_slime_lv22', zone: 'technoria_ruins_road', x: 2600, y: 370, animPhase: 4.7, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_plate', chance: 0.01 }] },

    // [technoria_ruins_center]
    { id: 'm_tc_1', template: 'mech_slime_lv22', zone: 'technoria_ruins_center', x: 260, y: 170, animPhase: 0.4, r: 22, pattern: 'melee', bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_plate', chance: 0.01 }] },
    { id: 'm_tc_5', template: 'mech_slime_lv22', zone: 'technoria_ruins_center', x: 260, y: 740, animPhase: 1, r: 22, pattern: 'melee' },
    { id: 'm_tc_2', template: 'mech_mosquito_lv23', zone: 'technoria_ruins_center', x: 675, y: 155, animPhase: 1.7 },
    { id: 'm_tc_3', template: 'mech_mosquito_lv23', zone: 'technoria_ruins_center', x: 675, y: 745, animPhase: 2.4, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
    { id: 'm_tc_6', template: 'mech_mosquito_lv23', zone: 'technoria_ruins_center', x: 960, y: 155, animPhase: 3.1 },
    { id: 'm_tc_4', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_center', x: 960, y: 745, animPhase: 3.8 },
    { id: 'm_tc_7', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_center', x: 350, y: 455, animPhase: 4.5 },

    // [technoria_ruins_room_1]
    { id: 'm_tr1_1', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_1', x: 240, y: 540, animPhase: 0.4, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
    { id: 'm_tr1_2', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_1', x: 660, y: 540, animPhase: 1.4, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },
    { id: 'm_tr1_3', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_1', x: 450, y: 430, animPhase: 2.4 },
    { id: 'm_tr1_4', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_1', x: 260, y: 220, animPhase: 3.4, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
    { id: 'm_tr1_5', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_1', x: 640, y: 220, animPhase: 4.3, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },

    // [technoria_ruins_room_2]
    { id: 'm_tr2_1', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 340, y: 220, animPhase: 0.5 },
    { id: 'm_tr2_4', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 380, y: 510, animPhase: 1.3 },
    { id: 'm_tr2_2', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 690, y: 240, animPhase: 2.1, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
    { id: 'm_tr2_5', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 710, y: 510, animPhase: 2.9, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_blade', chance: 0.01 }] },
    { id: 'm_tr2_3', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 1020, y: 290, animPhase: 3.7, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },
    { id: 'm_tr2_6', template: 'mech_mosquito_lv24', zone: 'technoria_ruins_room_2', x: 1120, y: 520, animPhase: 4.5, bonusDrops: [{ item: 'ancient_part', chance: 0.05 }, { item: 'machine_core_ring', chance: 0.01 }] },

    // [technoria_ruins_room_3]
    { id: 'boss_hemodrone', template: 'boss_hemodrone', zone: 'technoria_ruins_room_3', x: 450, y: 620, animPhase: 0 },

    // [technoria_ore_vault_1]
    { id: 'm_ov1_1', template: 'verdant_zombie_lv26', zone: 'technoria_ore_vault_1', x: 300, y: 1480, animPhase: 0.3, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },
    { id: 'm_ov1_5', template: 'verdant_zombie_lv26', zone: 'technoria_ore_vault_1', x: 560, y: 1290, animPhase: 0.9 },
    { id: 'm_ov1_2', template: 'verdant_zombie_lv26', zone: 'technoria_ore_vault_1', x: 290, y: 1100, animPhase: 1.5 },
    { id: 'm_ov1_6', template: 'verdant_zombie_lv26', zone: 'technoria_ore_vault_1', x: 460, y: 920, animPhase: 2.1, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_amulet', chance: 0.01 }] },
    { id: 'm_ov1_3', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_1', x: 320, y: 740, animPhase: 2.8, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_amulet', chance: 0.01 }] },
    { id: 'm_ov1_7', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_1', x: 610, y: 580, animPhase: 3.4 },
    { id: 'm_ov1_4', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_1', x: 420, y: 390, animPhase: 4 },
    { id: 'm_ov1_8', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_1', x: 640, y: 240, animPhase: 4.6, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },

    // [technoria_ore_vault_2]
    { id: 'm_ov2_1', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_2', x: 340, y: 380, animPhase: 0.4, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
    { id: 'm_ov2_4', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_2', x: 640, y: 460, animPhase: 1, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_amulet', chance: 0.01 }] },
    { id: 'm_ov2_5', template: 'verdant_zombie_lv27', zone: 'technoria_ore_vault_2', x: 320, y: 680, animPhase: 1.6 },
    { id: 'm_ov2_2', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_2', x: 590, y: 840, animPhase: 2.2 },
    { id: 'm_ov2_6', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_2', x: 480, y: 1030, animPhase: 2.8, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
    { id: 'm_ov2_3', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_2', x: 330, y: 1240, animPhase: 3.5, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },
    { id: 'm_ov2_7', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_2', x: 620, y: 1380, animPhase: 4.1 },
    { id: 'm_ov2_8', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_2', x: 580, y: 1580, animPhase: 4.7, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },

    // [technoria_ore_vault_3]
    { id: 'm_ov3_1', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_3', x: 450, y: 240, animPhase: 0.4, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
    { id: 'm_ov3_5', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_3', x: 610, y: 450, animPhase: 1 },
    { id: 'm_ov3_6', template: 'verdant_zombie_mutated_lv28', zone: 'technoria_ore_vault_3', x: 340, y: 660, animPhase: 1.6, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },
    { id: 'm_ov3_2', template: 'verdant_zombie_eroded_lv29', zone: 'technoria_ore_vault_3', x: 310, y: 900, animPhase: 2.2 },
    { id: 'm_ov3_3', template: 'verdant_zombie_eroded_lv29', zone: 'technoria_ore_vault_3', x: 360, y: 1140, animPhase: 2.9, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_scythe', chance: 0.01 }] },
    { id: 'm_ov3_7', template: 'verdant_zombie_eroded_lv29', zone: 'technoria_ore_vault_3', x: 620, y: 1280, animPhase: 3.5, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
    { id: 'm_ov3_4', template: 'verdant_zombie_eroded_lv29', zone: 'technoria_ore_vault_3', x: 440, y: 1470, animPhase: 4.1, bonusDrops: [{ item: 'verdant_ore', chance: 0.05 }, { item: 'verdant_robe', chance: 0.01 }] },
    { id: 'm_ov3_8', template: 'verdant_zombie_eroded_lv29', zone: 'technoria_ore_vault_3', x: 610, y: 1620, animPhase: 4.7 },

    // [technoria_device_corridor]
    { id: 'boss_abomination', template: 'boss_abomination', zone: 'technoria_device_corridor', x: 1120, y: 400, animPhase: 0 },

    // [technoria_golem_room_1]
    { id: 'm_gr1_1', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 560, y: 1480, animPhase: 0.4 },
    { id: 'm_gr1_4', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 260, y: 1280, animPhase: 1.1 },
    { id: 'm_gr1_2', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 620, y: 1060, animPhase: 1.8, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
    { id: 'm_gr1_5', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 280, y: 840, animPhase: 2.5, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
    { id: 'm_gr1_6', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 620, y: 660, animPhase: 3.2, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr1_3', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 290, y: 440, animPhase: 3.9, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr1_7', template: 'agg_d1', zone: 'technoria_golem_room_1', x: 620, y: 340, animPhase: 4.5 },

    // [technoria_golem_room_2]
    { id: 'm_gr2_1', template: 'agg_d1', zone: 'technoria_golem_room_2', x: 560, y: 340, animPhase: 0.4, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
    { id: 'm_gr2_5', template: 'agg_d1', zone: 'technoria_golem_room_2', x: 270, y: 520, animPhase: 1 },
    { id: 'm_gr2_6', template: 'agg_d1', zone: 'technoria_golem_room_2', x: 620, y: 700, animPhase: 1.6, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr2_2', template: 'agg_d2', zone: 'technoria_golem_room_2', x: 290, y: 890, animPhase: 2.2 },
    { id: 'm_gr2_3', template: 'agg_d2', zone: 'technoria_golem_room_2', x: 610, y: 1060, animPhase: 2.8, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr2_7', template: 'agg_d2', zone: 'technoria_golem_room_2', x: 280, y: 1240, animPhase: 3.4, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
    { id: 'm_gr2_4', template: 'agg_d2', zone: 'technoria_golem_room_2', x: 620, y: 1410, animPhase: 4, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_armor', chance: 0.01 }] },
    { id: 'm_gr2_8', template: 'agg_d2', zone: 'technoria_golem_room_2', x: 270, y: 1580, animPhase: 4.6 },

    // [technoria_golem_room_3]
    { id: 'm_gr3_1', template: 'agg_d2', zone: 'technoria_golem_room_3', x: 400, y: 240, animPhase: 0.5 },
    { id: 'm_gr3_5', template: 'agg_d2', zone: 'technoria_golem_room_3', x: 420, y: 490, animPhase: 1.3, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr3_2', template: 'agg_d3', zone: 'technoria_golem_room_3', x: 740, y: 215, animPhase: 2.1 },
    { id: 'm_gr3_3', template: 'agg_d3', zone: 'technoria_golem_room_3', x: 740, y: 495, animPhase: 2.9, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_core_amulet', chance: 0.01 }] },
    { id: 'm_gr3_4', template: 'agg_d3', zone: 'technoria_golem_room_3', x: 1060, y: 250, animPhase: 3.7, bonusDrops: [{ item: 'golem_fragment', chance: 0.05 }, { item: 'golem_hammer', chance: 0.01 }] },
    { id: 'm_gr3_6', template: 'agg_d3', zone: 'technoria_golem_room_3', x: 1080, y: 480, animPhase: 4.5 },

    // [technoria_control_room]
    { id: 'boss_agg_d0', template: 'boss_agg_d0', zone: 'technoria_control_room', x: 675, y: 230, animPhase: 0 },
    { id: 'boss_agg_d0_left_arm', template: 'boss_agg_d0_arm', zone: 'technoria_control_room', x: 375, y: 300, animPhase: 0.4 },
    { id: 'boss_agg_d0_right_arm', template: 'boss_agg_d0_arm', zone: 'technoria_control_room', x: 975, y: 300, animPhase: 1.2, name: 'AGG-D0의 오른팔', kind: 'boss_agg_d0_arm_right', armSide: 'right' }
  
  ];
  const statApplier = typeof applyMonsterStatConfig === 'function' ? applyMonsterStatConfig : (x => x);
  return rawSpawns.map(sp => statApplier({
    ...sp,
    sx: sp.x,
    sy: sp.y,
    vx: 0,
    vy: 0,
    state: 'IDLE',
    timer: 0,
    alive: true,
    flash: 0
  }));
}
