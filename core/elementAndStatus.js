// ============================================================================
// [core/elementAndStatus.js] 신비의 대륙 v2.1 — 1단계 시스템 기반 핵심 엔진
//  1. 플레이어 최대 레벨 확장 (Lv.30 -> Lv.35) 및 경험치·성장 곡선 테이블
//  2. 6대 속성(무·물·불·풀·강·독) 상성 배율(0.75배 / 1.25배) 및 속성 추가 데미지 연산 엔진
//  3. 상태이상 엔진: 기절(Stun), 녹광(Verdant Glow) — 중첩 불가, 면역, 도트, 스탯 감소
//  4. 칭호 소급 지급 및 퀘스트 연동 헬퍼
// ============================================================================

// ----------------------------------------------------------------------------
// 1. 플레이어 최대 레벨(Lv.35) 및 경험치·성장 곡선 테이블
// ----------------------------------------------------------------------------
const MAX_PLAYER_LEVEL_V21 = 35;

// Lv.1 ~ Lv.30은 기존 v2.0의 1.35배 누적 곡선과 100% 일치시켜 기존 세이브 호환성을 유지하고,
// Lv.31 ~ Lv.35 구간은 테크노리아 콘텐츠 확장에 맞춰 완만하게 상승하는 전용 성장 곡선(1.22배)을 적용합니다.
const PLAYER_EXP_TABLE = (() => {
  const table = { 1: 100 };
  let cur = 100;
  for (let lv = 2; lv <= 30; lv++) {
    cur = Math.round(cur * 1.35);
    table[lv] = cur;
  }
  for (let lv = 31; lv <= 34; lv++) {
    cur = Math.round(cur * 1.22);
    table[lv] = cur;
  }
  table[35] = 0; // 만렙 도달
  return table;
})();

function getExpToNextLevel(level) {
  const lv = Math.max(1, Math.min(MAX_PLAYER_LEVEL_V21, Math.floor(Number(level) || 1)));
  if (lv >= MAX_PLAYER_LEVEL_V21) return PLAYER_EXP_TABLE[34]; // UI 바 표기 안전용 상한값
  return PLAYER_EXP_TABLE[lv] || 100;
}

// 레벨업 시 기본 능력치 상승량 (Lv.2~30: 기존 성장 곡선, Lv.31~35: 테크노리아 확장 구간 강화 성장)
function getLevelUpStatGain(newLevel) {
  const lv = Math.max(2, Math.floor(Number(newLevel) || 2));
  if (lv >= 31) {
    return { hp: 42, atk: 9, def: 4, sp: 1 };
  }
  return { hp: 34, atk: 7, def: 3, sp: 1 };
}

// 특정 레벨 기준 누적 기본 스탯 계산 (클래스 전환 또는 구버전 세이브 폴백용)
function getCumulativeBaseStatsForLevel(classDef, level) {
  const c = classDef || { hp: 240, mp: 90, atk: 30, def: 14, spd: 205, crit: 0.18 };
  const lv = Math.max(1, Math.min(MAX_PLAYER_LEVEL_V21, Math.floor(Number(level) || 1)));
  let hp = c.hp;
  let atk = c.atk;
  let def = c.def;
  for (let i = 2; i <= lv; i++) {
    const gain = getLevelUpStatGain(i);
    hp += gain.hp;
    atk += gain.atk;
    def += gain.def;
  }
  return { hp, mp: c.mp, atk, def, spd: c.spd, crit: c.crit };
}

// ----------------------------------------------------------------------------
// 2. 6대 속성(무, 물, 불, 풀, 강, 독) 상성 테이블 & 속성 추가 데미지 연산 엔진
// ----------------------------------------------------------------------------
const ELEMENT_KEYS = ['none', 'water', 'fire', 'grass', 'steel', 'poison'];
const BONUS_ELEMENT_KEYS = ['water', 'fire', 'grass', 'steel', 'poison'];

