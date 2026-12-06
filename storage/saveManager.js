// ============================================================================
// 세이브 데이터 직렬화 및 v1.0 ↔ v2.0 하위 호환 폴백(Fallback) 관리
//  - 기존 saves/<UUID>.json 및 Save_Datas/*.json 데이터 구조 100% 하위 호환 유지
//  - v2.0 신규 필드(만렙 30, 메인 퀘스트 7~20장, 항해 해금 목록, 세트/고유 효과 메타데이터 등)가
//    기존 세이브에 없더라도 안전한 기본값(fallback)으로 자동 보정
//  - 세이브 파일이나 로컬 세이브 키를 초기화/삭제하는 코드 일절 배제
// ============================================================================

// 구버전 세이브 내 개별 아이템 객체에 최신 ITEMS DB 속성(setKey, uniqueEffect 등)을 안전하게 보강
function hydrateSavedItem(rawItem) {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const dbItem = (typeof ITEMS !== 'undefined' && rawItem.id && ITEMS[rawItem.id]) ? ITEMS[rawItem.id] : {};
  const count = Number.isFinite(Number(rawItem.count)) ? Math.max(1, Math.floor(Number(rawItem.count))) : 1;
  return {
    ...rawItem,
    ...dbItem,
    // DB에 정의된 최신 아이템 타입·인벤토리 탭 분류·세트 식별자·설명을 우선 반영
    type: dbItem.type || rawItem.type || 'quest',
    invCategory: dbItem.invCategory || rawItem.invCategory || (dbItem.type === 'quest' ? 'important' : undefined),
    invCategory: dbItem.invCategory || rawItem.invCategory || undefined,
    setKey: rawItem.setKey || dbItem.setKey || undefined,
    uniqueEffect: rawItem.uniqueEffect || dbItem.uniqueEffect || undefined,
    targetZone: rawItem.targetZone || dbItem.targetZone || undefined,
    count
  };
}

// 퀘스트 진행 상태를 바탕으로 해금된 항해 목적지 목록을 안전하게 추론 (구버전 세이브 폴백용)
function inferUnlockedSailingFromQuests(questStates, existingList) {
  const storyManaged = new Set(['flower_island_1', 'beer_cave_1', 'pirate_path_1', 'minatomachi', 'technoria_base_camp']);
  const set = new Set(['oceanblue_town']);
  if (Array.isArray(existingList)) {
    existingList.forEach(z => {
      if (typeof z === 'string' && z.trim() && !storyManaged.has(z.trim())) set.add(z.trim());
    });
  }
  const qs = (questStates && typeof questStates === 'object') ? questStates : {};
  const isStartedOrDone = (qid) => qs[qid] && (qs[qid].status === 'active' || qs[qid].status === 'completed');
  const isDone = (qid) => qs[qid] && qs[qid].status === 'completed';
  const hasTech = Array.from({ length: 12 }, (_, i) => `technoria_${i + 1}`).some(isStartedOrDone);
  const anyMainFrom = (start) => {
    for (let i = start; i <= 20; i++) if (isStartedOrDone(`main_${i}`)) return true;
    return false;
  };

  if (isDone('main_7') || anyMainFrom(8) || hasTech) set.add('flower_island_1');
  if (anyMainFrom(12) || hasTech) set.add('beer_cave_1');
  if (anyMainFrom(16) || hasTech) set.add('pirate_path_1');
  if (isStartedOrDone('main_20') || hasTech) set.add('minatomachi');
  if (isDone('main_20') || hasTech) set.add('technoria_base_camp');
  return Array.from(set);
}

// 현재 게임 상태를 세이브 JSON 페이로드로 직렬화 (기존 필드 100% 보존 + v2.0 신규 필드 포함)
function exportSavePayload(preserveTimestamp = false) {
  const p = state.player;
  const openedChests = [];
  Object.values(state.zones).forEach(z => {
    z.chests.forEach(ch => {
      if (ch.opened) openedChests.push(ch.id);
    });
  });
  const existingSlot = (Array.isArray(state.charSlots) && state.charSlots[state.activeSlotIdx]) || null;
  const nowStr = (preserveTimestamp && existingSlot && existingSlot.lastSavedAt)
    ? existingSlot.lastSavedAt
    : new Date().toTimeString().split(' ')[0];
  const savedAtMs = (preserveTimestamp && existingSlot && Number(existingSlot.savedAtMs) > 0)
    ? Number(existingSlot.savedAtMs)
    : Date.now();
  return {
    charName: p.name || '에이든',
    gender: p.gender || 'male',
    charClass: state.selectedClass,
    customCreated: Boolean(p.customCreated),
    adventureStarted: Boolean(p.adventureStarted),
    level: getClampedPlayerLevel(p.level),
    maxPlayerLevel: MAX_PLAYER_LEVEL,
    exp: p.exp,
    expToNext: p.expNext,
    gold: p.gold,
    skillPoints: p.sp,
    baseMaxHp: p.baseHp,
    baseMaxMp: p.baseMp,
    baseAtk: p.baseAtk,
    baseDef: p.baseDef,
    baseSpeed: p.baseSpd,
    baseCrit: p.baseCrit,
    hp: Math.round(p.hp),
    mp: Math.round(p.mp),
    skillLevels: {
      basic_attack: getClampedSkillLevel(p.skills.basic_attack),
      dodge: getClampedSkillLevel(p.skills.dodge),
      heavy_attack: getClampedSkillLevel(p.skills.heavy_attack),
      magic_skill: getClampedSkillLevel(p.skills.magic_skill),
      special_skill: getClampedSkillLevel(p.skills.special_skill)
    },
    maxSkillLevel: MAX_SKILL_LEVEL,
    equipment: {
      weapon: p.equipment.weapon ? hydrateSavedItem(p.equipment.weapon) : null,
      armor: p.equipment.armor ? hydrateSavedItem(p.equipment.armor) : null,
      accessory: p.equipment.accessory ? hydrateSavedItem(p.equipment.accessory) : null,
      title: p.equipment.title ? hydrateSavedItem(p.equipment.title) : null
    },
    inventory: p.inventory.map(i => hydrateSavedItem(i)).filter(Boolean),
    currentZone: state.zoneId,
    playerX: Math.round(p.x),
    playerY: Math.round(p.y),
    openedChests,
    kills: state.kills,
    bossDefeated: state.bossDefeated,
    playerDead: Boolean(state.playerDead),
    respawnTownId: state.respawnTownId || 'forest_town',
    unlockedSailing: inferUnlockedSailingFromQuests(state.questStates, state.unlockedSailing, state.storyFlags),
    seenCutscenes: Array.isArray(state.seenCutscenes) ? [...state.seenCutscenes] : [],
    dailyQuestDateKst: state.dailyQuestDateKst || (typeof getCurrentKstDateString === 'function' ? getCurrentKstDateString() : ''),
    dailyQuestIds: Array.isArray(state.dailyQuestIds) ? state.dailyQuestIds.slice(0, 4) : [],
    storyFlags: {
      ...(typeof createDefaultStoryFlags === 'function' ? createDefaultStoryFlags() : {}),
      ...(state.storyFlags || {})
    },
    quest: { ...state.quest },
    questStates: JSON.parse(JSON.stringify(state.questStates)),
    v: 2,
    savedAtMs,
    lastSavedAt: nowStr
  };
}

function isSlotUntouchedDefault(slot) {
  if (!slot || typeof slot !== 'object') return true;
  if (slot.customCreated || slot.adventureStarted) return false;
  const lv = Number(slot.level || 1);
  const exp = Number(slot.exp || 0);
  const kills = Number(slot.kills || 0);
  const gold = Number(slot.gold ?? 50);
  const sp = Number(slot.skillPoints ?? 1);
  const name = String(slot.charName || '에이든').trim();
  const gender = String(slot.gender || 'male').trim();
  const cls = String(slot.charClass || 'knight').trim();
  const zone = String(slot.currentZone || 'home_interior').trim();
  const px = Number(slot.playerX ?? 210);
  const py = Number(slot.playerY ?? 300);
  if (
    lv > 1 || exp > 0 || kills > 0 || gold !== 50 || sp !== 1 ||
    slot.bossDefeated || slot.playerDead ||
    name !== '에이든' || gender !== 'male' || cls !== 'knight' ||
    zone !== 'home_interior' || Math.abs(px - 210) > 5 || Math.abs(py - 300) > 5
  ) {
    return false;
  }
  if (slot.equipment && Object.values(slot.equipment).some(Boolean)) return false;
  if (Array.isArray(slot.openedChests) && slot.openedChests.length > 0) return false;
  if (slot.questStates && Object.values(slot.questStates).some(q => q && (q.status !== 'unaccepted' || Number(q.progress || 0) > 0))) {
    return false;
  }
  return true;
}

function hasMeaningfulProgress(bundle) {
  if (!bundle || typeof bundle !== 'object') return false;
  const slots = Array.isArray(bundle.slots) ? bundle.slots : [];
  if (slots.length === 0) return false;
  if (slots.length > 1) return true;
  return slots.some(s => !isSlotUntouchedDefault(s));
}

function savePlayerProgress(reason = '자동 저장') {
  const payload = exportSavePayload(false);
  state.lastSavedAt = payload.lastSavedAt;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    addLog('⚠️ 브라우저 저장 실패 (용량 초과 가능)');
  }
  saveAllCharSlots();   // 슬롯 갱신 + 브라우저 저장 + 서버 저장 요청까지 한 번에 처리
  sendServerSave();     // (디바운스로 묶이므로 중복 호출해도 한 번만 전송됨)
  renderSaveStatus();   // 실제 서버 저장 결과(완료/실패)를 배지에 표시
  updateAllUI();
}

