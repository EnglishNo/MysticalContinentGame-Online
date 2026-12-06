# -*- coding: utf-8 -*-
"""[core/physics_and_ai.py] 라즈베리 파이 4 백엔드 - 30Hz 물리 충돌, 투사체 궤적 및 몬스터/보스(발록·에리크·세라피리아) AI 상태 머신 모듈 (v2.0)"""
from __future__ import annotations
import math
import random
from typing import Any
from data.items_db import LOGICAL_W, LOGICAL_H
from core.element_and_status import tick_status_effects, is_entity_stunned, clear_status_effects, apply_status_effect
from core.technoria_boss_ai import step_ground_hazards, step_hemodrone_boss_ai, step_abomination_boss_ai, step_agg_d0_boss_ai, apply_boss_direct_percent_damage


RANGED_MONSTER_KINDS = {
    "elite_mage", "goblin_archer", "goblin_shaman", "orc_shaman",
    "pirate_gunner", "pirate_bomber", "viking_thrower", "viking_runepriest",
    "black_robe_warlock", "black_robe_marksman",
    "elite_pirate_sharpshooter", "elite_pirate_cannoneer",
}

HEAVY_MONSTER_KINDS = {
    "goblin_brute", "orc_juggernaut",
    "pirate_brawler", "viking_shieldbearer", "viking_berserker",
    "black_robe_enforcer", "elite_pirate_boatswain", "elite_pirate_royalguard",
}


def _add_segmented_h_wall(out: list[dict[str, Any]], y: float, h: float, portals: list[dict[str, Any]], gap_half: float = 64.0, max_w: float = 900.0):
    near = sorted(
        [pt for pt in portals if pt["y"] + pt["r"] + 28 >= y and pt["y"] - pt["r"] - 28 <= y + h],
        key=lambda pt: pt["x"],
    )
    cur_x = 0.0
    for pt in near:
        left_end = max(0.0, pt["x"] - gap_half)
        if left_end > cur_x:
            out.append({"x": cur_x, "y": y, "w": left_end - cur_x, "h": h})
        cur_x = max(cur_x, min(max_w, pt["x"] + gap_half))
    if cur_x < max_w:
        out.append({"x": cur_x, "y": y, "w": max_w - cur_x, "h": h})


def _add_segmented_v_wall(out: list[dict[str, Any]], x: float, w: float, portals: list[dict[str, Any]], gap_half: float = 64.0, max_h: float = 600.0):
    near = sorted(
        [pt for pt in portals if pt["x"] + pt["r"] + 28 >= x and pt["x"] - pt["r"] - 28 <= x + w],
        key=lambda pt: pt["y"],
    )
    cur_y = 0.0
    for pt in near:
        top_end = max(0.0, pt["y"] - gap_half)
        if top_end > cur_y:
            out.append({"x": x, "y": cur_y, "w": w, "h": top_end - cur_y})
        cur_y = max(cur_y, min(max_h, pt["y"] + gap_half))
    if cur_y < max_h:
        out.append({"x": x, "y": cur_y, "w": w, "h": max_h - cur_y})