const ELEMENTS = {
  none:   { id: 'none',   name: '무', icon: '⚪', color: '#cbd5e1', strongAgainst: [],                  weakAgainst: [] },
  water:  { id: 'water',  name: '물', icon: '💧', color: '#38bdf8', strongAgainst: ['fire'],            weakAgainst: ['grass'] },
  fire:   { id: 'fire',   name: '불', icon: '🔥', color: '#f97316', strongAgainst: ['grass'],           weakAgainst: ['water'] },
  grass:  { id: 'grass',  name: '풀', icon: '🌿', color: '#4ade80', strongAgainst: ['water'],           weakAgainst: ['fire', 'poison'] },
  steel:  { id: 'steel',  name: '강', icon: '⚙️', color: '#94a3b8', strongAgainst: ['poison'],          weakAgainst: ['steel'] },
  poison: { id: 'poison', name: '독', icon: '☠️', color: '#a855f7', strongAgainst: ['grass', 'poison'], weakAgainst: ['water', 'fire'] }
};

function normalizeElement(el) {
  const key = String(el || 'none').toLowerCase();
  return ELEMENTS[key] ? key : 'none';
}

function getElementInfo(el) {
  return ELEMENTS[normalizeElement(el)] || ELEMENTS.none;
}

function createEmptyElementBonus() {
  return { water: 0, fire: 0, grass: 0, steel: 0, poison: 0 };
}

// 상성 배율 계산 (공격 속성 -> 방어자 속성)
// - 방어자가 공격 속성에 대해 강점(strongAgainst)이면 0.75배 경감
// - 방어자가 공격 속성에 대해 약점(weakAgainst)이면 1.25배 증폭
// - 무속성이거나 상성 관계가 없으면 1.0배
function getElementMultiplier(attackElement, defenderElement) {
  const atkEl = normalizeElement(attackElement);
  const defEl = normalizeElement(defenderElement);
  if (atkEl === 'none' || defEl === 'none') return 1.0;

  const defInfo = ELEMENTS[defEl];
  if (!defInfo) return 1.0;
  if (defInfo.weakAgainst.includes(atkEl)) return 1.25;
  if (defInfo.strongAgainst.includes(atkEl)) return 0.75;
  return 1.0;
}

// 속성 상성 + 속성 추가 데미지 스탯 통합 연산
function calculateElementalDamage(baseDmg, attackElement = 'none', defenderElement = 'none', attackerElementBonusMap = null) {
  const safeBase = Math.max(1, Math.round(Number(baseDmg) || 1));
  const atkEl = normalizeElement(attackElement);
  const defEl = normalizeElement(defenderElement);
  const multiplier = getElementMultiplier(atkEl, defEl);

  let bonusRatio = 0;
  if (atkEl !== 'none' && attackerElementBonusMap && typeof attackerElementBonusMap === 'object') {
    const rawBonus = Number(attackerElementBonusMap[atkEl] || 0);
    if (Number.isFinite(rawBonus) && rawBonus > 0) {
      bonusRatio = rawBonus;
    }
  }

  const afterAffinity = safeBase * multiplier;
  const bonusDmg = Math.round(afterAffinity * bonusRatio);
  const finalDmg = Math.max(1, Math.round(afterAffinity + bonusDmg));
  const affinity = multiplier > 1 ? 'weak' : (multiplier < 1 ? 'resist' : 'neutral');

  return {
    finalDmg,
    baseDmg: safeBase,
    attackElement: atkEl,
    defenderElement: defEl,
    multiplier,
    bonusRatio,
    bonusDmg,
    affinity
  };
}

// ----------------------------------------------------------------------------
// 3. 상태이상 엔진: 기절(Stun), 녹광(Verdant Glow)
// ----------------------------------------------------------------------------
const STATUS_EFFECTS = {
  stun: {
    id: 'stun',
    name: '기절',
    icon: '💫',
    color: '#fde047',
    stackable: false,
    desc: '공격·이동·회복 아이템 사용 불가 (보스 및 강 속성 적 면역)'
  },
  verdant_glow: {
    id: 'verdant_glow',
    name: '녹광',
    icon: '☣️',
    color: '#4ade80',
    stackable: false,
    statPenaltyRatio: 0.05,
    dotIntervalSec: 2.0,
    dotAtkRatio: 0.10,
    desc: '체력 제외 모든 스탯 5% 감소 및 2초마다 원래 공격력의 10% 지속 피해 (보스는 공격력·방어력 5% 감소만 적용, 강·독 속성 적 면역)'
  }
};

function ensureStatusContainer(entity) {
  if (!entity || typeof entity !== 'object') return {};
  if (!entity.statusEffects || typeof entity.statusEffects !== 'object') {
    entity.statusEffects = {};
  }
  return entity.statusEffects;
}

