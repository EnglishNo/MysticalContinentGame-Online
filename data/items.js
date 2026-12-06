// ============================================================================
// [data/items.js] 신비의 대륙 v2.0 — 클래스, 아이템(세트/고유 장비·재료·워프석), 마을별 상점 & 제작/교환 DB
// - AI 규칙 1 준수: 인게임 출력 설명(desc)에 대괄호([]) 문장을 넣지 않음
// - AI 규칙 2 준수: 신규 해적/바이킹 세트 및 보스 고유 장비를 기존 장비 대비 밸런스 있게 설계 및 명명
// - 기타 업데이트 반영: 마을 상점에서 다음 마을의 워프석은 판매하지 않도록 마을별 상점 카탈로그 분리
// ============================================================================

// [플레이어 3대 직업 기본 능력치 정의]
const CLASSES = {
  knight: { name: '가디언 나이트', hp: 240, mp: 90,  atk: 30, def: 14, spd: 205, crit: 0.18, color: '#38bdf8' },
  mage:   { name: '아케인 메이지', hp: 165, mp: 190, atk: 24, def: 7,  spd: 195, crit: 0.25, color: '#c084fc' },
  ranger: { name: '윈드 레인저',   hp: 190, mp: 125, atk: 27, def: 9,  spd: 245, crit: 0.35, color: '#4ade80' }
};

// [세트 효과 상수 정의]
const EQUIPMENT_SETS = {
  pirate: {
    id: 'pirate',
    name: '해적 세트',
    requiredCount: 3,
    procChance: 0.08,
    cooldownSec: 10.0,
    bulletCount: 10,
    projectileElement: 'water',
    desc: '3세트 효과: 공격 시 8% 확률로 물 속성 원형 파도 탄환 다수 발사 (재사용 대기시간 10초)'
  },
  viking: {
    id: 'viking',
    name: '바이킹 세트',
    requiredCount: 3,
    atkMult: 1.20,
    defMult: 0.70,
    superArmorOnAttack: true,
    basicAttackElement: 'steel',
    desc: '3세트 효과: 방어력이 30% 감소하는 대신 최종 공격력 20% 증가, 일반 공격에 강 속성 부여 및 공격 모션 중 피격 경직 무시(슈퍼 아머)'
  },
  machine: {
    id: 'machine',
    name: '기계 세트',
    requiredCount: 3,
    spdMult: 0.85,
    critChanceBonus: 0.10,
    critDmgBonus: 0.10,
    desc: '3세트 효과: 이동속도가 15% 감소하는 대신 치명타 확률 +10%, 치명타 데미지 +10% 증가'
  },
  verdant: {
    id: 'verdant',
    name: '녹명 세트',
    requiredCount: 3,
    hpDefMult: 0.80,
    verdantProcChance: 0.10,
    verdantDurationSec: 10.0,
    poisonBonusRatio: 0.05,
    desc: '3세트 효과: 최대 체력과 방어력이 20% 감소하는 대신 공격 시 10% 확률로 10초간 녹광 상태이상 부여 및 독 속성 추가 데미지 5% 적용'
  },
  golem: {
    id: 'golem',
    name: '골렘 세트',
    requiredCount: 3,
    spdMult: 0.70,
    defMult: 1.20,
    stunProcChance: 0.05,
    stunDurationSec: 5.0,
    desc: '3세트 효과: 이동속도가 30% 감소하는 대신 방어력 20% 증가 및 공격 시 5% 확률로 5초간 기절 상태이상 부여'
  }
};

