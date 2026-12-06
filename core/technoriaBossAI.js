// ============================================================================
// [core/technoriaBossAI.js] 신비의 대륙 v2.1 — 테크노리아 보스 3종 전용 AI & 필드 기믹/장판 엔진
//  1. 헤모드론 퀸 (Lv.25, 강 속성) — 소환+보호막+흡혈, 초고속 돌진 흡혈, 은신+분신, 30% 영구 광폭화
//  2. 베놈 어보미네이션 (Lv.30, 독 속성) — 괴성+독 장판, 독 브레스+독 안개, 4/8회 낙하 포효+7.5초 대경직, 30% 광폭화
//  3. AGG-D0 + 오른팔/왼팔 (Lv.35/34, 강 속성, 이동 X) — 공유 체력바, 상시 낙석, 1페이즈 5패턴, 양팔 파괴 -> 2페이즈 광폭화 4패턴
//  - 보스 패턴 쿨타임 규칙: 모든 패턴은 "패턴이 종료될 때" 쿨타임을 다시 카운트합니다.
// ============================================================================

function _tbBounds() {
  return (typeof getZoneBounds === 'function') ? getZoneBounds(state.zones && state.zones[state.zoneId]) : { w: 900, h: 600 };
}

function ensureGroundHazards() {
  if (!Array.isArray(state.groundHazards)) state.groundHazards = [];
  return state.groundHazards;
}

function clearGroundHazards() {
  state.groundHazards = [];
}