function isEntityStunned(entity) {
  const st = entity && entity.statusEffects && entity.statusEffects.stun;
  return Boolean(st && st.remaining > 0);
}

function hasVerdantGlow(entity) {
  const st = entity && entity.statusEffects && entity.statusEffects.verdant_glow;
  return Boolean(st && st.remaining > 0);
}

function clearStatusEffects(entity) {
  if (!entity || typeof entity !== 'object') return;
  entity.statusEffects = {};
}

// 대상에게 상태이상을 부여할 수 있는지(면역·중첩 여부) 판정
function canApplyStatusEffect(target, statusId, isPlayer = false, options = {}) {
  if (!target || !STATUS_EFFECTS[statusId]) {
    return { allowed: false, reason: 'invalid' };
  }
  const container = ensureStatusContainer(target);

  // 중첩 부여 불가: 이미 동일 상태이상이 활성 중이면 무시
  if (container[statusId] && container[statusId].remaining > 0) {
    return { allowed: false, reason: 'already_active' };
  }

  const bypassImmunity = Boolean(options.bypassImmunity);
  if (!isPlayer && !bypassImmunity) {
    const targetEl = normalizeElement(target.element);
    if (statusId === 'stun') {
      if (target.isBoss || targetEl === 'steel') {
        return { allowed: false, reason: 'immune' };
      }
    } else if (statusId === 'verdant_glow') {
      if (targetEl === 'steel' || targetEl === 'poison') {
        return { allowed: false, reason: 'immune' };
      }
    }
  }

  return { allowed: true, reason: 'ok' };
}

// 상태이상 부여 실행
function applyStatusEffect(target, statusId, durationSec, isPlayer = false, options = {}) {
  const dur = Math.max(0.1, Number(durationSec) || 0);
  const check = canApplyStatusEffect(target, statusId, isPlayer, options);
  if (!check.allowed) {
    if (check.reason === 'immune' && !options.silent && typeof state !== 'undefined' && state.effects) {
      const cfg = STATUS_EFFECTS[statusId];
      state.effects.push({
        kind: 'dmg_text',
        x: target.x || 0,
        y: (target.y || 0) - 30,
        text: `🛡️ ${cfg.name} 면역`,
        color: '#94a3b8',
        ttl: 0.7
      });
    }
    return { applied: false, reason: check.reason };
  }

  const container = ensureStatusContainer(target);
  const entry = {
    id: statusId,
    remaining: dur,
    duration: dur,
    tickTimer: statusId === 'verdant_glow' ? STATUS_EFFECTS.verdant_glow.dotIntervalSec : 0
  };
  container[statusId] = entry;

  if (!options.silent && typeof state !== 'undefined') {
    const cfg = STATUS_EFFECTS[statusId];
    if (state.effects) {
      state.effects.push({
        kind: 'dmg_text',
        x: target.x || 0,
        y: (target.y || 0) - 34,
        text: `${cfg.icon} ${cfg.name}! (${dur.toFixed(dur % 1 === 0 ? 0 : 1)}초)`,
        color: cfg.color,
        ttl: 0.9
      });
    }
    if (typeof spawnParticles === 'function') {
      const cols = statusId === 'stun' ? ['#fde047', '#fbbf24', '#ffffff'] : ['#4ade80', '#22c55e', '#a3e635'];
      spawnParticles(target.x || 0, target.y || 0, 14, cols, 150, 4, 0.4);
    }
    if (typeof addLog === 'function') {
      const targetName = isPlayer ? (target.name || '플레이어') : (target.name || '적');
      addLog(`${cfg.icon} [상태이상: ${cfg.name}] ${targetName}에게 ${dur}초간 ${cfg.name} 상태이상이 부여되었습니다.`);
    }
  }

  return { applied: true, reason: 'ok', entry };
}