function escHtml(s) {
  return String(s).replace(/[&<>"'`]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','`':'&#96;'}[c]));
}
function cleanName(s) {
  return String(s == null || s === '' ? '에이든' : s).replace(/[<>&"'`]/g, '').slice(0, 16) || '에이든';
}

// 구버전(v1.0) 및 신버전(v2.0) 세이브 데이터를 안전하게 마이그레이션 (누락 필드 기본값 폴백)
function migrateSave(d) {
  if (!d || typeof d !== 'object') return d;
  if (!d.v) d.v = 1;

  // 1) 플레이어 레벨 상한(Lv.35) 안전 보정 (경험치 및 스탯은 그대로 보존)
  d.level = getClampedPlayerLevel(d.level ?? 1);
  d.maxPlayerLevel = MAX_PLAYER_LEVEL;
  if (d.level < MAX_PLAYER_LEVEL && (!Number.isFinite(Number(d.expToNext)) || Number(d.expToNext) <= 0)) {
    d.expToNext = (typeof getExpToNextLevel === 'function') ? getExpToNextLevel(d.level) : 100;
  }

  // 2) 스킬 레벨 상한(Lv.10) 보정 및 초과 SP 환급
  const defaultSkills = { basic_attack: 1, dodge: 1, heavy_attack: 1, magic_skill: 1, special_skill: 1 };
  const rawSkills = (d.skillLevels && typeof d.skillLevels === 'object') ? d.skillLevels : {};
  const normalizedSkills = { ...defaultSkills };
  let refundedSp = 0;
  SKILL_KEYS.forEach(k => {
    const rawLv = Number(rawSkills[k] ?? 1);
    const safeLv = (!Number.isFinite(rawLv) || rawLv < 1) ? 1 : Math.floor(rawLv);
    if (safeLv > MAX_SKILL_LEVEL) {
      refundedSp += (safeLv - MAX_SKILL_LEVEL);
      normalizedSkills[k] = MAX_SKILL_LEVEL;
    } else {
      normalizedSkills[k] = safeLv;
    }
  });
  d.skillLevels = normalizedSkills;
  if (refundedSp > 0) {
    d.skillPoints = Math.max(0, Number(d.skillPoints ?? 1)) + refundedSp;
  }
  if (d.maxSkillLevel == null) {
    d.maxSkillLevel = MAX_SKILL_LEVEL;
  }

  // 3) 장착 장비 및 인벤토리 아이템 최신 DB 속성 폴백 보강
  const rawEq = (d.equipment && typeof d.equipment === 'object') ? d.equipment : {};
  d.equipment = {
    weapon: rawEq.weapon ? hydrateSavedItem(rawEq.weapon) : null,
    armor: rawEq.armor ? hydrateSavedItem(rawEq.armor) : null,
    accessory: rawEq.accessory ? hydrateSavedItem(rawEq.accessory) : null,
    title: rawEq.title ? hydrateSavedItem(rawEq.title) : null
  };
  if (Array.isArray(d.inventory)) {
    d.inventory = d.inventory.map(item => hydrateSavedItem(item)).filter(Boolean);
  }

  // 4) 퀘스트 상태 테이블 폴백: 기존 클리어 내역(main_1~main_6, sub_1~sub_4)은 100% 보존하고
  //    새로 추가된 메인 7~20장(main_7~main_20)이 없으면 미수락(unaccepted) 기본값으로 추가
  const initialQs = createInitialQuestStates();
  const savedQs = (d.questStates && typeof d.questStates === 'object') ? d.questStates : {};
  Object.keys(savedQs).forEach(k => {
    if (initialQs[k] && savedQs[k] && typeof savedQs[k] === 'object') {
      initialQs[k] = {
        status: savedQs[k].status || 'unaccepted',
        progress: Math.max(0, Number(savedQs[k].progress || 0))
      };
    } else if (savedQs[k] && typeof savedQs[k] === 'object') {
      // 향후 확장 또는 커스텀 퀘스트 키도 손실 없이 유지
      initialQs[k] = { ...savedQs[k] };
    }
  });
  // [발록 처치 버그 자동 보정] 메인 5장(main_5) 진행 중 이미 발록을 처치해 전리품(용비늘 수호 갑주/심연 군주의 왕관) 또는
  // 발록의 제단 보물상자(c_b1)를 획득했는데 progress가 0으로 남아 있던 세이브를 즉시 완료 가능(progress: 1) 상태로 복구
  const hadBalrogKillEvidence = Boolean(
    d.bossDefeated ||
    (Array.isArray(d.openedChests) && d.openedChests.includes('c_b1')) ||
    (Array.isArray(d.inventory) && d.inventory.some(i => i && (i.id === 'dragonscale_armor' || i.id === 'abyss_crown'))) ||
    (d.equipment && ((d.equipment.armor && d.equipment.armor.id === 'dragonscale_armor') || (d.equipment.accessory && d.equipment.accessory.id === 'abyss_crown')))
  );
  if (initialQs.main_5 && initialQs.main_5.status === 'active' && initialQs.main_5.progress < 1 && hadBalrogKillEvidence) {
    initialQs.main_5.progress = 1;
    d.bossDefeated = true;
  }

  d.questStates = initialQs;

  // 5) 메인 퀘스트 진행 요약 객체(d.quest) 폴백 보정
  //    기존 v1.0 세이브에서 6장까지 완료해 allCompleted=true였던 경우, 20장이 미완료라면 7장부터 이어할 수 있도록 보정
  const defaultQuestMeta = {
    currentId: 1,
    progress: 0,
    allCompleted: false,
    talkedChiefQ6: false,
    talkedReneQ7: false,
    talkedBentenQ10: false,
    talkedRagnarQ15: false,
    talkedSeraphiriaQ18: false,
    talkedKenshinQ20: false
  };
  d.quest = { ...defaultQuestMeta, ...(d.quest && typeof d.quest === 'object' ? d.quest : {}) };
  const main6Done = d.questStates.main_6 && d.questStates.main_6.status === 'completed';
  const main20Done = d.questStates.main_20 && d.questStates.main_20.status === 'completed';
  if (main6Done && !main20Done) {
    d.quest.allCompleted = false;
    if (Number(d.quest.currentId || 1) <= 6) {
      d.quest.currentId = 7;
      d.quest.progress = 0;
    }
  }

  // 6) v2.0 항해 해금 목록 및 스토리 진행 플래그 기본값 폴백 (스토리 라인 기준 엄격 동기화)
  const baseFlags = typeof createDefaultStoryFlags === 'function' ? createDefaultStoryFlags() : {};
  const rawFlags = (d.storyFlags && typeof d.storyFlags === 'object') ? d.storyFlags : {};
  const minatomachiSeirenTalked = Boolean(rawFlags.minatomachiSeirenTalked || main20Done);
  const preMergedFlags = { ...baseFlags, ...rawFlags, minatomachiSeirenTalked };
  d.unlockedSailing = inferUnlockedSailingFromQuests(d.questStates, d.unlockedSailing, preMergedFlags);
  const piratePathUnlockedByQuest = ['main_16', 'main_17', 'main_18', 'main_19', 'main_20'].some(
    qid => d.questStates[qid] && (d.questStates[qid].status === 'active' || d.questStates[qid].status === 'completed')
  );
  d.storyFlags = {
    ...preMergedFlags,
    flowerIslandUnlocked: d.unlockedSailing.includes('flower_island_1'),
    beerCaveUnlocked: d.unlockedSailing.includes('beer_cave_1'),
    piratePathUnlocked: piratePathUnlockedByQuest,
    minatomachiUnlocked: d.unlockedSailing.includes('minatomachi'),
    minatomachiSeirenTalked,
    erikDefeated: Boolean(rawFlags.erikDefeated || (d.questStates.main_13 && d.questStates.main_13.status === 'completed')),
    seraphiriaDefeated: Boolean(rawFlags.seraphiriaDefeated || (d.questStates.main_18 && d.questStates.main_18.status === 'completed')),
    zephyrRingReceived: Boolean(rawFlags.zephyrRingReceived || (d.questStates.main_19 && (d.questStates.main_19.status === 'active' || d.questStates.main_19.status === 'completed')))
  };

  // 7) v2.1 칭호 소급 지급: 기존 세이브의 퀘스트 완료 플래그(포레스트 타운 main_6, 오션블루 타운 main_20 등)를 검사하여 미보유 칭호 지급
  if (!Array.isArray(d.inventory)) d.inventory = [];
  if (typeof applyRetroactiveTitles === 'function') {
    d._retroactiveTitlesGranted = applyRetroactiveTitles(d.questStates, d.inventory, d.equipment);
  }

  return d;
}

// 마이그레이션된 세이브 페이로드를 현재 런타임 state에 안전하게 적용
function applySavedPayload(data) {
  if (!data || typeof data !== 'object') return false;
  data = migrateSave(data);
  const clsKey = CLASSES[data.charClass] ? data.charClass : 'knight';
  state.selectedClass = clsKey;
  const c = CLASSES[clsKey];
  const p = state.player;

  p.name = cleanName(data.charName);
  p.gender = data.gender === 'female' ? 'female' : 'male';
  p.customCreated = Boolean(data.customCreated);
  p.adventureStarted = Boolean(data.adventureStarted);
  p.level = getClampedPlayerLevel(data.level || 1);
  p.exp = Number(data.exp || 0);
  p.expNext = Number(data.expToNext || 100);
  p.gold = Number(data.gold ?? 50);
  p.sp = Number(data.skillPoints ?? 1);

  const cumBase = (typeof getCumulativeBaseStatsForLevel === 'function')
    ? getCumulativeBaseStatsForLevel(c, p.level)
    : { hp: c.hp + (p.level - 1) * 34, mp: c.mp, atk: c.atk + (p.level - 1) * 7, def: c.def + (p.level - 1) * 3 };
  p.baseHp = Number(data.baseMaxHp || cumBase.hp);
  p.baseMp = Number(data.baseMaxMp || cumBase.mp);
  p.baseAtk = Number(data.baseAtk || cumBase.atk);
  p.baseDef = Number(data.baseDef || cumBase.def);
  p.baseSpd = Number(data.baseSpeed || c.spd);
  p.baseCrit = Number(data.baseCrit || c.crit);

  const fallbackSkills = { basic_attack: 1, dodge: 1, heavy_attack: 1, magic_skill: 1, special_skill: 1 };
  const mergedSkills = { ...fallbackSkills, ...(data.skillLevels || {}) };
  SKILL_KEYS.forEach(k => {
    mergedSkills[k] = getClampedSkillLevel(mergedSkills[k]);
  });
  p.skills = mergedSkills;
  if (data.equipment) {
    p.equipment = {
      weapon: data.equipment.weapon ? hydrateSavedItem(data.equipment.weapon) : null,
      armor: data.equipment.armor ? hydrateSavedItem(data.equipment.armor) : null,
      accessory: data.equipment.accessory ? hydrateSavedItem(data.equipment.accessory) : null,
      title: data.equipment.title ? hydrateSavedItem(data.equipment.title) : null
    };
  }
  p.statusEffects = {};
  if (Array.isArray(data.inventory)) {
    p.inventory = data.inventory.map(item => hydrateSavedItem(item)).filter(Boolean);
  }

  // v2.0 세트/공격 타이머 기본값 안전 초기화
  p.pirateSetCdTimer = Number(p.pirateSetCdTimer || 0);
  p.attackMotionTimer = Number(p.attackMotionTimer || 0);

  const derived = getDerivedStats();
  const wasDead = Boolean(data.playerDead) || (data.hp !== undefined && Number(data.hp) <= 0);
  state.playerDead = wasDead;
  state.respawnTownId = (data.respawnTownId && state.zones[data.respawnTownId])
    ? data.respawnTownId
    : getNearestTownZone(data.currentZone || 'forest_town');

  if (wasDead) {
    // 죽은 상태에서 다시 접속한 경우: 가장 가까운 안전지대(집 안 또는 마을)에서 부활 대기 상태로 세팅
    state.zoneId = state.respawnTownId;
    p.x = 310;
    p.y = 300;
    p.hp = derived.maxHp;
    p.mp = derived.maxMp;
  } else {
    p.hp = Math.max(1, Math.min(derived.maxHp, Number(data.hp || derived.maxHp)));
    p.mp = Math.max(0, Math.min(derived.maxMp, Number(data.mp ?? derived.maxMp)));
    if (data.currentZone && state.zones[data.currentZone]) {
      state.zoneId = data.currentZone;
    } else {
      state.zoneId = 'forest_town';
    }
    p.x = Number(data.playerX || 210);
    p.y = Number(data.playerY || 300);
  }

  if (Array.isArray(data.openedChests)) {
    const openedSet = new Set(data.openedChests);
    Object.values(state.zones).forEach(z => {
      z.chests.forEach(ch => {
        ch.opened = openedSet.has(ch.id);
      });
    });
  }

  state.kills = Number(data.kills || 0);
  state.bossDefeated = Boolean(data.bossDefeated);
  if (data.quest && typeof data.quest === 'object') {
    state.quest = {
      currentId: 1,
      progress: 0,
      allCompleted: false,
      talkedChiefQ6: false,
      talkedReneQ7: false,
      talkedBentenQ10: false,
      talkedRagnarQ15: false,
      talkedSeraphiriaQ18: false,
      talkedKenshinQ20: false,
      ...data.quest
    };
  }
  state.questStates = createInitialQuestStates();
  if (data.questStates && typeof data.questStates === 'object') {
    Object.keys(data.questStates).forEach(k => {
      if (state.questStates[k]) {
        state.questStates[k] = { ...state.questStates[k], ...data.questStates[k] };
      } else {
        state.questStates[k] = { ...data.questStates[k] };
      }
    });
  }

  // v2.0 항해 해금 목록 및 스토리 진행 플래그 복원 (스토리 라인 기준 엄격 동기화)
  state.storyFlags = {
    ...(typeof createDefaultStoryFlags === 'function' ? createDefaultStoryFlags() : {}),
    ...(data.storyFlags || {})
  };
  if (state.questStates.main_20 && state.questStates.main_20.status === 'completed') {
    state.storyFlags.minatomachiSeirenTalked = true;
  }
  state.unlockedSailing = inferUnlockedSailingFromQuests(state.questStates, data.unlockedSailing, state.storyFlags);
  state.storyFlags.flowerIslandUnlocked = state.unlockedSailing.includes('flower_island_1');
  state.storyFlags.beerCaveUnlocked = state.unlockedSailing.includes('beer_cave_1');
  state.storyFlags.minatomachiUnlocked = state.unlockedSailing.includes('minatomachi');
  state.seenCutscenes = Array.isArray(data.seenCutscenes) ? [...data.seenCutscenes] : [];
  state.dailyQuestDateKst = typeof data.dailyQuestDateKst === 'string' ? data.dailyQuestDateKst : '';
  state.dailyQuestIds = Array.isArray(data.dailyQuestIds) ? data.dailyQuestIds.filter(id => typeof id === 'string').slice(0, 4) : [];
  if (typeof checkAndResetDailyQuestsKst === 'function') checkAndResetDailyQuestsKst(true);
  if (typeof syncControlRoomZoneName === 'function') syncControlRoomZoneName();

  state.lastSavedAt = data.lastSavedAt || '불러오기 완료';

  const startBadge = document.getElementById('startSaveTimeBadge');
  const headerBadge = document.getElementById('headerSaveStatus');
  if (startBadge) startBadge.textContent = `💾 저장된 진행도 로드됨 (${state.lastSavedAt})`;
  if (headerBadge) headerBadge.textContent = `💾 세이브 로드됨 (${p.name} Lv.${p.level})`;

  if (Array.isArray(data._retroactiveTitlesGranted) && data._retroactiveTitlesGranted.length > 0) {
    const grantedNames = data._retroactiveTitlesGranted
      .map(tid => (typeof ITEMS !== 'undefined' && ITEMS[tid]) ? `「${ITEMS[tid].name}」` : tid)
      .join(', ');
    if (typeof addLog === 'function') {
      addLog(`🏅 [칭호 소급 지급!] 기존 메인 퀘스트 완료 기록이 확인되어 ${grantedNames} 칭호가 인벤토리에 지급되었습니다!`);
    }
  }
  highlightClassCards(clsKey);
  updateAllUI();
  return true;
}

function loadSavedProgressOnBoot() {
  if (loadAllCharSlotsOnBoot()) return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (applySavedPayload(parsed)) {
        state.charSlots = [parsed];
        state.activeSlotIdx = 0;
        addLog(`💾 [이어하기 로드 완료] 저장된 Lv.${state.player.level} ${CLASSES[state.selectedClass].name} 데이터를 불러왔습니다!`);
        return true;
      }
    }
  } catch (err) {}
  return false;
}

function buildServerSaveBundle() {
  if (Array.isArray(state.charSlots) && state.charSlots.length > 0) {
    state.activeSlotIdx = Math.max(0, Math.min(state.charSlots.length - 1, Number(state.activeSlotIdx || 0)));
    state.charSlots[state.activeSlotIdx] = exportSavePayload(false);
  }
  const slots = Array.isArray(state.charSlots)
    ? state.charSlots.map(slot => ({ ...slot })) : [];
  const activeSlotIdx = slots.length
    ? Math.max(0, Math.min(slots.length - 1, Number(state.activeSlotIdx || 0))) : 0;
  const savedAtMs = Math.max(Date.now(), saveSync.lastBundleMs + 1);
  saveSync.lastBundleMs = savedAtMs;
  const bundle = {
    v: 2,
    activeSlotIdx,
    slots,
    savedAtMs,
    lastSavedAt: new Date().toTimeString().split(' ')[0]
  };
  if (saveSync.allowResetOnce) {
    bundle.allowReset = true;
    saveSync.allowResetOnce = false;
  }
  return bundle;
}

// ============================================================================
// [기기 간 세이브 데이터(.json) 직접 저장하기 & 불러오기 (폴더 선택 없음)]
//  - 다른 PC나 모바일 기기에서도 기존 세이브 데이터를 그대로 불러와 이어서 플레이할 수 있도록
//    폴더 지정 없이 단일 .json 파일을 즉시 다운로드/업로드하고 라즈베리 파이 서버에도 즉시 동기화합니다.
// ============================================================================
function exportSaveToJsonFile() {
  try {
    const bundle = buildServerSaveBundle();
    bundle.v = 2;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const dateTag = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const activeChar = (bundle.slots && bundle.slots[bundle.activeSlotIdx]) || state.player;
    const safeName = cleanName(activeChar.charName || activeChar.name || '에이든').replace(/\s+/g, '_');
    const lv = Number(activeChar.level || state.player.level || 1);
    const filename = `MysticalContinent_Save_${safeName}_Lv${lv}_${dateTag}.json`;

    const jsonStr = JSON.stringify(bundle, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);

    soundFX.play('levelup');
    state.lastSavedAt = bundle.lastSavedAt;
    renderSaveStatus();
    addLog(`📥 [세이브 데이터 저장 완료] "${filename}" 파일이 저장되었습니다! 다른 기기에서 [📤 세이브 데이터 불러오기]로 선택하면 이어서 플레이할 수 있습니다.`);
  } catch (err) {
    addLog(`⚠️ [세이브 데이터 저장 오류] ${err && err.message ? err.message : err}`);
  }
}

function openImportSaveDialog() {
  const fileInput = document.getElementById('inputImportSaveFile');
  if (fileInput) {
    fileInput.value = '';
    fileInput.click();
  }
}

function importSaveFromJsonText(jsonText, sourceFileName = 'save.json') {
  try {
    const raw = JSON.parse(jsonText);
    const normalized = normalizeServerSaveData(raw);
    if (!normalized || !Array.isArray(normalized.slots) || normalized.slots.length === 0) {
      addLog(`❗ [불러오기 실패] "${sourceFileName}" 파일에서 유효한 Mystical Continent 캐릭터 슬롯 데이터를 찾지 못했습니다.`);
      return false;
    }
    const migratedSlots = normalized.slots.map(s => migrateSave({ ...s }));
    const targetIdx = Math.max(0, Math.min(migratedSlots.length - 1, Number(normalized.activeSlotIdx || 0)));

    state.charSlots = migratedSlots;
    state.activeSlotIdx = targetIdx;
    applySavedPayload(state.charSlots[state.activeSlotIdx]);

    const stamp = Date.now();
    try {
      localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify({
        activeSlotIdx: state.activeSlotIdx,
        slots: state.charSlots,
        savedAtMs: stamp
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.charSlots[state.activeSlotIdx]));
    } catch (e) {}

    // 라즈베리 파이 4 백엔드 세션 및 서버 세이브 파일(saves/<UUID>.json)에 즉시 동기화
    if (IS_HTTP && state.wsConnected) {
      sendBackendPacket({
        type: 'backend_action',
        cmd: 'sync_slot',
        slotData: state.charSlots[state.activeSlotIdx]
      });
    }
    if (wsWanted && isServerOnline()) {
      saveSync.halted = false;
      saveSync.allowResetOnce = true;
      saveSync.forceOverwriteOnce = true;
      sendServerSave(true);
    }

    renderCharSlotsBar();
    updateAllUI();
    renderSaveStatus();
    soundFX.play('levelup');
    const activeSlot = state.charSlots[state.activeSlotIdx];
    addLog(`📤 [세이브 데이터 불러오기 완료] "${sourceFileName}"에서 캐릭터 슬롯 ${state.charSlots.length}개를 복원하고 서버와 동기화했습니다! (현재 선택: ${activeSlot.charName || '에이든'} Lv.${activeSlot.level || 1})`);
    return true;
  } catch (err) {
    addLog(`❗ [세이브 데이터 파싱 오류] "${sourceFileName}" 파일이 올바른 JSON 형식이 아닙니다: ${err && err.message ? err.message : err}`);
    return false;
  }
}

// ============================================================================
// 서버 저장 파이프라인 (saves/<UUID>.json 실시간 동기화)
// ============================================================================
const SAVE_DEBOUNCE_MS = 600;
const SAVE_ACK_TIMEOUT_MS = 5000;
const SAVE_RETRY_MS = 3000;
const SAVE_SESSION_ID = (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).slice(0, 40);
const saveSync = {
  bootHadLocal: false,
  initialSyncDone: false,
  ready: false,
  halted: false,
  allowResetOnce: false,
  forceOverwriteOnce: false,
  baseRev: 0,
  seq: 0,
  inFlight: null,
  dirty: false,
  status: 'idle',
  error: '',
  lastOkAt: '',
  failedBefore: false,
  manualPending: false,
  lastBundleMs: 0,
  debounceTimer: null,
  ackTimer: null,
  retryTimer: null
};
const SAVE_TONES = {
  ok:    'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  warn:  'bg-amber-500/20 text-amber-300 border-amber-500/40',
  error: 'bg-rose-500/25 text-rose-200 border-rose-500/50'
};
const SAVE_GAME_TONES = {
  ok:    'bg-sky-500/20 text-sky-300',
  warn:  'bg-amber-500/20 text-amber-300',
  error: 'bg-rose-500/30 text-rose-200'
};

let httpFallbackActive = false;

function wsIsOpen() {
  return Boolean(state.wsConnected && state.ws && state.ws.readyState === 1);
}

function isServerOnline() {
  return wsIsOpen() || httpFallbackActive;
}

// [라즈베리 파이 4 백엔드 연산 위임 활성 여부]
function isRpiBackendDriving() {
  return Boolean(IS_HTTP && state.wsConnected && !state.inServerQueue && state.backendActive && isGameViewVisible());
}

function renderSaveStatus() {
  const startBadge = document.getElementById('startSaveTimeBadge');
  const headerBadge = document.getElementById('headerSaveStatus');
  const gameBadge = document.getElementById('coopStatusBadge');
  let text = null, headerText = null, tone = 'ok', gameText = '💾 자동저장';
  const nowTime = state.lastSavedAt && state.lastSavedAt !== '초기 상태' ? state.lastSavedAt : '준비됨';

  if (!wsWanted && !isServerOnline()) {
    text = `💻 브라우저 자동저장 완료 (${nowTime})`;
    headerText = `💻 브라우저 자동저장 (${nowTime})`;
    tone = 'ok';
    gameText = '💻 로컬 자동저장 ✓';
  } else if (saveSync.halted) {
    text = `⛔ 서버 저장 중단: ${saveSync.error}`; headerText = text; tone = 'error'; gameText = '⛔ 서버 저장 중단';
  } else if (saveSync.status === 'error') {
    text = `⚠️ 서버 저장 실패: ${saveSync.error} (로컬 저장됨)`; headerText = '⚠️ 로컬 저장됨'; tone = 'warn'; gameText = '⚠️ 로컬 저장됨';
  } else if (saveSync.inFlight) {
    text = '💾 서버 저장 중...'; headerText = text; tone = 'warn'; gameText = '💾 저장 중...';
  } else if (saveSync.dirty) {
    const online = saveSync.ready && isServerOnline();
    text = online ? '💾 서버 저장 대기 중...' : `💻 브라우저 자동저장됨 (${nowTime})`;
    headerText = text;
    tone = online ? 'warn' : 'ok';
    gameText = online ? '💾 저장 대기' : '💻 로컬 저장 ✓';
  } else if (saveSync.lastOkAt) {
    text = `💾 서버 저장 완료 ${saveSync.lastOkAt}`; headerText = text; gameText = '💾 서버 저장 ✓';
  } else if (saveSync.ready) {
    text = '💾 RPi4 서버 연결됨 · 자동저장 활성화'; headerText = text;
  }
  if (text === null) return;
  if (startBadge) {
    startBadge.textContent = text;
    startBadge.title = text;
    startBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-mono border max-w-[280px] sm:max-w-[340px] truncate whitespace-nowrap ' + SAVE_TONES[tone];
  }
  if (headerBadge) {
    headerBadge.textContent = headerText || text;
    headerBadge.title = `RPi 4 사용자별 세이브 (ID ${USER_ID})`;
    headerBadge.className = 'hidden md:inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full border max-w-[230px] xl:max-w-[290px] truncate whitespace-nowrap ' + SAVE_TONES[tone];
  }
  if (gameBadge) {
    gameBadge.textContent = gameText;
    gameBadge.className = 'text-[10px] px-1.5 py-0.2 rounded ' + SAVE_GAME_TONES[tone];
  }
}

function sendServerSave(immediate = false) {
  saveSync.dirty = true;
  if (saveSync.halted) { renderSaveStatus(); return; }
  clearTimeout(saveSync.debounceTimer);
  saveSync.debounceTimer = null;
  if (immediate) { flushServerSave(); return; }
  saveSync.debounceTimer = setTimeout(flushServerSave, SAVE_DEBOUNCE_MS);
  renderSaveStatus();
}

function flushServerSave(force = false) {
  clearTimeout(saveSync.debounceTimer);
  saveSync.debounceTimer = null;
  if (!saveSync.dirty || saveSync.halted || (!force && saveSync.inFlight)) return;
  if (!IS_HTTP) return;
  if (!saveSync.ready || !isServerOnline()) { renderSaveStatus(); return; }
  const bundle = buildServerSaveBundle();
  if (!bundle.slots.length) { saveSync.dirty = false; return; }
  const id = ++saveSync.seq;
  const isForceOverwrite = Boolean(saveSync.forceOverwriteOnce);
  saveSync.forceOverwriteOnce = false;
  const packet = JSON.stringify({
    type: 'save_progress', saveId: id, baseRev: saveSync.baseRev,
    writer: SAVE_SESSION_ID, saveData: bundle,
    forceOverwrite: isForceOverwrite,
    clientMeta: getClientDeviceMeta()
  });
  if (wsIsOpen()) {
    try {
      state.ws.send(packet);
    } catch (err) {
      markSaveFailed('전송 실패');
      return;
    }
  } else if (httpFallbackActive && typeof fetch === 'function') {
    saveSync.dirty = false;
    saveSync.inFlight = { id };
    renderSaveStatus();
    fetch(`/api/save?user=${encodeURIComponent(USER_ID)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: packet
    })
      .then(r => r.json())
      .then(m => {
        if (m && m.type === 'save_confirmed') WS_HANDLERS.save_confirmed(m);
        else if (m && m.type === 'save_failed') WS_HANDLERS.save_failed(m);
        else markSaveFailed('HTTP 저장 응답 오류');
      })
      .catch(() => markSaveFailed('HTTP 저장 전송 실패'));
    return;
  } else {
    renderSaveStatus();
    return;
  }
  saveSync.dirty = false;
  saveSync.inFlight = { id };
  clearTimeout(saveSync.ackTimer);
  saveSync.ackTimer = setTimeout(() => {
    if (saveSync.inFlight && saveSync.inFlight.id === id) markSaveFailed('서버 응답 없음');
  }, SAVE_ACK_TIMEOUT_MS);
  renderSaveStatus();
}

function onSaveConfirmed(m) {
  const inf = saveSync.inFlight;
  if (!inf || (m.saveId != null && m.saveId !== inf.id)) return;
  clearTimeout(saveSync.ackTimer);
  clearTimeout(saveSync.retryTimer);
  saveSync.inFlight = null;
  if (m.userId) adoptServerUserId(m.userId);
  saveSync.baseRev = Math.max(0, Number(m.rev) || saveSync.baseRev);
  saveSync.status = 'ok';
  saveSync.error = '';
  saveSync.lastOkAt = m.lastSavedAt || new Date().toTimeString().split(' ')[0];
  state.lastSavedAt = saveSync.lastOkAt;
  if (saveSync.failedBefore) {
    saveSync.failedBefore = false;
    addLog('✅ [서버 저장 복구] 서버 저장이 다시 정상 동작합니다.');
  }
  if (saveSync.manualPending && !saveSync.dirty) {
    saveSync.manualPending = false;
    addLog(`✅ [서버 저장 확인] RPi 4 서버가 저장을 확인했습니다. (${saveSync.lastOkAt})`);
  }
  renderSaveStatus();
  if (saveSync.dirty) sendServerSave();
}

function markSaveFailed(reason, retry = true) {
  clearTimeout(saveSync.ackTimer);
  clearTimeout(saveSync.retryTimer);
  saveSync.inFlight = null;
  saveSync.dirty = true;
  saveSync.status = 'error';
  saveSync.error = reason;
  if (!saveSync.failedBefore) {
    saveSync.failedBefore = true;
    addLog(`⚠️ [서버 저장 실패] ${reason} — 브라우저에는 저장되어 있으며 서버 저장을 자동으로 재시도합니다.`);
  }
  renderSaveStatus();
  if (retry && !saveSync.halted) saveSync.retryTimer = setTimeout(flushServerSave, SAVE_RETRY_MS);
}

function haltServerSaves(message) {
  saveSync.halted = true;
  saveSync.inFlight = null;
  saveSync.status = 'error';
  saveSync.error = message;
  clearTimeout(saveSync.ackTimer);
  clearTimeout(saveSync.retryTimer);
  clearTimeout(saveSync.debounceTimer);
  addLog(`⛔ [서버 저장 중단] ${message}`);
  renderSaveStatus();
}

function flushServerSaveOnExit() {
  try {
    if (!wsWanted && !saveSync.halted) {
      saveAllCharSlots();
      return;
    }
    if (!IS_HTTP) return;
    const hadDirtyOrInFlight = Boolean(saveSync.dirty || saveSync.inFlight);
    if (saveSync.initialSyncDone && !saveSync.halted) {
      saveAllCharSlots();
    }
    if (hadDirtyOrInFlight || saveSync.dirty) {
      flushServerSave(true);
      if (saveSync.initialSyncDone && !saveSync.halted && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && typeof Blob !== 'undefined') {
        const bundle = buildServerSaveBundle();
        if (bundle.slots.length > 0) {
          const body = JSON.stringify({
            type: 'save_progress',
            saveId: ++saveSync.seq,
            baseRev: saveSync.baseRev,
            writer: SAVE_SESSION_ID,
            saveData: bundle,
            clientMeta: getClientDeviceMeta()
          });
          navigator.sendBeacon(`/api/save?user=${encodeURIComponent(USER_ID)}`, new Blob([body], { type: 'application/json' }));
        }
      }
    }
  } catch (err) {}
}
window.addEventListener('pagehide', flushServerSaveOnExit);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushServerSaveOnExit();
});
window.addEventListener('beforeunload', (e) => {
  flushServerSaveOnExit();
  if (IS_HTTP && !saveSync.halted && saveSync.inFlight) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function saveAllCharSlots() {
  try {
    const preserveTs = Boolean(IS_HTTP && !saveSync.initialSyncDone);
    const currentPayload = exportSavePayload(preserveTs);
    if (!Array.isArray(state.charSlots) || state.charSlots.length === 0) {
      state.charSlots = [currentPayload];
      state.activeSlotIdx = 0;
    } else {
      state.activeSlotIdx = Math.max(0, Math.min(state.charSlots.length - 1, state.activeSlotIdx));
      state.charSlots[state.activeSlotIdx] = currentPayload;
    }
    localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify({
      activeSlotIdx: state.activeSlotIdx,
      slots: state.charSlots,
      savedAtMs: currentPayload.savedAtMs || Date.now()
    }));
  } catch (err) {}
  if (wsWanted || isServerOnline()) {
    sendServerSave();
  } else {
    renderSaveStatus();
  }
}

function loadAllCharSlotsOnBoot() {
  try {
    const rawSlots = localStorage.getItem(SLOTS_STORAGE_KEY);
    if (rawSlots) {
      const parsed = JSON.parse(rawSlots);
      if (parsed && Array.isArray(parsed.slots) && parsed.slots.length > 0) {
        state.charSlots = parsed.slots;
        state.activeSlotIdx = Math.max(0, Math.min(parsed.slots.length - 1, Number(parsed.activeSlotIdx || 0)));
        applySavedPayload(state.charSlots[state.activeSlotIdx]);
        return true;
      }
    }
  } catch (err) {}
  return false;
}

// ============================================================================
// Raspberry Pi 4 서버 연결 (세이브 동기화 + 30Hz 백엔드 연산 위임 + ESP32 센서 입력 수신)
// ============================================================================
const WS_PORT = 8765;
const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';
const USER_ID_STORAGE_KEY = 'aetherblade64_user_id_v1';
const USER_ID_COOKIE = 'aetherblade64_uid';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let USER_ID_PERSISTED = true;
let USER_ID_WAS_STORED = false;
let USER_ID_FROM_URL_PARAM = false;

function normalizeUuid(v) {
  return (typeof v === 'string' && UUID_RE.test(v.trim())) ? v.trim().toLowerCase() : null;
}

function persistUserId(id) {
  const clean = normalizeUuid(id);
  if (!clean) return false;
  try { if (localStorage.getItem(USER_ID_STORAGE_KEY) !== clean) localStorage.setItem(USER_ID_STORAGE_KEY, clean); } catch (e) {}
  try { document.cookie = `${USER_ID_COOKIE}=${clean}; max-age=315360000; path=/; SameSite=Lax`; } catch (e) {}
  try { if (typeof window !== 'undefined' && 'name' in window) window.name = `aetherblade64_uid:${clean}`; } catch (e) {}
  return true;
}

function buildDefaultWsUrl(uid, useDirectWsPort = false) {
  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  const wsHost = (useDirectWsPort && location.protocol === 'http:' && location.hostname)
    ? `${location.hostname}:${WS_PORT}`
    : location.host;
  return `${wsProto}://${wsHost}/ws/client?user=${encodeURIComponent(uid)}`;
}

async function tryActivateHttpFallback() {
  if (!IS_HTTP || typeof fetch !== 'function' || wsIsOpen()) return;
  try {
    let data = null;
    try {
      const r1 = await fetch(`/api/backend?user=${encodeURIComponent(USER_ID)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'load_user_save',
          clientMeta: {
            idWasStored: USER_ID_WAS_STORED,
            hadLocalSave: saveSync.bootHadLocal,
            localHasProgress: hasMeaningfulProgress({ slots: state.charSlots }),
            ...getClientDeviceMeta()
          }
        })
      });
      if (r1.ok) {
        data = await r1.json();
        state.backendActive = true;
      }
    } catch (e) {}

    if (!data) {
      const r2 = await fetch(`/api/save?user=${encodeURIComponent(USER_ID)}`);
      if (r2.ok) data = await r2.json();
    }
    if (data && data.type === 'saved_progress_sync') {
      httpFallbackActive = true;
      state.wsConnected = true;
      setWsUi(true, state.backendActive ? 'RPi 4 서버 연결됨 (백엔드 활성)' : 'RPi 4 서버 연결됨 (HTTP 연동)');
      WS_HANDLERS.saved_progress_sync(data);
    }
  } catch (e) {}
}

let USER_ID = (() => {
  const readUrlParam = () => {
    try {
      if (typeof location !== 'undefined' && location.search) {
        const p = new URLSearchParams(location.search);
        return normalizeUuid(p.get('user'));
      }
    } catch (e) {}
    return null;
  };
  const readStorage = () => { try { return normalizeUuid(localStorage.getItem(USER_ID_STORAGE_KEY)); } catch (e) { return null; } };
  const readCookie = () => {
    try {
      const m = document.cookie.match(/(?:^|;\s*)aetherblade64_uid=([^;]+)/);
      return m ? normalizeUuid(decodeURIComponent(m[1])) : null;
    } catch (e) { return null; }
  };
  const readWinName = () => {
    try {
      if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith('aetherblade64_uid:')) {
        return normalizeUuid(window.name.slice('aetherblade64_uid:'.length));
      }
    } catch (e) {}
    return null;
  };
  const urlUid = readUrlParam();
  USER_ID_FROM_URL_PARAM = Boolean(urlUid);
  let id = urlUid || readStorage() || readCookie() || readWinName();
  if (id) {
    USER_ID_WAS_STORED = true;
  } else {
    id = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
    id = id.toLowerCase();
  }
  persistUserId(id);
  USER_ID_PERSISTED = readStorage() === id || readCookie() === id;
  return id;
})();
const initWsInputEl = document.getElementById('wsUrlInput');
if (initWsInputEl) initWsInputEl.value = buildDefaultWsUrl(USER_ID);

function adoptServerUserId(newId) {
  const clean = normalizeUuid(newId);
  if (!clean || clean === USER_ID) return false;
  USER_ID = clean;
  USER_ID_WAS_STORED = true;
  persistUserId(USER_ID);
  const inp = document.getElementById('wsUrlInput');
  if (inp) inp.value = buildDefaultWsUrl(USER_ID);
  return true;
}

function getWebglRendererSig() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext && (c.getContext('webgl') || c.getContext('experimental-webgl'));
    if (!gl || typeof gl.getExtension !== 'function') return '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
  } catch (e) {
    return '';
  }
}

const CACHED_GPU_SIG = getWebglRendererSig();

function getClientDeviceMeta() {
  const nav = (typeof navigator !== 'undefined' && navigator) ? navigator : {};
  const ua = String(nav.userAgent || '');
  const platform = String(nav.platform || '');
  const cores = Number(nav.hardwareConcurrency || 0);
  const mem = Number(nav.deviceMemory || 0);
  const lang = String(nav.language || '');
  const sw = (typeof window !== 'undefined' && window.screen) ? (window.screen.width || 0) : 0;
  const sh = (typeof window !== 'undefined' && window.screen) ? (window.screen.height || 0) : 0;
  const cd = (typeof window !== 'undefined' && window.screen) ? (window.screen.colorDepth || 0) : 0;
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
  const scr = (typeof window !== 'undefined' && window.screen)
    ? `${sw}x${sh}x${cd}@${dpr}`
    : '';
  const scrNorm = (typeof window !== 'undefined' && window.screen)
    ? `${Math.min(sw, sh)}x${Math.max(sw, sh)}x${cd}@${dpr}`
    : '';
  const tz = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  })();
  const isMobile = /Mobile|Android|iPhone|iPad|iPod/i.test(ua);
  const rawSig = [ua, platform, scr, cores, mem, lang, tz, CACHED_GPU_SIG].join('|');
  const rawSigAlt = [ua, platform, scrNorm, cores, mem, lang, tz, CACHED_GPU_SIG].join('|');
  const rawSigHw = [platform, scrNorm, cores, mem, lang, tz, CACHED_GPU_SIG].join('|');
  const hasAnySig = Boolean(ua || platform || scr || cores || mem || CACHED_GPU_SIG);
  const hasHwSig = Boolean(platform || scrNorm || cores || mem || CACHED_GPU_SIG);
  const curSlots = (typeof state !== 'undefined' && Array.isArray(state.charSlots)) ? state.charSlots : [];
  const localIsStarterLv1 = curSlots.length === 0 || (
    curSlots.length === 1 &&
    Number(curSlots[0]?.level || 1) <= 1 &&
    Number(curSlots[0]?.exp || 0) === 0 &&
    Number(curSlots[0]?.kills || 0) === 0
  );
  return {
    deviceSig: hasAnySig ? rawSig.slice(0, 600) : '',
    deviceSigAlt: hasAnySig ? rawSigAlt.slice(0, 600) : '',
    deviceSigHw: hasHwSig ? rawSigHw.slice(0, 600) : '',
    isMobile,
    fromUrlParam: USER_ID_FROM_URL_PARAM,
    localIsStarterLv1,
    host: (typeof location !== 'undefined' && location.host) ? String(location.host) : ''
  };
}

function normalizeServerSaveData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (Array.isArray(raw.slots)) return raw;
  if (raw.charName || raw.charClass || raw.level) {
    return {
      v: 2,
      activeSlotIdx: 0,
      slots: [raw],
      savedAtMs: Number(raw.savedAtMs || 0),
      lastSavedAt: raw.lastSavedAt || '',
      serverRev: raw.serverRev
    };
  }
  return null;
}

let wsRetry = 0, wsTimer = null, wsWanted = false, lastExtInputMs = 0, pingTimer = null;

function setWsUi(connected, text) {
  const dot = document.getElementById('wsStatusDot');
  const txt = document.getElementById('wsStatusText');
  if (dot) dot.className = 'w-2 h-2 rounded-full ' + (connected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500');
  if (txt) txt.textContent = text;
}

function isGameViewVisible() {
  const el = document.getElementById('viewGame');
  return Boolean(el && !el.classList.contains('hidden'));
}

// ============================================================================
// [백엔드 패킷 전송기]
// - WebSocket 연결 시: 지연 없이 즉시 라즈베리 파이 4로 패킷 전송
// - HTTP 폴백 시: 중요 액션(공격·상호작용·상점·제작·지역이동)을 /api/backend 로 전송
// ============================================================================
let lastHttpInputFetchMs = 0;
let httpInputInFlight = false;

function sendBackendPacket(payload) {
  if (!IS_HTTP || !state.wsConnected) return false;
  if (state.ws && state.ws.readyState === 1) {
    try {
      state.ws.send(JSON.stringify(payload));
      return true;
    } catch (e) {
      return false;
    }
  }
  if (httpFallbackActive && typeof fetch === 'function') {
    if (payload && payload.type === 'backend_input') {
      const nowMs = performance.now();
      if (httpInputInFlight || nowMs - lastHttpInputFetchMs < 180) return false;
      lastHttpInputFetchMs = nowMs;
      httpInputInFlight = true;
      fetch(`/api/backend?user=${encodeURIComponent(USER_ID)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(r => (r.ok ? r.json() : null))
        .then(m => { if (m && m.type === 'backend_state') applyBackendSnapshot(m); })
        .catch(() => {})
        .finally(() => { httpInputInFlight = false; });
      return true;
    }
    fetch(`/api/backend?user=${encodeURIComponent(USER_ID)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(r => (r.ok ? r.json() : null))
      .then(m => { if (m && m.type === 'backend_state') applyBackendSnapshot(m); })
      .catch(() => {});
    return true;
  }
  return false;
}

// ============================================================================
// [라즈베리 파이 4 백엔드 스냅샷 수신기 (30Hz, v2.0 확장)]
// - 파이 서버가 계산한 몬스터/보스 AI(발록·에리크·세라피리아), 투사체, 체력/마나,
//   퀘스트(1~20장), 항해 해금, 전투/대화 이벤트를 브라우저 화면에 반영합니다.
// ============================================================================
function applyBackendSnapshot(m) {
  if (!m || typeof m !== 'object') return;
  state.backendActive = true;
  state.lastBackendTickMs = performance.now();
  if (Array.isArray(m.otherPlayers)) state.otherPlayers = m.otherPlayers;
  if (Array.isArray(m.onlinePeers)) state.onlinePeers = m.onlinePeers;
  if (!isGameViewVisible()) return;

  if (state.pendingZoneId) {
    if (m.zoneId === state.pendingZoneId) {
      state.pendingZoneId = null;
    } else if (performance.now() < (state.zoneSwitchLockUntil || 0)) {
      return;
    } else {
      state.pendingZoneId = null;
    }
  }

  let zoneChangedByServer = false;
  if (m.zoneId && m.zoneId !== state.zoneId && state.zones[m.zoneId]) {
    state.zoneId = m.zoneId;
    zoneChangedByServer = true;
    state.otherPlayers = Array.isArray(m.otherPlayers) ? m.otherPlayers : [];
    state.projectiles = [];
    state.particles = [];
    state.slashArcs = [];
    state.effects = [];
    state.groundHazards = [];
    state.monsters = createInitialMonsters();
    if (typeof closeNpcDialog === 'function') closeNpcDialog(true);
    if (typeof syncControlRoomZoneName === 'function') syncControlRoomZoneName();
    updateAllUI();
  }

  if (typeof m.kills === 'number') state.kills = m.kills;
  if (typeof m.bossDefeated === 'boolean') state.bossDefeated = m.bossDefeated;
  if (typeof m.bulletTimeTimer === 'number') state.bulletTimeTimer = m.bulletTimeTimer;
  if (typeof m.screenShake === 'number' && m.screenShake > state.screenShake) state.screenShake = m.screenShake;
  if (m.cooldownLeft && typeof m.cooldownLeft === 'object') {
    Object.keys(state.cooldownLeft).forEach(k => {
      if (typeof m.cooldownLeft[k] === 'number') state.cooldownLeft[k] = m.cooldownLeft[k];
    });
  }
  if (Array.isArray(m.groundHazards)) {
    const prevHzById = new Map((state.groundHazards || []).filter(h => h && h.id != null).map(h => [h.id, h]));
    state.groundHazards = m.groundHazards.map(sh => {
      const prev = sh && sh.id != null ? prevHzById.get(sh.id) : null;
      if (sh && sh.kind === 'time_bomb' && prev && typeof prev.x === 'number' && typeof prev.y === 'number') {
        const d = Math.hypot((sh.x || 0) - prev.x, (sh.y || 0) - prev.y);
        if (d < 160) {
          return { ...sh, x: prev.x, y: prev.y, targetX: sh.x, targetY: sh.y };
        }
      }
      if (sh && sh.kind === 'time_bomb') {
        return { ...sh, targetX: sh.x, targetY: sh.y };
      }
      return sh;
    });
  }
  if (typeof m.dailyQuestDateKst === 'string' && m.dailyQuestDateKst) state.dailyQuestDateKst = m.dailyQuestDateKst;
  if (Array.isArray(m.dailyQuestIds) && m.dailyQuestIds.length > 0) state.dailyQuestIds = m.dailyQuestIds;
  if (Array.isArray(m.seenCutscenes)) state.seenCutscenes = m.seenCutscenes;

  let uiMetaChanged = Boolean(m.saveDirty);
  if (m.player && typeof m.player === 'object') {
    const p = state.player;
    const mp = m.player;
    // 이동 중 버벅거림(러버밴딩) 원천 차단: 서버에 의한 존 이동 시에만 좌표 동기화
    if (zoneChangedByServer && typeof mp.x === 'number' && typeof mp.y === 'number') {
      p.x = mp.x;
      p.y = mp.y;
    }
    if (typeof mp.hp === 'number') p.hp = mp.hp;
    if (typeof mp.mp === 'number') p.mp = mp.mp;
    if (typeof mp.level === 'number') {
      if (mp.level !== p.level) uiMetaChanged = true;
      p.level = mp.level;
    }
    if (typeof mp.exp === 'number') p.exp = mp.exp;
    if (typeof mp.expNext === 'number') p.expNext = mp.expNext;
    if (typeof mp.gold === 'number') {
      if (mp.gold !== p.gold) uiMetaChanged = true;
      p.gold = mp.gold;
    }
    if (typeof mp.sp === 'number') {
      if (mp.sp !== p.sp) uiMetaChanged = true;
      p.sp = mp.sp;
    }
    if (typeof mp.comboStep === 'number') p.comboStep = mp.comboStep;
    if (typeof mp.comboTimer === 'number') p.comboTimer = mp.comboTimer;
    if (typeof mp.hitCount === 'number') p.hitCount = mp.hitCount;
    if (typeof mp.dodgeTimer === 'number' && mp.dodgeTimer > p.dodgeTimer) p.dodgeTimer = mp.dodgeTimer;
    if (typeof mp.invulnTimer === 'number' && mp.invulnTimer > p.invulnTimer) p.invulnTimer = mp.invulnTimer;
    if (typeof mp.hitFlash === 'number' && mp.hitFlash > p.hitFlash) p.hitFlash = mp.hitFlash;
    if (typeof mp.pirateSetCdTimer === 'number') p.pirateSetCdTimer = mp.pirateSetCdTimer;
    if (typeof mp.attackMotionTimer === 'number' && mp.attackMotionTimer > p.attackMotionTimer) p.attackMotionTimer = mp.attackMotionTimer;
    if (mp.statusEffects && typeof mp.statusEffects === 'object') p.statusEffects = mp.statusEffects;
    // 서버 기본 스탯(레벨업 반영치) 동기화 — 누락 시 HP 780/474처럼 최대 체력이 구버전으로 남는 버그 방지
    if (typeof mp.baseHp === 'number' && mp.baseHp !== p.baseHp) { p.baseHp = mp.baseHp; uiMetaChanged = true; }
    if (typeof mp.baseMp === 'number' && mp.baseMp !== p.baseMp) { p.baseMp = mp.baseMp; uiMetaChanged = true; }
    if (typeof mp.baseAtk === 'number' && mp.baseAtk !== p.baseAtk) { p.baseAtk = mp.baseAtk; uiMetaChanged = true; }
    if (typeof mp.baseDef === 'number' && mp.baseDef !== p.baseDef) { p.baseDef = mp.baseDef; uiMetaChanged = true; }
    if (typeof mp.baseSpd === 'number' && mp.baseSpd !== p.baseSpd) { p.baseSpd = mp.baseSpd; uiMetaChanged = true; }
    if (typeof mp.baseCrit === 'number' && mp.baseCrit !== p.baseCrit) { p.baseCrit = mp.baseCrit; uiMetaChanged = true; }

    // 실제 변경이 있을 때만 모달 재렌더링 (0.5초마다 DOM을 지워 인벤토리 터치/클릭이 씹히는 현상 방지)
    if (mp.skills && typeof mp.skills === 'object') {
      const prevSig = JSON.stringify(p.skills || {});
      const nextSig = JSON.stringify(mp.skills);
      p.skills = mp.skills;
      if (state.isModalOpen && prevSig !== nextSig) uiMetaChanged = true;
    }
    if (mp.equipment && typeof mp.equipment === 'object') {
      const nextEq = {
        weapon: hydrateSavedItem(mp.equipment.weapon),
        armor: hydrateSavedItem(mp.equipment.armor),
        accessory: hydrateSavedItem(mp.equipment.accessory),
        title: hydrateSavedItem(mp.equipment.title)
      };
      const eqSig = (eq) => ['weapon', 'armor', 'accessory', 'title'].map(k => (eq && eq[k] ? eq[k].id : '')).join('|');
      const changed = eqSig(p.equipment) !== eqSig(nextEq);
      p.equipment = nextEq;
      if (state.isModalOpen && changed) uiMetaChanged = true;
    }
    if (Array.isArray(mp.inventory)) {
      const nextInv = mp.inventory.map(hydrateSavedItem).filter(Boolean);
      const invSig = (arr) => (Array.isArray(arr) ? arr.map(it => `${it.id}:${it.count}`).join(',') : '');
      const changed = invSig(p.inventory) !== invSig(nextInv);
      p.inventory = nextInv;
      if (state.isModalOpen && changed) uiMetaChanged = true;
    }
  }

  if (Array.isArray(m.monsters)) {
    const byId = new Map(m.monsters.map(x => [x.id, x]));
    // 소멸된 동적 소환수/분신/증원 몬스터 제거
    state.monsters = state.monsters.filter(mon => {
      if (mon.zone !== state.zoneId) return true;
      if (mon.isCloneOf || mon.summonedBy || String(mon.id || '').startsWith('agg_reinf_')) {
        return byId.has(mon.id);
      }
      return true;
    });
    const existingIds = new Set(state.monsters.map(x => x.id));
    // 서버에서 동적 생성된 소환수/분신/증원 몬스터 추가
    m.monsters.forEach(smon => {
      if (!existingIds.has(smon.id)) {
        state.monsters.push({
          ...smon,
          zone: smon.zone || state.zoneId,
          targetX: smon.x,
          targetY: smon.y,
          statusEffects: smon.statusEffects || {}
        });
        existingIds.add(smon.id);
      }
    });
    state.monsters.forEach(mon => {
      if (mon.zone !== state.zoneId) return;
      const smon = byId.get(mon.id);
      if (!smon) return;
      const snapOnRespawn = (!mon.alive && Boolean(smon.alive)) || smon.state === 'SPAWNING' || !smon.alive;
      mon.targetX = smon.x; mon.targetY = smon.y;
      mon.mvx = smon.mvx || 0; mon.mvy = smon.mvy || 0;
      mon.vx = smon.vx || 0; mon.vy = smon.vy || 0;
      if (zoneChangedByServer || snapOnRespawn || typeof mon.x !== 'number' || Math.hypot(smon.x - mon.x, smon.y - mon.y) > 220) {
        mon.x = smon.x; mon.y = smon.y;
      }
      mon.hp = smon.hp; mon.maxHp = smon.maxHp;
      mon.state = smon.state; mon.timer = smon.timer;
      mon.alive = Boolean(smon.alive);
      mon.enraged = Boolean(smon.enraged);
      mon.flash = smon.flash || 0;
      mon.animPhase = smon.animPhase || 0;
      mon.stealthed = Boolean(smon.stealthed);
      mon.spawnFadeTimer = smon.spawnFadeTimer || 0;
      mon.spawnFadeDuration = smon.spawnFadeDuration || 0.95;
      mon.invincible = Boolean(smon.invincible);
      mon.phase = smon.phase || 1;
      mon.statusEffects = smon.statusEffects || {};
      mon.summonShieldActive = Boolean(smon.summonShieldActive);
      mon.darkBlinkTimer = smon.darkBlinkTimer || 0;
      mon.armDefDebuffTimer = smon.armDefDebuffTimer || 0;
      mon.tempDefMult = smon.tempDefMult != null ? smon.tempDefMult : 1.0;
      if (smon.overloadShieldHp != null) mon.overloadShieldHp = smon.overloadShieldHp;
      if (smon.overloadShieldMax != null) mon.overloadShieldMax = smon.overloadShieldMax;
      if (smon.dashTx != null) { mon.dashTx = smon.dashTx; mon.dashTy = smon.dashTy; }
      if (smon.dashDirX != null) { mon.dashDirX = smon.dashDirX; mon.dashDirY = smon.dashDirY; }
      if (smon.leapTargetX != null) { mon.leapTargetX = smon.leapTargetX; mon.leapTargetY = smon.leapTargetY; }
      if (smon.aimAng != null) mon.aimAng = smon.aimAng;
      if (smon.breathAngle != null) mon.breathAngle = smon.breathAngle;
      if (smon.dashTargetX != null) { mon.dashTargetX = smon.dashTargetX; mon.dashTargetY = smon.dashTargetY; }
    });
  }

  if (Array.isArray(m.projectiles)) {
    const prevById = new Map((state.projectiles || []).map(pr => [pr.id, pr]));
    state.projectiles = m.projectiles.map(spr => {
      const prev = spr.id != null ? prevById.get(spr.id) : null;
      if (prev && typeof prev.x === 'number' && typeof prev.y === 'number') {
        const dx = spr.x - prev.x;
        const dy = spr.y - prev.y;
        const dist = Math.hypot(dx, dy);
        if (!spr.homingSpeed) {
          // 직선 투사체(해왕의 검 wave_shard, 화염구, 로켓 펀치 등): RTT 지연으로 뒤로 끌리는 러버밴딩 완전 방지
          if (dist < 110) {
            const dot = dx * (spr.vx || 0) + dy * (spr.vy || 0);
            if (dot < 0 && dist < 70) {
              return { ...spr, x: prev.x, y: prev.y };
            }
            if (dist > 28) {
              return { ...spr, x: prev.x + dx * 0.15, y: prev.y + dy * 0.15 };
            }
            return { ...spr, x: prev.x, y: prev.y };
          }
        } else if (dist < 90) {
          return { ...spr, x: prev.x + dx * 0.25, y: prev.y + dy * 0.25 };
        }
      }
      return spr;
    });
  }

  if (m.questStates && typeof m.questStates === 'object') {
    state.questStates = m.questStates;
  }
  if (m.storyFlags && typeof m.storyFlags === 'object') {
    state.storyFlags = { ...state.storyFlags, ...m.storyFlags };
  }
  if (Array.isArray(m.unlockedSailing)) {
    state.unlockedSailing = m.unlockedSailing;
  }
  if (Array.isArray(m.openedChests)) {
    const openedSet = new Set(m.openedChests);
    Object.values(state.zones).forEach(z => {
      if (Array.isArray(z.chests)) {
        z.chests.forEach(ch => { ch.opened = openedSet.has(ch.id); });
      }
    });
  }

  if (Array.isArray(m.events)) {
    m.events.forEach(ev => {
      if (!ev || typeof ev !== 'object') return;
      const k = ev.kind || ev.type;
      if (k === 'log' && ev.msg && typeof addLog === 'function') {
        addLog(ev.msg);
      } else if (k === 'sound' && ev.name && typeof soundFX !== 'undefined') {
        soundFX.play(ev.name);
      } else if (k === 'particles' && typeof spawnParticles === 'function') {
        spawnParticles(ev.x, ev.y, ev.count || 16, ev.colors || ['#ffffff'], ev.speedMax || 190, ev.sizeMax || 5, ev.ttlMax || 0.5);
      } else if (k === 'effect' && ev.effect) {
        state.effects.push(ev.effect);
      } else if ((k === 'slash_arc' || k === 'slash') && ev.arc) {
        state.slashArcs.push(ev.arc);
      } else if (k === 'npc_dialog') {
        const linesInput = Array.isArray(ev.lines) && ev.lines.length > 0 ? ev.lines : (ev.text || '');
        if (typeof openNpcDialogPages === 'function') {
          const dlgOpts = {
            canSail: Boolean(ev.canSail),
            canCraft: Boolean(ev.canCraft),
            actionButtonLabel: ev.actionButtonLabel || '',
            npcId: ev.npcId || null,
            npcName: ev.npcName || '',
            rewardSuffix: ev.rewardSuffix || ''
          };
          if (ev.canShop && typeof openShopModal === 'function') {
            if (!dlgOpts.actionButtonLabel) dlgOpts.actionButtonLabel = '🛒 상점 이용 (Enter / F)';
            dlgOpts.onActionButton = () => openShopModal(ev.npcName || '상점 주인', ev.shopTownId || state.zoneId);
          }
          openNpcDialogPages(ev.speaker || '💬 NPC', linesInput, dlgOpts);
        }
      } else if (k === 'close_npc_dialog') {
        if (typeof closeNpcDialog === 'function') closeNpcDialog(true);
      } else if (k === 'close_modals') {
        if (typeof closeModals === 'function') closeModals();
      } else if (k === 'open_shop' && typeof openShopModal === 'function') {
        openShopModal(ev.merchantName || '상점 주인 루시', ev.shopTownId || state.zoneId);
      } else if (k === 'player_death') {
        state.lastExpLost = Number(ev.expLoss || 0);
        state.gameOver = true;
        state.playerDead = true;
        state.respawnTownId = ev.respawnTownId || getNearestTownZone(state.zoneId);
        if (typeof showResultScreen === 'function') showResultScreen(false);
      }
    });
  }

  if (uiMetaChanged) {
    if (!zoneChangedByServer && typeof updateAllUI === 'function') {
      updateAllUI();
    }
    const shopEl = document.getElementById('shopModal');
    if (shopEl && !shopEl.classList.contains('hidden') && typeof renderShopModal === 'function') {
      renderShopModal();
    }
    const craftEl = document.getElementById('craftModal');
    if (craftEl && !craftEl.classList.contains('hidden') && typeof renderCraftModal === 'function') {
      renderCraftModal();
    }
    const sailEl = document.getElementById('sailingModal');
    if (sailEl && !sailEl.classList.contains('hidden') && typeof renderSailingModal === 'function') {
      renderSailingModal();
    }
  }

  if (m.saveDirty && saveSync.ready && !saveSync.halted && !saveSync.inFlight && typeof sendServerSave === 'function') {
    if (zoneChangedByServer) {
      if (!saveSync._deferredZoneSaveTimer) {
        saveSync._deferredZoneSaveTimer = setTimeout(() => {
          saveSync._deferredZoneSaveTimer = null;
          if (saveSync.ready && !saveSync.halted && !saveSync.inFlight) sendServerSave(false);
        }, 350);
      }
    } else {
      sendServerSave(false);
    }
  }
}

function updateServerQueueModalUI(info) {
  const modal = document.getElementById('serverQueueModal');
  if (!modal) return;

  if (!info || !info.queued) {
    const wasQueued = state.inServerQueue;
    state.inServerQueue = false;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    if (wasQueued) {
      soundFX.play('levelup');
      addLog('🎉 [대기열 입장 완료!] 앞 접속자가 종료하여 라즈베리 파이 4 서버에 정식 입장했습니다!');
      if (state.ws && state.ws.readyState === 1) {
        state.ws.send(JSON.stringify({
          type: 'load_user_save',
          clientMeta: {
            idWasStored: USER_ID_WAS_STORED,
            hadLocalSave: saveSync.bootHadLocal,
            localHasProgress: hasMeaningfulProgress({ slots: state.charSlots }),
            ...getClientDeviceMeta()
          }
        }));
      }
    }
    return;
  }

  state.inServerQueue = true;
  state.serverQueueInfo = info;
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const pos = Math.max(1, Number(info.position || 1));
  const ahead = Math.max(0, Number(info.aheadCount ?? (pos - 1)));
  const totalWait = Math.max(pos, Number(info.totalWaiting || pos));
  const activeCnt = Number(info.activeCount ?? 8);
  const maxAct = Number(info.maxActive || 8);

  const actEl = document.getElementById('queueActiveCount');
  const aheadEl = document.getElementById('queueAheadCount');
  const posEl = document.getElementById('queuePositionBadge');
  const totalEl = document.getElementById('queueTotalWaitingText');
  const listEl = document.getElementById('queueVisualList');
  const msgEl = document.getElementById('queueDetailMessage');

  if (actEl) actEl.textContent = `${activeCnt} / ${maxAct}명`;
  if (aheadEl) aheadEl.textContent = `${ahead}명`;
  if (posEl) posEl.textContent = `${pos}번째`;
  if (totalEl) totalEl.textContent = `총 대기 인원: ${totalWait}명`;

  if (listEl) {
    listEl.innerHTML = '';
    const maxBadges = Math.min(totalWait, 16);
    for (let i = 1; i <= maxBadges; i++) {
      const badge = document.createElement('span');
      if (i === pos) {
        badge.className = 'px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-amber-500 text-slate-950 shadow ring-2 ring-amber-300';
        badge.textContent = `🙋 나 (${i}번)`;
      } else if (i < pos) {
        badge.className = 'px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 border border-slate-700';
        badge.textContent = `대기자 ${i}번`;
      } else {
        badge.className = 'px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-900 text-slate-500 border border-slate-800';
        badge.textContent = `대기자 ${i}번`;
      }
      listEl.appendChild(badge);
    }
    if (totalWait > maxBadges) {
      const more = document.createElement('span');
      more.className = 'px-2 py-1 text-[11px] text-slate-400 font-mono';
      more.textContent = `+${totalWait - maxBadges}명 더 대기 중`;
      listEl.appendChild(more);
    }
  }

  if (msgEl) {
    if (ahead === 0) {
      msgEl.textContent = '🎉 회원님이 대기열 1순번(내 앞 대기 0명)입니다! 기존 접속자 중 1명이 종료하면 가장 먼저 자동 입장합니다.';
      msgEl.className = 'px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 font-extrabold';
    } else {
      msgEl.textContent = `⏳ 회원님 앞에 ${ahead}명이 대기 중입니다 (내 순번: ${pos}번 / 전체 대기: ${totalWait}명). 창을 닫지 말고 잠시만 기다려 주세요.`;
      msgEl.className = 'px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 font-semibold';
    }
  }

  setWsUi(true, `대기열 ${pos}번 (앞에 ${ahead}명 대기 중)`);
}

const WS_HANDLERS = {
  saved_progress_sync(m) {
    if (m && m.forceNewUser && m.userId) {
      adoptServerUserId(m.userId);
      saveSync.bootHadLocal = false;
      saveSync.dirty = false;
      saveSync.baseRev = 0;
      saveSync.initialSyncDone = true;
      saveSync.ready = true;
      clearTimeout(saveSync.debounceTimer);
      state.charSlots = [];
      state.activeSlotIdx = 0;
      state.player.name = '에이든';
      state.player.gender = 'male';
      state.player.customCreated = false;
      resetAllProgressToNewGame('knight', true);
      state.charSlots = [exportSavePayload(true)];
      renderCharSlotsBar();
      updateAllUI();
      renderSaveStatus();
      addLog(`👤 [개별 세이브 분리] 이 기기 전용 독립 계정(ID ${USER_ID.slice(0, 8)})으로 설정되었습니다. 나만의 캐릭터로 플레이하세요!`);
      return;
    }

    const adoptedFromServer = Boolean(m && m.userId && adoptServerUserId(m.userId));
    const serverData = normalizeServerSaveData(m && m.saveData);
    const serverRev = serverData ? Math.max(0, Number(serverData.serverRev) || 0) : 0;
    if (m.loadError) addLog('⚠️ [서버 세이브] 서버의 세이브 파일을 읽지 못했습니다. (서버 saves/ 폴더의 .bak / backups 확인)');

    if (saveSync.initialSyncDone) {
      if (serverData && serverData.lastWriter && serverData.lastWriter !== SAVE_SESSION_ID && serverRev !== saveSync.baseRev) {
        haltServerSaves('다른 창/기기에서 더 최신 저장이 있습니다. 이 창을 새로고침(F5)하세요.');
        return;
      }
      saveSync.baseRev = serverRev;
      saveSync.ready = true;
      if (saveSync.dirty) sendServerSave(true);
      renderSaveStatus();
      return;
    }

    let localSave = null;
    try {
      const rawSlots = localStorage.getItem(SLOTS_STORAGE_KEY);
      if (rawSlots) {
        const parsed = JSON.parse(rawSlots);
        if (parsed && Array.isArray(parsed.slots)) {
          const times = parsed.slots.map(slot => Number(slot && slot.savedAtMs || 0));
          localSave = {
            activeSlotIdx: Number(parsed.activeSlotIdx || 0),
            slots: parsed.slots,
            savedAtMs: Math.max(Number(parsed.savedAtMs || 0), times.length ? Math.max(...times) : 0)
          };
        }
      }
      if (!localSave) {
        const oldPayload = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (oldPayload) localSave = {
          activeSlotIdx: 0, slots: [oldPayload], savedAtMs: Number(oldPayload.savedAtMs || 0)
        };
      }
    } catch (e) {}

    const serverSlotTimes = (serverData && Array.isArray(serverData.slots))
      ? serverData.slots.map(s => Number(s && s.savedAtMs || 0))
      : [];
    const serverTime = serverData
      ? Math.max(Number(serverData.savedAtMs || 0), serverSlotTimes.length ? Math.max(...serverSlotTimes) : 0)
      : 0;
    const localTime = localSave ? Number(localSave.savedAtMs || 0) : 0;
    const localHasProg = hasMeaningfulProgress(localSave);
    const serverHasProg = hasMeaningfulProgress(serverData);

    const useServer = Boolean(serverData && Array.isArray(serverData.slots) && serverData.slots.length > 0) && (
      adoptedFromServer ||
      !saveSync.bootHadLocal ||
      !localSave ||
      !localHasProg ||
      (serverHasProg && serverTime === 0) ||
      serverTime >= localTime
    );
    if (useServer) {
      state.charSlots = Array.isArray(serverData.slots) ? serverData.slots.map(s => migrateSave({ ...s })) : [];
      state.activeSlotIdx = state.charSlots.length
        ? Math.max(0, Math.min(state.charSlots.length - 1, Number(serverData.activeSlotIdx || 0))) : 0;
      saveSync.dirty = false;
      clearTimeout(saveSync.debounceTimer);
      try {
        if (state.charSlots.length) {
          applySavedPayload(state.charSlots[state.activeSlotIdx]);
          const syncStamp = serverTime || Date.now();
          localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify({
            activeSlotIdx: state.activeSlotIdx, slots: state.charSlots, savedAtMs: syncStamp
          }));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.charSlots[state.activeSlotIdx]));
          renderCharSlotsBar();
          addLog(`💾 [RPi 4 사용자별 서버 저장] 캐릭터 슬롯(${state.charSlots.length}개)을 서버에서 불러왔습니다! (ID ${USER_ID.slice(0, 8)})`);
        }
      } catch (e) {
        addLog('⚠️ [서버 세이브] 불러온 데이터를 브라우저에 기록하지 못했습니다: ' + e);
      }
    } else if (localSave && localHasProg) {
      saveSync.dirty = true;
    }
    saveSync.baseRev = serverRev;
    saveSync.initialSyncDone = true;
    saveSync.ready = true;
    if (saveSync.dirty) sendServerSave(true);
    renderSaveStatus();
  },
  save_confirmed(m) {
    onSaveConfirmed(m);
  },
  save_failed(m) {
    const inf = saveSync.inFlight;
    if (!inf || (m.saveId != null && m.saveId !== inf.id)) return;
    const reason = String(m.reason || 'unknown');
    const msg = String(m.message || reason).slice(0, 120);
    if (reason === 'conflict') {
      haltServerSaves('다른 창/기기에서 더 최신 저장이 있습니다. 이 창을 새로고침(F5)하세요.');
      return;
    }
    markSaveFailed(msg, reason !== 'invalid' && reason !== 'empty_rejected');
  },
  sensor_axis(m) {
    if (!isGameViewVisible()) {
      state.sensor.extJoyX = 0;
      state.sensor.extJoyY = 0;
      return;
    }
    state.sensor.extJoyX = Math.max(-1, Math.min(1, +m.joyX || 0));
    state.sensor.extJoyY = Math.max(-1, Math.min(1, +m.joyY || 0));
    if (m.gyroDeg != null)  state.sensor.gyroDeg = +m.gyroDeg || 0;
    if (m.accelG != null)   state.sensor.accelG  = Math.max(1.0, +m.accelG || 1.0);
    if (m.touch0 != null)   state.sensor.touch0Active = !!m.touch0;
    if (m.touch3 != null)   state.sensor.touch3Active = !!m.touch3;
    if (state.sensor.extJoyX || state.sensor.extJoyY) state.sensor.source = 'ESP32_JOY';
    lastExtInputMs = performance.now();
  },
  queue_status(m) {
    updateServerQueueModalUI(m);
  },
  server_capacity(m) {
    if (m && typeof m.activeCount === 'number' && !state.inServerQueue) {
      state.serverActiveCount = m.activeCount;
      state.serverMaxActive = m.maxActive || 8;
      state.serverTotalWaiting = m.totalWaiting || 0;
    }
  },
  pong(m) {
    const rtt = Math.round(performance.now() - m.t);
    if (state.inServerQueue && state.serverQueueInfo) {
      const pos = state.serverQueueInfo.position || 1;
      const ahead = state.serverQueueInfo.aheadCount ?? (pos - 1);
      setWsUi(true, `대기열 ${pos}번 (앞 ${ahead}명) · ${rtt}ms`);
    } else if (state.wsConnected) {
      const capStr = (m && typeof m.activeCount === 'number') ? ` (${m.activeCount}/${m.maxActive || 8}명)` : '';
      setWsUi(true, `RPi 4 연결됨${capStr} · ${rtt}ms`);
    }
  },
  backend_state(m) {
    applyBackendSnapshot(m);
  },
  sensor_event(m) {
    if (!isGameViewVisible()) return;
    if (!Object.prototype.hasOwnProperty.call(COOLDOWNS, m.action)) return;
    state.sensor.source = 'ESP32';
    triggerSensorAction(m.action, 'ESP32_' + String(m.src || m.action).toUpperCase());
  }
};

function connectWs() {
  const useAltPort = (location.protocol === 'http:' && location.port === '8081' && (wsRetry % 2 === 0));
  const autoUrl = buildDefaultWsUrl(USER_ID, useAltPort);
  const urlInputEl = document.getElementById('wsUrlInput');
  if (urlInputEl && (!urlInputEl.value || IS_HTTP)) urlInputEl.value = autoUrl;
  const url = (urlInputEl && urlInputEl.value.trim()) || autoUrl;
  wsWanted = true;
  clearTimeout(wsTimer);
  if (!httpFallbackActive) saveSync.ready = false;
  if (saveSync.inFlight && !httpFallbackActive) markSaveFailed('서버 재연결', false);
  if (state.ws) { state.ws.onclose = null; try { state.ws.close(); } catch (e) {} }
  if (!httpFallbackActive) setWsUi(false, '연결 시도 중...');
  let ws;
  try { ws = new WebSocket(url); }
  catch (e) { tryActivateHttpFallback(); return; }
  state.ws = ws;
  let wsOpened = false;
  ws.onopen = () => {
    wsOpened = true;
    httpFallbackActive = false;
    wsRetry = 0;
    state.wsConnected = true;
    state.backendActive = true;
    setWsUi(true, 'RPi 4 서버 연결됨 (백엔드 연산 활성)');
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
    }, 2000);
    addLog(`[네트워크] Raspberry Pi 4 서버(${url.split('?')[0]})에 연결되었습니다! (사용자 ID ${USER_ID.slice(0, 8)})`);
    ws.send(JSON.stringify({
      type: 'load_user_save',
      clientMeta: {
        idWasStored: USER_ID_WAS_STORED,
        hadLocalSave: saveSync.bootHadLocal,
        localHasProgress: hasMeaningfulProgress({ slots: state.charSlots }),
        ...getClientDeviceMeta()
      }
    }));
  };
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    const h = WS_HANDLERS[m && m.type];
    if (h) h(m);
  };
  ws.onclose = () => {
    if (state.ws !== ws) return;
    clearInterval(pingTimer);
    state.sensor.extJoyX = 0; state.sensor.extJoyY = 0;
    if (!wsOpened && !httpFallbackActive) {
      tryActivateHttpFallback();
    }
    if (!httpFallbackActive) {
      state.wsConnected = false;
      state.backendActive = false;
      saveSync.ready = false;
      if (saveSync.inFlight) markSaveFailed('서버 연결 끊김', false);
      setWsUi(false, wsOpened ? '재연결 대기...' : '서버 연결 실패 (재시도 중)');
      renderSaveStatus();
    }
    if (wsWanted) wsTimer = setTimeout(connectWs, Math.min(10000, 500 * 2 ** wsRetry++));
  };
  ws.onerror = () => {};
}
document.getElementById('btnConnectWs').addEventListener('click', () => { wsRetry = 0; connectWs(); });

setInterval(() => {
  if (lastExtInputMs && performance.now() - lastExtInputMs > 500) {
    state.sensor.extJoyX = 0; state.sensor.extJoyY = 0; lastExtInputMs = 0;
  }
}, 200);

let lastAutoSnap = '';
setInterval(() => {
  if (saveSync.halted || !isGameViewVisible() || state.gameOver) return;
  if (wsWanted && !saveSync.initialSyncDone) return;
  const p = state.player;
  const snap = `${state.zoneId}:${Math.round(p.x)}:${Math.round(p.y)}:${Math.round(p.hp)}:${Math.round(p.mp)}:${p.level}:${p.exp}:${p.gold}:${state.kills}`;
  if (lastAutoSnap && snap !== lastAutoSnap) {
    saveAllCharSlots();
  }
  lastAutoSnap = snap;
}, 3000);