// [게임 내 전체 아이템 도감]
const ITEMS = {
  // 1. 워프 주문서 & 마을별 귀환 워프석
  warp_nearest_town: {
    id: 'warp_nearest_town',
    name: '📜 인근 마을 워프 주문서',
    type: 'warp',
    warpTarget: 'nearest',
    price: 100,
    desc: '사용 시 현재 위치에서 가장 가까운 안전지대 마을(집 안 포함)로 즉시 텔레포트합니다.'
  },
  warp_forest_town: {
    id: 'warp_forest_town',
    name: '🌲 포레스트 타운 워프석',
    type: 'warp',
    warpTarget: 'forest_town',
    price: 150,
    desc: '사용 시 안전지대 포레스트 타운으로 즉시 텔레포트합니다.'
  },
  warp_oceanblue_town: {
    id: 'warp_oceanblue_town',
    name: '🌊 오션블루 타운 워프석',
    type: 'warp',
    warpTarget: 'oceanblue_town',
    price: 250,
    desc: '사용 시 안전지대 오션블루 타운으로 즉시 텔레포트합니다.'
  },
  warp_minatomachi: {
    id: 'warp_minatomachi',
    name: '⛩️ 미나토마치 워프석',
    type: 'warp',
    warpTarget: 'minatomachi',
    price: 400,
    desc: '사용 시 신피타이리쿠 군도의 안전지대 타이리쿠쇼토노 오자토 「미나토마치」로 즉시 텔레포트합니다.'
  },
  warp_technoria: {
    id: 'warp_technoria',
    name: '⚙️ 테크노리아 워프석',
    type: 'warp',
    warpTarget: 'technoria_base_camp',
    price: 450,
    desc: '사용 시 안개 속 고대 섬의 안전지대 테크노리아 베이스 캠프로 즉시 텔레포트합니다.'
  },

  // 2. 회복 소비 아이템
  potion_hp: {
    id: 'potion_hp',
    name: '생명의 비약',
    type: 'consumable',
    healHp: 95,
    healMp: 0,
    price: 80,
    desc: '체력을 즉시 95 회복합니다.'
  },
  potion_elixir: {
    id: 'potion_elixir',
    name: '고대 엘릭서',
    type: 'consumable',
    healHp: 200,
    healMp: 120,
    price: 200,
    desc: '체력 200, 마나 120을 회복합니다.'
  },

  // 3. 기존 1~6장 장비 아이템 (Lv.1 ~ Lv.12 구간)
  iron_blade: {
    id: 'iron_blade',
    name: '룬 강철검',
    type: 'weapon',
    atk: 14,
    crit: 0.06,
    price: 300,
    desc: '공격력 +14, 치명타율 +6%'
  },
  mithril_sword: {
    id: 'mithril_sword',
    name: '성기사단 미스릴 대검',
    type: 'weapon',
    atk: 26,
    crit: 0.09,
    price: 600,
    desc: '공격력 +26, 치명타율 +9%'
  },
  guardian_plate: {
    id: 'guardian_plate',
    name: '수호자의 갑주',
    type: 'armor',
    def: 10,
    hp: 75,
    price: 350,
    desc: '방어력 +10, 최대 체력 +75'
  },
  dragonscale_armor: {
    id: 'dragonscale_armor',
    name: '용비늘 수호 갑주',
    type: 'armor',
    def: 18,
    hp: 140,
    price: 750,
    desc: '방어력 +18, 최대 체력 +140'
  },
  gyro_boots: {
    id: 'gyro_boots',
    name: '질풍의 자이로 각반',
    type: 'accessory',
    spd: 38,
    crit: 0.10,
    price: 500,
    desc: '이동속도 +38, 치명타율 +10%'
  },
  abyss_crown: {
    id: 'abyss_crown',
    name: '심연 군주의 왕관',
    type: 'accessory',
    atk: 32,
    hp: 120,
    crit: 0.15,
    price: 1200,
    desc: '공격력 +32, 최대 체력 +120, 치명타율 +15%'
  },

  // 4. 신규 v2.0 해적 세트 장비 (Lv.13~24 구간 / 3세트 착용 시 8% 확률 원형 탄막 발사, 쿨타임 10초)
  pirate_cutlass: {
    id: 'pirate_cutlass',
    name: '칠해 약탈자의 커틀러스',
    type: 'weapon',
    setKey: 'pirate',
    atk: 38,
    crit: 0.12,
    price: 1100,
    desc: '공격력 +38, 치명타율 +12% (해적 세트 무기: 3세트 착용 시 공격마다 8% 확률로 물 속성 원형 투사체 발사, 재사용 대기시간 10초)'
  },
  pirate_coat: {
    id: 'pirate_coat',
    name: '검은 파도 선장의 코트',
    type: 'armor',
    setKey: 'pirate',
    def: 24,
    hp: 190,
    price: 1150,
    desc: '방어력 +24, 최대 체력 +190 (해적 세트 방어구: 3세트 착용 시 공격마다 8% 확률로 물 속성 원형 투사체 발사, 재사용 대기시간 10초)'
  },
  pirate_compass: {
    id: 'pirate_compass',
    name: '심해 해적단의 해골 나침반',
    type: 'accessory',
    setKey: 'pirate',
    atk: 20,
    spd: 28,
    crit: 0.12,
    price: 1050,
    desc: '공격력 +20, 이동속도 +28, 치명타율 +12% (해적 세트 장신구: 3세트 착용 시 공격마다 8% 확률로 물 속성 원형 투사체 발사, 재사용 대기시간 10초)'
  },

  // 5. 신규 v2.0 바이킹 세트 장비 (Lv.16~19 구간 / 3세트 착용 시 방어력 -30%, 공격력 +20%, 공격 중 슈퍼 아머)
  viking_battleaxe: {
    id: 'viking_battleaxe',
    name: '발할라 광전사의 전투도끼',
    type: 'weapon',
    setKey: 'viking',
    atk: 48,
    crit: 0.14,
    price: 1500,
    desc: '공격력 +48, 치명타율 +14% (바이킹 세트 무기: 3세트 착용 시 방어력 30% 감소·공격력 20% 증가 및 일반 공격에 강 속성 부여 및 공격 중 피격 경직 무시)'
  },
  viking_armor: {
    id: 'viking_armor',
    name: '서리늑대 전사의 중갑',
    type: 'armor',
    setKey: 'viking',
    def: 30,
    hp: 240,
    price: 1550,
    desc: '방어력 +30, 최대 체력 +240 (바이킹 세트 방어구: 3세트 착용 시 방어력 30% 감소·공격력 20% 증가 및 일반 공격에 강 속성 부여 및 공격 중 피격 경직 무시)'
  },
  viking_horn_ring: {
    id: 'viking_horn_ring',
    name: '북해 투사의 뿔 반지',
    type: 'accessory',
    setKey: 'viking',
    atk: 30,
    hp: 110,
    crit: 0.12,
    price: 1450,
    desc: '공격력 +30, 최대 체력 +110, 치명타율 +12% (바이킹 세트 장신구: 3세트 착용 시 방어력 30% 감소·공격력 20% 증가 및 일반 공격에 강 속성 부여 및 공격 중 피격 경직 무시)'
  },

  // 6. 신규 v2.0 특수 장신구 & 보스 고유 장비 (에리크 / 세라피리아)
  suspicious_pendant: {
    id: 'suspicious_pendant',
    name: '수상한 펜던트',
    type: 'accessory',
    def: 15,
    hp: 150,
    spd: 24,
    evadeBaseChance: 0.10,
    evadePenaltyPerLvDiff: 0.02,
    price: 1650,
    desc: '방어력 +15, 최대 체력 +150, 이동속도 +24 (보스를 제외한 일반 몬스터 공격을 10% 확률로 회피하며 몬스터와의 레벨 차이 1당 회피 확률 2% 감소)'
  },
  erik_red_leather_armor: {
    id: 'erik_red_leather_armor',
    name: '에리크의 붉은 가죽 갑옷',
    type: 'armor',
    setKey: 'viking',
    def: 36,
    hp: 290,
    atk: 16,
    spdPerTenBaseAtkPct: 0.01,
    maxSpdBonusPct: 0.50,
    price: 2400,
    desc: '방어력 +36, 최대 체력 +290, 공격력 +16 (바이킹 세트 방어구 취급 / 기본 공격력 10당 이동속도 1% 증가, 최대 50% 제한)'
  },
  sea_king_sword: {
    id: 'sea_king_sword',
    name: '해왕의 검',
    type: 'weapon',
    setKey: 'pirate',
    atk: 68,
    crit: 0.18,
    bonusExpGoldMult: 0.20,
    waveSplashAttack: true,
    attackElement: 'water',
    price: 3500,
    desc: '공격력 +68, 치명타율 +18% (해적 세트 무기 취급 / 일반 공격에 물 속성 부여, 장착 중 몬스터 처치 시 경험치·골드 획득량 +20% 증가 및 일반 공격 시 물결 이펙트와 물 속성 파편 추가 타격 발동)'
  },

  // 7. 일반 아이템(제작/교환 재료) 및 중요 아이템(메인 퀘스트 핵심 아이템)
  broken_goblin_weapon: {
    id: 'broken_goblin_weapon',
    name: '고블린의 부서진 무기',
    type: 'quest',
    invCategory: 'important',
    desc: '마을 자경단 무장을 위해 포레스트 타운 촌장이 요청한 부서진 무기입니다.'
  },
  pirate_junk: {
    id: 'pirate_junk',
    name: '해적 잡동사니',
    type: 'material',
    invCategory: 'general',
    desc: '플라워 아일랜드와 해적 선박 내부의 해적들에게서 얻을 수 있는 재료입니다. 10개를 모으면 해적 세트 장비를 제작할 수 있습니다.'
  },
  suspicious_rock: {
    id: 'suspicious_rock',
    name: '수상한 암석',
    type: 'material',
    invCategory: 'general',
    desc: '해적들의 길목에 출몰하는 검은 로브의 수상한 자들에게서 얻을 수 있는 암석입니다. 10개를 모으면 수상한 펜던트를 제작할 수 있습니다.'
  },
  erik_red_beard: {
    id: 'erik_red_beard',
    name: '에리크의 붉은 수염',
    type: 'material',
    invCategory: 'general',
    desc: '붉은 바이킹 전사 에리크에게서 얻을 수 있는 전리품입니다. 3개를 모으면 대장간에서 에리크의 붉은 가죽 갑옷으로 교환할 수 있습니다.'
  },
  seraphiria_emblem: {
    id: 'seraphiria_emblem',
    name: '세라피리아의 증표',
    type: 'material',
    invCategory: 'general',
    desc: '해적 여왕 세라피리아에게서 얻을 수 있는 여왕의 증표입니다. 3개를 모으면 대장간에서 해왕의 검으로 교환할 수 있습니다.'
  },
  important_photo: {
    id: 'important_photo',
    name: '중요한 사진',
    type: 'quest',
    invCategory: 'important',
    desc: '플라워 아일랜드 별장 안의 어린남자 귀신이 애타게 찾고 있는 누나의 사진입니다.'
  },
  office_key: {
    id: 'office_key',
    name: '집무실 열쇠',
    type: 'quest',
    invCategory: 'important',
    desc: '해적의 대형 선박 내부 상급 해적들이 소지하고 있던 해적 여왕의 집무실 열쇠입니다.'
  },
  zephyr_ring: {
    id: 'zephyr_ring',
    name: '제피르의 반지',
    type: 'quest',
    invCategory: 'important',
    desc: '오션블루 타운의 촌장 마리나가 남동생 제피르에게 주었던 소중한 유품 반지입니다.'
  },

  // 8. v2.1 테크노리아 신규 세트 장비 3종 (기계 / 녹명 / 골렘)
  machine_blade: {
    id: 'machine_blade',
    name: '고대 기어 블레이드',
    type: 'weapon',
    setKey: 'machine',
    atk: 58,
    crit: 0.14,
    price: 2100,
    desc: '공격력 +58, 치명타율 +14% (기계 세트 무기: 3세트 착용 시 이동속도 15% 감소 대신 치명타 확률과 치명타 데미지 각각 10% 증가)'
  },
  machine_plate: {
    id: 'machine_plate',
    name: '클록워크 합금 갑주',
    type: 'armor',
    setKey: 'machine',
    def: 36,
    hp: 310,
    price: 2200,
    desc: '방어력 +36, 최대 체력 +310 (기계 세트 방어구: 3세트 착용 시 이동속도 15% 감소 대신 치명타 확률과 치명타 데미지 각각 10% 증가)'
  },
  machine_core_ring: {
    id: 'machine_core_ring',
    name: '오버클록 기어 코어',
    type: 'accessory',
    setKey: 'machine',
    atk: 34,
    hp: 160,
    crit: 0.14,
    price: 2050,
    desc: '공격력 +34, 최대 체력 +160, 치명타율 +14% (기계 세트 장신구: 3세트 착용 시 이동속도 15% 감소 대신 치명타 확률과 치명타 데미지 각각 10% 증가)'
  },

  verdant_scythe: {
    id: 'verdant_scythe',
    name: '녹광 침식 대낫',
    type: 'weapon',
    setKey: 'verdant',
    atk: 74,
    crit: 0.16,
    elementBonusDmg: { poison: 0.05 },
    price: 3200,
    desc: '공격력 +74, 치명타율 +16%, 독 속성 추가 데미지 +5% (녹명 세트 무기: 3세트 착용 시 최대 체력과 방어력 20% 감소 대신 공격 시 10% 확률로 10초간 녹광 부여 및 독 속성 추가 데미지 5%)'
  },
  verdant_robe: {
    id: 'verdant_robe',
    name: '녹명 방사능 외투',
    type: 'armor',
    setKey: 'verdant',
    def: 44,
    hp: 380,
    price: 3300,
    desc: '방어력 +44, 최대 체력 +380 (녹명 세트 방어구: 3세트 착용 시 최대 체력과 방어력 20% 감소 대신 공격 시 10% 확률로 10초간 녹광 부여 및 독 속성 추가 데미지 5%)'
  },
  verdant_amulet: {
    id: 'verdant_amulet',
    name: '녹광석 결정 부적',
    type: 'accessory',
    setKey: 'verdant',
    atk: 42,
    hp: 200,
    crit: 0.16,
    price: 3100,
    desc: '공격력 +42, 최대 체력 +200, 치명타율 +16% (녹명 세트 장신구: 3세트 착용 시 최대 체력과 방어력 20% 감소 대신 공격 시 10% 확률로 10초간 녹광 부여 및 독 속성 추가 데미지 5%)'
  },

  golem_hammer: {
    id: 'golem_hammer',
    name: '고대 골렘 파쇄 해머',
    type: 'weapon',
    setKey: 'golem',
    atk: 88,
    crit: 0.16,
    price: 4600,
    desc: '공격력 +88, 치명타율 +16% (골렘 세트 무기: 3세트 착용 시 이동속도 30% 감소 대신 방어력 20% 증가 및 공격 시 5% 확률로 5초간 기절 부여)'
  },
  golem_armor: {
    id: 'golem_armor',
    name: '티타늄 골렘 중갑',
    type: 'armor',
    setKey: 'golem',
    def: 58,
    hp: 480,
    price: 4800,
    desc: '방어력 +58, 최대 체력 +480 (골렘 세트 방어구: 3세트 착용 시 이동속도 30% 감소 대신 방어력 20% 증가 및 공격 시 5% 확률로 5초간 기절 부여)'
  },
  golem_core_amulet: {
    id: 'golem_core_amulet',
    name: '고대 동력로 링',
    type: 'accessory',
    setKey: 'golem',
    atk: 48,
    def: 24,
    hp: 260,
    price: 4500,
    desc: '공격력 +48, 방어력 +24, 최대 체력 +260 (골렘 세트 장신구: 3세트 착용 시 이동속도 30% 감소 대신 방어력 20% 증가 및 공격 시 5% 확률로 5초간 기절 부여)'
  },

  // 9. v2.1 보스 고유 장비 5종
  hemodrone_mask: {
    id: 'hemodrone_mask',
    name: '헤모드론의 흡혈침 마스크',
    type: 'accessory',
    setKey: 'machine',
    atk: 40,
    hp: 210,
    crit: 0.16,
    vampChance: 0.25,
    vampRatio: 0.01,
    price: 2900,
    desc: '공격력 +40, 최대 체력 +210, 치명타율 +16% (기계 세트 장신구 취급 / 몬스터에게 피해를 입힐 때 25% 확률로 피해량의 1%만큼 체력 회복)'
  },
  abomination_pendant: {
    id: 'abomination_pendant',
    name: '어보미네이션 크리스탈 펜던트',
    type: 'accessory',
    setKey: 'verdant',
    atk: 48,
    hp: 250,
    crit: 0.18,
    elementBonusDmg: { poison: 0.08 },
    quakeChance: 0.10,
    quakeCdSec: 10.0,
    price: 4200,
    desc: '공격력 +48, 최대 체력 +250, 치명타율 +18%, 독 속성 추가 데미지 +8% (녹명 세트 장신구 취급 / 공격 시 10% 확률로 플레이어 중심 독 속성 지진을 일으켜 공격력 10% 피해 및 10초간 확정 녹광 부여, 재사용 대기시간 10초)'
  },
  aggd0_breaker: {
    id: 'aggd0_breaker',
    name: 'AGG-D0 브레이커',
    type: 'weapon',
    setKey: 'golem',
    atk: 108,
    crit: 0.22,
    attackElement: 'steel',
    elementBonusDmg: { steel: 0.10 },
    price: 6800,
    desc: '공격력 +108, 치명타율 +22%, 강 속성 추가 데미지 +10% (골렘 세트 무기 취급 / 일반 공격에 강 속성 부여 및 강 속성 추가 데미지 10% 적용)'
  },
  aggd0_reinforced_armor: {
    id: 'aggd0_reinforced_armor',
    name: 'AGG-D0 리인포스드 아머',
    type: 'armor',
    setKey: 'golem',
    def: 72,
    hp: 620,
    atk: 24,
    shieldMaxHpRatio: 0.25,
    shieldRegenSec: 20.0,
    price: 7000,
    desc: '방어력 +72, 최대 체력 +620, 공격력 +24 (골렘 세트 방어구 취급 / 최대 체력의 25%에 해당하는 방어막 생성, 파괴 시 20초마다 재생성)'
  },
  aggd0_gear_ring: {
    id: 'aggd0_gear_ring',
    name: 'AGG-D0 기어 링',
    type: 'accessory',
    setKey: 'golem',
    atk: 56,
    def: 30,
    hp: 320,
    spd: 20,
    crit: 0.18,
    reduceGolemSlowTo: 0.15,
    price: 6500,
    desc: '공격력 +56, 방어력 +30, 최대 체력 +320, 이동속도 +20, 치명타율 +18% (골렘 세트 장신구 취급 / 골렘 3세트 효과의 이동속도 감소 폭을 30%에서 15%로 완화)'
  },

  // 10. v2.1 신규 제작·교환 재료 (바이킹의 수염 + 테크노리아 재료/증표)
  viking_beard: {
    id: 'viking_beard',
    name: '바이킹의 수염',
    type: 'material',
    invCategory: 'general',
    desc: '비어 케이브의 바이킹 몬스터에게서 얻을 수 있는 재료입니다. 10개를 모으면 대장간에서 바이킹 세트 장비를 제작할 수 있습니다.'
  },
  ancient_part: {
    id: 'ancient_part',
    name: '고대의 부품',
    type: 'material',
    invCategory: 'general',
    desc: '기계 슬라임과 메카닉 모스키토에게서 얻을 수 있는 고대 유적 부품입니다. 10개를 모으면 기계 세트 장비를 제작할 수 있습니다.'
  },
  verdant_ore: {
    id: 'verdant_ore',
    name: '녹광석',
    type: 'material',
    invCategory: 'general',
    desc: '녹광 좀비 종류에게서 얻을 수 있는 기이한 녹색 광석입니다. 10개를 모으면 녹명 세트 장비를 제작할 수 있습니다.'
  },
  golem_fragment: {
    id: 'golem_fragment',
    name: '골렘의 파편',
    type: 'material',
    invCategory: 'general',
    desc: 'AGG-D 계열 골렘에게서 얻을 수 있는 단단한 합금 파편입니다. 10개를 모으면 골렘 세트 장비를 제작할 수 있습니다.'
  },
  hemodrone_emblem: {
    id: 'hemodrone_emblem',
    name: '헤모드론 퀸의 증표',
    type: 'material',
    invCategory: 'general',
    desc: '헤모드론 퀸에게서 얻을 수 있는 전리품입니다. 3개를 모으면 대장간에서 헤모드론의 흡혈침 마스크로 교환할 수 있습니다.'
  },
  abomination_emblem: {
    id: 'abomination_emblem',
    name: '베놈 어보미네이션의 증표',
    type: 'material',
    invCategory: 'general',
    desc: '베놈 어보미네이션에게서 얻을 수 있는 전리품입니다. 3개를 모으면 대장간에서 어보미네이션 크리스탈 펜던트로 교환할 수 있습니다.'
  },
  aggd0_emblem: {
    id: 'aggd0_emblem',
    name: 'AGG-D0의 증표',
    type: 'material',
    invCategory: 'general',
    desc: '고대의 거대 골렘 AGG-D0에게서 얻을 수 있는 증표입니다. 3개를 모으면 대장간에서 AGG-D0 고유 장비로 교환할 수 있습니다.'
  },

  // 11. v2.1 신규 칭호 아이템 3종 (인벤토리 '칭호' 탭 및 장비창 칭호 슬롯 장착)
  title_adventure_start: {
    id: 'title_adventure_start',
    name: '모험의 여정 시작',
    type: 'title',
    invCategory: 'title',
    unlockQuestId: 'main_6',
    hp: 50,
    atk: 5,
    def: 3,
    desc: '최대 체력 +50, 공격력 +5, 방어력 +3 (포레스트 타운 메인 퀘스트 클리어 기념 칭호)'
  },
  title_blue_sea_guardian: {
    id: 'title_blue_sea_guardian',
    name: '어둠으로부터 푸른 바다를 지킨 자',
    type: 'title',
    invCategory: 'title',
    unlockQuestId: 'main_20',
    hp: 120,
    atk: 12,
    def: 8,
    crit: 0.03,
    elementBonusDmg: { water: 0.05 },
    desc: '최대 체력 +120, 공격력 +12, 방어력 +8, 치명타율 +3%, 물 속성 추가 데미지 +5% (오션블루 타운 메인 퀘스트 클리어 기념 칭호)'
  },
  title_technoria_archaeologist: {
    id: 'title_technoria_archaeologist',
    name: '테크노리아 수습 고고학자',
    type: 'title',
    invCategory: 'title',
    unlockQuestId: 'technoria_12',
    hp: 200,
    atk: 20,
    def: 14,
    spd: 12,
    crit: 0.05,
    elementBonusDmg: { steel: 0.05, poison: 0.05 },
    desc: '최대 체력 +200, 공격력 +20, 방어력 +14, 이동속도 +12, 치명타율 +5%, 강·독 속성 추가 데미지 +5% (테크노리아 퀘스트 클리어 기념 칭호)'
  },

  // =========================================================================
  // [v2.1 테크노리아 & 오션블루 서브 퀘스트 전용 아이템]
  // =========================================================================
  unknown_tablet: { id: 'unknown_tablet', name: '정체불명의 석판', type: 'quest', invCategory: 'important', desc: '얇고 가벼운 고대 금속 재질의 네모난 석판. 유적지 입구 출입 장치의 홈과 규격이 일치한다.' },
  ruins_tablet_1: { id: 'ruins_tablet_1', name: '유적지 석판 1', type: 'quest', invCategory: 'important', desc: '고대의 장치 AGG-A에서 발급된 인증키 석판.' },
  ruins_tablet_2: { id: 'ruins_tablet_2', name: '유적지 석판 2', type: 'quest', invCategory: 'important', desc: '고대의 장치 AGG-B에서 발급된 인증키 석판.' },
  ruins_tablet_3: { id: 'ruins_tablet_3', name: '유적지 석판 3', type: 'quest', invCategory: 'important', desc: '고대의 장치 AGG-C에서 발급된 인증키 석판.' },
  verdant_tablet_1: { id: 'verdant_tablet_1', name: '녹광석 석판 1', type: 'quest', invCategory: 'important', desc: '녹광석 보관실 01에서 발견된 녹빛 고대 석판.' },
  verdant_tablet_2: { id: 'verdant_tablet_2', name: '녹광석 석판 2', type: 'quest', invCategory: 'important', desc: '파손 직전의 AGG-D가 배출한 녹빛 고대 석판.' },
  verdant_tablet_3: { id: 'verdant_tablet_3', name: '녹광석 석판 3', type: 'quest', invCategory: 'important', desc: '녹광석 보관실 03에서 발견된 녹빛 고대 석판.' },
  golem_tablet_1: { id: 'golem_tablet_1', name: '골렘 제조실 석판 1', type: 'quest', invCategory: 'important', desc: '고대의 장치 AGG-E의 보안 미로 인증을 통과해 획득한 권한 카드.' },
  golem_tablet_2: { id: 'golem_tablet_2', name: '골렘 제조실 석판 2', type: 'quest', invCategory: 'important', desc: '고대의 장치 AGG-F의 의뢰를 완수하고 발급받은 제어용 보안 카드.' },
  golem_tablet_3: { id: 'golem_tablet_3', name: '골렘 제조실 석판 3', type: 'quest', invCategory: 'important', desc: '골렘 제조실 03의 AGG-D 기체에게서 회수한 보안 카드.' },
  daily_mech_chip: { id: 'daily_mech_chip', name: '고대 연산 칩', type: 'quest', invCategory: 'important', desc: '기계 슬라임·메카닉 모스키토에게서 회수하는 일일 조사 연구 부품.' },
  daily_verdant_sample: { id: 'daily_verdant_sample', name: '농축 녹광 시료', type: 'quest', invCategory: 'important', desc: '녹광 좀비 계열에게서 채취하는 일일 조사 연구 시료.' },
  daily_golem_core: { id: 'daily_golem_core', name: '골렘 제어 코어 조각', type: 'quest', invCategory: 'important', desc: 'AGG-D1~3 기체에게서 떨어지는 일일 조사 연구 코어 조각.' },
  daily_ancient_log: { id: 'daily_ancient_log', name: '훼손된 고대 기록판', type: 'quest', invCategory: 'important', desc: '테크노리아 전역에서 발견되는 고대 문명의 데이터 기록판.' },
  sub_coral_pearl: { id: 'sub_coral_pearl', name: '산호 진주', type: 'quest', invCategory: 'important', desc: '오션블루 타운 상인 코랄이 찾고 있는 귀중한 산호 진주.' },
  sub_viking_mug: { id: 'sub_viking_mug', name: '바이킹의 황금 술잔', type: 'quest', invCategory: 'important', desc: '비어 케이브 바이킹들이 훔쳐간 항구의 기념 술잔.' },
  sub_sea_chart: { id: 'sub_sea_chart', name: '찢어진 항해도 조각', type: 'quest', invCategory: 'important', desc: '해적들의 길목에 흩어진 고대 해역 항해도 조각.' }
};