// ----------------------------------------------------------------------------
// 1. 공통 필드 기믹 / 장판 / 경고 / 시한폭탄 / 레이저 업데이트 루프
// ----------------------------------------------------------------------------
function stepGroundHazards(worldDt, p) {
  const hazards = ensureGroundHazards();
  if (hazards.length === 0) return;
  const derived = getDerivedStats();

  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    if (h.zone && h.zone !== state.zoneId) {
      hazards.splice(i, 1);
      continue;
    }

    // 1) 경고 후 발동형 (독 장판, 낙석, 농축 녹광석, 지원 캡슐, 레이저, 어보미네이션 낙하)
    if (h.phase === 'warning') {
      h.timer -= worldDt;
      if (h.timer <= 0) {
        if (h.kind === 'toxic_puddle') {
          h.phase = 'active';
          h.timer = h.activeDuration || 5.0;
          h.tickTimer = 0.05;
        } else if (h.kind === 'falling_rock') {
          spawnParticles(h.x, h.y, 18, ['#94a3b8', '#f59e0b', '#ffffff'], 190, 5, 0.45);
          state.screenShake = Math.max(state.screenShake || 0, 7);
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.r + p.r) {
            const rockDmg = Math.max(1, Math.round(derived.maxHp * 0.10));
            applyBossDirectPercentDamage(rockDmg, '낙석', 'steel', '🪨 [낙석 직격!] 천장에서 떨어진 낙석에 맞았습니다!');
          }
          hazards.splice(i, 1);
          continue;
        } else if (h.kind === 'verdant_meteor') {
          spawnParticles(h.x, h.y, 26, ['#4ade80', '#22c55e', '#a3e635'], 220, 6, 0.55);
          state.screenShake = Math.max(state.screenShake || 0, 11);
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.r + p.r) {
            const hitDmg = Math.max(1, Math.round(derived.maxHp * 0.50));
            applyBossDirectPercentDamage(hitDmg, '거대 농축 녹광석', 'poison', '☢️ [녹광석 직격!] 거대 농축 녹광석에 맞아 큰 피해와 함께 5초간 기절했습니다!');
            if (typeof applyStatusEffect === 'function') applyStatusEffect(p, 'stun', 5.0, true);
          }
          h.phase = 'active';
          h.timer = 10.0;
          h.tickTimer = 0.25;
        } else if (h.kind === 'support_capsule') {
          spawnParticles(h.x, h.y, 24, ['#f59e0b', '#38bdf8', '#ffffff'], 210, 5, 0.5);
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.r + p.r) {
            const hitDmg = Math.max(1, Math.round(derived.maxHp * 0.30 + (h.bossAtk || 450) * 0.50));
            applyBossDirectPercentDamage(hitDmg, '지원 캡슐', 'steel', '📦 [지원 캡슐 직격!] 투하된 지원 캡슐에 맞았습니다!');
          }
          spawnAggD0Reinforcement(h.x, h.y);
          hazards.splice(i, 1);
          continue;
        } else if (h.kind === 'laser_beam') {
          h.phase = 'active';
          h.timer = 1.15;
          h.maxActiveTimer = 1.15;
          h.hitDone = false;
          state.screenShake = Math.max(state.screenShake || 0, 12);
          soundFX.play('heavy');
        } else {
          hazards.splice(i, 1);
          continue;
        }
      }
      continue;
    }

    // 2) 시한폭탄 (일반 공격으로 밀어내기 가능, AGG-D0 본체 충돌 시 10초 스턴 + 양팔 방어력 -50%)
    if (h.kind === 'time_bomb') {
      h.x = Math.max(44, Math.min(_tbBounds().w - 44, h.x + (h.vx || 0) * worldDt));
      h.y = Math.max(60, Math.min(_tbBounds().h - 60, h.y + (h.vy || 0) * worldDt));
      h.vx = (h.vx || 0) * Math.pow(0.08, worldDt);
      h.vy = (h.vy || 0) * Math.pow(0.08, worldDt);
      h.timer -= worldDt;

      // 본체(boss_agg_d0)와 충돌 시 즉시 기폭 -> 본체 10초 스턴 & 양팔 방어력 50% 감소
      const bossMain = state.monsters.find(m => m.id === 'boss_agg_d0' && m.zone === state.zoneId && m.alive);
      if (bossMain && Math.hypot(h.x - bossMain.x, h.y - bossMain.y) <= h.r + bossMain.r + 8) {
        spawnParticles(bossMain.x, bossMain.y, 40, ['#fde047', '#f97316', '#ffffff'], 280, 6, 0.7);
        state.screenShake = 16;
        if (typeof applyStatusEffect === 'function') {
          applyStatusEffect(bossMain, 'stun', 10.0, false, { bypassImmunity: true });
        }
        state.monsters.forEach(arm => {
          if (arm.bossPartOf === 'boss_agg_d0' && arm.alive) {
            arm.armDefDebuffTimer = 10.0;
          }
        });
        addLog('💥 [시한폭탄 본체 명중!] AGG-D0가 10초간 기절하며 양팔의 방어력이 50% 감소합니다!');
        hazards.splice(i, 1);
        continue;
      }

      if (h.timer <= 0) {
        spawnParticles(h.x, h.y, 32, ['#ef4444', '#f97316', '#fde047'], 260, 6, 0.6);
        state.screenShake = Math.max(state.screenShake || 0, 12);
        if (Math.hypot(p.x - h.x, p.y - h.y) <= (h.explodeR || 85) + p.r) {
          const bDmg = Math.max(1, Math.round(derived.maxHp * 0.50));
          applyBossDirectPercentDamage(bDmg, 'AGG-D0 시한폭탄', 'steel', '💣 [시한폭탄 폭발!] 폭발에 휘말려 최대 체력의 50% 피해를 입었습니다!');
        }
        hazards.splice(i, 1);
        continue;
      }
      continue;
    }

    // 3) 활성 상태 장판 / 안개 / 농축 녹광석 / 레이저 빔
    h.timer -= worldDt;
    if (h.kind === 'laser_beam') {
      if (!h.hitDone) {
        const distToSeg = pointToSegmentDist(p.x, p.y, h.x1, h.y1, h.x2, h.y2);
        if (distToSeg <= (h.width || 16) * 0.5 + p.r) {
          h.hitDone = true;
          const pctDmg = Math.round(derived.maxHp * (h.maxHpRatio || 0.15));
          const atkDmg = Math.round((h.bossAtk || 450) * (h.atkRatio || 0.50));
          applyBossDirectPercentDamage(pctDmg + atkDmg, 'AGG-D0 레이저', h.element || 'steel', `⚡ [AGG-D0 레이저 피격!] 고출력 레이저에 ${pctDmg + atkDmg} 피해를 입었습니다!`);
          if (h.applyVerdantGlow && typeof applyStatusEffect === 'function') {
            applyStatusEffect(p, 'verdant_glow', 10.0, true);
          }
        }
      }
    } else if (h.kind === 'toxic_puddle' || h.kind === 'poison_mist' || h.kind === 'verdant_meteor') {
      h.tickTimer = (h.tickTimer ?? 0.5) - worldDt;
      if (h.tickTimer <= 0) {
        h.tickTimer = h.tickInterval || 0.5;
        if (Math.hypot(p.x - h.x, p.y - h.y) <= h.r + p.r) {
          let tickDmg = 1;
          if (h.kind === 'toxic_puddle') {
            tickDmg = Math.max(1, Math.round(derived.def * 0.25));
          } else if (h.kind === 'poison_mist') {
            tickDmg = Math.max(1, Math.round(derived.def * 0.05));
          } else if (h.kind === 'verdant_meteor') {
            tickDmg = Math.max(1, Math.round((h.bossAtk || 500) * 0.10));
          }
          p.hp = Math.max(0, p.hp - tickDmg);
          state.effects.push({ kind: 'dmg_text', x: p.x, y: p.y - 24, text: `☣️-${tickDmg}`, color: '#4ade80', ttl: 0.5 });
          const vgChance = h.vgChance ?? 0.05;
          const vgDur = h.vgDuration ?? 10.0;
          if (Math.random() < vgChance && typeof applyStatusEffect === 'function') {
            applyStatusEffect(p, 'verdant_glow', vgDur, true);
          }
          if (p.hp <= 0) triggerPlayerDeath();
        }
      }
    }

    if (h.timer <= 0) {
      hazards.splice(i, 1);
    }
  }
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// 최대 체력 비례 등 특수 보스 기믹 피해 적용 (무적 시간 및 AGG-D0 방어막 존중)
function applyBossDirectPercentDamage(rawDmg, srcName, attackElement = 'none', logMsg = null) {
  const p = state.player;
  const derived = getDerivedStats();
  if (p.invulnTimer > 0) return;
  const elemRes = (typeof calculateElementalDamage === 'function')
    ? calculateElementalDamage(rawDmg, attackElement, derived.playerElement || 'none', null)
    : { finalDmg: rawDmg };
  let dmg = Math.max(1, elemRes.finalDmg);
  if (derived.hasAggd0Armor && (p.shieldHp || 0) > 0) {
    const abs = Math.min(p.shieldHp, dmg);
    p.shieldHp = Math.max(0, p.shieldHp - abs);
    dmg = Math.max(0, dmg - abs);
    if (p.shieldHp <= 0) {
      p.shieldRegenTimer = 20.0;
      addLog('🛡️ [방어막 파괴!] AGG-D0 리인포스드 아머의 방어막이 파괴되었습니다. (20초 후 재생성)');
    }
  }
  p.hp = Math.max(0, p.hp - dmg);
  p.invulnTimer = 3.0;
  p.hitFlash = 0.22;
  state.screenShake = Math.max(state.screenShake || 0, 12);
  state.effects.push({ kind: 'dmg_text', x: p.x, y: p.y - 26, text: `❗-${dmg}`, color: '#f43f5e', ttl: 0.7 });
  if (logMsg) addLog(logMsg);
  if (p.hp <= 0) triggerPlayerDeath();
}

// 플레이어 근접 공격이 시한폭탄을 넉백시키는 헬퍼
function knockbackTimeBombsFromAttack(originX, originY, radius) {
  const hazards = ensureGroundHazards();
  hazards.forEach(h => {
    if (h.kind !== 'time_bomb' || h.zone !== state.zoneId) return;
    const dist = Math.hypot(h.x - originX, h.y - originY);
    if (dist <= radius + h.r + 16) {
      const nx = (h.x - originX) / Math.max(1, dist);
      const ny = (h.y - originY) / Math.max(1, dist);
      h.vx = nx * 520;
      h.vy = ny * 520;
      spawnParticles(h.x, h.y, 10, ['#fde047', '#38bdf8'], 160, 4, 0.3);
      state.effects.push({ kind: 'dmg_text', x: h.x, y: h.y - 16, text: '💥폭탄 넉백!', color: '#fde047', ttl: 0.5 });
    }
  });
}