def get_zone_solid_colliders(z: dict[str, Any], monsters: list[dict[str, Any]] | None = None, ground_hazards: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    if not z:
        return []
    colliders = list(z.get("obstacles") or [])
    zid = z.get("id", "")
    portals = z.get("portals") or []

    if zid in ("home_interior", "flower_villa"):
        colliders.append({"x": 0.0, "y": 0.0, "w": 900.0, "h": 118.0})
        colliders.append({"x": 0.0, "y": 566.0, "w": 900.0, "h": 34.0})
        _add_segmented_v_wall(colliders, 0.0, 28.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 872.0, 28.0, portals, 64.0)
    elif zid == "oceanblue_town":
        _add_segmented_h_wall(colliders, 0.0, 52.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 30.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 870.0, 30.0, portals, 64.0)
        colliders.append({"x": 0.0, "y": 476.0, "w": 672.0, "h": 124.0})
        colliders.append({"x": 672.0, "y": 538.0, "w": 228.0, "h": 62.0})
        colliders.append({"x": 772.0, "y": 392.0, "w": 128.0, "h": 146.0})
    elif zid in ("coastal_road_1", "coastal_road_2", "coastal_road_3"):
        _add_segmented_h_wall(colliders, 0.0, 50.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 30.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 870.0, 30.0, portals, 64.0)
        colliders.append({"x": 0.0, "y": 486.0, "w": 900.0, "h": 114.0})
    elif zid in ("flower_island_1", "flower_island_2"):
        _add_segmented_h_wall(colliders, 0.0, 66.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 30.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 870.0, 30.0, portals, 64.0)
        colliders.append({"x": 0.0, "y": 442.0, "w": 900.0, "h": 158.0})
    elif zid == "minatomachi":
        _add_segmented_h_wall(colliders, 0.0, 52.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 30.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 870.0, 30.0, portals, 64.0)
        colliders.append({"x": 0.0, "y": 458.0, "w": 648.0, "h": 142.0})
        colliders.append({"x": 648.0, "y": 536.0, "w": 252.0, "h": 64.0})
        colliders.append({"x": 766.0, "y": 388.0, "w": 134.0, "h": 148.0})
    elif zid in ("pirate_ship_1", "pirate_ship_2", "pirate_queen_office", "vs_pirate_queen"):
        _add_segmented_h_wall(colliders, 0.0, 86.0, portals, 64.0)
        _add_segmented_h_wall(colliders, 536.0, 64.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 32.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 868.0, 32.0, portals, 64.0)
    elif zid == "ragnar_room":
        _add_segmented_h_wall(colliders, 0.0, 78.0, portals, 64.0)
        _add_segmented_h_wall(colliders, 552.0, 48.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 32.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 868.0, 32.0, portals, 64.0)
    elif zid and str(zid).startswith("technoria_"):
        bw = float(z.get("worldW", 900.0))
        bh = float(z.get("worldH", 600.0))
        _add_segmented_h_wall(colliders, 0.0, 44.0, portals, 68.0, bw)
        _add_segmented_h_wall(colliders, bh - 44.0, 44.0, portals, 68.0, bw)
        _add_segmented_v_wall(colliders, 0.0, 34.0, portals, 68.0, bh)
        _add_segmented_v_wall(colliders, bw - 34.0, 34.0, portals, 68.0, bh)
        if zid == "technoria_base_camp":
            colliders.append({"x": 0.0, "y": bh - 122.0, "w": bw, "h": 122.0})
            colliders.append({"x": bw - 138.0, "y": 0.0, "w": 138.0, "h": 284.0})
            colliders.append({"x": bw - 86.0, "y": 284.0, "w": 86.0, "h": bh - 284.0})
    else:
        _add_segmented_h_wall(colliders, 0.0, 54.0, portals, 64.0)
        _add_segmented_h_wall(colliders, 546.0, 54.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 0.0, 34.0, portals, 64.0)
        _add_segmented_v_wall(colliders, 866.0, 34.0, portals, 64.0)
    if ground_hazards:
        for h in ground_hazards:
            if h.get("zone") == zid and h.get("kind") == "verdant_meteor" and h.get("phase") == "active":
                colliders.append({"x": float(h["x"]) - 22.0, "y": float(h["y"]) - 16.0, "w": 44.0, "h": 30.0})
    if zid == "technoria_control_room" and monsters:
        for m in monsters:
            if m.get("zone") != zid or not m.get("alive"):
                continue
            if m.get("kind") == "boss_agg_d0":
                colliders.append({"x": float(m["x"]) - 135.0, "y": float(m["y"]) - 110.0, "w": 270.0, "h": 215.0})
            elif m.get("bossPartOf") == "boss_agg_d0":
                colliders.append({"x": float(m["x"]) - 56.0, "y": float(m["y"]) - 52.0, "w": 112.0, "h": 104.0})
    return colliders


class PhysicsAndAIMixin:
    """라즈베리 파이 4 서버에서 수행하는 장애물 물리 충돌, 투사체 피격, 몬스터·보스(발록·에리크·세라피리아) AI 상태 머신 믹스인"""

    def collides_obstacle(self, x: float, y: float, r: float) -> bool:
        z = self.zones[self.zone_id]
        for ob in get_zone_solid_colliders(z, self.monsters, self.ground_hazards):
            cx = max(ob["x"], min(x, ob["x"] + ob["w"]))
            cy = max(ob["y"], min(y, ob["y"] + ob["h"]))
            if math.hypot(x - cx, y - cy) < r:
                return True
        return False

    def resolve_obstacle_overlap(self, entity: dict[str, Any] | None = None):
        ent = entity if entity is not None else self.player
        z = self.zones[self.zone_id]
        for ob in get_zone_solid_colliders(z, self.monsters, self.ground_hazards):
            cx = max(ob["x"], min(ent["x"], ob["x"] + ob["w"]))
            cy = max(ob["y"], min(ent["y"], ob["y"] + ob["h"]))
            dx = ent["x"] - cx
            dy = ent["y"] - cy
            dist = math.hypot(dx, dy)
            if dist < ent["r"]:
                if dist < 0.01:
                    ent["y"] = ob["y"] - ent["r"] - 2.0
                else:
                    push = (ent["r"] - dist) + 1.5
                    ent["x"] += (dx / dist) * push
                    ent["y"] += (dy / dist) * push

    def apply_enemy_damage_to_player(self, raw_atk: float, monster_name: str, monster_lv: int, is_boss: bool, custom_log: str | None = None, direct_dmg: int | None = None):
        p = self.player
        derived = self.get_derived_stats()
        if p["invulnTimer"] > 0:
            if p["dodgeTimer"] > 0:
                self.add_log(f"✨ [자이로 무적 회피 성공!] {monster_name}의 공격을 완벽히 흘려보냈습니다!")
            return
        if not is_boss and self.try_suspicious_pendant_evade(monster_lv, False):
            return
        min_floor = max(1, int(round(raw_atk * 0.18)))
        dmg = max(min_floor, int(round(raw_atk)) - derived["def"])
        p["hp"] = max(0.0, p["hp"] - dmg)
        # 피격 시 3초 무적 부여
        p["invulnTimer"] = 3.0
        has_super_armor = bool(derived.get("viking3Set") and float(p.get("attackMotionTimer", 0.0)) > 0)
        p["hitFlash"] = 0.08 if has_super_armor else 0.22
        if not has_super_armor:
            self.screen_shake = 14.0 if is_boss else 9.0
        self.spawn_particles(p["x"], p["y"], 26 if is_boss else 18, ["#f43f5e", "#fde047", "#ffffff"], 200, 5, 0.45)
        self.push_effect({
            "kind": "dmg_text",
            "x": p["x"], "y": p["y"] - 24,
            "text": f"🛡️슈퍼아머 -{dmg}" if has_super_armor else f"❗-{dmg}",
            "color": "#fbbf24" if has_super_armor else "#f43f5e",
            "ttl": 0.65,
        })
        sa_note = " (바이킹 3세트 슈퍼 아머로 경직 무시!)" if has_super_armor else ""
        self.add_log(custom_log or f"❗ [피격] Lv.{monster_lv} {monster_name}의 공격에 {dmg} 피해를 입었습니다.{sa_note}")
        if p["hp"] <= 0:
            self.trigger_player_death()

    def _lock_boss_dash_target(self, m: dict[str, Any], tx: float, ty: float):
        clamped_tx = max(48.0, min(852.0, tx))
        clamped_ty = max(48.0, min(552.0, ty))
        dx = clamped_tx - m["x"]
        dy = clamped_ty - m["y"]
        length = max(1.0, math.hypot(dx, dy))
        m["dashDirX"] = dx / length
        m["dashDirY"] = dy / length
        m["dashTx"] = max(48.0, min(852.0, m["x"] + m["dashDirX"] * min(440.0, length + 95.0)))
        m["dashTy"] = max(48.0, min(552.0, m["y"] + m["dashDirY"] * min(440.0, length + 95.0)))

    def _step_erik_boss_ai(self, m: dict[str, Any], p: dict[str, Any], world_dt: float):
        dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
        cur_spd = m["spd"] * (1.25 if m.get("enraged") else 1.0)
        if m.get("patternCd") is None:
            m["patternCd"] = 4.5
        m["mvx"] = m.get("vx", 0.0)
        m["mvy"] = m.get("vy", 0.0)

        if m["state"] == "IDLE":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 3.0
            if dist < 620.0:
                m["state"] = "CHASE"
            return

        if m["state"] == "CHASE":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 5.6
            m["patternCd"] -= world_dt
            if m["patternCd"] <= 0:
                m["patternCd"] = 7.0
                if random.random() < 0.5:
                    m["state"] = "ERIK_CHARGE_AXE"
                    m["timer"] = 3.0
                    m["axesLeft"] = 3
                    m["axeShotTimer"] = 0.0
                    self.spawn_particles(m["x"], m["y"], 28, ["#ef4444", "#f97316", "#fde047"], 210, 5, 0.55)
                    self.add_log("🪓 [에리크 분노 차징!] 에리크가 도끼를 머리 위로 치켜들며 붉은 분노 기운을 모읍니다! (3초 후 도끼 3연속 투척)")
                else:
                    m["state"] = "ERIK_CHARGE_DASH"
                    m["timer"] = 5.0
                    self._lock_boss_dash_target(m, p["x"], p["y"])
                    self.screen_shake = 8.0
                    self.spawn_particles(m["x"], m["y"], 32, ["#ef4444", "#fbbf24", "#ffffff"], 220, 5, 0.6)
                    self.add_log("💢 [에리크 대지 구르기!] 에리크가 발을 구르며 바닥에 붉은 돌진 궤적을 조준합니다! (5초 후 초고속 돌진)")
                return

            if dist <= 95.0:
                m["state"] = "TELEGRAPH"
                m["timer"] = 0.65
                m["tx"] = p["x"]
                m["ty"] = p["y"]
            else:
                dir_x = (p["x"] - m["x"]) / max(1.0, dist)
                dir_y = (p["y"] - m["y"]) / max(1.0, dist)
                step_vx = dir_x * cur_spd
                step_vy = dir_y * cur_spd
                m["mvx"] += step_vx
                m["mvy"] += step_vy
                m["x"] = max(40.0, min(860.0, m["x"] + step_vx * world_dt))
                m["y"] = max(40.0, min(560.0, m["y"] + step_vy * world_dt))
            return

        if m["state"] == "ERIK_CHARGE_AXE":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 9.0
            m["timer"] -= world_dt
            if m["timer"] <= 0:
                m["state"] = "ERIK_FIRE_AXE"
                m["axesLeft"] = 3
                m["axeShotTimer"] = 0.0
            return

        if m["state"] == "ERIK_FIRE_AXE":
            m["axeShotTimer"] = m.get("axeShotTimer", 0.0) - world_dt
            if m["axeShotTimer"] <= 0 and m.get("axesLeft", 0) > 0:
                ang = math.atan2(p["y"] - m["y"], p["x"] - m["x"])
                axe_spd = 395.0
                pid = f"p_{getattr(self, 'next_proj_id', 1)}"
                self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
                self.projectiles.append({
                    "id": pid,
                    "x": m["x"] + math.cos(ang) * 24.0,
                    "y": m["y"] + math.sin(ang) * 24.0,
                    "vx": math.cos(ang) * axe_spd,
                    "vy": math.sin(ang) * axe_spd,
                    "r": 13.0,
                    "dmg": int(round(m["atk"] * 1.25)),
                    "color": "#ef4444",
                    "ttl": 2.3,
                    "isEnemy": True,
                    "kind": "erik_axe",
                    "sourceLv": m["lv"],
                    "sourceIsBoss": True,
                })
                self.play_sound("slash3")
                self.spawn_particles(m["x"], m["y"], 14, ["#ef4444", "#fde047", "#ffffff"], 180, 4, 0.35)
                m["axesLeft"] -= 1
                m["axeShotTimer"] = 0.38
                self.add_log(f"🪓 [에리크 도끼 투척!] 회전하는 붉은 전투도끼가 날아옵니다! ({3 - m['axesLeft']}/3발)")
            if m.get("axesLeft", 0) <= 0 and m.get("axeShotTimer", 0.0) <= 0:
                m["state"] = "VULNERABLE"
                m["timer"] = 1.8
            return

        if m["state"] == "ERIK_CHARGE_DASH":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 11.0
            m["timer"] -= world_dt
            if m["timer"] > 0.9:
                self._lock_boss_dash_target(m, p["x"], p["y"])
            if m["timer"] <= 0:
                m["state"] = "ERIK_DASHING"
                m["timer"] = 0.52
                m["dashHit"] = False
                self.play_sound("heavy")
                self.screen_shake = 12.0
                self.add_log("💥 [에리크 분노의 돌진!!] 에리크가 붉은 궤적을 따라 맹렬하게 돌진합니다!")
            return

        if m["state"] == "ERIK_DASHING":
            m["timer"] -= world_dt
            dash_spd = 760.0
            step_vx = float(m.get("dashDirX", 1.0)) * dash_spd
            step_vy = float(m.get("dashDirY", 0.0)) * dash_spd
            m["mvx"] = step_vx
            m["mvy"] = step_vy
            m["x"] = max(44.0, min(856.0, m["x"] + step_vx * world_dt))
            m["y"] = max(44.0, min(556.0, m["y"] + step_vy * world_dt))
            self.resolve_obstacle_overlap(m)
            if not m.get("dashHit") and math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= m["r"] + p["r"] + 14.0:
                m["dashHit"] = True
                self.apply_enemy_damage_to_player(
                    round(m["atk"] * 1.85), m["name"], m["lv"], True,
                    f"💥 [에리크 돌진 직격!] {m['name']}의 분노 돌진에 부딪혀 큰 피해를 입었습니다!",
                )
            if m["timer"] <= 0:
                m["state"] = "VULNERABLE"
                m["timer"] = 2.0
            return

        if m["state"] == "TELEGRAPH":
            m["timer"] -= world_dt
            if m["timer"] <= 0:
                m["state"] = "ATTACK"
                m["timer"] = 0.28
                self.push_effect({"kind": "enemy_aoe", "x": m["x"], "y": m["y"], "r": 120, "ttl": 0.30, "maxTtl": 0.30})
                if math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 120.0 + p["r"]:
                    self.apply_enemy_damage_to_player(m["atk"], m["name"], m["lv"], True)
            return

        if m["state"] in ("ATTACK", "VULNERABLE"):
            m["timer"] -= world_dt
            if m["timer"] <= 0:
                m["state"] = "CHASE"

    def _fire_single_seraph_homing_orb(self, m: dict[str, Any], p: dict[str, Any], shot_idx: int):
        base_ang = math.atan2(p["y"] - m["y"], p["x"] - m["x"])
        offset_ang = ((shot_idx - 1) - 1.5) * 0.24
        ang = base_ang + offset_ang
        ox = max(40.0, min(860.0, m["x"] + math.cos(ang) * 48.0))
        oy = max(40.0, min(560.0, m["y"] + math.sin(ang) * 48.0))
        orb_spd = 145.2
        pid = f"p_{getattr(self, 'next_proj_id', 1)}"
        self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
        self.projectiles.append({
            "id": pid,
            "x": ox,
            "y": oy,
            "vx": math.cos(ang) * orb_spd,
            "vy": math.sin(ang) * orb_spd,
            "r": 12.0,
            "dmg": int(round(m["atk"] * 1.12)),
            "color": "#ec4899",
            "ttl": 3.0,
            "isEnemy": True,
            "homingSpeed": orb_spd,
            "destroyableByAttack": False,
            "kind": "seraph_homing_orb",
            "sourceLv": m["lv"],
            "sourceIsBoss": True,
        })
        self.play_sound("magic")
        self.spawn_particles(ox, oy, 18, ["#ec4899", "#38bdf8", "#ffffff"], 180, 4, 0.45)
        self.add_log(f"🔮 [세라피리아 유도 수구 발사 ({shot_idx}/4)!] 세라피리아가 플레이어를 유도 추적하는 심해 유도탄을 발사했습니다!")

    def _step_seraphiria_boss_ai(self, m: dict[str, Any], p: dict[str, Any], world_dt: float):
        dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
        if m.get("patternCd") is None:
            m["patternCd"] = 4.5
        m["mvx"] = m.get("vx", 0.0)
        m["mvy"] = m.get("vy", 0.0)

        if m["state"] == "SERAPH_STEALTH":
            m["state"] = "CHASE"
            if not m.get("stealthTimer") or m["stealthTimer"] <= 0:
                m["stealthTimer"] = m.get("timer") if m.get("timer", 0) > 0 else 16.0
                m["stealthTpTimer"] = 4.0

        if not m.get("phase2TransitionDone") and m["hp"] > 0 and (m["hp"] / max(1, m["maxHp"])) <= 0.50:
            m["phase2TransitionDone"] = True
            m["enraged"] = True
            self.screen_shake = 22.0
            self.push_effect({"kind": "seraphiria_phase2_burst", "x": m["x"], "y": m["y"], "r": 220, "ttl": 1.2, "maxTtl": 1.2})
            self.spawn_particles(m["x"], m["y"], 65, ["#ec4899", "#38bdf8", "#a855f7", "#ffffff"], 340, 7, 0.9)
            self.add_log("🌊 [페이즈 2 전환 연출!] 『해왕』 세라피리아가 심해의 폭주 기운을 방출하며 2페이즈에 돌입합니다!")

        if m["state"] == "IDLE":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 3.2
            if dist < 650.0:
                m["state"] = "CHASE"
            return

        # 16초 은신 버프 타이머 (이속 1.2배, 4초마다 플레이어 주변 텔레포트, 근접 시 일반 공격 유지)
        if float(m.get("stealthTimer", 0.0) or 0.0) > 0:
            m["stealthed"] = True
            m["stealthTimer"] -= world_dt
            m["stealthTpTimer"] = float(m.get("stealthTpTimer", 4.0)) - world_dt
            m["rippleTick"] = float(m.get("rippleTick", 0.0)) - world_dt
            if m["rippleTick"] <= 0:
                m["rippleTick"] = 0.24
                self.push_effect({"kind": "water_ripple", "x": m["x"], "y": m["y"] + 18, "r": 28, "ttl": 0.48, "maxTtl": 0.48})

            if m["stealthTpTimer"] <= 0 and m["stealthTimer"] > 0.15:
                m["stealthTpTimer"] = 4.0
                self.push_effect({"kind": "water_ripple", "x": m["x"], "y": m["y"], "r": 38, "ttl": 0.45, "maxTtl": 0.45})
                tp_ang = random.random() * math.pi * 2.0
                tp_dist = 78.0 + random.random() * 26.0
                m["x"] = max(52.0, min(848.0, p["x"] + math.cos(tp_ang) * tp_dist))
                m["y"] = max(52.0, min(548.0, p["y"] + math.sin(tp_ang) * tp_dist))
                self.resolve_obstacle_overlap(m)
                m["x"] = max(48.0, min(852.0, m["x"]))
                m["y"] = max(48.0, min(552.0, m["y"]))
                self.play_sound("dodge")
                self.push_effect({"kind": "water_ripple", "x": m["x"], "y": m["y"], "r": 44, "ttl": 0.55, "maxTtl": 0.55})
                self.spawn_particles(m["x"], m["y"], 24, ["#38bdf8", "#a855f7", "#e0f2fe"], 195, 5, 0.45)
                self.add_log(f"🌀 [세라피리아 은신 텔레포트!] 투명화 중인 세라피리아가 4초 주기로 플레이어 주변에 순간이동했습니다! (남은 은신: {int(math.ceil(m['stealthTimer']))}초)")

            if m["stealthTimer"] <= 0:
                m["stealthTimer"] = 0.0
                m["stealthed"] = False
                self.push_effect({"kind": "water_ripple", "x": m["x"], "y": m["y"], "r": 46, "ttl": 0.55, "maxTtl": 0.55})
                self.spawn_particles(m["x"], m["y"], 26, ["#38bdf8", "#ec4899", "#ffffff"], 210, 5, 0.45)
                self.add_log("🌫️ [세라피리아 은신 종료!] 16초가 경과하여 세라피리아의 투명화가 해제되었습니다!")
        else:
            m["stealthed"] = False

        # 유도탄 2초 간격 순차 발사 타이머 (최대 4발)
        if int(m.get("homingShotsLeft", 0) or 0) > 0:
            m["homingShotTimer"] = float(m.get("homingShotTimer", 0.0)) - world_dt
            if m["homingShotTimer"] <= 0:
                shot_idx = 5 - int(m["homingShotsLeft"])
                self._fire_single_seraph_homing_orb(m, p, shot_idx)
                m["homingShotsLeft"] = int(m["homingShotsLeft"]) - 1
                m["homingShotTimer"] = 2.0 if m["homingShotsLeft"] > 0 else 0.0

        cur_dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
        cur_spd = m["spd"] * (1.28 if m.get("enraged") else 1.0) * (1.2 if m.get("stealthed") else 1.0)

        if m["state"] == "CHASE":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * (7.6 if m.get("stealthed") else 6.0)
            if not m.get("stealthed") and int(m.get("homingShotsLeft", 0) or 0) <= 0:
                m["patternCd"] -= world_dt

            if not m.get("stealthed") and int(m.get("homingShotsLeft", 0) or 0) <= 0 and m["patternCd"] <= 0:
                m["patternCd"] = 7.0
                roll = random.random()
                if roll < 0.34:
                    m["stealthed"] = True
                    m["stealthTimer"] = 16.0
                    m["stealthTpTimer"] = 4.0
                    m["rippleTick"] = 0.0
                    self.spawn_particles(m["x"], m["y"], 28, ["#38bdf8", "#a855f7", "#e0f2fe"], 200, 5, 0.5)
                    self.add_log("🌫️ [세라피리아 안개 은신!] 세라피리아가 16초간 투명화(이속 1.2배 · 피격 불가) 상태로 전환합니다! (은신 중 4초마다 텔레포트하며 근접 시 평소처럼 공격)")
                elif roll < 0.67:
                    m["homingShotsLeft"] = 4
                    m["homingShotTimer"] = 0.0
                    if (m["hp"] / max(1, m["maxHp"])) <= 0.30:
                        self._lock_boss_dash_target(m, p["x"], p["y"])
                        m["state"] = "SERAPH_CHARGE_DASH"
                        m["dashesTotal"] = 1
                        m["dashesLeft"] = 1
                        m["timer"] = 1.5
                        m["dashHit"] = False
                        self.add_log("🌊 [해왕의 유도탄 + 광폭 돌진!] 체력이 30% 이하인 세라피리아가 유도탄 발사와 함께 돌진을 준비합니다!")
                    else:
                        self.add_log("🔮 [세라피리아 유도 수구 패턴 개시!] 세라피리아가 2초에 1발씩(최대 4발) 심해 유도탄을 발사합니다!")
                    return
                else:
                    m["state"] = "SERAPH_CHARGE_DASH"
                    m["timer"] = 1.5
                    m["dashesTotal"] = 3
                    m["dashesLeft"] = 3
                    self._lock_boss_dash_target(m, p["x"], p["y"])
                    self.spawn_particles(m["x"], m["y"], 30, ["#ec4899", "#f43f5e", "#fde047"], 220, 5, 0.55)
                    self.add_log("⚡ [세라피리아 해왕 돌진 준비!] 세라피리아가 해왕의 검을 겨누며 돌진 궤적을 조준합니다!")
                    return

            if cur_dist <= 105.0:
                m["state"] = "TELEGRAPH"
                m["timer"] = 0.60
                m["tx"] = p["x"]
                m["ty"] = p["y"]
            else:
                dir_x = (p["x"] - m["x"]) / max(1.0, cur_dist)
                dir_y = (p["y"] - m["y"]) / max(1.0, cur_dist)
                step_vx = dir_x * cur_spd
                step_vy = dir_y * cur_spd
                m["mvx"] += step_vx
                m["mvy"] += step_vy
                m["x"] = max(48.0, min(852.0, m["x"] + step_vx * world_dt))
                m["y"] = max(48.0, min(552.0, m["y"] + step_vy * world_dt))
                self.resolve_obstacle_overlap(m)
            return

        if m["state"] == "SERAPH_CHARGE_DASH":
            m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 10.0
            m["timer"] -= world_dt
            if m["timer"] > 0.45:
                self._lock_boss_dash_target(m, p["x"], p["y"])
            if m["timer"] <= 0:
                total_d = int(m.get("dashesTotal", 3) or 3)
                cur_idx = total_d - int(m.get("dashesLeft", 1) or 1) + 1
                m["state"] = "SERAPH_TRIPLE_DASHING"
                m["timer"] = 0.42
                m["dashHit"] = False
                self.play_sound("heavy")
                self.screen_shake = 12.0
                self.add_log(f"⚡ [세라피리아 해왕 돌진 ({cur_idx}/{total_d})!] 세라피리아가 검광과 함께 돌진합니다!")
            return

        if m["state"] == "SERAPH_TRIPLE_DASHING":
            m["timer"] -= world_dt
            dash_spd = 810.0
            step_vx = float(m.get("dashDirX", 1.0)) * dash_spd
            step_vy = float(m.get("dashDirY", 0.0)) * dash_spd
            m["mvx"] = step_vx
            m["mvy"] = step_vy
            m["x"] = max(48.0, min(852.0, m["x"] + step_vx * world_dt))
            m["y"] = max(48.0, min(552.0, m["y"] + step_vy * world_dt))
            self.resolve_obstacle_overlap(m)
            if not m.get("dashHit") and math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= m["r"] + p["r"] + 14.0:
                m["dashHit"] = True
                self.apply_enemy_damage_to_player(
                    round(m["atk"] * 1.75), m["name"], m["lv"], True,
                    "💥 [세라피리아 해왕 돌진 피격!] 세라피리아의 초고속 돌진에 휩쓸려 큰 피해를 입었습니다!",
                )
            if m["timer"] <= 0:
                m["dashesLeft"] = int(m.get("dashesLeft", 1) or 1) - 1
                if m["dashesLeft"] > 0:
                    m["state"] = "SERAPH_CHARGE_DASH"
                    m["timer"] = 1.5
                    self._lock_boss_dash_target(m, p["x"], p["y"])
                    self.spawn_particles(m["x"], m["y"], 20, ["#ec4899", "#f43f5e", "#fde047"], 180, 4, 0.45)
                else:
                    m["state"] = "VULNERABLE"
                    m["timer"] = 2.1
            return

        if m["state"] == "TELEGRAPH":
            m["timer"] -= world_dt
            if m["timer"] <= 0:
                m["state"] = "ATTACK"
                m["timer"] = 0.28
                self.play_sound("slash2")
                self.push_effect({"kind": "enemy_aoe", "x": m["x"], "y": m["y"], "r": 125, "ttl": 0.30, "maxTtl": 0.30})
                if math.hypot(p["x"] - m["x"], p["y"] - m["y"]) <= 125.0 + p["r"]:
                    self.apply_enemy_damage_to_player(
                        m["atk"], m["name"], m["lv"], True,
                        "⚔️ [은신 근접 베기!] 은신 중인 세라피리아가 근접 거리에서 해왕의 검을 휘둘렀습니다!" if m.get("stealthed") else None,
                    )
            return

        if m["state"] in ("ATTACK", "VULNERABLE"):
            m["timer"] -= world_dt
            if m["timer"] <= 0:
                m["state"] = "CHASE"

    def step(self, raw_dt: float):
        """라즈베리 파이 4에서 매 틱(30Hz) 실행되는 물리·전투·몬스터/보스 AI 시뮬레이션 루프"""
        if not self.is_game_view or self.game_over or self.is_talking_to_npc or self.is_modal_open:
            return

        if self.hit_stop_timer > 0:
            self.hit_stop_timer = max(0.0, self.hit_stop_timer - raw_dt)
            return

        world_dt = raw_dt
        if self.bullet_time_timer > 0:
            self.bullet_time_timer = max(0.0, self.bullet_time_timer - raw_dt)
            world_dt = raw_dt * 0.38

        p = self.player
        derived = self.get_derived_stats()

        if self.screen_shake > 0:
            self.screen_shake = max(0.0, self.screen_shake - raw_dt * 38.0)
        if p["comboTimer"] > 0:
            p["comboTimer"] = max(0.0, p["comboTimer"] - raw_dt)
        if float(p.get("pirateSetCdTimer", 0.0)) > 0:
            p["pirateSetCdTimer"] = max(0.0, float(p["pirateSetCdTimer"]) - raw_dt)
        if float(p.get("attackMotionTimer", 0.0)) > 0:
            p["attackMotionTimer"] = max(0.0, float(p["attackMotionTimer"]) - raw_dt)
        if p["hitComboDecay"] > 0:
            p["hitComboDecay"] = max(0.0, p["hitComboDecay"] - raw_dt)
            if p["hitComboDecay"] == 0:
                p["hitCount"] = 0

        for k in list(self.cooldown_left.keys()):
            if self.cooldown_left[k] > 0:
                self.cooldown_left[k] = max(0.0, self.cooldown_left[k] - raw_dt)

        if p["dodgeTimer"] > 0:
            p["dodgeTimer"] = max(0.0, p["dodgeTimer"] - raw_dt)
        if p["invulnTimer"] > 0:
            p["invulnTimer"] = max(0.0, p["invulnTimer"] - raw_dt)
        if p["hitFlash"] > 0:
            p["hitFlash"] = max(0.0, p["hitFlash"] - raw_dt)

        cur_zone = self.zones[self.zone_id]
        if cur_zone.get("isSafeZone"):
            p["hp"] = min(float(derived["maxHp"]), p["hp"] + 32.0 * raw_dt)
            p["mp"] = min(float(derived["maxMp"]), p["mp"] + 22.0 * raw_dt)

        if not getattr(self, "client_pos_synced", False):
            use_ext = (self.joy_x == 0.0 and self.joy_y == 0.0)
            jx = self.ext_joy_x if use_ext else self.joy_x
            jy = self.ext_joy_y if use_ext else self.joy_y
            mag = math.hypot(jx, jy)
            if mag >= 0.14:
                norm_x = jx / mag
                norm_y = jy / mag
                p["fx"] = norm_x
                p["fy"] = norm_y
                dash_boost = 2.55 if p["dodgeTimer"] > 0 else 1.0
                nx = max(26.0, min(float(cur_zone.get("worldW", LOGICAL_W)) - 26.0, p["x"] + norm_x * derived["spd"] * dash_boost * min(1.0, mag) * raw_dt))
                ny = max(26.0, min(float(cur_zone.get("worldH", LOGICAL_H)) - 26.0, p["y"] + norm_y * derived["spd"] * dash_boost * min(1.0, mag) * raw_dt))
                if not self.collides_obstacle(nx, p["y"], p["r"]):
                    p["x"] = nx
                if not self.collides_obstacle(p["x"], ny, p["r"]):
                    p["y"] = ny
        self.resolve_obstacle_overlap()

        # 투사체 물리 및 충돌 판정
        next_projectiles: list[dict[str, Any]] = []
        for proj in self.projectiles:
            dt = world_dt if proj.get("isEnemy") else raw_dt
            if proj.get("isEnemy") and proj.get("homingSpeed"):
                ang_to_p = math.atan2(p["y"] - proj["y"], p["x"] - proj["x"])
                hspd = float(proj["homingSpeed"])
                proj["vx"] = math.cos(ang_to_p) * hspd
                proj["vy"] = math.sin(ang_to_p) * hspd

            proj["x"] += proj["vx"] * dt
            proj["y"] += proj["vy"] * dt
            proj["ttl"] -= dt

            if proj.get("isEnemy"):
                if math.hypot(p["x"] - proj["x"], p["y"] - proj["y"]) <= proj["r"] + p["r"]:
                    if proj.get("directPercentHit"):
                        src_name = "AGG-D0 로켓 펀치" if proj.get("projKind") == "rocket_punch" else "AGG-D0 충격파"
                        apply_boss_direct_percent_damage(self, float(proj["dmg"]), src_name, str(proj.get("element", "steel")), f"💥 [{src_name} 직격!]")
                    else:
                        src_name = "에리크의 투척 도끼" if proj.get("kind") == "erik_axe" else ("세라피리아의 유도 수구" if proj.get("kind") == "seraph_homing_orb" else "적 탄환")
                        self.apply_enemy_damage_to_player(
                            float(proj["dmg"]), src_name, int(proj.get("sourceLv", 1) or 1), bool(proj.get("sourceIsBoss", False))
                        )
                    if proj.get("stunChance") and random.random() < float(proj["stunChance"]):
                        apply_status_effect(p, "stun", float(proj.get("stunDuration", 3.0)), is_player=True)
                    continue
            else:
                hit_monster = False
                for m in list(self.monsters):
                    if m["zone"] == self.zone_id and m["alive"] and not m.get("stealthed") and float(m.get("spawnFadeTimer", 0.0)) <= 0.0:
                        if math.hypot(m["x"] - proj["x"], m["y"] - proj["y"]) <= proj["r"] + m["r"]:
                            if m.get("invincible"):
                                self.push_effect({"kind": "dmg_text", "x": m["x"], "y": m["y"] - 24, "text": "🛡️ 무적!", "color": "#38bdf8", "ttl": 0.5})
                                hit_monster = True
                                break
                            temp_def_mult = float(m.get("tempDefMult", 1.0) if m.get("tempDefMult") is not None else 1.0)
                            m_def = int(round(int(m.get("def", 0) or 0) * temp_def_mult))
                            actual_dmg = max(int(round(proj["dmg"] * 0.22)), int(round(proj["dmg"] - m_def * 0.85)))
                            if m.get("state") == "AGGD0_OVERLOAD_SHIELD" and float(m.get("overloadShieldHp", 0.0)) > 0:
                                m["overloadShieldHp"] = max(0, int(m["overloadShieldHp"]) - actual_dmg)
                            else:
                                m["hp"] = max(0, int(m["hp"]) - actual_dmg)
                            m["flash"] = 0.16
                            p["hitCount"] = int(p.get("hitCount", 0)) + 1
                            p["hitComboDecay"] = 3.0
                            pkind = proj.get("kind")
                            hit_colors = ["#0ea5e9", "#38bdf8", "#e0f2fe"] if pkind in ("wave_shard", "pirate_ring") else ["#f97316", "#fde047", "#ffffff"]
                            self.spawn_particles(m["x"], m["y"], 16, hit_colors, 180, 5, 0.4)
                            prefix = "🌊" if pkind == "wave_shard" else ("🏴‍☠️" if pkind == "pirate_ring" else "🔥")
                            tcol = "#38bdf8" if pkind in ("wave_shard", "pirate_ring") else "#fb923c"
                            self.push_effect({"kind": "dmg_text", "x": m["x"], "y": m["y"] - 20, "text": f"{prefix}-{actual_dmg}", "color": tcol, "ttl": 0.55})
                            if pkind != "pirate_ring":
                                self.try_trigger_pirate_set_burst(derived)
                            if m["hp"] <= 0:
                                self.on_monster_defeated(m)
                            hit_monster = True
                            break
                if hit_monster:
                    continue

            if proj["ttl"] > 0 and 0 < proj["x"] < float(cur_zone.get("worldW", LOGICAL_W)) and 0 < proj["y"] < float(cur_zone.get("worldH", LOGICAL_H)):
                next_projectiles.append(proj)
        self.projectiles = next_projectiles

        # 몬스터 및 보스 AI 상태 머신
        step_ground_hazards(self, world_dt)
        tick_status_effects(p, world_dt, is_player=True, on_dot_damage=lambda pl, dmg: (
            pl.__setitem__("hp", max(0.0, float(pl["hp"]) - dmg)),
            self.push_effect({"kind": "dmg_text", "x": pl["x"], "y": pl["y"] - 28, "text": f"☣️ -{dmg}", "color": "#4ade80", "ttl": 0.65}),
            self.trigger_player_death() if pl["hp"] <= 0 else None
        ))
        zone_monsters = [m for m in self.monsters if m["zone"] == self.zone_id]
        for m in zone_monsters:
            if not m["alive"]:
                m["timer"] -= world_dt
                if m["timer"] <= 0 and not m.get("isBoss"):
                    m["alive"] = True
                    m["hp"] = m["maxHp"]
                    m["x"] = m["sx"]
                    m["y"] = m["sy"]
                    m["vx"] = 0.0
                    m["vy"] = 0.0
                    m["mvx"] = 0.0
                    m["mvy"] = 0.0
                    m["state"] = "SPAWNING"
                    m["spawnFadeDuration"] = 0.95
                    m["spawnFadeTimer"] = 0.95
                    clear_status_effects(m)
                continue
            if float(m.get("spawnFadeTimer", 0.0)) > 0.0:
                m["spawnFadeTimer"] = max(0.0, float(m["spawnFadeTimer"]) - world_dt)
                m["vx"] = 0.0
                m["vy"] = 0.0
                m["mvx"] = 0.0
                m["mvy"] = 0.0
                if m["spawnFadeTimer"] > 0.0:
                    m["state"] = "SPAWNING"
                    continue
                m["state"] = "IDLE"
            tick_status_effects(m, world_dt, is_player=False, on_dot_damage=lambda mon, dmg: (
                mon.__setitem__("hp", max(0, mon["hp"] - dmg)),
                mon.__setitem__("flash", 0.12),
                self.push_effect({"kind": "dmg_text", "x": mon["x"], "y": mon["y"] - 22, "text": f"☣️ -{dmg}", "color": "#4ade80", "ttl": 0.6}),
                self.on_monster_defeated(mon) if mon["hp"] <= 0 else None
            ))
            if not m["alive"] or is_entity_stunned(m):
                continue

            if m["flash"] > 0:
                m["flash"] = max(0.0, m["flash"] - raw_dt)

            if math.hypot(m["vx"], m["vy"]) > 2.0:
                m["x"] = max(32.0, min(float(cur_zone.get("worldW", LOGICAL_W)) - 32.0, m["x"] + m["vx"] * world_dt))
                m["y"] = max(32.0, min(float(cur_zone.get("worldH", LOGICAL_H)) - 32.0, m["y"] + m["vy"] * world_dt))
                decay = 0.05 ** world_dt
                m["vx"] *= decay
                m["vy"] *= decay
            else:
                m["vx"] = 0.0
                m["vy"] = 0.0

            if m.get("kind") == "boss_hemodrone":
                step_hemodrone_boss_ai(self, m, p, world_dt)
                continue
            if m.get("kind") == "boss_abomination":
                step_abomination_boss_ai(self, m, p, world_dt)
                continue
            if m.get("kind") == "boss_agg_d0":
                step_agg_d0_boss_ai(self, m, p, world_dt)
                continue
            if m.get("bossPartOf") == "boss_agg_d0":
                continue
            if m.get("kind") == "boss_erik":
                self._step_erik_boss_ai(m, p, world_dt)
                continue
            if m.get("kind") == "boss_seraphiria":
                self._step_seraphiria_boss_ai(m, p, world_dt)
                continue
            if m.get("isCloneOf"):
                m["blinkTimer"] = float(m.get("blinkTimer", 5.0)) - world_dt
                if m["blinkTimer"] <= 0:
                    m["blinkTimer"] = 5.0
                    m["darkBlinkTimer"] = 0.35
                elif float(m.get("darkBlinkTimer", 0.0)) > 0:
                    m["darkBlinkTimer"] = max(0.0, float(m["darkBlinkTimer"]) - world_dt)

            dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
            is_ranged = m["kind"] in RANGED_MONSTER_KINDS
            is_heavy = m["kind"] in HEAVY_MONSTER_KINDS
            detect_r = 620.0 if m.get("isBoss") else (360.0 + m["lv"] * 10.0)
            atk_r = 120.0 if m.get("isBoss") else (240.0 if is_ranged else (p["r"] + m["r"] + (18.0 if is_heavy else 12.0)))
            cur_spd = m["spd"] * (1.32 if m.get("enraged") else 1.0)

            m["mvx"] = m.get("vx", 0.0)
            m["mvy"] = m.get("vy", 0.0)

            st = m["state"]
            if st == "IDLE":
                m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 3.0
                if dist < detect_r:
                    m["state"] = "CHASE"
            elif st == "CHASE":
                m["animPhase"] = m.get("animPhase", 0.0) + world_dt * 5.6
                if dist <= atk_r:
                    m["state"] = "TELEGRAPH"
                    if m.get("isBoss"):
                        patterns = ("flame_breath", "abyss_charge", "meteor_nova")
                        pat_idx = int(m.get("patIdx", 0))
                        m["pattern"] = patterns[pat_idx % len(patterns)]
                        m["patIdx"] = pat_idx + 1
                        m["timer"] = 0.72 if m.get("enraged") else 0.90
                    else:
                        m["timer"] = 0.52 if is_ranged else (0.45 if is_heavy else 0.34)
                    m["tx"] = p["x"]
                    m["ty"] = p["y"]
                else:
                    dir_x = (p["x"] - m["x"]) / max(1.0, dist)
                    dir_y = (p["y"] - m["y"]) / max(1.0, dist)
                    for other in zone_monsters:
                        if other is not m and other["alive"]:
                            od = math.hypot(m["x"] - other["x"], m["y"] - other["y"])
                            min_sep = m["r"] + other["r"] - 4.0
                            if 0.1 < od < min_sep:
                                dir_x += ((m["x"] - other["x"]) / od) * 0.28
                                dir_y += ((m["y"] - other["y"]) / od) * 0.28
                    dir_len = max(0.01, math.hypot(dir_x, dir_y))
                    step_vx = (dir_x / dir_len) * cur_spd
                    step_vy = (dir_y / dir_len) * cur_spd
                    m["mvx"] += step_vx
                    m["mvy"] += step_vy
                    mnx = max(32.0, min(float(cur_zone.get("worldW", LOGICAL_W)) - 32.0, m["x"] + step_vx * world_dt))
                    mny = max(32.0, min(float(cur_zone.get("worldH", LOGICAL_H)) - 32.0, m["y"] + step_vy * world_dt))
                    if not self.collides_obstacle(mnx, m["y"], m["r"]):
                        m["x"] = mnx
                    if not self.collides_obstacle(m["x"], mny, m["r"]):
                        m["y"] = mny
                    self.resolve_obstacle_overlap(m)
            elif st == "TELEGRAPH":
                if not is_ranged and dist > p["r"] + m["r"] - 2.0:
                    lx = (p["x"] - m["x"]) / max(1.0, dist)
                    ly = (p["y"] - m["y"]) / max(1.0, dist)
                    step_vx = lx * cur_spd * 0.55
                    step_vy = ly * cur_spd * 0.55
                    m["mvx"] += step_vx
                    m["mvy"] += step_vy
                    m["x"] = max(32.0, min(float(cur_zone.get("worldW", LOGICAL_W)) - 32.0, m["x"] + step_vx * world_dt))
                    m["y"] = max(32.0, min(float(cur_zone.get("worldH", LOGICAL_H)) - 32.0, m["y"] + step_vy * world_dt))
                m["timer"] -= world_dt
                if m["timer"] <= 0:
                    m["state"] = "ATTACK"
                    m["timer"] = 0.26
                    now_dist = math.hypot(p["x"] - m["x"], p["y"] - m["y"])
                    if is_ranged:
                        base_ang = math.atan2(p["y"] - m["y"], p["x"] - m["x"])
                        single_shot_kinds = {"goblin_archer", "pirate_gunner", "viking_thrower", "black_robe_marksman", "elite_pirate_sharpshooter"}
                        dual_shot_kinds = {"goblin_shaman", "pirate_bomber", "viking_runepriest"}
                        spreads = (0.0,) if m["kind"] in single_shot_kinds else ((-0.14, 0.14) if m["kind"] in dual_shot_kinds else (-0.20, 0.0, 0.20))
                        proj_spd = min(420.0, 265.0 + m["lv"] * 8.0)
                        proj_color = m.get("color") or "#f43f5e"
                        for off in spreads:
                            pid = f"p_{getattr(self, 'next_proj_id', 1)}"
                            self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
                            self.projectiles.append({
                                "id": pid,
                                "x": m["x"], "y": m["y"],
                                "vx": math.cos(base_ang + off) * proj_spd,
                                "vy": math.sin(base_ang + off) * proj_spd,
                                "r": 9.0,
                                "dmg": m["atk"], "color": proj_color, "ttl": 2.2, "isEnemy": True,
                                "sourceLv": m["lv"], "sourceIsBoss": bool(m.get("isBoss")),
                            })
                    else:
                        hit_r = 146.0 if m.get("isBoss") else (94.0 if is_heavy else 76.0)
                        self.push_effect({"kind": "enemy_aoe", "x": m["x"], "y": m["y"], "r": hit_r, "ttl": 0.30, "maxTtl": 0.30})
                        if m.get("isBoss"):
                            self.screen_shake = 12.0
                            b_cnt = 12 if m.get("enraged") else 8
                            b_spd = 250.0 if m.get("enraged") else 215.0
                            pat_idx = int(m.get("patIdx", 0))
                            for b in range(b_cnt):
                                bang = (math.pi * 2.0 * b) / b_cnt + (pat_idx * 0.25)
                                pid = f"p_{getattr(self, 'next_proj_id', 1)}"
                                self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
                                self.projectiles.append({
                                    "id": pid,
                                    "x": m["x"], "y": m["y"],
                                    "vx": math.cos(bang) * b_spd,
                                    "vy": math.sin(bang) * b_spd,
                                    "r": 10.0, "dmg": int(round(m["atk"] * 0.85)),
                                    "color": "#f43f5e", "ttl": 2.4, "isEnemy": True,
                                    "sourceLv": m["lv"], "sourceIsBoss": True,
                                })
                        if now_dist <= hit_r + p["r"]:
                            before_hp = float(p["hp"])
                            raw_atk = int(round(m["atk"] * 1.30)) if (m.get("isBoss") and m.get("enraged")) else int(m["atk"])
                            self.apply_enemy_damage_to_player(raw_atk, m["name"], m["lv"], bool(m.get("isBoss")))
                            if m.get("summonedBy") and float(m.get("lifestealToBossRatio", 0.0)) > 0:
                                dealt_hp = max(0.0, before_hp - float(p["hp"]))
                                if dealt_hp > 0:
                                    boss_m = next((b for b in self.monsters if b.get("id") == m["summonedBy"] and b.get("zone") == self.zone_id and b.get("alive")), None)
                                    if boss_m:
                                        heal_b = round(dealt_hp * float(m["lifestealToBossRatio"]))
                                        boss_m["hp"] = min(int(boss_m["maxHp"]), int(boss_m["hp"]) + heal_b)
                                        self.push_effect({"kind": "dmg_text", "x": boss_m["x"], "y": boss_m["y"] - 32, "text": f"🩸+{heal_b}", "color": "#fb7185", "ttl": 0.7})
            elif st == "ATTACK":
                m["timer"] -= world_dt
                if m["timer"] <= 0:
                    if m.get("isBoss"):
                        m["state"] = "VULNERABLE"
                        m["timer"] = 1.90 if m.get("enraged") else 2.40
                    else:
                        m["state"] = "CHASE"
            elif st == "VULNERABLE":
                m["timer"] -= world_dt
                if m["timer"] <= 0:
                    m["state"] = "CHASE"

        self.tick_seq += 1