// 매 프레임 상태이상 지속 시간 및 녹광 2초 도트 데미지 처리
function tickStatusEffects(entity, dt, isPlayer = false, callbacks = {}) {
  if (!entity || !entity.statusEffects) return;
  const container = entity.statusEffects;
  const keys = Object.keys(container);
  for (const key of keys) {
    const st = container[key];
    if (!st || st.remaining <= 0) {
      delete container[key];
      continue;
    }

    st.remaining -= dt;

    // 녹광(Verdant Glow) 도트 데미지: 2초마다 원래 공격력 스탯 비례 10% 피해 (보스에게는 도트 미적용)
    if (key === 'verdant_glow' && (isPlayer || !entity.isBoss)) {
      st.tickTimer = (st.tickTimer ?? STATUS_EFFECTS.verdant_glow.dotIntervalSec) - dt;
      while (st.tickTimer <= 0 && st.remaining > -0.001) {
        st.tickTimer += STATUS_EFFECTS.verdant_glow.dotIntervalSec;
        const originalAtk = typeof callbacks.getOriginalAtk === 'function'
          ? Number(callbacks.getOriginalAtk(entity))
          : Number(entity.atk || 0);
        const dotDmg = Math.max(1, Math.round(Math.max(1, originalAtk) * STATUS_EFFECTS.verdant_glow.dotAtkRatio));
        if (typeof callbacks.onDotDamage === 'function') {
          callbacks.onDotDamage(entity, dotDmg, key);
        }
        // 도트 피해로 사망했다면 즉시 종료
        if ((entity.hp ?? 1) <= 0 || (!isPlayer && entity.alive === false)) {
          delete container[key];
          break;
        }
      }
    }

    if (st.remaining <= 0) {
      delete container[key];
    }
  }
}

// 몬스터의 상태이상(녹광 등)이 반영된 실시간 유효 스탯 반환
function getMonsterEffectiveStats(m) {
  if (!m) return { atk: 0, def: 0, spd: 0, element: 'none', stunned: false, verdantGlow: false };
  const stunned = isEntityStunned(m);
  const vg = hasVerdantGlow(m);
  const multAtkDef = vg ? (1 - STATUS_EFFECTS.verdant_glow.statPenaltyRatio) : 1.0;
  // 보스는 녹광 시 공격력·방어력 5% 감소만 적용 (이동속도 감소 및 도트 미적용)
  const multSpd = (vg && !m.isBoss) ? (1 - STATUS_EFFECTS.verdant_glow.statPenaltyRatio) : 1.0;
  return {
    atk: Math.max(1, Math.round(Number(m.atk || 0) * multAtkDef)),
    def: Math.max(0, Math.round(Number(m.def || 0) * multAtkDef)),
    spd: Math.max(0, Number(m.spd || 0) * multSpd),
    element: normalizeElement(m.element),
    stunned,
    verdantGlow: vg
  };
}

// ----------------------------------------------------------------------------
// 4. 칭호 시스템: 퀘스트 완료 연동 및 기존 세이브 소급 지급
// ----------------------------------------------------------------------------
const TITLE_UNLOCK_RULES = [
  { questId: 'main_6',       titleId: 'title_adventure_start' },
  { questId: 'main_20',      titleId: 'title_blue_sea_guardian' },
  { questId: 'technoria_12', titleId: 'title_technoria_archaeologist' }
];

function hasTitleOwned(titleId, inventory, equipment) {
  if (equipment && equipment.title && equipment.title.id === titleId) return true;
  if (Array.isArray(inventory) && inventory.some(i => i && i.id === titleId && Number(i.count || 0) >= 1)) {
    return true;
  }
  return false;
}

// 중복 없이 칭호 아이템을 인벤토리에 지급
function grantTitleIfMissing(titleId, inventory, equipment) {
  if (typeof ITEMS === 'undefined' || !ITEMS[titleId]) return false;
  if (!Array.isArray(inventory)) return false;
  if (hasTitleOwned(titleId, inventory, equipment)) return false;
  inventory.push({ ...ITEMS[titleId], count: 1 });
  return true;
}

// 기존 세이브 데이터 로드 시 퀘스트 완료 플래그를 검사하여 미지급 칭호를 소급 지급
function applyRetroactiveTitles(questStates, inventory, equipment) {
  const grantedIds = [];
  if (!questStates || typeof questStates !== 'object' || !Array.isArray(inventory)) {
    return grantedIds;
  }
  TITLE_UNLOCK_RULES.forEach(rule => {
    const qs = questStates[rule.questId];
    if (qs && qs.status === 'completed') {
      if (grantTitleIfMissing(rule.titleId, inventory, equipment)) {
        grantedIds.push(rule.titleId);
      }
    }
  });
  return grantedIds;
}