// ----------------------------------------------------------------------------
// 2. 보스 1: 고대의 기술을 흡수하고 자란 헤모드론 퀸 (Lv.25, 강 속성)
// ----------------------------------------------------------------------------
function stepHemodroneBossAI(m, p, worldDt) {
  const mEff = (typeof getMonsterEffectiveStats === 'function') ? getMonsterEffectiveStats(m) : { atk: m.atk, def: m.def, spd: m.spd };

  // 체력 30% 미만 시 영구 광폭화 (공격력 +25%, 이동속도 +25%, 회복되어도 해제 X)
  if (!m.enraged && m.hp > 0 && (m.hp / m.maxHp) < 0.30) {
    m.enraged = true;
    m.atk = Math.round(m.atk * 1.25);
    m.spd = Math.round(m.spd * 1.25);
    state.screenShake = 18;
    spawnParticles(m.x, m.y, 50, ['#f43f5e', '#fde047', '#ffffff'], 300, 6, 0.8);
    addLog('🔥 [헤모드론 퀸 광폭화!] 공격력과 이동속도가 25% 영구 증가하며 패턴 주기가 7초로 단축됩니다!');
  }

  // 소환수 보호막 무적 유지 체크
  if (m.summonShieldActive) {
    const aliveSummons = state.monsters.filter(s => s.zone === state.zoneId && s.alive && s.summonedBy === m.id);
    if (aliveSummons.length === 0) {
      m.summonShieldActive = false;
      m.invincible = false;
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
      addLog('🛡️ [헤모드론 퀸 보호막 해제!] 소환된 메카닉 모스키토를 모두 처치하여 보호막이 깨졌습니다!');
    }
  }

  // 은신/분신 유지 타이머
  if ((m.clonePhaseTimer || 0) > 0) {
    m.clonePhaseTimer -= worldDt;
    if (m.clonePhaseTimer <= 0) {
      m.stealthed = false;
      state.monsters = state.monsters.filter(s => !(s.isCloneOf === m.id));
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
    }
  }

  const dist = Math.hypot(p.x - m.x, p.y - m.y);
  const curSpd = mEff.spd;
  if (m.patternCd == null) m.patternCd = 5.0;

  if (m.state === 'IDLE') {
    m.animPhase += worldDt * 3.0;
    if (dist < 640) m.state = 'CHASE';
    return false;
  }

  if (m.state === 'CHASE') {
    m.animPhase += worldDt * 5.8;
    if (!m.summonShieldActive && !(m.clonePhaseTimer > 0)) {
      m.patternCd -= worldDt;
    }

    if (!m.summonShieldActive && !(m.clonePhaseTimer > 0) && m.patternCd <= 0) {
      const roll = Math.random();
      if (roll < 0.34) {
        // 패턴 1: 보호막(무적) + 메카닉 모스키토(Lv.25) 10마리(광폭화 12마리) 소환
        m.summonShieldActive = true;
        m.invincible = true;
        const count = m.enraged ? 12 : 10;
        for (let i = 0; i < count; i++) {
          const ang = (Math.PI * 2 * i) / count;
          const sx = Math.max(80, Math.min(_tbBounds().w - 80, m.x + Math.cos(ang) * 115));
          const sy = Math.max(95, Math.min(_tbBounds().h - 95, m.y + Math.sin(ang) * 115));
          state.monsters.push({
            id: `hemo_sum_${Date.now()}_${i}`,
            name: '소환된 메카닉 모스키토',
            kind: 'mech_mosquito',
            faction: 'technoria_mech',
            zone: state.zoneId,
            x: sx, y: sy, sx, sy, vx: 0, vy: 0,
            lv: 25, hp: 1585, maxHp: 1585, atk: 258, def: 108, spd: 142,
            exp: 0, gold: 0, element: 'steel', statusEffects: {},
            noReward: true, drop: null, bonusDrops: [],
            summonedBy: m.id, lifestealToBossRatio: m.enraged ? 5.0 : 1.0,
            r: 18, animPhase: i * 0.5, state: 'CHASE', timer: 0, alive: true, flash: 0, isBoss: false
          });
        }
        spawnParticles(m.x, m.y, 35, ['#38bdf8', '#f43f5e', '#ffffff'], 230, 5, 0.55);
        addLog(`🦟 [헤모드론 퀸 소환!] 보호막을 전개하고 메카닉 모스키토 ${count}마리를 소환했습니다! 소환수를 모두 처치해야 무적이 해제됩니다.`);
        return false;
      } else if (roll < 0.67) {
        // 패턴 2: 1초 대기 후 초고속 돌진 (피격 시 강한 넉백 + 피해량 250% 흡혈)
        m.state = 'HEMO_CHARGE_DASH';
        m.timer = 1.0;
        lockBossDashTarget(m, p.x, p.y);
        addLog('⚡ [헤모드론 퀸 초고속 돌진 준비!] 1초 후 플레이어를 향해 초고속 돌진합니다!');
        return false;
      } else {
        // 패턴 3: 분신 2체(광폭화 3체) 생성 & 본체 위치 교란 (본체는 희미해지지 않으며, 분신과 완전 동일 크기/외형으로 섞임. 20초 후 소멸, 분신 처치 시 보스 최대 체력 5%/10% 회복)
        m.stealthed = false;
        m.clonePhaseTimer = 20.0;
        const cloneCount = m.enraged ? 3 : 2;
        const totalSlots = cloneCount + 1;
        const baseAng = Math.random() * Math.PI * 2;
        const slots = [];
        for (let i = 0; i < totalSlots; i++) {
          const ang = baseAng + (Math.PI * 2 * i) / totalSlots;
          slots.push({
            x: Math.max(110, Math.min(_tbBounds().w - 110, _tbBounds().w / 2 + Math.cos(ang) * 210)),
            y: Math.max(120, Math.min(_tbBounds().h - 120, _tbBounds().h / 2 + Math.sin(ang) * 180))
          });
        }
        // 피셔-예이츠 셔플로 본체와 분신 위치를 무작위 배치
        for (let i = slots.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [slots[i], slots[j]] = [slots[j], slots[i]];
        }
        spawnParticles(m.x, m.y, 26, ['#f43f5e', '#38bdf8', '#0f172a'], 220, 5, 0.5);
        m.x = slots[0].x;
        m.y = slots[0].y;
        spawnParticles(m.x, m.y, 22, ['#f43f5e', '#38bdf8', '#0f172a'], 190, 5, 0.45);
        for (let i = 0; i < cloneCount; i++) {
          const cx = slots[i + 1].x;
          const cy = slots[i + 1].y;
          spawnParticles(cx, cy, 22, ['#f43f5e', '#38bdf8', '#0f172a'], 190, 5, 0.45);
          state.monsters.push({
            id: `hemo_clone_${Date.now()}_${i}`,
            name: m.name,
            kind: 'boss_hemodrone',
            faction: 'technoria_mech',
            zone: state.zoneId,
            x: cx, y: cy, sx: cx, sy: cy, vx: 0, vy: 0,
            lv: m.lv, hp: 4500, maxHp: 4500, atk: 320, def: 150, spd: 134,
            exp: 0, gold: 0, element: 'steel', statusEffects: {},
            noReward: true, drop: null, bonusDrops: [],
            isCloneOf: m.id, matchBossSize: true, cloneHealRatio: m.enraged ? 0.10 : 0.05,
            blinkTimer: 5.0, darkBlinkTimer: 0,
            r: m.r || 38, animPhase: i, state: 'CHASE', timer: 0, alive: true, flash: 0, isBoss: false
          });
        }
        addLog(`🌫️ [헤모드론 퀸 분신 교란!] 본체와 똑같은 크기의 분신 ${cloneCount}체가 출현했습니다! (5초마다 검은빛으로 미세하게 점멸하는 분신을 피하세요)`);
        return false;
      }
    }

    if (dist <= 96) {
      m.state = 'TELEGRAPH';
      m.timer = 0.58;
    } else {
      const dx = (p.x - m.x) / Math.max(1, dist);
      const dy = (p.y - m.y) / Math.max(1, dist);
      m.x = Math.max(48, Math.min(_tbBounds().w - 48, m.x + dx * curSpd * worldDt));
      m.y = Math.max(48, Math.min(_tbBounds().h - 48, m.y + dy * curSpd * worldDt));
    }
    return false;
  }

  if (m.state === 'HEMO_CHARGE_DASH') {
    m.timer -= worldDt;
    if (m.timer > 0.25) lockBossDashTarget(m, p.x, p.y);
    if (m.timer <= 0) {
      m.state = 'HEMO_DASHING';
      m.timer = 0.44;
      m.dashHit = false;
      soundFX.play('heavy');
    }
    return false;
  }

  if (m.state === 'HEMO_DASHING') {
    m.timer -= worldDt;
    const dashSpd = 840;
    m.x = Math.max(48, Math.min(_tbBounds().w - 48, m.x + (m.dashDirX || 1) * dashSpd * worldDt));
    m.y = Math.max(48, Math.min(_tbBounds().h - 48, m.y + (m.dashDirY || 0) * dashSpd * worldDt));
    if (!m.dashHit && Math.hypot(p.x - m.x, p.y - m.y) <= m.r + p.r + 14) {
      m.dashHit = true;
      const beforeHp = p.hp;
      applyEnemyDamageToPlayer(Math.round(mEff.atk * 1.45), m.name, m.lv, true, '🩸 [헤모드론 퀸 돌진 직격!] 강한 넉백과 함께 체력을 흡수당했습니다!', 'steel');
      const dealt = Math.max(0, beforeHp - p.hp);
      if (dealt > 0) {
        const heal = Math.round(dealt * 2.5);
        m.hp = Math.min(m.maxHp, m.hp + heal);
        state.effects.push({ kind: 'dmg_text', x: m.x, y: m.y - 34, text: `🩸+${heal}`, color: '#fb7185', ttl: 0.8 });
      }
      // 강한 넉백
      p.x = Math.max(40, Math.min(_tbBounds().w - 40, p.x + (m.dashDirX || 1) * 75));
      p.y = Math.max(40, Math.min(_tbBounds().h - 40, p.y + (m.dashDirY || 0) * 75));
    }
    if (m.timer <= 0) {
      m.state = 'CHASE';
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
    }
    return false;
  }

  if (m.state === 'TELEGRAPH') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'ATTACK';
      m.timer = 0.26;
      state.effects.push({ kind: 'enemy_aoe', x: m.x, y: m.y, r: 112, ttl: 0.28, maxTtl: 0.28 });
      if (Math.hypot(p.x - m.x, p.y - m.y) <= 112 + p.r) {
        applyEnemyDamageToPlayer(mEff.atk, m.name, m.lv, true, null, 'steel');
      }
    }
    return false;
  }

  if (m.state === 'ATTACK') {
    m.timer -= worldDt;
    if (m.timer <= 0) m.state = 'CHASE';
    return false;
  }

  return false;
}

