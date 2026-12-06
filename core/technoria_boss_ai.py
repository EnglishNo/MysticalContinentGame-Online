# -*- coding: utf-8 -*-
"""[core/technoria_boss_ai.py] 신비의 대륙 v2.1 — 테크노리아 보스 3종 전용 AI & 필드 기믹/장판 엔진 (오프라인 v34 1:1 이식)
  1. 헤모드론 퀸 (Lv.25, 강 속성) — 소환+보호막+흡혈, 초고속 돌진 흡혈, 분신 교란, 30% 영구 광폭화
  2. 베놈 어보미네이션 (Lv.30, 독 속성) — 괴성+독 장판, 독 브레스+독 안개, 5/10회 은신 낙하 포효+7.5초 대경직, 30% 광폭화
  3. AGG-D0 + 오른팔/왼팔 (Lv.35/34, 강 속성, 이동 X) — 상시 낙석, 1페이즈 5패턴, 양팔 파괴 -> 2페이즈 광폭화 4패턴
"""
from __future__ import annotations
import math
import random
import time
from typing import Any
from core.element_and_status import (
    apply_status_effect,
    calculate_elemental_damage,
    get_monster_effective_stats,
    is_entity_stunned,
)


def _next_hazard_id(sess) -> str:
    nid = getattr(sess, "next_hazard_id", 1)
    sess.next_hazard_id = nid + 1
    return f"h_{nid}"


def _zone_bounds(sess) -> tuple[float, float]:
    z = sess.zones.get(sess.zone_id, {})
    return float(z.get("worldW", 900)), float(z.get("worldH", 600))


def clear_ground_hazards(sess):
    sess.ground_hazards = []


def _point_to_segment_dist(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx = x2 - x1
    dy = y2 - y1
    len_sq = dx * dx + dy * dy
    if len_sq <= 0.001:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / len_sq))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def apply_boss_direct_percent_damage(sess, raw_dmg: float, src_name: str, attack_element: str = "none", log_msg: str | None = None):
    """최대 체력 비례 등 특수 보스 기믹 피해 적용 (무적 시간 및 AGG-D0 방어막 존중)"""
    p = sess.player
    derived = sess.get_derived_stats()
    if float(p.get("invulnTimer", 0.0)) > 0:
        return
    elem_res = calculate_elemental_damage(raw_dmg, attack_element, derived.get("playerElement", "none"), None)
    dmg = max(1, int(round(elem_res["finalDmg"])))
    if derived.get("hasAggd0Armor") and float(p.get("shieldHp", 0.0)) > 0:
        abs_dmg = min(float(p["shieldHp"]), float(dmg))
        p["shieldHp"] = max(0.0, float(p["shieldHp"]) - abs_dmg)
        dmg = max(0, int(round(dmg - abs_dmg)))
        if p["shieldHp"] <= 0:
            p["shieldRegenTimer"] = 20.0
            sess.add_log("🛡️ [방어막 파괴!] AGG-D0 리인포스드 아머의 방어막이 파괴되었습니다. (20초 후 재생성)")
    p["hp"] = max(0.0, float(p["hp"]) - dmg)
    p["invulnTimer"] = 3.0
    p["hitFlash"] = 0.22
    sess.screen_shake = max(float(getattr(sess, "screen_shake", 0.0)), 12.0)
    sess.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 26, "text": f"❗-{dmg}", "color": "#f43f5e", "ttl": 0.7})
    if log_msg:
        sess.add_log(log_msg)
    if p["hp"] <= 0:
        sess.trigger_player_death()


def knockback_time_bombs_from_attack(sess, origin_x: float, origin_y: float, radius: float):
    """플레이어 근접 공격이 시한폭탄을 넉백시키는 헬퍼"""
    hazards = getattr(sess, "ground_hazards", None)
    if not isinstance(hazards, list):
        return
    for h in hazards:
        if h.get("kind") != "time_bomb" or h.get("zone") != sess.zone_id:
            continue
        dist = math.hypot(float(h["x"]) - origin_x, float(h["y"]) - origin_y)
        if dist <= radius + float(h.get("r", 18)) + 16.0:
            nx = (float(h["x"]) - origin_x) / max(1.0, dist)
            ny = (float(h["y"]) - origin_y) / max(1.0, dist)
            h["vx"] = nx * 520.0
            h["vy"] = ny * 520.0
            sess.spawn_particles(float(h["x"]), float(h["y"]), 10, ["#fde047", "#38bdf8"], 160, 4, 0.3)
            sess.push_effect({"kind": "dmg_text", "x": h["x"], "y": float(h["y"]) - 16, "text": "💥폭탄 넉백!", "color": "#fde047", "ttl": 0.5})


def spawn_agg_d0_reinforcement(sess, x: float, y: float):
    picks = [
        {"name": "증원 AGG-D1", "kind": "agg_d1", "lv": 31, "hp": 4175, "atk": 410, "def": 168, "spd": 105},
        {"name": "증원 AGG-D2", "kind": "agg_d2", "lv": 32, "hp": 4895, "atk": 441, "def": 184, "spd": 108},
        {"name": "증원 AGG-D3", "kind": "agg_d3", "lv": 33, "hp": 5615, "atk": 471, "def": 200, "spd": 112},
    ]
    tpl = random.choice(picks)
    sess.monsters.append({
        "id": f"agg_reinf_{int(time.time() * 1000)}_{random.randint(0, 999)}",
        **tpl,
        "maxHp": tpl["hp"],
        "faction": "technoria_golem",
        "zone": sess.zone_id,
        "x": float(x), "y": float(y), "sx": float(x), "sy": float(y), "vx": 0.0, "vy": 0.0,
        "exp": 0, "gold": 0, "element": "steel", "statusEffects": {},
        "noReward": True, "drop": None, "bonusDrops": [],
        "r": 24, "animPhase": random.random() * 3.0, "state": "CHASE", "timer": 0.0,
        "alive": True, "flash": 0.0, "isBoss": False,
    })