// [마을별 상점 판매 목록]
// 규칙: 마을 상점에서 다음 마을의 워프석은 판매하지 않음
// - 포레스트 타운: 포레스트 타운 워프석만 판매
// - 오션블루 타운: 포레스트 타운 워프석, 오션블루 타운 워프석 판매
// - 타이리쿠쇼토노 오자토 「미나토마치」: 포레스트 타운, 오션블루 타운, 미나토마치 워프석 모두 판매
const SHOP_CATALOG_BY_TOWN = {
  forest_town: [
    'warp_nearest_town',
    'warp_forest_town',
    'potion_hp',
    'potion_elixir',
    'mithril_sword',
    'dragonscale_armor'
  ],
  oceanblue_town: [
    'warp_nearest_town',
    'warp_forest_town',
    'warp_oceanblue_town',
    'potion_hp',
    'potion_elixir',
    'mithril_sword',
    'dragonscale_armor'
  ],
  minatomachi: [
    'warp_nearest_town',
    'warp_forest_town',
    'warp_oceanblue_town',
    'warp_minatomachi',
    'potion_hp',
    'potion_elixir',
    'mithril_sword',
    'dragonscale_armor'
  ],
  technoria_base_camp: [
    'warp_nearest_town',
    'warp_forest_town',
    'warp_oceanblue_town',
    'warp_minatomachi',
    'warp_technoria',
    'potion_hp',
    'potion_elixir',
    'mithril_sword',
    'dragonscale_armor'
  ]
};

