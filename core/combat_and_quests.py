# -*- coding: utf-8 -*-
"""[core/combat_and_quests.py] 라즈베리 파이 4 백엔드 - 전투 판정, 세트/고유 효과, 퀘스트(1~20장), 상점, 대장간 제작, 항해 연동 모듈 (v2.0)"""
from __future__ import annotations
import math
import random
from typing import Any
from datetime import datetime, timezone, timedelta
from core.element_and_status import get_player_element_profile, compute_element_damage_multiplier, clear_status_effects
from core.technoria_boss_ai import clear_ground_hazards, knockback_time_bombs_from_attack
from data.items_db import (
    CLASSES, ITEMS, TITLE_UNLOCK_RULES, SHOP_CATALOG, SHOP_CATALOG_BY_TOWN, CRAFT_RECIPES,
    MAX_SKILL_LEVEL, MAX_PLAYER_LEVEL, SKILL_KEYS, SKILL_LABELS, COOLDOWNS, clamp_skill_level,
)
from data.quests_db import QUESTS, format_gender_dialog
from data.zones_db import get_nearest_town_zone
import copy
from data.monsters_db import create_initial_monsters

_ZONE_MONSTER_TEMPLATES: dict[str, list[dict[str, Any]]] | None = None

def _create_zone_monsters(zone_id: str) -> list[dict[str, Any]]:
    global _ZONE_MONSTER_TEMPLATES
    if _ZONE_MONSTER_TEMPLATES is None:
        tpl: dict[str, list[dict[str, Any]]] = {}
        for m in create_initial_monsters():
            tpl.setdefault(m["zone"], []).append(m)
        _ZONE_MONSTER_TEMPLATES = tpl
    return [copy.deepcopy(m) for m in _ZONE_MONSTER_TEMPLATES.get(zone_id, [])]


ZONE_ENTRY_CONDITIONS: dict[str, dict[str, str]] = {
    "flower_island_1":     {"questId": "main_7",  "mode": "completed",           "reqText": "메인 7장 클리어"},
    "flower_island_2":     {"questId": "main_7",  "mode": "completed",           "reqText": "메인 7장 클리어"},
    "flower_villa":        {"questId": "main_8",  "mode": "completed",           "reqText": "메인 8장 클리어"},
    "beer_cave_1":         {"questId": "main_12", "mode": "active_or_completed", "reqText": "메인 12장 수락"},
    "beer_cave_2":         {"questId": "main_12", "mode": "active_or_completed", "reqText": "메인 12장 수락"},
    "beer_cave_3":         {"questId": "main_12", "mode": "active_or_completed", "reqText": "메인 12장 수락"},
    "erik_room":           {"questId": "main_14", "mode": "active_or_completed", "reqText": "메인 14장 수락"},
    "ragnar_room":         {"questId": "main_14", "mode": "completed",           "reqText": "메인 14장 클리어"},
    "pirate_path_1":       {"questId": "main_16", "mode": "active_or_completed", "reqText": "메인 16장 수락"},
    "pirate_path_2":       {"questId": "main_16", "mode": "active_or_completed", "reqText": "메인 16장 수락"},
    "pirate_ship_1":       {"questId": "main_16", "mode": "completed",           "reqText": "메인 16장 클리어"},
    "pirate_ship_2":       {"questId": "main_16", "mode": "completed",           "reqText": "메인 16장 클리어"},
    "pirate_queen_office": {"questId": "main_17", "mode": "completed",           "reqText": "메인 17장 클리어"},
    "vs_pirate_queen":     {"questId": "main_18", "mode": "active_or_completed", "reqText": "메인 18장 수락"},
    "minatomachi":         {"questId": "main_20", "mode": "active_or_completed", "reqText": "메인 20장 수락"},
}