// ----------------------------------------------------------------------------
// 3. 보스 2: 베놈 어보미네이션 (Lv.30, 독 속성)
// ----------------------------------------------------------------------------
function stepAbominationBossAI(m, p, worldDt) {
  const mEff = (typeof getMonsterEffectiveStats === 'function') ? getMonsterEffectiveStats(m) : { atk: m.atk, def: m.def, spd: m.spd };

  // 체력 30% 미만 광폭화 (공격력·방어력 +25%)
  if (!m.enraged && m.hp > 0 && (m.hp / m.maxHp) < 0.30) {
    m.enraged = true;
    m.atk = Math.round(m.atk * 1.25);
    m.def = Math.round(m.def * 1.25);
    state.screenShake = 20;
    spawnParticles(m.x, m.y, 55, ['#4ade80', '#a855f7', '#ffffff'], 310, 6, 0.85);
    addLog('☢️ [베놈 어보미네이션 광폭화!] 공격력과 방어력이 25% 증가하며 패턴 주기가 7초로 단축됩니다!');
  }

  // 임시 방어력 감소 배율 초기화 (괴성 -70%, 브레스 -50%, 착지 후 대경직 -75%)
  m.tempDefMult = 1.0;
  if (m.state === 'ABOM_SCREAM') m.tempDefMult = 0.30;
  else if (m.state === 'ABOM_BREATH') m.tempDefMult = 0.50;
  else if (m.state === 'ABOM_GROGGY') m.tempDefMult = 0.25;

  const dist = Math.hypot(p.x - m.x, p.y - m.y);
  if (m.patternCd == null) m.patternCd = 5.0;

  if (m.state === 'IDLE') {
    m.animPhase += worldDt * 2.8;
    if (dist < 640) m.state = 'CHASE';
    return false;
  }

  if (m.state === 'CHASE') {
    m.animPhase += worldDt * 5.2;
    m.patternCd -= worldDt;
    if (m.patternCd <= 0) {
      const roll = Math.random();
      if (roll < 0.34) {
        // 패턴 1: 1초 정지 -> 3초 괴성 -> 독 장판 3개(광폭화 5개)
        m.state = 'ABOM_SCREAM_WINDUP';
        m.timer = 1.0;
        addLog('🗣️ [베놈 어보미네이션 괴성 준비!] 1초 후 기괴한 비명과 독 장판이 생성됩니다!');
      } else if (roll < 0.67) {
        // 패턴 2: 1초 조준 -> 3초 독 브레스 -> 5초 독 안개
        m.state = 'ABOM_BREATH_AIM';
        m.timer = 1.0;
        m.aimAng = Math.atan2(p.y - m.y, p.x - m.x);
        addLog('☣️ [베놈 어보미네이션 독 브레스 조준!] 1초 후 전방에 독 브레스를 방출합니다!');
      } else {
        // 패턴 3: 은신 후 5회(광폭화 10회) 낙하 착지 포효 (정중앙 -> 좌상 -> 우상 -> 우하 -> 좌하 순) -> 7.5초 기절 & 방어력 -75%
        m.state = 'ABOM_LEAP_WARN';
        m.stealthed = true;
        m.leapsTotal = m.enraged ? 10 : 5;
        m.leapIdx = 0;
        const leapPoints = [
          { x: _tbBounds().w * 0.50, y: _tbBounds().h * 0.50 },
          { x: _tbBounds().w * 0.22, y: _tbBounds().h * 0.25 },
          { x: _tbBounds().w * 0.78, y: _tbBounds().h * 0.25 },
          { x: _tbBounds().w * 0.78, y: _tbBounds().h * 0.75 },
          { x: _tbBounds().w * 0.22, y: _tbBounds().h * 0.75 }
        ];
        const pt = m.enraged ? leapPoints[Math.floor(Math.random() * 5)] : leapPoints[0];
        m.leapTargetX = pt.x;
        m.leapTargetY = pt.y;
        m.timer = 2.0;
        addLog(`💥 [베놈 어보미네이션 낙하 포효!] 모습을 감추고 총 ${m.leapsTotal}회 낙하 착지를 시작합니다!`);
      }
      return false;
    }

    if (dist <= 102) {
      m.state = 'TELEGRAPH';
      m.timer = 0.62;
    } else {
      const dx = (p.x - m.x) / Math.max(1, dist);
      const dy = (p.y - m.y) / Math.max(1, dist);
      m.x = Math.max(52, Math.min(_tbBounds().w - 52, m.x + dx * mEff.spd * worldDt));
      m.y = Math.max(52, Math.min(_tbBounds().h - 52, m.y + dy * mEff.spd * worldDt));
    }
    return false;
  }

  if (m.state === 'ABOM_SCREAM_WINDUP') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'ABOM_SCREAM';
      m.timer = 3.0;
      m.screamHit = false;
      state.screenShake = 14;
    }
    return false;
  }

  if (m.state === 'ABOM_SCREAM') {
    m.timer -= worldDt;
    if (!m.screamHit && Math.hypot(p.x - m.x, p.y - m.y) <= 185 + p.r) {
      m.screamHit = true;
      applyEnemyDamageToPlayer(Math.round(mEff.atk * 1.15), m.name, m.lv, true, '🗣️ [괴성 직격!] 강한 넉백과 함께 3초간 기절했습니다!', 'poison');
      if (typeof applyStatusEffect === 'function') applyStatusEffect(p, 'stun', 3.0, true);
      const nx = (p.x - m.x) / Math.max(1, Math.hypot(p.x - m.x, p.y - m.y));
      const ny = (p.y - m.y) / Math.max(1, Math.hypot(p.x - m.x, p.y - m.y));
      p.x = Math.max(40, Math.min(_tbBounds().w - 40, p.x + nx * 85));
      p.y = Math.max(40, Math.min(_tbBounds().h - 40, p.y + ny * 85));
    }
    if (m.timer <= 0) {
      const puddleCount = m.enraged ? 5 : 3;
      const hazards = ensureGroundHazards();
      for (let i = 0; i < puddleCount; i++) {
        hazards.push({
          kind: 'toxic_puddle', phase: 'warning', zone: state.zoneId,
          x: 140 + Math.random() * (_tbBounds().w - 280), y: 120 + Math.random() * (_tbBounds().h - 240),
          r: 62, timer: 3.0, activeDuration: 5.0, tickInterval: 0.5, vgChance: 0.05, vgDuration: 10.0
        });
      }
      m.state = 'CHASE';
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
    }
    return false;
  }

  if (m.state === 'ABOM_BREATH_AIM') {
    m.timer -= worldDt;
    m.aimAng = Math.atan2(p.y - m.y, p.x - m.x);
    if (m.timer <= 0) {
      m.state = 'ABOM_BREATH';
      m.timer = 3.0;
      m.breathTick = 0.25;
    }
    return false;
  }

  if (m.state === 'ABOM_BREATH') {
    m.timer -= worldDt;
    m.breathTick -= worldDt;
    if (m.breathTick <= 0) {
      m.breathTick = 0.40;
      const dx = p.x - m.x;
      const dy = p.y - m.y;
      const pDist = Math.hypot(dx, dy);
      let angDiff = Math.atan2(dy, dx) - (m.aimAng || 0);
      while (angDiff > Math.PI) angDiff -= Math.PI * 2;
      while (angDiff < -Math.PI) angDiff += Math.PI * 2;
      if (pDist <= 340 + p.r && Math.abs(angDiff) <= 0.38) {
        applyEnemyDamageToPlayer(Math.round(mEff.atk * 0.9), m.name, m.lv, true, '☣️ [독 브레스 피격!]', 'poison');
      }
    }
    if (m.timer <= 0) {
      const mx = Math.max(90, Math.min(_tbBounds().w - 90, m.x + Math.cos(m.aimAng) * 140));
      const my = Math.max(90, Math.min(_tbBounds().h - 90, m.y + Math.sin(m.aimAng) * 140));
      ensureGroundHazards().push({
        kind: 'poison_mist', phase: 'active', zone: state.zoneId,
        x: mx, y: my, r: 95, timer: 5.0, tickTimer: 0.2, tickInterval: 1.0, vgChance: 0.10, vgDuration: 5.0
      });
      m.state = 'CHASE';
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
    }
    return false;
  }

  if (m.state === 'ABOM_LEAP_WARN') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.x = m.leapTargetX;
      m.y = m.leapTargetY;
      state.screenShake = 15;
      spawnParticles(m.x, m.y, 32, ['#ef4444', '#4ade80', '#ffffff'], 240, 6, 0.55);
      const derived = getDerivedStats();
      if (Math.hypot(p.x - m.x, p.y - m.y) <= 263 + p.r) {
        applyBossDirectPercentDamage(Math.round(derived.maxHp * 0.50), m.name, 'poison', '💥 [낙하 포효 직격!] 최대 체력 50% 피해 및 5초 기절!');
        if (typeof applyStatusEffect === 'function') applyStatusEffect(p, 'stun', 5.0, true);
      }
      m.leapIdx += 1;
      if (m.leapIdx < m.leapsTotal) {
        const leapPoints = [
          { x: _tbBounds().w * 0.50, y: _tbBounds().h * 0.50 },
          { x: _tbBounds().w * 0.22, y: _tbBounds().h * 0.25 },
          { x: _tbBounds().w * 0.78, y: _tbBounds().h * 0.25 },
          { x: _tbBounds().w * 0.78, y: _tbBounds().h * 0.75 },
          { x: _tbBounds().w * 0.22, y: _tbBounds().h * 0.75 }
        ];
        const nextPt = m.enraged ? leapPoints[Math.floor(Math.random() * 5)] : leapPoints[m.leapIdx % 5];
        m.leapTargetX = nextPt.x;
        m.leapTargetY = nextPt.y;
        m.timer = 2.0;
      } else {
        m.stealthed = false;
        m.state = 'ABOM_GROGGY';
        m.timer = 7.5;
        addLog('💫 [베놈 어보미네이션 대경직!] 7.5초간 기절 상태에 빠지며 방어력이 75% 감소합니다!');
      }
    }
    return false;
  }

  if (m.state === 'ABOM_GROGGY') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'CHASE';
      m.patternCd = m.enraged ? 7.0 : 10.0; // 패턴 종료 시 재카운트
    }
    return true;
  }

  if (m.state === 'TELEGRAPH') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'ATTACK';
      m.timer = 0.28;
      state.effects.push({ kind: 'enemy_aoe', x: m.x, y: m.y, r: 120, ttl: 0.3, maxTtl: 0.3 });
      if (Math.hypot(p.x - m.x, p.y - m.y) <= 120 + p.r) {
        applyEnemyDamageToPlayer(mEff.atk, m.name, m.lv, true, null, 'poison');
      }
    }
    return false;
  }

  if (m.state === 'ATTACK') {
    m.timer -= worldDt;
    if (m.timer <= 0) m.state = 'CHASE';
    return false;
  }

  return false;
}