# ----------------------------------------------------------------------------
# 1. 공통 필드 기믹 / 장판 / 경고 / 시한폭탄 / 레이저 업데이트 루프
# ----------------------------------------------------------------------------
def step_ground_hazards(sess, world_dt: float):
    if not isinstance(sess.ground_hazards, list) or not sess.ground_hazards:
        return
    p = sess.player
    derived = sess.get_derived_stats()
    bw, bh = _zone_bounds(sess)
    kept: list[dict[str, Any]] = []

    for h in list(sess.ground_hazards):
        if h.get("zone") and h.get("zone") != sess.zone_id:
            continue
        kind = h.get("kind")

        # 1) 경고 후 발동형 (독 장판, 낙석, 농축 녹광석, 지원 캡슐, 레이저)
        if h.get("phase") == "warning":
            h["timer"] = float(h.get("timer", 0.0)) - world_dt
            if h["timer"] <= 0:
                if kind == "toxic_puddle":
                    h["phase"] = "active"
                    h["timer"] = float(h.get("activeDuration", 5.0))
                    h["tickTimer"] = 0.05
                    kept.append(h)
                elif kind == "falling_rock":
                    sess.spawn_particles(float(h["x"]), float(h["y"]), 18, ["#94a3b8", "#f59e0b", "#ffffff"], 190, 5, 0.45)
                    sess.screen_shake = max(float(sess.screen_shake), 7.0)
                    if math.hypot(p["x"] - float(h["x"]), p["y"] - float(h["y"])) <= float(h.get("r", 38)) + p["r"]:
                        rock_dmg = max(1, round(derived["maxHp"] * 0.10))
                        apply_boss_direct_percent_damage(sess, rock_dmg, "낙석", "steel", "🪨 [낙석 직격!] 천장에서 떨어진 낙석에 맞았습니다!")
                elif kind == "verdant_meteor":
                    sess.spawn_particles(float(h["x"]), float(h["y"]), 26, ["#4ade80", "#22c55e", "#a3e635"], 220, 6, 0.55)
                    sess.screen_shake = max(float(sess.screen_shake), 11.0)
                    if math.hypot(p["x"] - float(h["x"]), p["y"] - float(h["y"])) <= float(h.get("r", 85)) + p["r"]:
                        hit_dmg = max(1, round(derived["maxHp"] * 0.50))
                        apply_boss_direct_percent_damage(sess, hit_dmg, "거대 농축 녹광석", "poison", "☢️ [녹광석 직격!] 거대 농축 녹광석에 맞아 큰 피해와 함께 5초간 기절했습니다!")
                        apply_status_effect(p, "stun", 5.0, is_player=True)
                    h["phase"] = "active"
                    h["timer"] = 10.0
                    h["tickTimer"] = 0.25
                    kept.append(h)
                elif kind == "support_capsule":
                    sess.spawn_particles(float(h["x"]), float(h["y"]), 24, ["#f59e0b", "#38bdf8", "#ffffff"], 210, 5, 0.5)
                    if math.hypot(p["x"] - float(h["x"]), p["y"] - float(h["y"])) <= float(h.get("r", 42)) + p["r"]:
                        hit_dmg = max(1, round(derived["maxHp"] * 0.30 + float(h.get("bossAtk", 450)) * 0.50))
                        apply_boss_direct_percent_damage(sess, hit_dmg, "지원 캡슐", "steel", "📦 [지원 캡슐 직격!] 투하된 지원 캡슐에 맞았습니다!")
                    spawn_agg_d0_reinforcement(sess, float(h["x"]), float(h["y"]))
                elif kind == "laser_beam":
                    h["phase"] = "active"
                    h["timer"] = 1.15
                    h["maxActiveTimer"] = 1.15
                    h["hitDone"] = False
                    sess.screen_shake = max(float(sess.screen_shake), 12.0)
                    sess.play_sound("heavy")
                    kept.append(h)
            else:
                kept.append(h)
            continue

        # 2) 시한폭탄 (일반 공격으로 밀어내기 가능, AGG-D0 본체 충돌 시 10초 스턴 + 양팔 방어력 -50%)
        if kind == "time_bomb":
            vx = float(h.get("vx", 0.0))
            vy = float(h.get("vy", 0.0))
            h["x"] = max(44.0, min(bw - 44.0, float(h["x"]) + vx * world_dt))
            h["y"] = max(60.0, min(bh - 60.0, float(h["y"]) + vy * world_dt))
            decay = math.pow(0.08, world_dt)
            h["vx"] = vx * decay
            h["vy"] = vy * decay
            h["timer"] = float(h.get("timer", 0.0)) - world_dt

            boss_main = next((m for m in sess.monsters if m.get("id") == "boss_agg_d0" and m.get("zone") == sess.zone_id and m.get("alive")), None)
            if boss_main and math.hypot(float(h["x"]) - float(boss_main["x"]), float(h["y"]) - float(boss_main["y"])) <= float(h.get("r", 18)) + float(boss_main.get("r", 118)) + 8.0:
                sess.spawn_particles(float(boss_main["x"]), float(boss_main["y"]), 40, ["#fde047", "#f97316", "#ffffff"], 280, 6, 0.7)
                sess.screen_shake = 16.0
                apply_status_effect(boss_main, "stun", 10.0, is_player=False, bypass_immunity=True)
                for arm in sess.monsters:
                    if arm.get("bossPartOf") == "boss_agg_d0" and arm.get("alive"):
                        arm["armDefDebuffTimer"] = 10.0
                sess.add_log("💥 [시한폭탄 본체 명중!] AGG-D0가 10초간 기절하며 양팔의 방어력이 50% 감소합니다!")
                continue

            if h["timer"] <= 0:
                sess.spawn_particles(float(h["x"]), float(h["y"]), 32, ["#ef4444", "#f97316", "#fde047"], 260, 6, 0.6)
                sess.screen_shake = max(float(sess.screen_shake), 12.0)
                if math.hypot(p["x"] - float(h["x"]), p["y"] - float(h["y"])) <= float(h.get("explodeR", 85)) + p["r"]:
                    b_dmg = max(1, round(derived["maxHp"] * 0.50))
                    apply_boss_direct_percent_damage(sess, b_dmg, "AGG-D0 시한폭탄", "steel", "💣 [시한폭탄 폭발!] 폭발에 휘말려 최대 체력의 50% 피해를 입었습니다!")
                continue
            kept.append(h)
            continue

        # 3) 활성 상태 장판 / 안개 / 농축 녹광석 / 레이저 빔
        h["timer"] = float(h.get("timer", 0.0)) - world_dt
        if kind == "laser_beam":
            if not h.get("hitDone"):
                dist_seg = _point_to_segment_dist(p["x"], p["y"], float(h["x1"]), float(h["y1"]), float(h["x2"]), float(h["y2"]))
                if dist_seg <= float(h.get("width", 16)) * 0.5 + p["r"]:
                    h["hitDone"] = True
                    pct_dmg = round(derived["maxHp"] * float(h.get("maxHpRatio", 0.15)))
                    atk_dmg = round(float(h.get("bossAtk", 450)) * float(h.get("atkRatio", 0.50)))
                    apply_boss_direct_percent_damage(sess, pct_dmg + atk_dmg, "AGG-D0 레이저", str(h.get("element", "steel")), f"⚡ [AGG-D0 레이저 피격!] 고출력 레이저에 {pct_dmg + atk_dmg} 피해를 입었습니다!")
                    if h.get("applyVerdantGlow"):
                        apply_status_effect(p, "verdant_glow", 10.0, is_player=True)
        elif kind in ("toxic_puddle", "poison_mist", "verdant_meteor"):
            h["tickTimer"] = float(h.get("tickTimer", 0.5)) - world_dt
            if h["tickTimer"] <= 0:
                h["tickTimer"] = float(h.get("tickInterval", 0.5))
                if math.hypot(p["x"] - float(h["x"]), p["y"] - float(h["y"])) <= float(h.get("r", 60)) + p["r"]:
                    if kind == "toxic_puddle":
                        tick_dmg = max(1, round(derived["def"] * 0.25))
                    elif kind == "poison_mist":
                        tick_dmg = max(1, round(derived["def"] * 0.05))
                    else:
                        tick_dmg = max(1, round(float(h.get("bossAtk", 500)) * 0.10))
                    p["hp"] = max(0.0, float(p["hp"]) - tick_dmg)
                    sess.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 24, "text": f"☣️-{tick_dmg}", "color": "#4ade80", "ttl": 0.5})
                    vg_chance = float(h.get("vgChance", 0.05))
                    vg_dur = float(h.get("vgDuration", 10.0))
                    if random.random() < vg_chance:
                        apply_status_effect(p, "verdant_glow", vg_dur, is_player=True)
                    if p["hp"] <= 0:
                        sess.trigger_player_death()

        if h["timer"] > 0:
            kept.append(h)

    sess.ground_hazards = kept