// 기본 상점 카탈로그 (포레스트 타운 기본값, getShopCatalogForZone 함수로 현재 마을에 맞게 조회)
const SHOP_CATALOG = SHOP_CATALOG_BY_TOWN.forest_town;

function getShopCatalogForZone(zoneId) {
  if (zoneId === 'technoria_base_camp') return SHOP_CATALOG_BY_TOWN.technoria_base_camp;
  if (zoneId === 'minatomachi') return SHOP_CATALOG_BY_TOWN.minatomachi;
  if (zoneId === 'oceanblue_town') return SHOP_CATALOG_BY_TOWN.oceanblue_town;
  return SHOP_CATALOG_BY_TOWN.forest_town;
}

// [대장간 제작 및 보스 전리품 교환 레시피 목록]
const CRAFT_RECIPES = [
  {
    id: 'craft_pirate_cutlass',
    resultItemId: 'pirate_cutlass',
    materialItemId: 'pirate_junk',
    materialCount: 10,
    category: 'craft',
    desc: '해적 잡동사니 10개로 칠해 약탈자의 커틀러스(해적 세트 무기)를 제작합니다.'
  },
  {
    id: 'craft_pirate_coat',
    resultItemId: 'pirate_coat',
    materialItemId: 'pirate_junk',
    materialCount: 10,
    category: 'craft',
    desc: '해적 잡동사니 10개로 검은 파도 선장의 코트(해적 세트 방어구)를 제작합니다.'
  },
  {
    id: 'craft_pirate_compass',
    resultItemId: 'pirate_compass',
    materialItemId: 'pirate_junk',
    materialCount: 10,
    category: 'craft',
    desc: '해적 잡동사니 10개로 심해 해적단의 해골 나침반(해적 세트 장신구)을 제작합니다.'
  },
  {
    id: 'craft_suspicious_pendant',
    resultItemId: 'suspicious_pendant',
    materialItemId: 'suspicious_rock',
    materialCount: 10,
    category: 'craft',
    desc: '수상한 암석 10개로 수상한 펜던트(일반 몬스터 공격 회피 장신구)를 제작합니다.'
  },
  {
    id: 'exchange_erik_armor',
    resultItemId: 'erik_red_leather_armor',
    materialItemId: 'erik_red_beard',
    materialCount: 3,
    category: 'exchange',
    desc: '에리크의 붉은 수염 3개로 에리크의 붉은 가죽 갑옷(보스 고유 방어구)을 교환합니다.'
  },
  {
    id: 'exchange_sea_king_sword',
    resultItemId: 'sea_king_sword',
    materialItemId: 'seraphiria_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: '세라피리아의 증표 3개로 해왕의 검(보스 고유 무기)을 교환합니다.'
  },
  // v2.1 바이킹 세트 제작 (바이킹의 수염 10개)
  {
    id: 'craft_viking_battleaxe',
    resultItemId: 'viking_battleaxe',
    materialItemId: 'viking_beard',
    materialCount: 10,
    category: 'craft',
    desc: '바이킹의 수염 10개로 발할라 광전사의 전투도끼(바이킹 세트 무기)를 제작합니다.'
  },
  {
    id: 'craft_viking_armor',
    resultItemId: 'viking_armor',
    materialItemId: 'viking_beard',
    materialCount: 10,
    category: 'craft',
    desc: '바이킹의 수염 10개로 서리늑대 전사의 중갑(바이킹 세트 방어구)을 제작합니다.'
  },
  {
    id: 'craft_viking_horn_ring',
    resultItemId: 'viking_horn_ring',
    materialItemId: 'viking_beard',
    materialCount: 10,
    category: 'craft',
    desc: '바이킹의 수염 10개로 북해 투사의 뿔 반지(바이킹 세트 장신구)를 제작합니다.'
  },
  // v2.1 테크노리아 기계 세트 제작 (고대의 부품 10개)
  {
    id: 'craft_machine_blade',
    resultItemId: 'machine_blade',
    materialItemId: 'ancient_part',
    materialCount: 10,
    category: 'craft',
    desc: '고대의 부품 10개로 고대 기어 블레이드(기계 세트 무기)를 제작합니다.'
  },
  {
    id: 'craft_machine_plate',
    resultItemId: 'machine_plate',
    materialItemId: 'ancient_part',
    materialCount: 10,
    category: 'craft',
    desc: '고대의 부품 10개로 클록워크 합금 갑주(기계 세트 방어구)를 제작합니다.'
  },
  {
    id: 'craft_machine_core_ring',
    resultItemId: 'machine_core_ring',
    materialItemId: 'ancient_part',
    materialCount: 10,
    category: 'craft',
    desc: '고대의 부품 10개로 오버클록 기어 코어(기계 세트 장신구)를 제작합니다.'
  },
  // v2.1 테크노리아 녹명 세트 제작 (녹광석 10개)
  {
    id: 'craft_verdant_scythe',
    resultItemId: 'verdant_scythe',
    materialItemId: 'verdant_ore',
    materialCount: 10,
    category: 'craft',
    desc: '녹광석 10개로 녹광 침식 대낫(녹명 세트 무기)을 제작합니다.'
  },
  {
    id: 'craft_verdant_robe',
    resultItemId: 'verdant_robe',
    materialItemId: 'verdant_ore',
    materialCount: 10,
    category: 'craft',
    desc: '녹광석 10개로 녹명 방사능 외투(녹명 세트 방어구)를 제작합니다.'
  },
  {
    id: 'craft_verdant_amulet',
    resultItemId: 'verdant_amulet',
    materialItemId: 'verdant_ore',
    materialCount: 10,
    category: 'craft',
    desc: '녹광석 10개로 녹광석 결정 부적(녹명 세트 장신구)을 제작합니다.'
  },
  // v2.1 테크노리아 골렘 세트 제작 (골렘의 파편 10개)
  {
    id: 'craft_golem_hammer',
    resultItemId: 'golem_hammer',
    materialItemId: 'golem_fragment',
    materialCount: 10,
    category: 'craft',
    desc: '골렘의 파편 10개로 고대 골렘 파쇄 해머(골렘 세트 무기)를 제작합니다.'
  },
  {
    id: 'craft_golem_armor',
    resultItemId: 'golem_armor',
    materialItemId: 'golem_fragment',
    materialCount: 10,
    category: 'craft',
    desc: '골렘의 파편 10개로 티타늄 골렘 중갑(골렘 세트 방어구)을 제작합니다.'
  },
  {
    id: 'craft_golem_core_amulet',
    resultItemId: 'golem_core_amulet',
    materialItemId: 'golem_fragment',
    materialCount: 10,
    category: 'craft',
    desc: '골렘의 파편 10개로 고대 동력로 링(골렘 세트 장신구)을 제작합니다.'
  },
  // v2.1 테크노리아 보스 전리품 교환 (증표 3개)
  {
    id: 'exchange_hemodrone_mask',
    resultItemId: 'hemodrone_mask',
    materialItemId: 'hemodrone_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: '헤모드론 퀸의 증표 3개로 헤모드론의 흡혈침 마스크(기계 세트 장신구)를 교환합니다.'
  },
  {
    id: 'exchange_abomination_pendant',
    resultItemId: 'abomination_pendant',
    materialItemId: 'abomination_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: '베놈 어보미네이션의 증표 3개로 어보미네이션 크리스탈 펜던트(녹명 세트 장신구)를 교환합니다.'
  },
  {
    id: 'exchange_aggd0_breaker',
    resultItemId: 'aggd0_breaker',
    materialItemId: 'aggd0_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: 'AGG-D0의 증표 3개로 AGG-D0 브레이커(골렘 세트 무기)를 교환합니다.'
  },
  {
    id: 'exchange_aggd0_reinforced_armor',
    resultItemId: 'aggd0_reinforced_armor',
    materialItemId: 'aggd0_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: 'AGG-D0의 증표 3개로 AGG-D0 리인포스드 아머(골렘 세트 방어구)를 교환합니다.'
  },
  {
    id: 'exchange_aggd0_gear_ring',
    resultItemId: 'aggd0_gear_ring',
    materialItemId: 'aggd0_emblem',
    materialCount: 3,
    category: 'exchange',
    desc: 'AGG-D0의 증표 3개로 AGG-D0 기어 링(골렘 세트 장신구)을 교환합니다.'
  }
];