class CombatAndQuestsMixin:
    def _current_kst_date(self) -> str:
        return datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d")

    def ensure_today_daily_quest_pool(self) -> list[str]:
        all_daily_ids = [q["id"] for q in QUESTS if q.get("category") == "daily"]
        valid = set(all_daily_ids)
        existing = [x for x in (self.daily_quest_ids or []) if x in valid]
        existing = list(dict.fromkeys(existing))
        if len(existing) == 4:
            self.daily_quest_ids = existing
            return existing
        active_or_done = [
            qid for qid in all_daily_ids
            if self.quest_states.get(qid, {}).get("status") in ("active", "completed")
        ]
        picked = []
        for qid in existing + active_or_done:
            if qid in valid and qid not in picked and len(picked) < 4:
                picked.append(qid)
        rem = [qid for qid in all_daily_ids if qid not in picked]
        random.shuffle(rem)
        while len(picked) < 4 and rem:
            picked.append(rem.pop())
        self.daily_quest_ids = picked
        return picked

    def check_and_reset_daily_quests_kst(self, silent: bool = False) -> bool:
        today = self._current_kst_date()
        if not self.daily_quest_date_kst:
            self.daily_quest_date_kst = today
            self.ensure_today_daily_quest_pool()
            return False
        if self.daily_quest_date_kst != today:
            self.daily_quest_date_kst = today
            all_daily_ids = [q["id"] for q in QUESTS if q.get("category") == "daily"]
            for qid in all_daily_ids:
                self.quest_states[qid] = {"status": "unaccepted", "progress": 0}
            pool = list(all_daily_ids)
            random.shuffle(pool)
            self.daily_quest_ids = pool[:4]
            daily_items = {"daily_mech_chip", "daily_verdant_sample", "daily_golem_core", "daily_ancient_log"}
            self.player["inventory"] = [it for it in self.player["inventory"] if it.get("id") not in daily_items]
            if not silent:
                self.add_log(f"☀️ [일일 퀘스트 초기화] 한국 시간 자정({today})이 되어 오늘의 「테크노리아」 일일 조사 퀘스트 4종이 새로 배정되었습니다!")
            self.mark_save_dirty()
            return True
        self.ensure_today_daily_quest_pool()
        return False

    def is_daily_quest_available_today(self, q: dict[str, Any]) -> bool:
        if not q or q.get("category") != "daily":
            return True
        return q["id"] in self.ensure_today_daily_quest_pool()

    def sync_control_room_zone_name(self):
        cr = self.zones.get("technoria_control_room")
        if not cr:
            return
        q11 = self.quest_states.get("technoria_11", {})
        q12 = self.quest_states.get("technoria_12", {})
        revealed = bool(
            self.story_flags.get("aggd0Defeated")
            or q11.get("status") == "completed"
            or (q11.get("status") == "active" and q11.get("progress", 0) >= 1)
            or q12.get("status") in ("active", "completed")
        )
        cr["name"] = "⚡ 발전소 통제실" if revealed else "⚡ ???"
        hub = self.zones.get("technoria_golem_hub")
        if hub and isinstance(hub.get("portals"), list):
            for pt in hub["portals"]:
                if pt.get("target") == "technoria_control_room":
                    pt["label"] = "⬆️ 발전소 통제실" if revealed else "⬆️ ???"

    """라즈베리 파이 4 서버에서 수행하는 전투/스킬 데미지 계산, 세트/고유 효과, 보스 카운터, 퀘스트 1~20장, 상점/제작 처리 믹스인"""

    def is_quest_condition_satisfied(self, quest_id: str, mode: str = "completed") -> bool:
        if not quest_id:
            return True
        qs = self.get_quest_state(quest_id)
        if mode == "active_or_completed":
            return qs["status"] in ("active", "completed")
        return qs["status"] == "completed"

    def is_zone_entry_allowed(self, target_zone_id: str) -> bool:
        rule = ZONE_ENTRY_CONDITIONS.get(target_zone_id)
        if not rule:
            return True
        return self.is_quest_condition_satisfied(rule["questId"], rule["mode"])

    def is_portal_unlocked(self, portal: dict[str, Any]) -> bool:
        if not portal:
            return False
        if portal.get("lockWhileBossAlive"):
            b_qid = portal.get("bypassBossLockAfterQuestId")
            bypassed = bool(b_qid and self.get_quest_state(b_qid).get("status") == "completed")
            if not bypassed:
                alive_boss = any(m["zone"] == self.zone_id and m.get("isBoss") and m["alive"] for m in self.monsters)
                if alive_boss:
                    return False
        unlock_qid = portal.get("unlockQuestId")
        if unlock_qid:
            mode = portal.get("unlockMode") or "active_or_completed"
            if not self.is_quest_condition_satisfied(unlock_qid, mode):
                return False
        return self.is_zone_entry_allowed(str(portal.get("target") or ""))

    def get_zone_lock_reason(self, target_zone_id: str, portal: dict[str, Any] | None = None) -> str:
        rule = ZONE_ENTRY_CONDITIONS.get(target_zone_id)
        quest_id = (portal and portal.get("unlockQuestId")) or (rule and rule.get("questId"))
        mode = (portal and portal.get("unlockMode")) or (rule and rule.get("mode")) or "completed"
        q_obj = next((q for q in QUESTS if q["id"] == quest_id), None)
        q_title = q_obj["title"] if q_obj else (rule["reqText"] if rule else "선행 퀘스트")
        action_word = "수락(진행)" if mode == "active_or_completed" else "클리어"
        return f"{q_title} {action_word} 후 입장 가능"

    def can_npc_offer_sailing(self, npc: dict[str, Any] | None) -> bool:
        if not npc:
            return False
        is_nav = bool(npc.get("canSail") or npc.get("id") in ("navigator_seiren", "seiren_flower", "seiren_beercave", "navigator_minato", "seiren_technoria"))
        if not is_nav:
            return False
        return self.get_quest_state("main_7")["status"] == "completed"

    def is_quest_prerequisite_met(self, q: dict[str, Any]) -> bool:
        if not q or (q.get("category") == "daily" and not self.is_daily_quest_available_today(q)):
            return False
        if self.player["level"] < int(q.get("prereqMinLevel", 1)):
            return False
        pre_id = q.get("prereqQuestId")
        if pre_id:
            pre = self.quest_states.get(pre_id)
            if not pre or pre.get("status") != "completed":
                return False
        return True

    def get_quest_state(self, q_id: str) -> dict[str, Any]:
        if q_id not in self.quest_states:
            self.quest_states[q_id] = {"status": "unaccepted", "progress": 0}
        return self.quest_states[q_id]

    def calculate_monster_kill_reward(self, m: dict[str, Any], derived: dict[str, Any] | None = None) -> dict[str, Any]:
        if derived is None:
            derived = self.get_derived_stats()
        base_exp = max(0, int(m.get("exp", 0) or 0))
        base_gold = max(0, int(m.get("gold", 0) or 0))
        lv_diff = abs(int(self.player.get("level", 1)) - int(m.get("lv", 1)))
        level_mult = max(0.0, round(1.0 - lv_diff * 0.10, 2))
        bonus_mult = float(derived.get("expGoldBonusMult", 1.0) or 1.0)
        final_exp = max(0, int(round(base_exp * level_mult * bonus_mult)))
        final_gold = max(0, int(round(base_gold * level_mult * bonus_mult)))
        return {
            "exp": final_exp,
            "gold": final_gold,
            "lvDiff": lv_diff,
            "penaltyPct": min(100, lv_diff * 10),
            "seaKingBonus": bonus_mult > 1.0,
        }

    def check_level_up(self) -> bool:
        p = self.player
        if p["level"] >= MAX_PLAYER_LEVEL:
            p["level"] = MAX_PLAYER_LEVEL
            return False
        leveled = False
        while p["level"] < MAX_PLAYER_LEVEL and p["exp"] >= p["expNext"]:
            p["exp"] -= p["expNext"]
            p["level"] += 1
            p["expNext"] = int(round(p["expNext"] * 1.35))
            p["baseHp"] += 34
            p["baseAtk"] += 7
            p["baseDef"] += 3
            p["sp"] += 1
            derived = self.get_derived_stats()
            p["hp"] = float(derived["maxHp"])
            p["mp"] = float(derived["maxMp"])
            leveled = True
            self.play_sound("levelup")
            max_tag = " (MAX!)" if p["level"] >= MAX_PLAYER_LEVEL else ""
            self.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 46, "text": f"🎉 LEVEL UP! Lv.{p['level']}{max_tag}", "color": "#fde047", "ttl": 1.15})
            self.add_log(f"🎉 [RPi4 백엔드 레벨업] Lv.{p['level']}{max_tag} 달성! (체력/공격력/방어력 상승 & SP +1)")
        return leveled

    def trigger_player_death(self):
        p = self.player
        p["hp"] = 0.0
        exp_loss = max(1, int(round(p["exp"] * 0.05))) if p["exp"] > 0 else 0
        p["exp"] = max(0, p["exp"] - exp_loss)
        self.last_exp_lost = exp_loss
        self.game_over = True
        self.player_dead = True
        self.respawn_town_id = get_nearest_town_zone(self.zone_id)
        town_name = self.zones.get(self.respawn_town_id, {}).get("name", "포레스트 타운")
        self.add_log(f"💀 [전투 불능] 플레이어가 쓰러졌습니다! 경험치 5%(-{exp_loss} EXP)가 감소했으며, 부활 시 인근 안전지대 [{town_name}]에서 시작합니다.")
        self.emit_event({"kind": "player_death", "expLoss": exp_loss, "respawnTownId": self.respawn_town_id})
        self.mark_save_dirty()

    def revive_at_nearest_town(self):
        derived = self.get_derived_stats()
        target_town = self.respawn_town_id or get_nearest_town_zone(self.zone_id)
        if target_town not in self.zones:
            target_town = "forest_town"
        self.game_over = False
        self.player_dead = False
        self.player["hp"] = float(derived["maxHp"])
        self.player["mp"] = float(derived["maxMp"])
        self.projectiles = []
        self.switch_zone(target_town, 310.0, 300.0, force_allow=True)
        self.add_log(f"✨ [안전지대 부활] [{self.zones[target_town]['name']}]에서 체력과 마나를 모두 회복하고 부활했습니다!")
        self.mark_save_dirty()

    def switch_zone(self, target_zone_id: str, sx: float = 120.0, sy: float = 300.0, force_allow: bool = False):
        if target_zone_id not in self.zones:
            return
        if not force_allow and not self.is_zone_entry_allowed(target_zone_id):
            lock_reason = self.get_zone_lock_reason(target_zone_id)
            target_name = self.zones[target_zone_id].get("name", target_zone_id)
            self.push_effect({"kind": "dmg_text", "x": self.player["x"], "y": self.player["y"] - 32, "text": f"🔒 {lock_reason}", "color": "#f43f5e", "ttl": 1.1})
            self.add_log(f"🔒 [입장 조건 미충족] \"{target_name}\" 구역은 [{lock_reason}] 조건 달성 후에 입장할 수 있습니다!")
            return

        self.zone_id = target_zone_id
        self.player["x"] = float(sx)
        self.player["y"] = float(sy)
        # 맵 이동 직후 중복 터치/입력으로 반대 포털을 즉시 다시 타는 현상 방지
        self.cooldown_left["interact"] = max(float(self.cooldown_left.get("interact", 0.0)), 0.95)
        self.is_talking_to_npc = False
        self.projectiles = []
        self.ground_hazards = []
        # 전체 144마리 재생성 대신, 이전 존 동적 소환수 제거 + 목표 존 몬스터만 즉시 초기화 (포탈 전환 버벅거림 제거)
        kept = [
            m for m in self.monsters
            if m.get("zone") != target_zone_id
            and not m.get("isCloneOf")
            and not m.get("summonedBy")
            and not str(m.get("id", "")).startswith("agg_reinf_")
        ]
        kept.extend(_create_zone_monsters(target_zone_id))
        self.monsters = kept
        self.meta_dirty = True
        self.spawn_particles(sx, sy, 25, ["#38bdf8", "#c084fc", "#ffffff"], 180, 5, 0.5)

        q6 = self.get_quest_state("main_6")
        if q6["status"] == "active" and target_zone_id == "oceanblue_town":
            q6["progress"] = 1
            self.add_log("🌊 [오션블루 타운 도착!] 메인 6장 목표 달성! [오션블루 촌장 마리나]와 대화(Enter/F)하여 퀘스트를 완료하세요!")

        z_obj = self.zones[target_zone_id]
        safe_note = " (🛡️ 적이 없는 안전지대 - HP/MP 자동 회복)" if z_obj.get("isSafeZone") else ""
        self.add_log(f"📍 [지역 이동] {z_obj['name']}{safe_note}(으)로 진입했습니다!")
        self.mark_save_dirty()

    def trigger_sea_king_wave_shards(self, aim_angle: float, derived: dict[str, Any]):
        p = self.player
        shard_dmg = max(1, int(round(derived["atk"] * 0.42)))
        for off in (-0.26, 0.0, 0.26):
            ang = aim_angle + off
            pid = f"p_{getattr(self, 'next_proj_id', 1)}"
            self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
            self.projectiles.append({
                "id": pid,
                "x": p["x"] + math.cos(ang) * 24.0,
                "y": p["y"] + math.sin(ang) * 24.0,
                "vx": math.cos(ang) * 410.0,
                "vy": math.sin(ang) * 410.0,
                "r": 9.0,
                "dmg": shard_dmg,
                "color": "#38bdf8",
                "ttl": 0.65,
                "isEnemy": False,
                "kind": "wave_shard",
            })
        self.spawn_particles(p["x"] + p["fx"] * 24, p["y"] + p["fy"] * 24, 14, ["#0ea5e9", "#38bdf8", "#2dd4bf", "#e0f2fe"], 185, 4, 0.35)

    def try_trigger_pirate_set_burst(self, derived: dict[str, Any]):
        p = self.player
        if not derived or not derived.get("pirate3Set"):
            return
        if float(p.get("pirateSetCdTimer", 0.0) or 0.0) > 0:
            return
        if random.random() >= 0.08:
            return
        p["pirateSetCdTimer"] = 10.0
        bullet_count = 10
        burst_dmg = max(1, int(round(derived["atk"] * 1.15)))
        for i in range(bullet_count):
            ang = (math.pi * 2.0 * i) / bullet_count
            pid = f"p_{getattr(self, 'next_proj_id', 1)}"
            self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
            self.projectiles.append({
                "id": pid,
                "x": p["x"] + math.cos(ang) * 18.0,
                "y": p["y"] + math.sin(ang) * 18.0,
                "vx": math.cos(ang) * 360.0,
                "vy": math.sin(ang) * 360.0,
                "r": 10.0,
                "dmg": burst_dmg,
                "color": "#38bdf8",
                "ttl": 1.25,
                "isEnemy": False,
                "kind": "pirate_ring",
            })
        self.spawn_particles(p["x"], p["y"], 28, ["#38bdf8", "#2dd4bf", "#fbbf24", "#ffffff"], 230, 5, 0.5)
        self.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 38, "text": "🏴‍☠️ 해적 3세트! 원형 포격 발사!", "color": "#38bdf8", "ttl": 0.95})
        self.add_log("🏴‍☠️ [해적 3세트 발동!] 공격 중 8% 확률이 터져 사방으로 원형 해적 투사체를 발사합니다! (쿨타임 10초)")

    def try_suspicious_pendant_evade(self, monster_lv: int = 1, is_boss: bool = False) -> bool:
        if is_boss:
            return False
        derived = self.get_derived_stats()
        if not derived.get("hasSuspiciousPendant"):
            return False
        p = self.player
        lv_diff = max(0, int(monster_lv or 1) - int(p.get("level", 1)))
        evade_chance = max(0.0, 0.10 - lv_diff * 0.02)
        if evade_chance <= 0.0:
            return False
        if random.random() < evade_chance:
            self.spawn_particles(p["x"], p["y"], 16, ["#c084fc", "#38bdf8", "#ffffff"], 170, 4, 0.4)
            self.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 28, "text": f"🔮 펜던트 회피! ({int(round(evade_chance * 100))}%)", "color": "#c084fc", "ttl": 0.75})
            self.add_log(f"🔮 [수상한 펜던트 발동!] 신비한 암석의 힘으로 일반 몬스터(Lv.{monster_lv})의 공격을 회피했습니다!")
            return True
        return False

    def on_monster_defeated(self, m: dict[str, Any]):
        m["alive"] = False
        clear_status_effects(m)
        m["timer"] = 9999.0 if (m.get("isBoss") or m.get("noReward")) else 8.5
        # 헤모드론 퀸 분신 처치 시 본체 최대 체력 5%/10% 회복
        if m.get("isCloneOf"):
            boss_orig = next((b for b in self.monsters if b.get("id") == m["isCloneOf"] and b.get("zone") == self.zone_id and b.get("alive")), None)
            if boss_orig:
                heal_amt = round(float(boss_orig["maxHp"]) * float(m.get("cloneHealRatio", 0.05)))
                boss_orig["hp"] = min(int(boss_orig["maxHp"]), int(boss_orig["hp"]) + heal_amt)
                self.push_effect({"kind": "dmg_text", "x": boss_orig["x"], "y": boss_orig["y"] - 36, "text": f"🩸+{heal_amt}", "color": "#fb7185", "ttl": 0.9})
                self.add_log(f"🩸 [분신 처치 함정!] 헤모드론 퀸의 분신을 처치하여 본체가 체력을 {heal_amt} 회복했습니다!")

        if m.get("noReward"):
            self.spawn_particles(m["x"], m["y"], 24, ["#fde047", "#38bdf8", "#ffffff"], 220, 5, 0.5)
            return

        self.kills += 1
        p = self.player
        derived = self.get_derived_stats()
        reward = self.calculate_monster_kill_reward(m, derived)
        p["gold"] += reward["gold"]
        p["exp"] += reward["exp"]

        dropped_names: list[str] = []
        drop_id = m.get("drop")
        if drop_id and drop_id in ITEMS:
            base_item = ITEMS[drop_id]
            base_chance = 0.20 if base_item.get("type") == "consumable" else 1.0
            if random.random() < base_chance:
                self.add_item_to_inventory(drop_id, 1)
                dropped_names.append(base_item["name"])

        extra_drops = list(m.get("bonusDrops") or []) + list(m.get("dropTable") or [])
        for entry in extra_drops:
            if not isinstance(entry, dict):
                continue
            item_id = str(entry.get("item") or entry.get("itemId") or "")
            if not item_id or item_id not in ITEMS:
                continue
            linked_qid = entry.get("questId") or ("main_9" if item_id == "important_photo" else ("main_17" if item_id == "office_key" else None))
            if linked_qid:
                lqs = self.get_quest_state(linked_qid)
                if lqs["status"] != "active":
                    continue
                if any(i.get("id") == item_id and int(i.get("count", 0)) >= 1 for i in p["inventory"]):
                    continue
            chance = float(entry.get("chance", 0.15) if entry.get("chance") is not None else 0.15)
            if random.random() < chance:
                self.add_item_to_inventory(item_id, 1)
                dropped_names.append(ITEMS[item_id]["name"])

        self.spawn_particles(m["x"], m["y"], 40, ["#fde047", "#f43f5e", "#a855f7", "#4ade80"], 260, 6, 0.7)
        diff_note = f" (레벨차 -{reward['penaltyPct']}%)" if reward["penaltyPct"] > 0 else ""
        sk_note = " (해왕의 검 +20%)" if reward["seaKingBonus"] else ""
        drop_note = f", [{', '.join(dropped_names)}] 획득!" if dropped_names else ""
        self.add_log(f"🏆 [처치] Lv.{m['lv']} {m['name']} 처치! +{reward['exp']} EXP, +{reward['gold']}G{diff_note}{sk_note}{drop_note}")

        kind = str(m.get("kind", ""))
        is_goblin = kind.startswith("goblin")
        is_orc = kind == "elite_orc" or kind.startswith("orc_")
        is_heavy = kind in ("goblin_brute", "orc_juggernaut")
        is_coastal = self.zone_id.startswith("coastal_road_")
        is_flower_pirate = kind.startswith("pirate_") and self.zone_id.startswith("flower_island_")
        is_beer_viking = kind.startswith("viking_") and self.zone_id.startswith("beer_cave_")
        is_black_robe = kind.startswith("black_robe_")
        is_balrog = bool(
            m.get("id") == "boss"
            or m.get("bossType") == "balrog"
            or kind in ("boss_balrog", "boss_dragon", "boss")
        )

        for q in QUESTS:
            qs = self.get_quest_state(q["id"])
            if qs["status"] != "active" or int(qs["progress"]) >= q["targetCount"]:
                continue
            tt = q["targetType"]
            matched = False
            if tt == "slime_kill" and kind == "slime":
                matched = True
            elif tt in ("goblin_kill", "broken_weapon", "sub_goblin_kill") and is_goblin:
                matched = True
            elif tt == "orc_kill" and is_orc:
                matched = True
            elif tt == "balrog_kill" and is_balrog:
                matched = True
            elif tt == "sub_heavy_kill" and is_heavy:
                matched = True
            elif tt == "sub_coastal_kill" and is_coastal:
                matched = True
            elif tt == "sub_sea_orc_kill" and is_coastal and is_orc:
                matched = True
            elif tt in ("pirate_kill", "flower_pirate_kill") and is_flower_pirate:
                matched = True
            elif tt in ("collect_important_photo", "important_photo"):
                photo = next((i for i in p["inventory"] if i.get("id") == "important_photo" and int(i.get("count", 0)) > 0), None)
                if photo:
                    qs["progress"] = min(q["targetCount"], int(photo["count"]))
                    matched = True
            elif tt == "viking_kill" and is_beer_viking:
                matched = True
            elif tt == "erik_kill" and kind == "boss_erik":
                matched = True
            elif tt == "black_robe_kill" and is_black_robe:
                matched = True
            elif tt in ("collect_office_key", "office_key"):
                key_it = next((i for i in p["inventory"] if i.get("id") == "office_key" and int(i.get("count", 0)) > 0), None)
                if key_it:
                    qs["progress"] = min(q["targetCount"], int(key_it["count"]))
                    matched = True
            elif tt == "seraphiria_kill" and kind == "boss_seraphiria":
                matched = True
            elif tt == "hemodrone_kill" and kind == "boss_hemodrone":
                matched = True
            elif tt == "abomination_kill" and kind == "boss_abomination":
                matched = True
            elif tt == "aggd0_kill" and kind == "boss_agg_d0":
                matched = True
            elif tt == "mech_slime_kill" and kind == "mech_slime":
                matched = True
            elif tt == "mech_mosquito_kill" and kind == "mech_mosquito":
                matched = True
            elif tt == "ruins_center_kill" and self.zone_id == "technoria_ruins_center":
                matched = True
            elif tt == "verdant_zombie_kill" and kind.startswith("verdant_zombie"):
                matched = True
            elif tt == "verdant_elite_kill" and kind in ("verdant_zombie_mutated", "verdant_zombie_eroded"):
                matched = True
            elif tt == "verdant_zone_kill" and self.zone_id.startswith("technoria_ore_vault_"):
                matched = True
            elif tt == "golem_kill" and kind in ("agg_d1", "agg_d2", "agg_d3"):
                matched = True
            elif tt == "golem_heavy_kill" and kind in ("agg_d2", "agg_d3"):
                matched = True
            elif tt == "technoria_any_kill" and self.zone_id.startswith("technoria_"):
                matched = True

            if matched:
                if tt not in ("collect_important_photo", "important_photo", "collect_office_key", "office_key"):
                    qs["progress"] = min(q["targetCount"], int(qs["progress"]) + 1)
                self.push_effect({
                    "kind": "dmg_text",
                    "x": p["x"], "y": p["y"] - 44,
                    "text": f"📜 {q['title']} ({qs['progress']}/{q['targetCount']})",
                    "color": "#38bdf8", "ttl": 0.95,
                })
                if int(qs["progress"]) >= q["targetCount"]:
                    self.play_sound("levelup")
                    self.add_log(f"✨ [퀘스트 목표 달성!] \"{q['title']}\" ({qs['progress']}/{q['targetCount']}) 달성! [{q['giver']}]에게 돌아가 대화하세요!")

        self.check_level_up()
        if m.get("isBoss"):
            self.play_sound("levelup")
            if is_balrog:
                self.boss_defeated = True
                self.add_log("👑 [보스 토벌 완료!] 오크 부족의 대장 발록을 물리쳤습니다! 포레스트 타운의 촌장님께 돌아가 보고하세요!")
            elif kind == "boss_erik":
                self.story_flags["erikDefeated"] = True
                self.add_log("🪓 [보스 토벌 완료!] 붉은 바이킹 전사 에리크를 꺾었습니다! 비어 케이브 통로 01의 에리크에게 돌아가 대화하세요!")
            elif kind == "boss_seraphiria":
                self.story_flags["seraphiriaDefeated"] = True
                self.add_log("👑 [해적 여왕 토벌 완료!] 해적들의 여왕 『해왕』 세라피리아 더 파이럿을 물리쳤습니다! 오션블루 타운의 촌장 마리나에게 돌아가 보고하세요!")
        self.mark_save_dirty()

    def perform_melee_hit(self, ox: float, oy: float, fx: float, fy: float, radius: float, mult: float, label: str, is_heavy_counter: bool, knockback: float = 120.0):
        p = self.player
        derived = self.get_derived_stats()
        knockback_time_bombs_from_attack(self, ox, oy, radius)
        cx = ox + (fx * 26.0 if radius < 100 else 0.0)
        cy = oy + (fy * 26.0 if radius < 100 else 0.0)
        hit_any = False

        for m in list(self.monsters):
            if m["zone"] != self.zone_id or not m["alive"] or m.get("stealthed") or float(m.get("spawnFadeTimer", 0.0)) > 0.0:
                continue
            dist = math.hypot(m["x"] - cx, m["y"] - cy)
            if dist <= radius + m["r"]:
                if m.get("invincible"):
                    self.push_effect({"kind": "dmg_text", "x": m["x"], "y": m["y"] - 26, "text": "🛡️ 무적!", "color": "#38bdf8", "ttl": 0.55})
                    continue
                hit_any = True
                is_crit = random.random() < derived["crit"]
                temp_def_mult = float(m.get("tempDefMult", 1.0) if m.get("tempDefMult") is not None else 1.0)
                m_def = int(round(int(m.get("def", 0) or 0) * temp_def_mult))
                eff_atk = max(int(round(derived["atk"] * 0.22)), derived["atk"] - m_def)
                dmg = max(1, int(round(eff_atk * mult * (1.55 if is_crit else 1.0))))
                is_counter = False

                if is_heavy_counter and m.get("isBoss") and m.get("state") == "VULNERABLE":
                    dmg = int(round(dmg * 2.5))
                    is_counter = True
                    m["state"] = "CHASE"
                    self.screen_shake = 22.0
                    self.add_log(f"⚡ [2.5배 보스 카운터 작렬!!] {m['name']}에게 {dmg} 극대 피해!")
                else:
                    crit_str = " (치명타!)" if is_crit else ""
                    self.add_log(f"{label} ➔ [Lv.{m['lv']} {m['name']}]에게 {dmg}{crit_str} 피해!")

                if m.get("state") == "AGGD0_OVERLOAD_SHIELD" and float(m.get("overloadShieldHp", 0.0)) > 0:
                    m["overloadShieldHp"] = max(0, int(m["overloadShieldHp"]) - dmg)
                else:
                    m["hp"] = max(0, int(m["hp"]) - dmg)
                m["flash"] = 0.18

                is_tech_boss = m.get("kind") in ("boss_hemodrone", "boss_abomination", "boss_agg_d0")
                if not is_tech_boss and m.get("isBoss") and not m.get("enraged") and m["hp"] > 0 and (m["hp"] / max(1, m["maxHp"])) <= 0.5:
                    m["enraged"] = True
                    m["phase2TransitionDone"] = True
                    self.screen_shake = 22.0
                    if m.get("kind") == "boss_seraphiria":
                        self.push_effect({"kind": "seraphiria_phase2_burst", "x": m["x"], "y": m["y"], "r": 210, "ttl": 1.15, "maxTtl": 1.15})
                        self.spawn_particles(m["x"], m["y"], 65, ["#ec4899", "#38bdf8", "#a855f7", "#ffffff"], 340, 7, 0.9)
                        self.add_log("🌊 [페이즈 2 전환 연출!] 『해왕』 세라피리아가 심해의 폭주 기운을 방출하며 2페이즈에 돌입합니다!")
                    else:
                        self.spawn_particles(m["x"], m["y"], 50, ["#f43f5e", "#fde047", "#ffffff"], 300, 7, 0.8)
                        self.add_log(f"🔥 [보스 광폭화 돌입!!] {m['name']}의 공격 속도와 패턴이 대폭 강화됩니다!")

                if not m.get("noKnockback") and not m.get("stationary"):
                    nx = (m["x"] - ox) / max(1.0, dist)
                    ny = (m["y"] - oy) / max(1.0, dist)
                    kb = knockback * (0.22 if m.get("isBoss") else 0.65)
                    m["vx"] = nx * kb
                    m["vy"] = ny * kb

                p["hitCount"] = int(p.get("hitCount", 0)) + 1
                p["hitComboDecay"] = 3.0

                self.spawn_particles(
                    m["x"], m["y"],
                    35 if is_counter else 16,
                    ["#fde047", "#f43f5e", "#ffffff"] if is_counter else ["#f43f5e", "#fbbf24", "#ffffff"],
                    220, 5, 0.45,
                )
                self.push_effect({
                    "kind": "dmg_text",
                    "x": round(m["x"] + (random.random() * 16 - 8), 1),
                    "y": round(m["y"] - 24, 1),
                    "text": f"⚡COUNTER -{dmg}!" if is_counter else (f"💥CRIT -{dmg}!" if is_crit else f"-{dmg}"),
                    "color": "#fde047" if is_counter else ("#fb923c" if is_crit else "#ffffff"),
                    "ttl": 0.65,
                })

                if m["hp"] <= 0:
                    self.on_monster_defeated(m)

        if hit_any:
            self.play_sound("hit")
            self.hit_stop_timer = 0.028
            self.try_trigger_pirate_set_burst(derived)

    def accept_quest(self, q: dict[str, Any], npc_name: str, npc_obj: dict[str, Any] | None = None):
        qs = self.get_quest_state(q["id"])
        qs["status"] = "active"
        qs["progress"] = 0
        qid = q["id"]

        if qid == "main_3":
            for item in self.player["inventory"]:
                if item.get("id") == "broken_goblin_weapon":
                    qs["progress"] = min(q["targetCount"], int(item.get("count", 0)))
        elif qid == "main_5" and self.boss_defeated:
            qs["progress"] = 1
        elif qid == "main_6" and self.zone_id == "oceanblue_town":
            qs["progress"] = 1
        elif qid == "main_9":
            for item in self.player["inventory"]:
                if item.get("id") == "important_photo":
                    qs["progress"] = min(q["targetCount"], int(item.get("count", 0)))
        elif qid == "main_17":
            for item in self.player["inventory"]:
                if item.get("id") == "office_key":
                    qs["progress"] = min(q["targetCount"], int(item.get("count", 0)))
        elif qid == "main_19":
            if not any(i.get("id") == "zephyr_ring" for i in self.player["inventory"]):
                self.add_item_to_inventory("zephyr_ring", 1)
            self.story_flags["zephyrRingReceived"] = True
            self.add_log("💍 [퀘스트 아이템 수령] 마리나에게서 [제피르의 반지]를 건네받았습니다!")

        if qid in ("main_7", "main_10", "main_11", "main_12", "main_15", "main_19", "main_20"):
            qs["progress"] = 1

        if qid == "main_12" and "beer_cave_1" not in self.unlocked_sailing:
            self.unlocked_sailing.append("beer_cave_1")
            self.story_flags["beerCaveUnlocked"] = True
            self.add_log("⛵ [섬 항해 목적지 해금] 세이렌의 섬 항해 목록에 \"🍺 비어 케이브\"가 추가되었습니다!")
        if qid == "main_16":
            self.story_flags["piratePathUnlocked"] = True
            self.add_log("🔓 [신규 지역 해금] 오션블루 타운 동쪽 포털을 통해 \"🏴‍☠️ 해적들의 길목 01\"로 이동할 수 있습니다!")
        if qid == "main_14":
            self.add_log("🔓 [보스방 해금] 비어 케이브 통로 01 북쪽 포털을 통해 \"🪓 에리크의 방\"에 입장할 수 있습니다!")
        if qid == "main_18":
            self.add_log("🔓 [결전 지역 해금] 해적 여왕의 집무실 동쪽 포털을 통해 \"⚔️ vs 해적 여왕\" 결전장에 입장할 수 있습니다!")
        if qid == "main_20" and "minatomachi" not in self.unlocked_sailing:
            self.unlocked_sailing.append("minatomachi")
            self.story_flags["minatomachiUnlocked"] = True
            self.add_log("⛵ [신규 대륙 항해 해금] 세이렌의 섬 항해 목록에 \"⛩️ 타이리쿠쇼토노 오자토 「미나토마치」\"가 추가되었습니다!")

        self.play_sound("levelup")
        self.spawn_particles(self.player["x"], self.player["y"], 28, ["#38bdf8", "#fde047", "#ffffff"], 210, 5, 0.6)
        self.push_effect({
            "kind": "dmg_text",
            "x": self.player["x"], "y": self.player["y"] - 42,
            "text": f"📜 퀘스트 수락: {q['title']}", "color": "#38bdf8", "ttl": 1.15,
        })
        self.is_talking_to_npc = True
        raw_lines = q.get("startDialogLines") if isinstance(q.get("startDialogLines"), list) and q.get("startDialogLines") else [q.get("startDialog", "")]
        self.emit_event({
            "kind": "npc_dialog",
            "speaker": f"❗ {npc_name} — 새로운 퀘스트 수락",
            "lines": [format_gender_dialog(str(line), self.player["gender"]) for line in raw_lines],
            "text": format_gender_dialog(str(q.get("startDialog", "")), self.player["gender"]),
            "canSail": self.can_npc_offer_sailing(npc_obj),
            "npcId": npc_obj["id"] if npc_obj else q.get("giverId"),
            "npcName": npc_name,
        })
        self.add_log(f"📜 [퀘스트 수락] {npc_name}에게서 \"{q['title']}\" 퀘스트를 받았습니다! (목표: {q['objectiveLabel']})")
        self.mark_save_dirty()

    def _consume_quest_item(self, item_id: str, count_needed: int):
        inv = self.player["inventory"]
        for i, item in enumerate(inv):
            if item.get("id") == item_id:
                item["count"] = int(item.get("count", 0)) - count_needed
                if item["count"] <= 0:
                    inv.pop(i)
                break

    def complete_quest_by_id(self, q_id: str, npc_name: str = "", npc_obj: dict[str, Any] | None = None):
        q = next((item for item in QUESTS if item["id"] == q_id), None)
        if not q:
            return
        qs = self.get_quest_state(q_id)
        if qs["status"] != "active" or int(qs["progress"]) < q["targetCount"]:
            self.add_log(f"[퀘스트 미달성] \"{q['title']}\" 목표를 먼저 달성한 뒤 해당 NPC와 대화하세요 ({qs['progress']}/{q['targetCount']}).")
            return

        if q_id == "main_3":
            self._consume_quest_item("broken_goblin_weapon", 10)
        elif q_id == "main_9":
            self._consume_quest_item("important_photo", 1)
        elif q_id == "main_17":
            self._consume_quest_item("office_key", 1)
        elif q_id == "main_19":
            self._consume_quest_item("zephyr_ring", 1)

        qs["status"] = "completed"
        qs["progress"] = q["targetCount"]

        if q_id == "main_7":
            if "flower_island_1" not in self.unlocked_sailing:
                self.unlocked_sailing.append("flower_island_1")
            self.story_flags["flowerIslandUnlocked"] = True
            self.add_log("⛵ [세이렌의 섬 항해 해금!] 이제 세이렌의 대사창에서 [⛵ 섬 항해] 버튼(또는 Enter/F)을 눌러 \"🌺 플라워 아일랜드\"로 이동할 수 있습니다!")
        elif q_id == "main_8":
            self.add_log("🔓 [안전지대 해금] 플라워 아일랜드 화단길 02 동쪽 포털을 통해 \"🏡 플라워 아일랜드 : 별장 안\"에 입장할 수 있습니다!")
        elif q_id == "main_14":
            self.story_flags["erikDefeated"] = True
            self.add_log("🔓 [황제의 방 해금] 비어 케이브 통로 03 동쪽 포털을 통해 \"👑 바이킹의 황제 라그나르의 방\"에 입장할 수 있습니다!")
        elif q_id == "main_16":
            self.add_log("🔓 [대형 선박 해금] 해적들의 길목 02 동쪽 포털을 통해 \"🚢 해적의 대형 선박 내부 01\"에 진입할 수 있습니다!")
        elif q_id == "main_17":
            self.add_log("🔓 [집무실 해금] 해적의 대형 선박 내부 02 동쪽 포털을 통해 \"👑 해적 여왕의 집무실\"에 입장할 수 있습니다!")
        elif q_id == "main_18":
            self.story_flags["seraphiriaDefeated"] = True
        elif q_id == "main_19":
            self.add_log("✨ [제피르의 성불] 어린남자 귀신 제피르가 누나의 반지를 받고 평안히 성불했습니다.")
        elif q_id == "main_20":
            self.quest["allCompleted"] = True
        elif q_id == "technoria_12":
            self.story_flags["technoriaCompleted"] = True

        # [v2.1 칭호 지급] 퀘스트 완료 조건에 해당하는 칭호가 있으면 중복 없이 지급
        granted_title_names: list[str] = []
        rules = TITLE_UNLOCK_RULES or [
            {"questId": "main_6", "titleId": "title_adventure_start"},
            {"questId": "main_20", "titleId": "title_blue_sea_guardian"},
            {"questId": "technoria_12", "titleId": "title_technoria_archaeologist"},
        ]
        for rule in rules:
            if rule.get("questId") == q_id:
                tid = rule.get("titleId")
                if tid and hasattr(self, "grant_title_if_missing") and self.grant_title_if_missing(tid):
                    t_item = ITEMS.get(tid)
                    if t_item:
                        granted_title_names.append(t_item["name"])
                        self.add_log(f"🏅 [칭호 획득!] 「{t_item['name']}」 칭호를 획득했습니다! 인벤토리의 [칭호] 탭에서 장착할 수 있습니다.")

        self.play_sound("levelup")
        self.spawn_particles(self.player["x"], self.player["y"], 45, ["#fde047", "#34d399", "#38bdf8", "#ffffff"], 280, 6, 0.85)
        self.push_effect({
            "kind": "dmg_text",
            "x": self.player["x"], "y": self.player["y"] - 44,
            "text": f"🎁 퀘스트 완료! +{q['rewardExp']} EXP / +{q['rewardGold']}G",
            "color": "#34d399", "ttl": 1.25,
        })
        self.is_talking_to_npc = True
        speaker = npc_name or q["giver"]
        raw_lines = q.get("completeDialogLines") if isinstance(q.get("completeDialogLines"), list) and q.get("completeDialogLines") else [q.get("completeDialog", "")]
        self.emit_event({
            "kind": "npc_dialog",
            "speaker": f"🎁 {speaker} — 퀘스트 클리어!",
            "lines": [format_gender_dialog(str(line), self.player["gender"]) for line in raw_lines],
            "text": format_gender_dialog(str(q.get("completeDialog", "")), self.player["gender"]),
            "canSail": self.can_npc_offer_sailing(npc_obj) or q_id == "main_7",
            "npcId": npc_obj["id"] if npc_obj else q.get("turnInNpcId"),
            "npcName": speaker,
            "rewardSuffix": f"(보상 지급: 경험치 +{q['rewardExp']} / 골드 +{q['rewardGold']}G" + (f" / 칭호 [{chr(44).join(granted_title_names)}]" if granted_title_names else "") + ")",
        })
        self.add_log(f"🎊 [퀘스트 완료!] \"{q['title']}\" 클리어! 경험치 +{q['rewardExp']}, 골드 +{q['rewardGold']}G 획득!")
        self.player["exp"] += q["rewardExp"]
        self.player["gold"] += q["rewardGold"]
        self.check_level_up()
        self.mark_save_dirty()

    def is_npc_visible_in_zone(self, npc: dict[str, Any] | None) -> bool:
        if not npc:
            return False
        hide_q = npc.get("hideAfterQuestCompleted")
        if hide_q and self.get_quest_state(hide_q)["status"] == "completed":
            return False
        show_after = npc.get("showAfterQuestCompleted")
        if show_after and self.get_quest_state(show_after)["status"] != "completed":
            return False
        show_active = npc.get("showWhileQuestActive")
        if show_active and self.get_quest_state(show_active)["status"] != "active":
            return False
        show_started = npc.get("showIfQuestStarted")
        if show_started and self.get_quest_state(show_started)["status"] not in ("active", "completed"):
            return False
        hide_started = npc.get("hideIfQuestStarted")
        if hide_started and self.get_quest_state(hide_started)["status"] in ("active", "completed"):
            return False

        q3 = self.get_quest_state("technoria_3")["status"]
        q4 = self.get_quest_state("technoria_4")["status"]
        q5 = self.get_quest_state("technoria_5")["status"]
        q7 = self.get_quest_state("technoria_7")["status"]
        q9 = self.get_quest_state("technoria_9")["status"]
        q11 = self.get_quest_state("technoria_11")["status"]
        q12 = self.get_quest_state("technoria_12")["status"]
        flags = self.story_flags if isinstance(self.story_flags, dict) else {}
        t3_step = int(flags.get("t3Step", 0) or 0)
        seen = self.seen_cutscenes if isinstance(self.seen_cutscenes, list) else []
        t4_cut = "cutscene_t4_quake" in seen

        nid = npc.get("id")
        if nid == "indiana_camp":
            if q12 == "completed":
                return False
            if q11 == "completed":
                return True
            return (not t4_cut) and (q4 != "completed")
        if nid == "indiana_entrance":
            return (t4_cut or q4 == "completed") and (q5 == "unaccepted")
        if nid == "indiana_center":
            return (q5 in ("active", "completed")) and (q7 == "unaccepted")
        if nid == "indiana_verdant":
            return (q7 in ("active", "completed")) and (q9 != "completed")
        if nid == "indiana_corridor":
            return q9 == "active"
        if nid == "indiana_golem":
            return (q9 == "completed") and (q11 != "completed")
        if nid in ("arch_ent_1", "arch_ent_2"):
            return (t4_cut or q4 == "completed") and (q5 != "completed")
        if nid == "johnson_camp":
            at_entrance = ((q3 == "active" and t3_step >= 2) or q3 == "completed") and (q5 != "completed")
            return not at_entrance
        if nid == "johnson_entrance":
            return ((q3 == "active" and t3_step >= 2) or q3 == "completed") and (q5 != "completed")
        return True

    def handle_world_interaction(self):
        if self.is_talking_to_npc:
            self.is_talking_to_npc = False
            self.emit_event({"kind": "close_npc_dialog"})
            return

        p = self.player
        z = self.zones[self.zone_id]

        for portal in z["portals"]:
            if math.hypot(p["x"] - portal["x"], p["y"] - portal["y"]) <= portal["r"] + 45:
                if not self.is_portal_unlocked(portal):
                    lock_reason = self.get_zone_lock_reason(portal["target"], portal)
                    target_name = self.zones.get(portal["target"], {}).get("name", portal.get("label", ""))
                    self.push_effect({"kind": "dmg_text", "x": portal["x"], "y": portal["y"] - 28, "text": f"🔒 {lock_reason}", "color": "#f43f5e", "ttl": 1.1})
                    self.add_log(f"🔒 [입장 조건 미충족] \"{target_name}\" 구역은 [{lock_reason}] 조건이 필요합니다!")
                    return
                self.play_sound("levelup")
                self.switch_zone(portal["target"], portal["sx"], portal["sy"])
                return

        for chest in z["chests"]:
            if not chest["opened"] and math.hypot(p["x"] - chest["x"], p["y"] - chest["y"]) <= 60:
                chest["opened"] = True
                p["gold"] += int(chest["gold"])
                self.add_item_to_inventory(chest["item"], 1)
                self.play_sound("levelup")
                item_name = ITEMS.get(chest["item"], {}).get("name", chest["item"])
                self.spawn_particles(chest["x"], chest["y"], 30, ["#fde047", "#38bdf8", "#ffffff"], 200, 5, 0.6)
                self.push_effect({"kind": "dmg_text", "x": chest["x"], "y": chest["y"] - 24, "text": f"🎁 +{item_name}", "color": "#fde047", "ttl": 0.9})
                self.add_log(f"🎁 [보물상자 개봉] {item_name} 및 {chest['gold']}G 획득!")
                self.meta_dirty = True
                self.mark_save_dirty()
                return

        for npc in z["npcs"]:
            if not self.is_npc_visible_in_zone(npc):
                continue
            if math.hypot(p["x"] - npc["x"], p["y"] - npc["y"]) <= 75:
                turn_in_q = next(
                    (q for q in QUESTS if self.get_quest_state(q["id"])["status"] == "active"
                     and int(self.get_quest_state(q["id"])["progress"]) >= q["targetCount"]
                     and q["turnInNpcId"] == npc["id"]),
                    None,
                )
                if turn_in_q:
                    self.complete_quest_by_id(turn_in_q["id"], npc["name"], npc)
                    return

                avail_q = next(
                    (q for q in QUESTS if self.get_quest_state(q["id"])["status"] == "unaccepted"
                     and q["giverId"] == npc["id"]
                     and self.is_quest_prerequisite_met(q)),
                    None,
                )
                if avail_q:
                    self.accept_quest(avail_q, npc["name"], npc)
                    return

                if npc.get("questRole") == "merchant":
                    raw_shop_lines = (
                        npc.get("lines")
                        if isinstance(npc.get("lines"), list) and npc.get("lines")
                        else [f'{npc["name"]}: "어서 오세요! 모험에 필요한 물품을 둘러보시겠어요?"']
                    )
                    self.is_talking_to_npc = True
                    self.emit_event({
                        "kind": "npc_dialog",
                        "speaker": f"🛒 {npc['name']}",
                        "lines": [format_gender_dialog(str(line), p["gender"]) for line in raw_shop_lines],
                        "text": format_gender_dialog(" ".join(str(x) for x in raw_shop_lines), p["gender"]),
                        "canShop": True,
                        "shopTownId": npc.get("shopTownId") or self.zone_id,
                        "actionButtonLabel": "🛒 상점 이용 (Enter / F)",
                        "npcId": npc["id"],
                        "npcName": npc["name"],
                    })
                    self.add_log(f"💬 [상점 NPC {npc['name']} 대화] 대사창의 [상점 이용] 버튼을 누르면 상점이 열립니다.")
                    return

                mid_q = next(
                    (q for q in QUESTS if self.get_quest_state(q["id"])["status"] == "active"
                     and q.get("midNpcId") == npc["id"]
                     and (q.get("midDialogLines") or q.get("midDialog"))),
                    None,
                )
                if mid_q:
                    raw_mid = mid_q.get("midDialogLines") if isinstance(mid_q.get("midDialogLines"), list) and mid_q.get("midDialogLines") else [mid_q.get("midDialog", "")]
                    self.is_talking_to_npc = True
                    self.emit_event({
                        "kind": "npc_dialog",
                        "speaker": f"💬 {npc['name']} — {mid_q['title']}",
                        "lines": [format_gender_dialog(str(line), p["gender"]) for line in raw_mid],
                        "text": format_gender_dialog(" ".join(str(x) for x in raw_mid), p["gender"]),
                        "canSail": self.can_npc_offer_sailing(npc),
                        "npcId": npc["id"],
                        "npcName": npc["name"],
                    })
                    self.add_log(f"💬 [퀘스트 진행 대화] {npc['name']}와(과) \"{mid_q['title']}\" 진행 대화를 나눕니다.")
                    return

                raw_npc_lines = npc.get("lines") if isinstance(npc.get("lines"), list) and npc.get("lines") else ["..."]
                self.is_talking_to_npc = True
                self.emit_event({
                    "kind": "npc_dialog",
                    "speaker": f"💬 {npc['name']}",
                    "lines": [format_gender_dialog(str(line), p["gender"]) for line in raw_npc_lines],
                    "text": format_gender_dialog(" ".join(str(x) for x in raw_npc_lines), p["gender"]),
                    "canSail": self.can_npc_offer_sailing(npc),
                    "canCraft": npc.get("questRole") == "blacksmith",
                    "npcId": npc["id"],
                    "npcName": npc["name"],
                })
                self.add_log(f"⏸️ [NPC {npc['name']} 대화 중] Enter / F 또는 대화창 클릭으로 대사를 넘길 수 있습니다.")
                return

        self.add_log("[상호작용 안내] 포털, 보물상자, 또는 NPC 가까이 이동한 뒤 Enter(또는 F) 키를 누르세요.")

    def trigger_action(self, action_key: str, source_label: str = "BACKEND"):
        if self.game_over or self.is_modal_open:
            return
        if self.is_talking_to_npc:
            if action_key == "interact":
                self.is_talking_to_npc = False
                self.emit_event({"kind": "close_npc_dialog"})
            return
        if action_key not in COOLDOWNS:
            return
        if self.cooldown_left.get(action_key, 0.0) > 0:
            return

        p = self.player
        derived = self.get_derived_stats()
        if action_key == "magic_skill" and p["mp"] < 15:
            self.add_log("[마나 부족] 3연발 화염구 발사에 마나 15가 필요합니다.")
            return
        if action_key == "special_skill" and p["mp"] < 30:
            self.add_log("[마나 부족] 아케인 마법진 소환에 마나 30이 필요합니다.")
            return

        self.cooldown_left[action_key] = COOLDOWNS[action_key]
        aim_angle = math.atan2(p["fy"], p["fx"])

        if action_key == "dodge":
            dodge_lv = clamp_skill_level(p["skills"].get("dodge", 1))
            invuln_sec = round(0.52 + (dodge_lv - 1) * 0.025, 2)
            mp_bonus = 25 + (dodge_lv - 1) * 3
            self.play_sound("dodge")
            p["dodgeTimer"] = 0.26
            p["invulnTimer"] = max(float(p.get("invulnTimer", 0.0)), invuln_sec)

            near_telegraph = any(
                m["zone"] == self.zone_id and m["alive"]
                and m["state"] in ("TELEGRAPH", "ERIK_CHARGE_AXE", "ERIK_CHARGE_DASH", "SERAPH_CHARGE_DASH")
                and math.hypot(m["x"] - p["x"], m["y"] - p["y"]) <= 220
                for m in self.monsters
            )
            if near_telegraph:
                self.bullet_time_timer = 1.45
                p["mp"] = min(float(derived["maxMp"]), p["mp"] + mp_bonus)
                self.screen_shake = 8.0
                self.spawn_particles(p["x"], p["y"], 32, ["#34d399", "#38bdf8", "#ffffff"], 240, 6, 0.6)
                self.push_effect({"kind": "dmg_text", "x": p["x"], "y": p["y"] - 32, "text": f"⚡ PERFECT DODGE! (MP+{mp_bonus})", "color": "#34d399", "ttl": 0.9})
                self.add_log(f"⚡ [저스트 회피 성공!] 자이로 급회전으로 적의 공격을 흘려보내 슬로우모션(Bullet-Time) 및 MP +{mp_bonus} 회복이 발동합니다!")
            else:
                self.spawn_particles(p["x"], p["y"], 16, ["#34d399", "#38bdf8"], 150, 4, 0.35)
                self.add_log(f"💨 [환영 회피 Lv.{dodge_lv}] 환영 잔상 대시! ({invuln_sec}초 무적)")

        elif action_key == "basic_attack":
            if p["comboTimer"] > 0:
                p["comboStep"] = (int(p["comboStep"]) + 1) % 3
            else:
                p["comboStep"] = 0
            p["comboTimer"] = 0.95
            p["attackMotionTimer"] = 0.36
            step = int(p["comboStep"])
            basic_lv = clamp_skill_level(p["skills"].get("basic_attack", 1))
            lv_bonus = 1.0 + 0.20 * (basic_lv - 1)
            has_sea_king = bool(derived.get("hasSeaKingSword"))
            cls_color = "#0ea5e9" if has_sea_king else CLASSES.get(self.selected_class, CLASSES["knight"])["color"]

            if step == 0:
                self.play_sound("slash1")
                self.push_slash_arc({
                    "x": p["x"] + p["fx"] * 10, "y": p["y"] + p["fy"] * 10,
                    "angle": aim_angle, "sweep": math.pi * 0.85,
                    "radius": 70 + basic_lv * 3, "dir": 1,
                    "color": cls_color, "coreColor": "#e0f2fe" if has_sea_king else "#ffffff", "ttl": 0.18, "maxTtl": 0.18,
                })
                self.perform_melee_hit(p["x"], p["y"], p["fx"], p["fy"], 74 + basic_lv * 3, 1.0 * lv_bonus, "🌊 [해왕의 물결 1단]" if has_sea_king else "⚔️ [1단 베기]", False, 95)
            elif step == 1:
                self.play_sound("slash2")
                self.push_slash_arc({
                    "x": p["x"] + p["fx"] * 12, "y": p["y"] + p["fy"] * 12,
                    "angle": aim_angle, "sweep": math.pi * 0.95,
                    "radius": 78 + basic_lv * 3, "dir": -1,
                    "color": "#38bdf8" if has_sea_king else "#fbbf24", "coreColor": "#ccfbf1" if has_sea_king else "#ffffff", "ttl": 0.20, "maxTtl": 0.20,
                })
                self.perform_melee_hit(p["x"], p["y"], p["fx"], p["fy"], 82 + basic_lv * 3, 1.30 * lv_bonus, "🌊 [해왕의 물결 2단]" if has_sea_king else "⚔️ [2단 교차참]", False, 130)
            else:
                self.play_sound("slash3")
                self.screen_shake = 7.0
                self.push_slash_arc({
                    "x": p["x"], "y": p["y"],
                    "angle": aim_angle, "sweep": math.pi * 1.95,
                    "radius": 96 + basic_lv * 4, "dir": 1,
                    "color": "#2dd4bf" if has_sea_king else "#f43f5e", "coreColor": "#e0f2fe" if has_sea_king else "#fde047", "ttl": 0.26, "maxTtl": 0.26,
                })
                self.spawn_particles(
                    p["x"], p["y"], 24,
                    ["#0ea5e9", "#38bdf8", "#2dd4bf", "#e0f2fe"] if has_sea_king else ["#f43f5e", "#fbbf24", "#ffffff"],
                    220, 5, 0.45,
                )
                self.perform_melee_hit(p["x"], p["y"], p["fx"], p["fy"], 98 + basic_lv * 4, 1.80 * lv_bonus, "🌊 [해왕의 소용돌이 3단!]" if has_sea_king else "🌪️ [3단 회전참!]", False, 210)

            if has_sea_king:
                self.trigger_sea_king_wave_shards(aim_angle, derived)

        elif action_key == "heavy_attack":
            heavy_lv = clamp_skill_level(p["skills"].get("heavy_attack", 1))
            p["attackMotionTimer"] = 0.50
            self.play_sound("heavy")
            self.screen_shake = 14.0
            rad = 126 + (heavy_lv - 1) * 6
            self.push_effect({"kind": "quake_crater", "x": p["x"], "y": p["y"], "r": rad, "ttl": 0.55, "maxTtl": 0.55})
            self.spawn_particles(p["x"], p["y"], 42, ["#f43f5e", "#f97316", "#fde047", "#ffffff"], 280, 6, 0.65)
            self.perform_melee_hit(p["x"], p["y"], p["fx"], p["fy"], rad, 2.40 + 0.32 * (heavy_lv - 1), "💥 [가속도 2.65G 대지 분쇄]", True, 280)

        elif action_key == "magic_skill":
            magic_lv = clamp_skill_level(p["skills"].get("magic_skill", 1))
            p["attackMotionTimer"] = 0.35
            self.play_sound("magic")
            p["mp"] = max(0.0, p["mp"] - 15.0)
            dmg = int(round(derived["atk"] * (1.40 + 0.25 * (magic_lv - 1))))
            for offset in (-0.22, 0.0, 0.22):
                ang = aim_angle + offset
                pid = f"p_{getattr(self, 'next_proj_id', 1)}"
                self.next_proj_id = getattr(self, "next_proj_id", 1) + 1
                self.projectiles.append({
                    "id": pid,
                    "x": p["x"] + math.cos(ang) * 20.0,
                    "y": p["y"] + math.sin(ang) * 20.0,
                    "vx": math.cos(ang) * 430.0,
                    "vy": math.sin(ang) * 430.0,
                    "r": 12.0,
                    "dmg": dmg,
                    "color": "#f97316",
                    "ttl": 1.5,
                    "isEnemy": False,
                })
            self.spawn_particles(p["x"] + p["fx"] * 20, p["y"] + p["fy"] * 20, 18, ["#f97316", "#fde047", "#c084fc"], 170, 5, 0.4)
            self.add_log("🔥 [터치 센서 T0] 3연발 확산 플라즈마 화염구 발사!")

        elif action_key == "special_skill":
            spec_lv = clamp_skill_level(p["skills"].get("special_skill", 1))
            p["attackMotionTimer"] = 0.55
            self.play_sound("heavy")
            p["mp"] = max(0.0, p["mp"] - 30.0)
            self.screen_shake = 18.0
            rad = 190 + (spec_lv - 1) * 7
            self.push_effect({"kind": "arcane_circle", "x": p["x"], "y": p["y"], "r": rad, "ttl": 0.85, "maxTtl": 0.85})
            self.spawn_particles(p["x"], p["y"], 60, ["#c084fc", "#38bdf8", "#fde047", "#ffffff"], 340, 7, 0.8)
            self.perform_melee_hit(p["x"], p["y"], p["fx"], p["fy"], rad, 3.20 + 0.42 * (spec_lv - 1), "✨ [터치 센서 T3 아케인 마법진]", True, 320)

        elif action_key == "interact":
            self.handle_world_interaction()

    def use_or_equip_item(self, item_id: str):
        from .state_engine import hydrate_saved_item
        p = self.player
        inv = p["inventory"]
        idx = next((i for i, it in enumerate(inv) if it.get("id") == item_id), -1)
        if idx == -1:
            return
        item = hydrate_saved_item(inv[idx]) or inv[idx]
        derived = self.get_derived_stats()
        itype = item.get("type")

        if itype in ("quest", "material"):
            label = "퀘스트 아이템" if itype == "quest" else "제작/교환 재료"
            self.add_log(f"📜 [{label}] {item.get('name')}: {item.get('desc', '')}")
            return
        if itype == "warp":
            wt = item.get("warpTarget") or item.get("targetZone") or "nearest"
            dest_town = get_nearest_town_zone(self.zone_id) if wt == "nearest" else str(wt)
            if dest_town not in self.zones:
                self.add_log(f"❗ [워프 실패] 대상 마을({dest_town}) 정보를 찾을 수 없습니다.")
                return
            if not self.is_zone_entry_allowed(dest_town):
                lock_msg = self.get_zone_lock_reason(dest_town)
                self.add_log(f"🔒 [워프 제한] 아직 [{self.zones[dest_town]['name']}] 구역이 해금되지 않았습니다. ({lock_msg})")
                return
            inv[idx]["count"] = int(inv[idx].get("count", 1)) - 1
            if inv[idx]["count"] <= 0:
                inv.pop(idx)
            spawn_coords = {
                "home_interior": (310.0, 300.0),
                "forest_town": (320.0, 300.0),
                "oceanblue_town": (320.0, 300.0),
                "minatomachi": (320.0, 300.0),
            }
            sx, sy = spawn_coords.get(dest_town, (320.0, 300.0))
            self.play_sound("levelup")
            self.emit_event({"kind": "close_modals"})
            self.switch_zone(dest_town, sx, sy, force_allow=True)
            self.push_effect({
                "kind": "dmg_text",
                "x": sx, "y": sy - 36,
                "text": f"🌀 워프 성공! ({self.zones[dest_town]['name']})",
                "color": "#2dd4bf", "ttl": 1.1,
            })
            self.add_log(f"🌀 [워프 성공] [{item.get('name')}]을(를) 사용하여 안전지대 [{self.zones[dest_town]['name']}](으)로 이동했습니다!")
            self.mark_save_dirty()
            return
        if itype == "consumable":
            p["hp"] = min(float(derived["maxHp"]), p["hp"] + float(item.get("healHp", 0)))
            p["mp"] = min(float(derived["maxMp"]), p["mp"] + float(item.get("healMp", 0)))
            self.add_log(f"🧪 [아이템 사용] {item.get('name')} 사용! (체력/마나 회복)")
        elif itype in ("weapon", "armor", "accessory", "title"):
            prev = p["equipment"].get(itype)
            p["equipment"][itype] = hydrate_saved_item({**item, "count": 1})
            if prev and prev.get("id"):
                self.add_item_to_inventory(prev["id"], 1)
            new_derived = self.get_derived_stats()
            p["hp"] = min(float(new_derived["maxHp"]), p["hp"] + float(item.get("hp", 0)))
            if itype == "title":
                self.add_log(f"🏅 [칭호 장착] 「{item.get('name')}」 칭호를 장착했습니다!")
            else:
                self.add_log(f"🛡️ [장비 장착] {item.get('name')} 장착 완료! (RPi4 백엔드 자동 저장)")

        if idx < len(inv):
            inv[idx]["count"] = int(inv[idx].get("count", 1)) - 1
            if inv[idx]["count"] <= 0:
                inv.pop(idx)
        self.play_sound("levelup")
        self.meta_dirty = True
        self.mark_save_dirty()

    def unequip_slot(self, slot_key: str):
        if slot_key not in ("weapon", "armor", "accessory", "title"):
            return
        p = self.player
        cur_eq = p["equipment"].get(slot_key)
        if not cur_eq:
            return
        p["equipment"][slot_key] = None
        if cur_eq.get("id"):
            self.add_item_to_inventory(cur_eq["id"], 1)
        derived = self.get_derived_stats()
        p["hp"] = min(float(derived["maxHp"]), float(p["hp"]))
        p["mp"] = min(float(derived["maxMp"]), float(p["mp"]))
        self.play_sound("slash1")
        slot_labels = {"weapon": "무기", "armor": "방어구", "accessory": "장신구", "title": "칭호"}
        s_label = slot_labels.get(slot_key, "장비")
        item_title = f"「{cur_eq.get('name', '')}」" if slot_key == "title" else str(cur_eq.get("name", ""))
        icon = "🏅" if slot_key == "title" else "🛡️"
        self.add_log(f"{icon} [{s_label} 해제] {item_title}을(를) 장착 해제하여 인벤토리로 이동했습니다.")
        self.meta_dirty = True
        self.mark_save_dirty()

    def buy_shop_item(self, item_id: str):
        all_shop_items = set(SHOP_CATALOG)
        for cat in SHOP_CATALOG_BY_TOWN.values():
            all_shop_items.update(cat)
        if item_id not in all_shop_items and item_id not in ITEMS:
            return
        tpl = ITEMS.get(item_id)
        if not tpl:
            return
        price = int(tpl.get("price", 100))
        if self.player["gold"] < price:
            self.add_log(f"❗ [골드 부족] [{tpl['name']}] 구매에 {price}G가 필요합니다. (현재 보유: {self.player['gold']}G)")
            return
        self.player["gold"] -= price
        self.add_item_to_inventory(item_id, 1)
        self.play_sound("levelup")
        self.add_log(f"🛒 [상점 구매 완료] {price}G를 지불하고 [{tpl['name']}] 1개를 구매했습니다!")
        self.mark_save_dirty()

    def craft_item(self, recipe_id: str):
        rc = next((r for r in CRAFT_RECIPES if r.get("id") == recipe_id), None)
        if not rc:
            return
        mat_id = str(rc.get("materialItemId") or "")
        mat_need = int(rc.get("materialCount", 1) or 1)
        res_id = str(rc.get("resultItemId") or "")
        inv = self.player["inventory"]
        idx = next((i for i, it in enumerate(inv) if it.get("id") == mat_id), -1)
        owned = int(inv[idx].get("count", 0)) if idx != -1 else 0
        mat_name = ITEMS.get(mat_id, {}).get("name", mat_id)
        res_name = ITEMS.get(res_id, {}).get("name", res_id)
        if owned < mat_need:
            self.add_log(f"❗ [재료 부족] [{res_name}] 제작에 [{mat_name}] {mat_need}개가 필요합니다. (현재 보유: {owned}개)")
            return
        inv[idx]["count"] = owned - mat_need
        if inv[idx]["count"] <= 0:
            inv.pop(idx)
        self.add_item_to_inventory(res_id, 1)
        self.play_sound("levelup")
        self.add_log(f"🔨 [제작/교환 성공!] [{mat_name}] {mat_need}개를 사용하여 [{res_name}] 1개를 획득했습니다!")
        self.mark_save_dirty()

    def upgrade_skill(self, skill_key: str):
        if skill_key not in SKILL_KEYS:
            return
        cur_lv = clamp_skill_level(self.player["skills"].get(skill_key, 1))
        self.player["skills"][skill_key] = cur_lv
        kor_name = SKILL_LABELS.get(skill_key, skill_key)
        if cur_lv >= MAX_SKILL_LEVEL:
            self.add_log(f"✨ [최대 레벨 도달] \"{kor_name}\" 스킬은 이미 최고 레벨(Lv.{MAX_SKILL_LEVEL} MAX)입니다!")
            return
        if self.player["sp"] <= 0:
            self.add_log("[스킬 포인트 부족] 몬스터를 처치하고 레벨을 올려 SP를 획득하세요.")
            return
        self.player["sp"] -= 1
        next_lv = min(MAX_SKILL_LEVEL, cur_lv + 1)
        self.player["skills"][skill_key] = next_lv
        self.play_sound("levelup")
        max_tag = " (MAX!)" if next_lv >= MAX_SKILL_LEVEL else ""
        self.add_log(f"⬆️ [스킬 강화] \"{kor_name}\" 스킬이 Lv.{next_lv}/{MAX_SKILL_LEVEL}{max_tag}(으)로 강화되었습니다!")
        self.mark_save_dirty()

    def _sync_client_transform(self, m: dict[str, Any]):
        client_zone = m.get("zoneId")
        if client_zone and client_zone != self.zone_id:
            return
        z = self.zones.get(self.zone_id) or {}
        bw = float(z.get("worldW", 900.0))
        bh = float(z.get("worldH", 600.0))
        if "px" in m and "py" in m and m["px"] is not None and m["py"] is not None:
            px = max(26.0, min(bw - 26.0, float(m["px"])))
            py = max(26.0, min(bh - 26.0, float(m["py"])))
            self.player["x"] = px
            self.player["y"] = py
            self.resolve_obstacle_overlap()
            self.client_pos_synced = True
        if "fx" in m and "fy" in m and m["fx"] is not None and m["fy"] is not None:
            fx, fy = float(m.get("fx") or 0.0), float(m.get("fy") or 0.0)
            mag = math.hypot(fx, fy)
            if mag > 0.01:
                self.player["fx"] = fx / mag
                self.player["fy"] = fy / mag

    def handle_client_command(self, m: dict[str, Any]):
        """브라우저에서 전달된 백엔드 명령(backend_action / backend_input)을 라즈베리 파이에서 처리"""
        import time as _time
        self.last_seen_mono = _time.monotonic()
        cmd = str(m.get("cmd") or m.get("action") or "")
        if cmd == "input":
            if "joyX" in m:
                self.joy_x = max(-1.0, min(1.0, float(m.get("joyX") or 0.0)))
            if "joyY" in m:
                self.joy_y = max(-1.0, min(1.0, float(m.get("joyY") or 0.0)))
            self._sync_client_transform(m)
            if "isGameView" in m:
                self.is_game_view = bool(m.get("isGameView"))
            if "isModalOpen" in m:
                self.is_modal_open = bool(m.get("isModalOpen"))
            if "isTalkingToNpc" in m:
                self.is_talking_to_npc = bool(m.get("isTalkingToNpc"))
        elif cmd == "close_dialog":
            self.is_talking_to_npc = False
        elif cmd == "sync_slot":
            slot_data = m.get("slotData")
            if isinstance(slot_data, dict):
                self.apply_slot_payload(slot_data)
                if m.get("isGameView") is not None:
                    self.is_game_view = bool(m.get("isGameView"))
                self.mark_save_dirty()
        elif cmd in COOLDOWNS:
            self._sync_client_transform(m)
            self.trigger_action(cmd, str(m.get("source") or "CLIENT"))
        elif cmd == "use_item":
            self.use_or_equip_item(str(m.get("itemId") or ""))
        elif cmd == "unequip_slot":
            self.unequip_slot(str(m.get("slotKey") or ""))
        elif cmd == "buy_item":
            self.buy_shop_item(str(m.get("itemId") or ""))
        elif cmd == "craft_item":
            self.craft_item(str(m.get("recipeId") or ""))
        elif cmd == "upgrade_skill":
            self.upgrade_skill(str(m.get("skillKey") or ""))
        elif cmd == "switch_zone":
            self.switch_zone(
                str(m.get("targetZone") or "forest_town"),
                float(m.get("sx", 130.0) or 130.0),
                float(m.get("sy", 300.0) or 300.0),
                force_allow=bool(m.get("forceAllow", True)),
            )
        elif cmd == "revive":
            self.revive_at_nearest_town()
        elif cmd == "complete_quest":
            q_id = str(m.get("questId") or "")
            if q_id:
                self.complete_quest_by_id(q_id)
            else:
                ready_q = next(
                    (q for q in QUESTS if self.get_quest_state(q["id"])["status"] == "active"
                     and int(self.get_quest_state(q["id"])["progress"]) >= q["targetCount"]),
                    None,
                )
                if ready_q:
                    self.complete_quest_by_id(ready_q["id"], ready_q["giver"])