# ----------------------------------------------------------------------------
# 2. 보스 1: 고대의 기술을 흡수하고 자란 헤모드론 퀸 (Lv.25, 강 속성)
# ----------------------------------------------------------------------------
def step_hemodrone_boss_ai(sess, m: dict[str, Any], p: dict[str, Any], world_dt: float) -> bool:
    m["mvx"] = float(m.get("vx", 0.0))
    m["mvy"] = float(m.get("vy", 0.0))
    if is_entity_stunned(m):
        return False
    bw, bh = _zone_bounds(sess)
    m_eff = get_monster_effective_stats(m)

    # 체력 30% 미만 시 영구 광폭화 (공격력 +25%, 이동속도 +25%)
    if not m.get("enraged") and m["hp"] > 0 and (m["hp"] / max(1, m["maxHp"])) < 0.30:
        m["enraged"] = True
        m["atk"] = round(float(m["atk"]) * 1.25)
        m["spd"] = round(float(m["spd"]) * 1.25)
        sess.screen_shake = 18.0
        sess.spawn_particles(m["x"], m["y"], 50, ["#f43f5e", "#fde047", "#ffffff"], 300, 6, 0.8)
        sess.add_log("🔥 [헤모드론 퀸 광폭화!] 공격력과 이동속도가 25% 영구 증가하며 패턴 주기가 7초로 단축됩니다!")

    # 소환수 보호막 무적 유지 체크
    if m.get("summonShieldActive"):
        alive_summons = [s for s in sess.monsters if s.get("zone") == sess.zone_id and s.get("alive") and s.get("summonedBy") == m["id"]]
        if not alive_summons:
            m["summonShieldActive"] = False
            m["invincible"] = False
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0
            sess.add_log("🛡️ [헤모드론 퀸 보호막 해제!] 소환된 메카닉 모스키토를 모두 처치하여 보호막이 깨졌습니다!")

    # 은신/분신 유지 타이머
    if float(m.get("clonePhaseTimer", 0.0)) > 0:
        m["clonePhaseTimer"] = float(m["clonePhaseTimer"]) - world_dt
        if m["clonePhaseTimer"] <= 0:
            m["stealthed"] = False
            sess.monsters = [s for s in sess.monsters if s.get("isCloneOf") != m["id"]]
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0

    dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
    cur_spd = float(m_eff["spd"])
    if m.get("patternCd") is None:
        m["patternCd"] = 5.0

    st = m.get("state", "IDLE")
    if st == "IDLE":
        m["animPhase"] = float(m.get("animPhase", 0.0)) + world_dt * 3.0
        if dist < 640.0:
            m["state"] = "CHASE"
        return False

    if st == "CHASE":
        m["animPhase"] = float(m.get("animPhase", 0.0)) + world_dt * 5.8
        in_clone = float(m.get("clonePhaseTimer", 0.0)) > 0
        if not m.get("summonShieldActive") and not in_clone:
            m["patternCd"] = float(m["patternCd"]) - world_dt

        if not m.get("summonShieldActive") and not in_clone and float(m["patternCd"]) <= 0:
            roll = random.random()
            if roll < 0.34:
                # 패턴 1: 보호막(무적) + 메카닉 모스키토(Lv.25) 10마리(광폭화 12마리) 소환
                m["summonShieldActive"] = True
                m["invincible"] = True
                count = 12 if m.get("enraged") else 10
                ts = int(time.time() * 1000)
                for i in range(count):
                    ang = (math.pi * 2.0 * i) / count
                    sx = max(80.0, min(bw - 80.0, m["x"] + math.cos(ang) * 115.0))
                    sy = max(95.0, min(bh - 95.0, m["y"] + math.sin(ang) * 115.0))
                    sess.monsters.append({
                        "id": f"hemo_sum_{ts}_{i}",
                        "name": "소환된 메카닉 모스키토",
                        "kind": "mech_mosquito",
                        "faction": "technoria_mech",
                        "zone": sess.zone_id,
                        "x": sx, "y": sy, "sx": sx, "sy": sy, "vx": 0.0, "vy": 0.0,
                        "lv": 25, "hp": 1585, "maxHp": 1585, "atk": 258, "def": 108, "spd": 142,
                        "exp": 0, "gold": 0, "element": "steel", "statusEffects": {},
                        "noReward": True, "drop": None, "bonusDrops": [],
                        "summonedBy": m["id"], "lifestealToBossRatio": 5.0 if m.get("enraged") else 1.0,
                        "r": 18, "animPhase": i * 0.5, "state": "CHASE", "timer": 0.0,
                        "alive": True, "flash": 0.0, "isBoss": False,
                    })
                sess.spawn_particles(m["x"], m["y"], 35, ["#38bdf8", "#f43f5e", "#ffffff"], 230, 5, 0.55)
                sess.add_log(f"🦟 [헤모드론 퀸 소환!] 보호막을 전개하고 메카닉 모스키토 {count}마리를 소환했습니다! 소환수를 모두 처치해야 무적이 해제됩니다.")
                return False
            elif roll < 0.67:
                # 패턴 2: 1초 대기 후 초고속 돌진 (피격 시 강한 넉백 + 피해량 250% 흡혈)
                m["state"] = "HEMO_CHARGE_DASH"
                m["timer"] = 1.0
                sess._lock_boss_dash_target(m, p["x"], p["y"])
                sess.add_log("⚡ [헤모드론 퀸 초고속 돌진 준비!] 1초 후 플레이어를 향해 초고속 돌진합니다!")
                return False
            else:
                # 패턴 3: 분신 2체(광폭화 3체) 생성 & 본체 위치 교란
                m["stealthed"] = False
                m["clonePhaseTimer"] = 20.0
                clone_count = 3 if m.get("enraged") else 2
                total_slots = clone_count + 1
                base_ang = random.random() * math.pi * 2.0
                slots = []
                for i in range(total_slots):
                    ang = base_ang + (math.pi * 2.0 * i) / total_slots
                    slots.append((
                        max(110.0, min(bw - 110.0, bw * 0.5 + math.cos(ang) * 210.0)),
                        max(120.0, min(bh - 120.0, bh * 0.5 + math.sin(ang) * 180.0)),
                    ))
                random.shuffle(slots)
                sess.spawn_particles(m["x"], m["y"], 26, ["#f43f5e", "#38bdf8", "#0f172a"], 220, 5, 0.5)
                m["x"], m["y"] = slots[0]
                sess.spawn_particles(m["x"], m["y"], 22, ["#f43f5e", "#38bdf8", "#0f172a"], 190, 5, 0.45)
                ts = int(time.time() * 1000)
                for i in range(clone_count):
                    cx, cy = slots[i + 1]
                    sess.spawn_particles(cx, cy, 22, ["#f43f5e", "#38bdf8", "#0f172a"], 190, 5, 0.45)
                    sess.monsters.append({
                        "id": f"hemo_clone_{ts}_{i}",
                        "name": m["name"],
                        "kind": "boss_hemodrone",
                        "faction": "technoria_mech",
                        "zone": sess.zone_id,
                        "x": cx, "y": cy, "sx": cx, "sy": cy, "vx": 0.0, "vy": 0.0,
                        "lv": m["lv"], "hp": 4500, "maxHp": 4500, "atk": 320, "def": 150, "spd": 134,
                        "exp": 0, "gold": 0, "element": "steel", "statusEffects": {},
                        "noReward": True, "drop": None, "bonusDrops": [],
                        "isCloneOf": m["id"], "matchBossSize": True,
                        "cloneHealRatio": 0.10 if m.get("enraged") else 0.05,
                        "blinkTimer": 5.0, "darkBlinkTimer": 0.0,
                        "r": m.get("r", 38), "animPhase": float(i), "state": "CHASE", "timer": 0.0,
                        "alive": True, "flash": 0.0, "isBoss": False,
                    })
                sess.add_log(f"🌫️ [헤모드론 퀸 분신 교란!] 본체와 똑같은 크기의 분신 {clone_count}체가 출현했습니다! (5초마다 검은빛으로 미세하게 점멸하는 분신을 피하세요)")
                return False

        if dist <= 96.0:
            m["state"] = "TELEGRAPH"
            m["timer"] = 0.58
        else:
            dx = (p["x"] - m["x"]) / max(1.0, dist)
            dy = (p["y"] - m["y"]) / max(1.0, dist)
            m["mvx"] = float(m.get("vx", 0.0)) + dx * cur_spd
            m["mvy"] = float(m.get("vy", 0.0)) + dy * cur_spd
            m["x"] = max(48.0, min(bw - 48.0, m["x"] + dx * cur_spd * world_dt))
            m["y"] = max(48.0, min(bh - 48.0, m["y"] + dy * cur_spd * world_dt))
        return False

    if st == "HEMO_CHARGE_DASH":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] > 0.25:
            sess._lock_boss_dash_target(m, p["x"], p["y"])
        if m["timer"] <= 0:
            m["state"] = "HEMO_DASHING"
            m["timer"] = 0.44
            m["dashHit"] = False
            sess.play_sound("heavy")
        return False

    if st == "HEMO_DASHING":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        dash_spd = 840.0
        ddx = float(m.get("dashDirX", 1.0))
        ddy = float(m.get("dashDirY", 0.0))
        m["mvx"] = ddx * dash_spd
        m["mvy"] = ddy * dash_spd
        m["x"] = max(48.0, min(bw - 48.0, m["x"] + ddx * dash_spd * world_dt))
        m["y"] = max(48.0, min(bh - 48.0, m["y"] + ddy * dash_spd * world_dt))
        if not m.get("dashHit") and math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= m["r"] + p["r"] + 14.0:
            m["dashHit"] = True
            before_hp = float(p["hp"])
            sess.apply_enemy_damage_to_player(round(m_eff["atk"] * 1.45), m["name"], m["lv"], True, "🩸 [헤모드론 퀸 돌진 직격!] 강한 넉백과 함께 체력을 흡수당했습니다!")
            dealt = max(0.0, before_hp - float(p["hp"]))
            if dealt > 0:
                heal = round(dealt * 2.5)
                m["hp"] = min(int(m["maxHp"]), int(m["hp"]) + heal)
                sess.push_effect({"kind": "dmg_text", "x": m["x"], "y": m["y"] - 34, "text": f"🩸+{heal}", "color": "#fb7185", "ttl": 0.8})
            p["x"] = max(40.0, min(bw - 40.0, p["x"] + ddx * 75.0))
            p["y"] = max(40.0, min(bh - 40.0, p["y"] + ddy * 75.0))
        if m["timer"] <= 0:
            m["state"] = "CHASE"
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0
        return False

    if st == "TELEGRAPH":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "ATTACK"
            m["timer"] = 0.26
            sess.push_effect({"kind": "enemy_aoe", "x": m["x"], "y": m["y"], "r": 112, "ttl": 0.28, "maxTtl": 0.28})
            if math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 112.0 + p["r"]:
                sess.apply_enemy_damage_to_player(m_eff["atk"], m["name"], m["lv"], True)
        return False

    if st == "ATTACK":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "CHASE"
        return False

    return False