// ----------------------------------------------------------------------------
// 4. 보스 3: 테크노리아를 수호하는 고대의 거대 골렘 AGG-D0 + 오른팔/왼팔 (Lv.35/34, 강 속성, 이동 X)
// ----------------------------------------------------------------------------
function spawnAggD0Reinforcement(x, y) {
  const picks = [
    { name: '증원 AGG-D1', kind: 'agg_d1', lv: 31, hp: 4175, atk: 410, def: 168, spd: 105 },
    { name: '증원 AGG-D2', kind: 'agg_d2', lv: 32, hp: 4895, atk: 441, def: 184, spd: 108 },
    { name: '증원 AGG-D3', kind: 'agg_d3', lv: 33, hp: 5615, atk: 471, def: 200, spd: 112 }
  ];
  const tpl = picks[Math.floor(Math.random() * picks.length)];
  state.monsters.push({
    id: `agg_reinf_${Date.now()}_${Math.floor(Math.random() * 999)}`,
    ...tpl,
    maxHp: tpl.hp,
    faction: 'technoria_golem',
    zone: state.zoneId,
    x, y, sx: x, sy: y, vx: 0, vy: 0,
    exp: 0, gold: 0, element: 'steel', statusEffects: {},
    noReward: true, drop: null, bonusDrops: [],
    r: 24, animPhase: Math.random() * 3, state: 'CHASE', timer: 0, alive: true, flash: 0, isBoss: false
  });
}