# ----------------------------------------------------------------------------
# 3. 보스 2: 베놈 어보미네이션 (Lv.30, 독 속성)
# ----------------------------------------------------------------------------
def step_abomination_boss_ai(sess, m: dict[str, Any], p: dict[str, Any], world_dt: float) -> bool:
    m["mvx"] = float(m.get("vx", 0.0))
    m["mvy"] = float(m.get("vy", 0.0))
    if is_entity_stunned(m):
        return False
    bw, bh = _zone_bounds(sess)
    m_eff = get_monster_effective_stats(m)

    # 체력 30% 미만 광폭화 (공격력·방어력 +25%)
    if not m.get("enraged") and m["hp"] > 0 and (m["hp"] / max(1, m["maxHp"])) < 0.30:
        m["enraged"] = True
        m["atk"] = round(float(m["atk"]) * 1.25)
        m["def"] = round(float(m["def"]) * 1.25)
        sess.screen_shake = 20.0
        sess.spawn_particles(m["x"], m["y"], 55, ["#4ade80", "#a855f7", "#ffffff"], 310, 6, 0.85)
        sess.add_log("☢️ [베놈 어보미네이션 광폭화!] 공격력과 방어력이 25% 증가하며 패턴 주기가 7초로 단축됩니다!")

    st = m.get("state", "IDLE")
    m["tempDefMult"] = 0.30 if st == "ABOM_SCREAM" else (0.50 if st == "ABOM_BREATH" else (0.25 if st == "ABOM_GROGGY" else 1.0))

    dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
    if m.get("patternCd") is None:
        m["patternCd"] = 5.0

    if st == "IDLE":
        m["animPhase"] = float(m.get("animPhase", 0.0)) + world_dt * 2.8
        if dist < 640.0:
            m["state"] = "CHASE"
        return False

    if st == "CHASE":
        m["animPhase"] = float(m.get("animPhase", 0.0)) + world_dt * 5.2
        m["patternCd"] = float(m["patternCd"]) - world_dt
        if m["patternCd"] <= 0:
            roll = random.random()
            if roll < 0.34:
                m["state"] = "ABOM_SCREAM_WINDUP"
                m["timer"] = 1.0
                sess.add_log("🗣️ [베놈 어보미네이션 괴성 준비!] 1초 후 기괴한 비명과 독 장판이 생성됩니다!")
            elif roll < 0.67:
                m["state"] = "ABOM_BREATH_AIM"
                m["timer"] = 1.0
                m["aimAng"] = math.atan2(p["y"] - m["y"], p["x"] - m["x"])
                sess.add_log("☣️ [베놈 어보미네이션 독 브레스 조준!] 1초 후 전방에 독 브레스를 방출합니다!")
            else:
                m["state"] = "ABOM_LEAP_WARN"
                m["stealthed"] = True
                m["leapsTotal"] = 10 if m.get("enraged") else 5
                m["leapIdx"] = 0
                leap_points = [
                    (bw * 0.50, bh * 0.50),
                    (bw * 0.22, bh * 0.25),
                    (bw * 0.78, bh * 0.25),
                    (bw * 0.78, bh * 0.75),
                    (bw * 0.22, bh * 0.75),
                ]
                pt = random.choice(leap_points) if m.get("enraged") else leap_points[0]
                m["leapTargetX"], m["leapTargetY"] = pt
                m["timer"] = 2.0
                sess.add_log(f"💥 [베놈 어보미네이션 낙하 포효!] 모습을 감추고 총 {m['leapsTotal']}회 낙하 착지를 시작합니다!")
            return False

        if dist <= 102.0:
            m["state"] = "TELEGRAPH"
            m["timer"] = 0.62
        else:
            dx = (p["x"] - m["x"]) / max(1.0, dist)
            dy = (p["y"] - m["y"]) / max(1.0, dist)
            spd_val = float(m_eff["spd"])
            m["mvx"] = float(m.get("vx", 0.0)) + dx * spd_val
            m["mvy"] = float(m.get("vy", 0.0)) + dy * spd_val
            m["x"] = max(52.0, min(bw - 52.0, m["x"] + dx * spd_val * world_dt))
            m["y"] = max(52.0, min(bh - 52.0, m["y"] + dy * spd_val * world_dt))
        return False

    if st == "ABOM_SCREAM_WINDUP":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "ABOM_SCREAM"
            m["timer"] = 3.0
            m["screamHit"] = False
            sess.screen_shake = 14.0
        return False

    if st == "ABOM_SCREAM":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if not m.get("screamHit") and math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 185.0 + p["r"]:
            m["screamHit"] = True
            sess.apply_enemy_damage_to_player(round(m_eff["atk"] * 1.15), m["name"], m["lv"], True, "🗣️ [괴성 직격!] 강한 넉백과 함께 3초간 기절했습니다!")
            apply_status_effect(p, "stun", 3.0, is_player=True)
            nd = max(1.0, math.hypot(p["x"] - m["x"], p["y"] - m["y"]))
            p["x"] = max(40.0, min(bw - 40.0, p["x"] + ((p["x"] - m["x"]) / nd) * 85.0))
            p["y"] = max(40.0, min(bh - 40.0, p["y"] + ((p["y"] - m["y"]) / nd) * 85.0))
        if m["timer"] <= 0:
            puddle_count = 5 if m.get("enraged") else 3
            for _ in range(puddle_count):
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "toxic_puddle", "phase": "warning", "zone": sess.zone_id,
                    "x": 140.0 + random.random() * (bw - 280.0),
                    "y": 120.0 + random.random() * (bh - 240.0),
                    "r": 62, "timer": 3.0, "activeDuration": 5.0,
                    "tickInterval": 0.5, "vgChance": 0.05, "vgDuration": 10.0,
                })
            m["state"] = "CHASE"
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0
        return False

    if st == "ABOM_BREATH_AIM":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        m["aimAng"] = math.atan2(p["y"] - m["y"], p["x"] - m["x"])
        if m["timer"] <= 0:
            m["state"] = "ABOM_BREATH"
            m["timer"] = 3.0
            m["breathTick"] = 0.25
        return False

    if st == "ABOM_BREATH":
        # 브레스 발사 중에는 aimAng 고정 (플레이어 추적 금지!)
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        m["breathTick"] = float(m.get("breathTick", 0.25)) - world_dt
        aim_ang = float(m.get("aimAng", 0.0))
        if m["breathTick"] <= 0:
            m["breathTick"] = 0.40
            dx = p["x"] - m["x"]
            dy = p["y"] - m["y"]
            p_dist = math.hypot(dx, dy)
            ang_diff = math.atan2(dy, dx) - aim_ang
            while ang_diff > math.pi:
                ang_diff -= math.pi * 2.0
            while ang_diff < -math.pi:
                ang_diff += math.pi * 2.0
            if p_dist <= 340.0 + p["r"] and abs(ang_diff) <= 0.38:
                sess.apply_enemy_damage_to_player(round(m_eff["atk"] * 0.9), m["name"], m["lv"], True, "☣️ [독 브레스 피격!]")
        if m["timer"] <= 0:
            mx = max(90.0, min(bw - 90.0, m["x"] + math.cos(aim_ang) * 140.0))
            my = max(90.0, min(bh - 90.0, m["y"] + math.sin(aim_ang) * 140.0))
            sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                "kind": "poison_mist", "phase": "active", "zone": sess.zone_id,
                "x": mx, "y": my, "r": 95, "timer": 5.0,
                "tickTimer": 0.2, "tickInterval": 1.0, "vgChance": 0.10, "vgDuration": 5.0,
            })
            m["state"] = "CHASE"
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0
        return False

    if st == "ABOM_LEAP_WARN":
        m["stealthed"] = True  # 낙하 착지 패턴 진행 중 완전 은신/피격 불가 유지
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["x"] = float(m.get("leapTargetX", bw * 0.5))
            m["y"] = float(m.get("leapTargetY", bh * 0.5))
            sess.screen_shake = 15.0
            sess.spawn_particles(m["x"], m["y"], 32, ["#ef4444", "#4ade80", "#ffffff"], 240, 6, 0.55)
            derived = sess.get_derived_stats()
            if math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 263.0 + p["r"]:
                apply_boss_direct_percent_damage(sess, round(derived["maxHp"] * 0.50), m["name"], "poison", "💥 [낙하 포효 직격!] 최대 체력 50% 피해 및 5초 기절!")
                apply_status_effect(p, "stun", 5.0, is_player=True)
            m["leapIdx"] = int(m.get("leapIdx", 0)) + 1
            if m["leapIdx"] < int(m.get("leapsTotal", 5)):
                leap_points = [
                    (bw * 0.50, bh * 0.50),
                    (bw * 0.22, bh * 0.25),
                    (bw * 0.78, bh * 0.25),
                    (bw * 0.78, bh * 0.75),
                    (bw * 0.22, bh * 0.75),
                ]
                next_pt = random.choice(leap_points) if m.get("enraged") else leap_points[m["leapIdx"] % 5]
                m["leapTargetX"], m["leapTargetY"] = next_pt
                m["timer"] = 2.0
            else:
                m["stealthed"] = False
                m["state"] = "ABOM_GROGGY"
                m["timer"] = 7.5
                sess.add_log("💫 [베놈 어보미네이션 대경직!] 7.5초간 기절 상태에 빠지며 방어력이 75% 감소합니다!")
        return False

    if st == "ABOM_GROGGY":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "CHASE"
            m["patternCd"] = 7.0 if m.get("enraged") else 10.0
        return True

    if st == "TELEGRAPH":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "ATTACK"
            m["timer"] = 0.28
            sess.push_effect({"kind": "enemy_aoe", "x": m["x"], "y": m["y"], "r": 120, "ttl": 0.3, "maxTtl": 0.3})
            if math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 120.0 + p["r"]:
                sess.apply_enemy_damage_to_player(m_eff["atk"], m["name"], m["lv"], True)
        return False

    if st == "ATTACK":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "CHASE"
        return False

    return False


# ----------------------------------------------------------------------------
# 4. 보스 3: 테크노리아를 수호하는 고대의 거대 골렘 AGG-D0 + 오른팔/왼팔
# ----------------------------------------------------------------------------
def step_agg_d0_boss_ai(sess, m: dict[str, Any], p: dict[str, Any], world_dt: float) -> bool:
    m["mvx"] = 0.0
    m["mvy"] = 0.0
    if is_entity_stunned(m):
        return False
    bw, bh = _zone_bounds(sess)
    m_eff = get_monster_effective_stats(m)
    left_arm = next((a for a in sess.monsters if a.get("id") == "boss_agg_d0_left_arm" and a.get("zone") == sess.zone_id), None)
    right_arm = next((a for a in sess.monsters if a.get("id") == "boss_agg_d0_right_arm" and a.get("zone") == sess.zone_id), None)
    left_alive = bool(left_arm and left_arm.get("alive"))
    right_alive = bool(right_arm and right_arm.get("alive"))

    # 양팔 임시 방어력 디버프 감소 처리
    for arm in (left_arm, right_arm):
        if arm:
            if float(arm.get("armDefDebuffTimer", 0.0)) > 0:
                arm["armDefDebuffTimer"] = max(0.0, float(arm["armDefDebuffTimer"]) - world_dt)
                arm["tempDefMult"] = 0.50 if arm["armDefDebuffTimer"] > 0 else 1.0
            else:
                arm["tempDefMult"] = 1.0

    # 양팔 모두 파괴 -> 2페이즈 + 광폭화 돌입
    if int(m.get("phase", 1)) == 1 and not left_alive and not right_alive:
        m["phase"] = 2
        m["enraged"] = True
        m["invincible"] = False
        m["atk"] = round(float(m["atk"]) * 1.50)
        m["def"] = round(float(m["def"]) * 1.50)
        m["patternCd"] = 4.5
        sess.screen_shake = 24.0
        sess.spawn_particles(m["x"], m["y"], 70, ["#ef4444", "#f59e0b", "#38bdf8", "#ffffff"], 340, 7, 0.9)
        sess.add_log("🔥 [AGG-D0 2페이즈 & 광폭화 돌입!] 양팔이 모두 파괴되어 본체 무적 보호막이 해제되고 공격력·방어력이 50% 증가합니다!")

    # 맵 상시 기믹: 낙석 (12초마다 5개, 광폭화 시 7.5초마다 7~10개, 3초 경고)
    m["rockTimer"] = float(m.get("rockTimer", 10.0)) - world_dt
    if m["rockTimer"] <= 0:
        m["rockTimer"] = 7.5 if m.get("enraged") else 12.0
        rock_count = random.randint(7, 10) if m.get("enraged") else 5
        for _ in range(rock_count):
            sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                "kind": "falling_rock", "phase": "warning", "zone": sess.zone_id,
                "x": 90.0 + random.random() * (bw - 180.0),
                "y": 170.0 + random.random() * (bh - 260.0),
                "r": 38, "timer": 3.0, "maxTimer": 3.0,
            })

    st = m.get("state", "IDLE")
    m["tempDefMult"] = 0.50 if st == "AGGD0_GROGGY" else 1.0

    if st == "AGGD0_GROGGY":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "IDLE"
            m["patternCd"] = 7.5 if int(m.get("phase", 1)) == 2 else 10.0
        return True

    if st == "AGGD0_OVERLOAD_SHIELD":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if float(m.get("overloadShieldHp", 0.0)) <= 0:
            m["state"] = "AGGD0_GROGGY"
            m["timer"] = 7.5
            sess.add_log("💥 [과부하 보호막 파괴 성공!] AGG-D0가 7.5초간 대경직 상태에 빠지며 방어력이 50% 감소합니다!")
            return True
        if m["timer"] <= 0:
            heal_amt = round(float(m["maxHp"]) * 0.25)
            m["hp"] = min(int(m["maxHp"]), int(m["hp"]) + heal_amt)
            m["overloadShieldHp"] = 0
            m["state"] = "IDLE"
            m["patternCd"] = 7.5
            sess.add_log(f"⚡ [동력원 긴급 복구 완료!] 보호막 파괴에 실패해 AGG-D0가 체력을 {heal_amt} 회복했습니다!")
        return False

    if st == "AGGD0_SCRAP_WARN":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            m["state"] = "AGGD0_SCRAP_BARRAGE"
            m["timer"] = 7.5
            m["barrageTick"] = 0.0
            m["barrageWave"] = 0
            sess.play_sound("heavy")
        return False

    if st == "AGGD0_SCRAP_BARRAGE":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        m["barrageTick"] = float(m.get("barrageTick", 0.0)) - world_dt
        if m["barrageTick"] <= 0:
            m["barrageTick"] = 0.58
            m["barrageWave"] = int(m.get("barrageWave", 0)) + 1
            count = 12
            offset = (m["barrageWave"] % 2) * (math.pi / count)
            for i in range(count):
                ang = (math.pi * 2.0 * i / count) + offset
                pid = f"p_{getattr(sess, 'next_proj_id', 1)}"
                sess.next_proj_id = getattr(sess, "next_proj_id", 1) + 1
                sess.projectiles.append({
                    "id": pid, "x": m["x"], "y": m["y"] + 20.0,
                    "vx": math.cos(ang) * 320.0, "vy": math.sin(ang) * 320.0,
                    "r": 10, "dmg": m_eff["atk"], "color": "#94a3b8", "ttl": 2.8,
                    "isEnemy": True, "element": "steel", "stunChance": 0.25, "stunDuration": 5.0,
                    "sourceLv": m["lv"], "sourceIsBoss": True,
                })
        if m["timer"] <= 0:
            m["state"] = "IDLE"
            m["patternCd"] = 7.5
        return False

    if st == "AGGD0_ROCKET_AIM":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            if left_alive and left_arm:
                ang = math.atan2(p["y"] - left_arm["y"], p["x"] - left_arm["x"])
                derived = sess.get_derived_stats()
                pid = f"p_{getattr(sess, 'next_proj_id', 1)}"
                sess.next_proj_id = getattr(sess, "next_proj_id", 1) + 1
                sess.projectiles.append({
                    "id": pid, "projKind": "rocket_punch",
                    "x": left_arm["x"], "y": left_arm["y"],
                    "vx": math.cos(ang) * 620.0, "vy": math.sin(ang) * 620.0,
                    "r": 44, "dmg": round(derived["maxHp"] * 0.25 + m_eff["atk"]),
                    "color": "#f97316", "ttl": 2.4, "isEnemy": True, "element": "steel",
                    "directPercentHit": True, "stunChance": 1.0, "stunDuration": 3.0,
                    "sourceLv": m["lv"], "sourceIsBoss": True,
                })
                sess.play_sound("heavy")
            m["state"] = "IDLE"
            m["patternCd"] = 10.0
        return False

    if st == "AGGD0_SHOCKWAVE_AIM":
        m["timer"] = float(m.get("timer", 0.0)) - world_dt
        if m["timer"] <= 0:
            if right_alive and right_arm:
                base_ang = math.atan2(p["y"] - right_arm["y"], p["x"] - right_arm["x"])
                derived = sess.get_derived_stats()
                for off in (-0.32, 0.0, 0.32):
                    ang = base_ang + off
                    pid = f"p_{getattr(sess, 'next_proj_id', 1)}"
                    sess.next_proj_id = getattr(sess, "next_proj_id", 1) + 1
                    sess.projectiles.append({
                        "id": pid, "projKind": "ground_shockwave",
                        "x": right_arm["x"], "y": right_arm["y"],
                        "vx": math.cos(ang) * 440.0, "vy": math.sin(ang) * 440.0,
                        "r": 28, "dmg": round(derived["maxHp"] * 0.15 + m_eff["atk"] * 0.50),
                        "color": "#fbbf24", "ttl": 2.2, "isEnemy": True, "element": "steel",
                        "directPercentHit": True, "sourceLv": m["lv"], "sourceIsBoss": True,
                    })
                sess.play_sound("heavy")
            m["state"] = "IDLE"
            m["patternCd"] = 10.0
        return False

    m["patternCd"] = float(m.get("patternCd", 5.0)) - world_dt
    if m["patternCd"] > 0:
        return False

    if int(m.get("phase", 1)) == 1:
        cands = ["bombs", "verdant_meteor"]
        if left_alive:
            cands.append("rocket_punch")
        if right_alive:
            cands.extend(["shockwave", "focus_laser"])
        pick = random.choice(cands)
        if pick == "rocket_punch":
            m["state"] = "AGGD0_ROCKET_AIM"
            m["timer"] = 3.0
            sess.add_log("👊 [AGG-D0 왼팔 로켓 펀치 조준!] 3초 후 초고속 로켓 펀치를 발사합니다!")
        elif pick == "shockwave":
            m["state"] = "AGGD0_SHOCKWAVE_AIM"
            m["timer"] = 3.5
            sess.add_log("🌊 [AGG-D0 오른팔 지면 강타 준비!] 3.5초 후 전방으로 충격파 3줄을 방출합니다!")
        elif pick == "focus_laser" and right_arm:
            base_ang = math.atan2(p["y"] - right_arm["y"], p["x"] - right_arm["x"])
            cfgs = [
                (0.0, 44, 0.30, 1.0),
                (-0.28 - random.random() * 0.16, 22, 0.15, 0.5),
                (0.28 + random.random() * 0.16, 22, 0.15, 0.5),
            ]
            for off, w, hr, ar in cfgs:
                ang = base_ang + off
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "laser_beam", "phase": "warning", "zone": sess.zone_id,
                    "x1": right_arm["x"], "y1": right_arm["y"],
                    "x2": right_arm["x"] + math.cos(ang) * 1650.0,
                    "y2": right_arm["y"] + math.sin(ang) * 1650.0,
                    "width": w, "maxHpRatio": hr, "atkRatio": ar,
                    "bossAtk": m_eff["atk"], "element": "steel", "timer": 3.0,
                })
            m["patternCd"] = 13.6
            sess.add_log("⚡ [AGG-D0 집속 레이저 조준!] 오른팔 포구에서 3초 후 거대 레이저와 보조 레이저를 발사합니다!")
        elif pick == "bombs":
            living_arms = [a for a in (left_arm, right_arm) if a and a.get("alive")]
            placed: list[tuple[float, float]] = []
            min_y = max(430.0, float(m["y"]) + 220.0)
            span_y = max(120.0, bh - min_y - 90.0)
            for _ in range(5):
                bx = 180.0 + random.random() * (bw - 360.0)
                by = min_y + random.random() * span_y
                for _t in range(25):
                    cx = 140.0 + random.random() * (bw - 280.0)
                    cy = min_y + random.random() * span_y
                    if (
                        math.hypot(cx - m["x"], cy - m["y"]) >= 260.0
                        and all(math.hypot(cx - a["x"], cy - a["y"]) >= 165.0 for a in living_arms)
                        and all(math.hypot(cx - pb[0], cy - pb[1]) >= 75.0 for pb in placed)
                    ):
                        bx, by = cx, cy
                        break
                placed.append((bx, by))
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "time_bomb", "phase": "active", "zone": sess.zone_id,
                    "x": bx, "y": by, "vx": 0.0, "vy": 0.0, "r": 18, "explodeR": 85,
                    "timer": 7.5 + random.random() * 4.5,
                })
            m["patternCd"] = 10.0
            sess.add_log("💣 [AGG-D0 시한폭탄 투하!] 전장에 시한폭탄 5발이 떨어졌습니다! 일반 공격으로 본체에 밀어 넣으면 10초간 스턴됩니다!")
        else:
            for _ in range(3):
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "verdant_meteor", "phase": "warning", "zone": sess.zone_id,
                    "x": 140.0 + random.random() * (bw - 280.0),
                    "y": 230.0 + random.random() * (bh - 320.0),
                    "r": 85, "timer": 3.0, "maxTimer": 3.0, "tickInterval": 0.5,
                    "bossAtk": m_eff["atk"], "vgChance": 0.05, "vgDuration": 10.0,
                })
            m["patternCd"] = 10.0
            sess.add_log("☢️ [AGG-D0 농축 녹광석 사출!] 3초 후 거대 농축 녹광석 3개가 낙하합니다!")
    else:
        pick = random.choice(["scrap_barrage", "omni_laser", "overload_shield", "support_capsules"])
        if pick == "scrap_barrage":
            m["state"] = "AGGD0_SCRAP_WARN"
            m["timer"] = 1.0
            sess.add_log("⚙️ [AGG-D0 원형 고철 탄막 예고!] 1초 후 360도 원형 지그재그 탄막이 발사됩니다!")
        elif pick == "omni_laser":
            count = random.randint(7, 10)
            for i in range(count):
                ang = random.random() * math.pi * 2.0
                is_poison = (i % 3 == 0)
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "laser_beam", "phase": "warning", "zone": sess.zone_id,
                    "x1": m["x"], "y1": m["y"],
                    "x2": m["x"] + math.cos(ang) * 1650.0,
                    "y2": m["y"] + math.sin(ang) * 1650.0,
                    "width": 24, "maxHpRatio": 0.30, "atkRatio": 1.50,
                    "bossAtk": m_eff["atk"], "element": "poison" if is_poison else "steel",
                    "applyVerdantGlow": is_poison, "timer": 3.0,
                })
            m["patternCd"] = 11.1
            sess.add_log(f"⚡ [AGG-D0 전방향 레이저!] 3초 후 {count}줄의 전방향 레이저(녹색 독 레이저 포함)를 일제 발사합니다!")
        elif pick == "overload_shield":
            m["state"] = "AGGD0_OVERLOAD_SHIELD"
            m["timer"] = 15.0
            m["overloadShieldMax"] = round(m_eff["atk"] * 10)
            m["overloadShieldHp"] = m["overloadShieldMax"]
            sess.add_log(f"🛡️ [AGG-D0 긴급 과부하 보호막!] 15초 안에 보호막({m['overloadShieldMax']})을 파괴하지 못하면 최대 체력의 25%를 회복합니다!")
        else:
            count = random.randint(7, 10)
            for _ in range(count):
                sess.ground_hazards.append({
                    "id": _next_hazard_id(sess),
                    "kind": "support_capsule", "phase": "warning", "zone": sess.zone_id,
                    "x": 110.0 + random.random() * (bw - 220.0),
                    "y": 230.0 + random.random() * (bh - 320.0),
                    "r": 42, "bossAtk": m_eff["atk"], "timer": 3.0,
                })
            m["patternCd"] = 10.5
            sess.add_log(f"📦 [AGG-D0 지원 캡슐 투하!] 3초 후 지원 캡슐 {count}기가 낙하하여 AGG-D1~D3 골렘이 증원됩니다!")
    return False