function stepAggD0BossAI(m, p, worldDt) {
  const mEff = (typeof getMonsterEffectiveStats === 'function') ? getMonsterEffectiveStats(m) : { atk: m.atk, def: m.def, spd: 0 };
  const leftArm = state.monsters.find(a => a.id === 'boss_agg_d0_left_arm' && a.zone === state.zoneId);
  const rightArm = state.monsters.find(a => a.id === 'boss_agg_d0_right_arm' && a.zone === state.zoneId);
  const leftAlive = Boolean(leftArm && leftArm.alive);
  const rightAlive = Boolean(rightArm && rightArm.alive);

  // 양팔 임시 방어력 디버프 감소 처리
  [leftArm, rightArm].forEach(arm => {
    if (arm && (arm.armDefDebuffTimer || 0) > 0) {
      arm.armDefDebuffTimer = Math.max(0, arm.armDefDebuffTimer - worldDt);
      arm.tempDefMult = arm.armDefDebuffTimer > 0 ? 0.50 : 1.0;
    } else if (arm) {
      arm.tempDefMult = 1.0;
    }
  });

  // 양팔이 모두 파괴되면 즉시 2페이즈 + 광폭화 돌입 (공격력/방어력 +50% 영구 증가, 본체 무적 해제)
  if ((m.phase || 1) === 1 && !leftAlive && !rightAlive) {
    m.phase = 2;
    m.enraged = true;
    m.invincible = false;
    m.atk = Math.round(m.atk * 1.50);
    m.def = Math.round(m.def * 1.50);
    m.patternCd = 4.5;
    state.screenShake = 24;
    spawnParticles(m.x, m.y, 70, ['#ef4444', '#f59e0b', '#38bdf8', '#ffffff'], 340, 7, 0.9);
    addLog('🔥 [AGG-D0 2페이즈 & 광폭화 돌입!] 양팔이 모두 파괴되어 본체 무적 보호막이 해제되고 공격력·방어력이 50% 증가합니다!');
  }

  // 맵 상시 기믹: 낙석 (12초마다 5개, 광폭화 시 7.5초마다 7~10개, 3초 경고)
  m.rockTimer = (m.rockTimer ?? 10.0) - worldDt;
  if (m.rockTimer <= 0) {
    m.rockTimer = m.enraged ? 7.5 : 12.0;
    const rockCount = m.enraged ? (7 + Math.floor(Math.random() * 4)) : 5;
    const hazards = ensureGroundHazards();
    for (let i = 0; i < rockCount; i++) {
      hazards.push({
        kind: 'falling_rock', phase: 'warning', zone: state.zoneId,
        x: 90 + Math.random() * (_tbBounds().w - 180), y: 170 + Math.random() * (_tbBounds().h - 260),
        r: 38, timer: 3.0, maxTimer: 3.0
      });
    }
  }

  // 임시 대경직 방어력 감소 처리
  m.tempDefMult = (m.state === 'AGGD0_GROGGY') ? 0.50 : 1.0;

  if (m.state === 'AGGD0_GROGGY') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'IDLE';
      m.patternCd = (m.phase === 2) ? 7.5 : 10.0;
    }
    return true;
  }

  // 2페이즈 긴급 과부하 보호막 (15초 내 공격력 1000% 파괴 시 7.5초 대경직+방감 50%, 실패 시 최대 체력 25% 회복)
  if (m.state === 'AGGD0_OVERLOAD_SHIELD') {
    m.timer -= worldDt;
    if ((m.overloadShieldHp || 0) <= 0) {
      m.state = 'AGGD0_GROGGY';
      m.timer = 7.5;
      addLog('💥 [과부하 보호막 파괴 성공!] AGG-D0가 7.5초간 대경직 상태에 빠지며 방어력이 50% 감소합니다!');
      return true;
    }
    if (m.timer <= 0) {
      const healAmt = Math.round(m.maxHp * 0.25);
      m.hp = Math.min(m.maxHp, m.hp + healAmt);
      m.overloadShieldHp = 0;
      m.state = 'IDLE';
      m.patternCd = 7.5;
      addLog(`⚡ [동력원 긴급 복구 완료!] 보호막 파괴에 실패해 AGG-D0가 체력을 ${healAmt} 회복했습니다!`);
    }
    return false;
  }

  // 2페이즈 원형 지그재그 탄막 1초 예고
  if (m.state === 'AGGD0_SCRAP_WARN') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      m.state = 'AGGD0_SCRAP_BARRAGE';
      m.timer = 7.5;
      m.barrageTick = 0;
      m.barrageWave = 0;
      soundFX.play('heavy');
    }
    return false;
  }

  // 2페이즈 원형 고철 지그재그 탄막 난사 (7.5초간 360도 엇갈림 웨이브)
  if (m.state === 'AGGD0_SCRAP_BARRAGE') {
    m.timer -= worldDt;
    m.barrageTick = (m.barrageTick ?? 0) - worldDt;
    if (m.barrageTick <= 0) {
      m.barrageTick = 0.58;
      m.barrageWave = (m.barrageWave || 0) + 1;
      const count = 12;
      const offset = (m.barrageWave % 2) * (Math.PI / count);
      for (let i = 0; i < count; i++) {
        const ang = ((Math.PI * 2 * i) / count) + offset;
        state.projectiles.push({
          x: m.x, y: m.y + 20,
          vx: Math.cos(ang) * 320, vy: Math.sin(ang) * 320,
          r: 10, dmg: mEff.atk, color: '#94a3b8', ttl: 2.8,
          isEnemy: true, element: 'steel', stunChance: 0.25, stunDuration: 5.0,
          sourceLv: m.lv, sourceIsBoss: true
        });
      }
    }
    if (m.timer <= 0) {
      m.state = 'IDLE';
      m.patternCd = 7.5;
    }
    return false;
  }

  // 1페이즈 왼팔 로켓 펀치 조준 (3초)
  if (m.state === 'AGGD0_ROCKET_AIM') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      if (leftAlive) {
        const ang = Math.atan2(p.y - leftArm.y, p.x - leftArm.x);
        const derived = getDerivedStats();
        state.projectiles.push({
          projKind: 'rocket_punch',
          x: leftArm.x, y: leftArm.y,
          vx: Math.cos(ang) * 620, vy: Math.sin(ang) * 620,
          r: 44, dmg: Math.round(derived.maxHp * 0.25 + mEff.atk),
          color: '#f97316', ttl: 2.4, isEnemy: true, element: 'steel',
          directPercentHit: true, stunChance: 1.0, stunDuration: 3.0,
          sourceLv: m.lv, sourceIsBoss: true
        });
        soundFX.play('heavy');
      }
      m.state = 'IDLE';
      m.patternCd = 10.0;
    }
    return false;
  }

  // 1페이즈 오른팔 충격파 3줄 준비 (3.5초)
  if (m.state === 'AGGD0_SHOCKWAVE_AIM') {
    m.timer -= worldDt;
    if (m.timer <= 0) {
      if (rightAlive) {
        const baseAng = Math.atan2(p.y - rightArm.y, p.x - rightArm.x);
        const derived = getDerivedStats();
        [-0.32, 0, 0.32].forEach(off => {
          const ang = baseAng + off;
          state.projectiles.push({
            projKind: 'ground_shockwave',
            x: rightArm.x, y: rightArm.y,
            vx: Math.cos(ang) * 440, vy: Math.sin(ang) * 440,
            r: 28, dmg: Math.round(derived.maxHp * 0.15 + mEff.atk * 0.50),
            color: '#fbbf24', ttl: 2.2, isEnemy: true, element: 'steel',
            directPercentHit: true, sourceLv: m.lv, sourceIsBoss: true
          });
        });
        soundFX.play('heavy');
      }
      m.state = 'IDLE';
      m.patternCd = 10.0;
    }
    return false;
  }

  // 대기 상태: 패턴 쿨타임 차감 후 페이즈별 무작위 패턴 시전
  m.patternCd = (m.patternCd ?? 5.0) - worldDt;
  if (m.patternCd > 0) return false;

  if ((m.phase || 1) === 1) {
    const candidates = ['bombs', 'verdant_meteor'];
    if (leftAlive) candidates.push('rocket_punch');
    if (rightAlive) candidates.push('shockwave', 'focus_laser');
    const pick = candidates[Math.floor(Math.random() * candidates.length)];

    if (pick === 'rocket_punch') {
      m.state = 'AGGD0_ROCKET_AIM';
      m.timer = 3.0;
      addLog('👊 [AGG-D0 왼팔 로켓 펀치 조준!] 3초 후 초고속 로켓 펀치를 발사합니다!');
    } else if (pick === 'shockwave') {
      m.state = 'AGGD0_SHOCKWAVE_AIM';
      m.timer = 3.5;
      addLog('🌊 [AGG-D0 오른팔 지면 강타 준비!] 3.5초 후 전방으로 충격파 3줄을 방출합니다!');
    } else if (pick === 'focus_laser') {
      const baseAng = Math.atan2(p.y - rightArm.y, p.x - rightArm.x);
      const hazards = ensureGroundHazards();
      [
        { off: 0, width: 44, maxHpRatio: 0.30, atkRatio: 1.0 },
        { off: -0.28 - Math.random() * 0.16, width: 22, maxHpRatio: 0.15, atkRatio: 0.5 },
        { off: 0.28 + Math.random() * 0.16, width: 22, maxHpRatio: 0.15, atkRatio: 0.5 }
      ].forEach(cfg => {
        const ang = baseAng + cfg.off;
        hazards.push({
          kind: 'laser_beam', phase: 'warning', zone: state.zoneId,
          x1: rightArm.x, y1: rightArm.y,
          x2: rightArm.x + Math.cos(ang) * 1650, y2: rightArm.y + Math.sin(ang) * 1650,
          width: cfg.width, maxHpRatio: cfg.maxHpRatio, atkRatio: cfg.atkRatio,
          bossAtk: mEff.atk, element: 'steel', timer: 3.0
        });
      });
      m.patternCd = 13.6; // 3초 충전 + 0.6초 발사 후 10초 재카운트
      addLog('⚡ [AGG-D0 집속 레이저 조준!] 오른팔 포구에서 3초 후 거대 레이저와 보조 레이저를 발사합니다!');
    } else if (pick === 'bombs') {
      const hazards = ensureGroundHazards();
      const bnd = _tbBounds();
      const livingArms = state.monsters.filter(a => a.zone === state.zoneId && a.alive && a.bossPartOf === 'boss_agg_d0');
      const placedBombs = [];
      for (let i = 0; i < 5; i++) {
        let bx = 180 + Math.random() * (bnd.w - 360);
        let by = Math.max(430, m.y + 220) + Math.random() * Math.max(120, bnd.h - Math.max(430, m.y + 220) - 90);
        for (let tries = 0; tries < 25; tries++) {
          const cx = 140 + Math.random() * (bnd.w - 280);
          const cy = Math.max(430, m.y + 220) + Math.random() * Math.max(120, bnd.h - Math.max(430, m.y + 220) - 90);
          const farFromBoss = Math.hypot(cx - m.x, cy - m.y) >= 260;
          const farFromArms = livingArms.every(a => Math.hypot(cx - a.x, cy - a.y) >= 165);
          const farFromOthers = placedBombs.every(pb => Math.hypot(cx - pb.x, cy - pb.y) >= 75);
          if (farFromBoss && farFromArms && farFromOthers) {
            bx = cx;
            by = cy;
            break;
          }
        }
        placedBombs.push({ x: bx, y: by });
        hazards.push({
          kind: 'time_bomb', phase: 'active', zone: state.zoneId,
          x: bx, y: by,
          vx: 0, vy: 0, r: 18, explodeR: 85,
          timer: 7.5 + Math.random() * 4.5
        });
      }
      m.patternCd = 10.0;
      addLog('💣 [AGG-D0 시한폭탄 투하!] 전장에 시한폭탄 5발이 떨어졌습니다! 일반 공격으로 본체에 밀어 넣으면 10초간 스턴됩니다!');
    } else {
      const hazards = ensureGroundHazards();
      for (let i = 0; i < 3; i++) {
        hazards.push({
          kind: 'verdant_meteor', phase: 'warning', zone: state.zoneId,
          x: 140 + Math.random() * (_tbBounds().w - 280), y: 230 + Math.random() * (_tbBounds().h - 320),
          r: 85, timer: 3.0, maxTimer: 3.0, tickInterval: 0.5, bossAtk: mEff.atk, vgChance: 0.05, vgDuration: 10.0
        });
      }
      m.patternCd = 10.0;
      addLog('☢️ [AGG-D0 농축 녹광석 사출!] 3초 후 거대 농축 녹광석 3개가 낙하합니다!');
    }
  } else {
    // 2페이즈 패턴 (7.5초 주기)
    const p2Picks = ['scrap_barrage', 'omni_laser', 'overload_shield', 'support_capsules'];
    const pick = p2Picks[Math.floor(Math.random() * p2Picks.length)];

    if (pick === 'scrap_barrage') {
      m.state = 'AGGD0_SCRAP_WARN';
      m.timer = 1.0;
      addLog('⚙️ [AGG-D0 원형 고철 탄막 예고!] 1초 후 360도 원형 지그재그 탄막이 발사됩니다!');
    } else if (pick === 'omni_laser') {
      const count = 7 + Math.floor(Math.random() * 4);
      const hazards = ensureGroundHazards();
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const isPoisonLaser = i % 3 === 0;
        hazards.push({
          kind: 'laser_beam', phase: 'warning', zone: state.zoneId,
          x1: m.x, y1: m.y,
          x2: m.x + Math.cos(ang) * 1650, y2: m.y + Math.sin(ang) * 1650,
          width: 24, maxHpRatio: 0.30, atkRatio: 1.50,
          bossAtk: mEff.atk, element: isPoisonLaser ? 'poison' : 'steel',
          applyVerdantGlow: isPoisonLaser, timer: 3.0
        });
      }
      m.patternCd = 11.1; // 3.6초 후 7.5초 재카운트
      addLog(`⚡ [AGG-D0 전방향 레이저!] 3초 후 ${count}줄의 전방향 레이저(녹색 독 레이저 포함)를 일제 발사합니다!`);
    } else if (pick === 'overload_shield') {
      m.state = 'AGGD0_OVERLOAD_SHIELD';
      m.timer = 15.0;
      m.overloadShieldMax = Math.round(mEff.atk * 10);
      m.overloadShieldHp = m.overloadShieldMax;
      addLog(`🛡️ [AGG-D0 긴급 과부하 보호막!] 15초 안에 보호막(${m.overloadShieldMax})을 파괴하지 못하면 최대 체력의 25%를 회복합니다!`);
    } else {
      const count = 7 + Math.floor(Math.random() * 4);
      const hazards = ensureGroundHazards();
      for (let i = 0; i < count; i++) {
        hazards.push({
          kind: 'support_capsule', phase: 'warning', zone: state.zoneId,
          x: 110 + Math.random() * (_tbBounds().w - 220), y: 230 + Math.random() * (_tbBounds().h - 320),
          r: 42, bossAtk: mEff.atk, timer: 3.0
        });
      }
      m.patternCd = 10.5;
      addLog(`📦 [AGG-D0 지원 캡슐 투하!] 3초 후 지원 캡슐 ${count}기가 낙하하여 AGG-D1~D3 골렘이 증원됩니다!`);
    }
  }
  return false;
}
