# -*- coding: utf-8 -*-
"""[core/state_engine.py] 라즈베리 파이 4 백엔드 - 플레이어 월드 세션 상태 & 세이브 슬롯 직렬화/역직렬화 모듈 (v2.0 확장)"""
from __future__ import annotations
import copy
import time
from typing import Any
from data.items_db import (
    CLASSES, ITEMS, TITLE_UNLOCK_RULES, MAX_SKILL_LEVEL, MAX_PLAYER_LEVEL,
    SKILL_KEYS, COOLDOWNS, clamp_skill_level, clamp_player_level,
)
from data.quests_db import create_initial_quest_states
from data.zones_db import create_world_zones, get_nearest_town_zone
from data.monsters_db import create_initial_monsters
from .combat_and_quests import CombatAndQuestsMixin
from .physics_and_ai import PhysicsAndAIMixin


def create_default_story_flags() -> dict[str, Any]:
    return {
        "flowerIslandUnlocked": False,
        "beerCaveUnlocked": False,
        "piratePathUnlocked": False,
        "minatomachiUnlocked": False,
        "erikDefeated": False,
        "seraphiriaDefeated": False,
        "zephyrRingReceived": False,
        "technoriaUnlocked": False,
        "hemodroneDefeated": False,
        "abominationDefeated": False,
        "aggd0Defeated": False,
        "technoriaCompleted": False,
    }


def hydrate_saved_item(raw_item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(raw_item, dict):
        return None
    item_id = str(raw_item.get("id") or "")
    db_item = ITEMS.get(item_id, {}) if item_id else {}
    try:
        cnt = max(1, int(float(raw_item.get("count", 1) or 1)))
    except (TypeError, ValueError):
        cnt = 1
    merged = {**raw_item, **db_item, "count": cnt}
    merged["type"] = db_item.get("type") or raw_item.get("type") or "quest"
    if db_item.get("invCategory") or raw_item.get("invCategory"):
        merged["invCategory"] = db_item.get("invCategory") or raw_item.get("invCategory")
    if raw_item.get("setKey") or db_item.get("setKey"):
        merged["setKey"] = raw_item.get("setKey") or db_item.get("setKey")
    if raw_item.get("uniqueEffect") or db_item.get("uniqueEffect"):
        merged["uniqueEffect"] = raw_item.get("uniqueEffect") or db_item.get("uniqueEffect")
    if raw_item.get("targetZone") or db_item.get("targetZone"):
        merged["targetZone"] = raw_item.get("targetZone") or db_item.get("targetZone")
    return merged


class PlayerWorldSession(CombatAndQuestsMixin, PhysicsAndAIMixin):
    """사용자(UUID)별 라즈베리 파이 4 서버 권한 게임 월드 & 전투/AI/퀘스트 엔진 (v2.0)"""

    def __init__(self, user_id: str):
        self.user_id = user_id
        self.zones = create_world_zones()
        self.monsters = create_initial_monsters()
        self.projectiles: list[dict[str, Any]] = []
        self.zone_id = "home_interior"
        self.selected_class = "knight"
        self.kills = 0
        self.boss_defeated = False
        self.game_over = False
        self.player_dead = False
        self.respawn_town_id = "forest_town"
        self.last_exp_lost = 0
        self.is_talking_to_npc = False
        self.is_modal_open = False
        self.is_game_view = False
        self.last_seen_mono = time.monotonic()
        self.hit_stop_timer = 0.0
        self.bullet_time_timer = 0.0
        self.screen_shake = 0.0

        self.cooldown_left = {k: 0.0 for k in COOLDOWNS}
        self.unlocked_sailing: list[str] = ["oceanblue_town"]
        self.story_flags: dict[str, Any] = create_default_story_flags()
        self.quest: dict[str, Any] = {
            "currentId": 1,
            "progress": 0,
            "allCompleted": False,
            "talkedChiefQ6": False,
            "talkedReneQ7": False,
            "talkedBentenQ10": False,
            "talkedRagnarQ15": False,
            "talkedSeraphiriaQ18": False,
            "talkedKenshinQ20": False,
        }
        self.quest_states = create_initial_quest_states()

        c = CLASSES["knight"]
        self.player: dict[str, Any] = {
            "name": "에이든",
            "gender": "male",
            "customCreated": False,
            "adventureStarted": False,
            "x": 210.0,
            "y": 300.0,
            "r": 17.0,
            "fx": 1.0,
            "fy": 0.0,
            "level": 1,
            "exp": 0,
            "expNext": 100,
            "gold": 50,
            "sp": 1,
            "baseHp": c["hp"],
            "baseMp": c["mp"],
            "baseAtk": c["atk"],
            "baseDef": c["def"],
            "baseSpd": c["spd"],
            "baseCrit": c["crit"],
            "hp": float(c["hp"]),
            "mp": float(c["mp"]),
            "skills": {k: 1 for k in SKILL_KEYS},
            "equipment": {"weapon": None, "armor": None, "accessory": None, "title": None},
            "statusEffects": {},
            "inventory": [
                {**ITEMS["warp_nearest_town"], "count": 1},
                {**ITEMS["potion_hp"], "count": 3},
                {**ITEMS["iron_blade"], "count": 1},
            ],
            "comboStep": 0,
            "comboTimer": 0.0,
            "hitCount": 0,
            "hitComboDecay": 0.0,
            "dodgeTimer": 0.0,
            "invulnTimer": 0.0,
            "hitFlash": 0.0,
            "pirateSetCdTimer": 0.0,
            "attackMotionTimer": 0.0,
        }

        # 입력 상태 (브라우저 키보드/가상 조이스틱 + ESP32 하드웨어 조이스틱)
        self.joy_x = 0.0
        self.joy_y = 0.0
        self.ext_joy_x = 0.0
        self.ext_joy_y = 0.0

        # 세이브 슬롯 번들 상태 (saves/<UUID>.json 과 100% 호환)
        self.char_slots: list[dict[str, Any]] = []
        self.active_slot_idx = 0
        self.save_dirty = False
        self.meta_dirty = True
        self.ground_hazards: list[dict[str, Any]] = []
        self.daily_quest_date_kst: str = ""
        self.daily_quest_ids: list[str] = []
        self.seen_cutscenes: list[str] = []

        # 프레임 동안 발생한 시각/사운드/로그/모달 이벤트 큐 (브라우저로 전송)
        self.pending_events: list[dict[str, Any]] = []
        self.tick_seq = 0
        self.next_proj_id = 1

    def emit_event(self, ev: dict[str, Any]):
        self.pending_events.append(ev)

    def add_log(self, msg: str):
        self.emit_event({"kind": "log", "msg": msg})

    def play_sound(self, sound_name: str):
        self.emit_event({"kind": "sound", "name": sound_name})

    def spawn_particles(self, x: float, y: float, count: int, colors: list[str], speed_max: float = 190, size_max: int = 5, ttl_max: float = 0.55):
        self.emit_event({
            "kind": "particles",
            "x": round(x, 1), "y": round(y, 1),
            "count": count, "colors": colors,
            "speedMax": speed_max, "sizeMax": size_max, "ttlMax": ttl_max,
        })

    def push_effect(self, ef: dict[str, Any]):
        self.emit_event({"kind": "effect", "effect": ef})

    def push_slash_arc(self, arc: dict[str, Any]):
        self.emit_event({"kind": "slash_arc", "arc": arc})

    def get_active_set_status(self, equipment: dict[str, Any] | None = None) -> dict[str, Any]:
        eq = equipment if isinstance(equipment, dict) else self.player.get("equipment", {})
        counts = {"pirate": 0, "viking": 0}
        has_suspicious_pendant = False
        has_erik_armor = False
        has_sea_king_sword = False

        if isinstance(eq, dict):
            for raw_item in eq.values():
                if not isinstance(raw_item, dict):
                    continue
                item_id = str(raw_item.get("id") or "")
                db_item = ITEMS.get(item_id, {}) if item_id else {}
                set_key = raw_item.get("setKey") or db_item.get("setKey")
                if set_key in counts:
                    counts[set_key] += 1
                if item_id == "suspicious_pendant":
                    has_suspicious_pendant = True
                if item_id == "erik_red_leather_armor":
                    has_erik_armor = True
                if item_id == "sea_king_sword":
                    has_sea_king_sword = True

        return {
            "pirateCount": counts["pirate"],
            "vikingCount": counts["viking"],
            "pirate3Set": counts["pirate"] >= 3,
            "viking3Set": counts["viking"] >= 3,
            "hasSuspiciousPendant": has_suspicious_pendant,
            "hasErikArmor": has_erik_armor,
            "hasSeaKingSword": has_sea_king_sword,
        }

    def get_derived_stats(self) -> dict[str, Any]:
        p = self.player
        eq = p.get("equipment", {})
        eq_items = []
        for raw in (eq.get("weapon"), eq.get("armor"), eq.get("accessory")):
            if isinstance(raw, dict):
                db_it = ITEMS.get(str(raw.get("id") or ""), {})
                eq_items.append({**db_it, **raw})

        set_status = self.get_active_set_status(eq)
        lv_extra = max(0, int(p["level"]) - 1)
        # 레벨 성장 상향 보정 (기존 세이브 캐릭터도 즉시 소급 적용: Lv당 HP +26, ATK +5, DEF +3 추가)
        max_hp = int(p["baseHp"] + lv_extra * 26 + sum(int(e.get("hp", 0) or 0) for e in eq_items))
        max_mp = int(p["baseMp"] + lv_extra * 15)
        atk = int(p["baseAtk"] + lv_extra * 5 + sum(int(e.get("atk", 0) or 0) for e in eq_items))
        df = int(p["baseDef"] + lv_extra * 3 + sum(int(e.get("def", 0) or 0) for e in eq_items))
        spd = float(p["baseSpd"] + sum(float(e.get("spd", 0) or 0) for e in eq_items))
        crit = min(0.85, float(p["baseCrit"] + sum(float(e.get("crit", 0.0) or 0.0) for e in eq_items)))

        # 바이킹 3세트: 공격력 +20%, 방어력 -30%
        if set_status["viking3Set"]:
            atk = int(round(atk * 1.20))
            df = max(0, int(round(df * 0.70)))

        # 에리크의 붉은 가죽 갑옷: 기본 공격력 10당 이동속도 1% 증가 (최대 50%)
        erik_spd_bonus = 0.0
        if set_status["hasErikArmor"]:
            erik_spd_bonus = min(0.50, (max(0, int(p["baseAtk"])) // 10) * 0.01)
            spd = round(spd * (1.0 + erik_spd_bonus))

        exp_gold_mult = 1.20 if set_status["hasSeaKingSword"] else 1.0

        return {
            "maxHp": max_hp,
            "maxMp": max_mp,
            "atk": atk,
            "def": df,
            "spd": spd,
            "crit": crit,
            "erikSpdBonusPct": erik_spd_bonus,
            "expGoldBonusMult": exp_gold_mult,
            **set_status,
        }

    def sync_from_save_bundle(self, bundle: dict[str, Any] | None):
        """saves/<UUID>.json 데이터에서 활성 캐릭터 슬롯을 안전하게(fallback 포함) 로드"""
        if not isinstance(bundle, dict):
            return
        slots = bundle.get("slots")
        if not isinstance(slots, list) or not slots:
            return
        self.char_slots = copy.deepcopy(slots)
        idx = int(bundle.get("activeSlotIdx", 0) or 0)
        self.active_slot_idx = max(0, min(len(self.char_slots) - 1, idx))
        self.apply_slot_payload(self.char_slots[self.active_slot_idx])

    def apply_slot_payload(self, data: dict[str, Any]):
        """기존 saves/<UUID>.json 슬롯 데이터를 하위 호환(fallback) 보장하며 월드 상태에 적용"""
        if not isinstance(data, dict):
            return
        from storage.save_repository import ensure_v2_slot_fallbacks, infer_unlocked_sailing_from_quests
        data = ensure_v2_slot_fallbacks(data)

        cls_key = data.get("charClass") if data.get("charClass") in CLASSES else "knight"
        self.selected_class = cls_key
        c = CLASSES[cls_key]
        p = self.player

        p["name"] = str(data.get("charName") or "에이든")[:16]
        p["gender"] = "female" if data.get("gender") == "female" else "male"
        p["customCreated"] = bool(data.get("customCreated", False))
        p["adventureStarted"] = bool(data.get("adventureStarted", False))
        p["level"] = clamp_player_level(data.get("level", 1) or 1)
        p["exp"] = max(0, int(data.get("exp", 0) or 0))
        p["expNext"] = max(10, int(data.get("expToNext", 100) or 100))
        p["gold"] = max(0, int(data.get("gold", 50) if data.get("gold") is not None else 50))
        p["sp"] = max(0, int(data.get("skillPoints", 1) if data.get("skillPoints") is not None else 1))

        p["baseHp"] = int(data.get("baseMaxHp") or (c["hp"] + (p["level"] - 1) * 34))
        p["baseMp"] = int(data.get("baseMaxMp") or c["mp"])
        p["baseAtk"] = int(data.get("baseAtk") or (c["atk"] + (p["level"] - 1) * 7))
        p["baseDef"] = int(data.get("baseDef") or (c["def"] + (p["level"] - 1) * 3))
        p["baseSpd"] = float(data.get("baseSpeed") or c["spd"])
        p["baseCrit"] = float(data.get("baseCrit") or c["crit"])

        raw_skills = data.get("skillLevels") if isinstance(data.get("skillLevels"), dict) else {}
        refunded_sp = 0
        for k in SKILL_KEYS:
            try:
                raw_lv = int(float(raw_skills.get(k, 1)))
            except (TypeError, ValueError):
                raw_lv = 1
            safe_lv = max(1, raw_lv)
            if safe_lv > MAX_SKILL_LEVEL:
                refunded_sp += (safe_lv - MAX_SKILL_LEVEL)
                p["skills"][k] = MAX_SKILL_LEVEL
            else:
                p["skills"][k] = safe_lv
        if refunded_sp > 0:
            p["sp"] += refunded_sp

        if isinstance(data.get("equipment"), dict):
            p["equipment"] = {
                "weapon": hydrate_saved_item(data["equipment"].get("weapon")),
                "armor": hydrate_saved_item(data["equipment"].get("armor")),
                "accessory": hydrate_saved_item(data["equipment"].get("accessory")),
                "title": hydrate_saved_item(data["equipment"].get("title")),
            }
        if isinstance(data.get("inventory"), list):
            p["inventory"] = [
                it for it in (hydrate_saved_item(raw_it) for raw_it in data["inventory"])
                if it is not None
            ]

        p["pirateSetCdTimer"] = float(p.get("pirateSetCdTimer", 0.0) or 0.0)
        p["attackMotionTimer"] = float(p.get("attackMotionTimer", 0.0) or 0.0)

        derived = self.get_derived_stats()
        was_dead = bool(data.get("playerDead")) or (data.get("hp") is not None and float(data.get("hp", 1)) <= 0)
        self.player_dead = was_dead
        self.game_over = False
        self.respawn_town_id = str(data.get("respawnTownId") or get_nearest_town_zone(str(data.get("currentZone") or "forest_town")))

        prev_zone = self.zone_id
        if was_dead:
            self.zone_id = self.respawn_town_id if self.respawn_town_id in self.zones else "forest_town"
            p["x"] = 310.0
            p["y"] = 300.0
            p["hp"] = float(derived["maxHp"])
            p["mp"] = float(derived["maxMp"])
            self.player_dead = False
        else:
            cur_z = str(data.get("currentZone") or "home_interior")
            if cur_z in self.zones:
                self.zone_id = cur_z
            p["x"] = float(data.get("playerX", 210) or 210)
            p["y"] = float(data.get("playerY", 300) or 300)
            p["hp"] = max(1.0, min(float(derived["maxHp"]), float(data.get("hp") or derived["maxHp"])))
            p["mp"] = max(0.0, min(float(derived["maxMp"]), float(data.get("mp") if data.get("mp") is not None else derived["maxMp"])))

        if self.zone_id != prev_zone:
            self.monsters = create_initial_monsters()
            self.projectiles = []

        opened_set = set(data.get("openedChests") or [])
        for z in self.zones.values():
            for ch in z["chests"]:
                ch["opened"] = ch["id"] in opened_set

        self.kills = max(0, int(data.get("kills", 0) or 0))
        self.boss_defeated = bool(data.get("bossDefeated", False))
        if isinstance(data.get("quest"), dict):
            self.quest = {**self.quest, **data["quest"]}
        self.quest_states = create_initial_quest_states()
        if isinstance(data.get("questStates"), dict):
            for k, v in data["questStates"].items():
                if isinstance(v, dict):
                    self.quest_states[k] = {**self.quest_states.get(k, {"status": "unaccepted", "progress": 0}), **v}

        self.unlocked_sailing = infer_unlocked_sailing_from_quests(self.quest_states, data.get("unlockedSailing"))
        # [v2.1 칭호 소급 복구] 이미 완료된 메인/테크노리아 퀘스트에 해당하는 칭호가 없으면 인벤토리에 자동 지급
        self._apply_retroactive_titles()
        self.story_flags = {
            **create_default_story_flags(),
            **(data.get("storyFlags") if isinstance(data.get("storyFlags"), dict) else {}),
        }
        self.daily_quest_date_kst = str(data.get("dailyQuestDateKst") or "")
        raw_dids = data.get("dailyQuestIds")
        self.daily_quest_ids = [str(x) for x in raw_dids if isinstance(x, str)][:4] if isinstance(raw_dids, list) else []
        raw_cs = data.get("seenCutscenes")
        self.seen_cutscenes = [str(x) for x in raw_cs if isinstance(x, str)] if isinstance(raw_cs, list) else []
        if hasattr(self, "check_and_reset_daily_quests_kst"):
            self.check_and_reset_daily_quests_kst(silent=True)
        if hasattr(self, "sync_control_room_zone_name"):
            self.sync_control_room_zone_name()
        self.meta_dirty = True

    def export_slot_payload(self) -> dict[str, Any]:
        """현재 플레이어/월드 상태를 saves/<UUID>.json 슬롯 포맷으로 직렬화 (100% 하위 호환)"""
        from storage.save_repository import infer_unlocked_sailing_from_quests
        p = self.player
        opened_chests: list[str] = []
        for z in self.zones.values():
            for ch in z["chests"]:
                if ch.get("opened"):
                    opened_chests.append(ch["id"])
        now_ms = int(time.time() * 1000)
        now_str = time.strftime("%H:%M:%S")
        return {
            "charName": p["name"] or "에이든",
            "gender": p["gender"] or "male",
            "charClass": self.selected_class,
            "customCreated": bool(p["customCreated"]),
            "adventureStarted": bool(p["adventureStarted"]),
            "level": clamp_player_level(p["level"]),
            "maxPlayerLevel": MAX_PLAYER_LEVEL,
            "exp": int(p["exp"]),
            "expToNext": int(p["expNext"]),
            "gold": int(p["gold"]),
            "skillPoints": int(p["sp"]),
            "baseMaxHp": int(p["baseHp"]),
            "baseMaxMp": int(p["baseMp"]),
            "baseAtk": int(p["baseAtk"]),
            "baseDef": int(p["baseDef"]),
            "baseSpeed": float(p["baseSpd"]),
            "baseCrit": float(p["baseCrit"]),
            "hp": int(round(p["hp"])),
            "mp": int(round(p["mp"])),
            "skillLevels": {k: clamp_skill_level(p["skills"].get(k, 1)) for k in SKILL_KEYS},
            "maxSkillLevel": MAX_SKILL_LEVEL,
            "equipment": {
                "weapon": hydrate_saved_item(p["equipment"].get("weapon")),
                "armor": hydrate_saved_item(p["equipment"].get("armor")),
                "accessory": hydrate_saved_item(p["equipment"].get("accessory")),
                "title": hydrate_saved_item(p["equipment"].get("title")),
            },
            "inventory": [it for it in (hydrate_saved_item(i) for i in p["inventory"]) if it is not None],
            "currentZone": self.zone_id,
            "playerX": int(round(p["x"])),
            "playerY": int(round(p["y"])),
            "openedChests": opened_chests,
            "kills": int(self.kills),
            "bossDefeated": bool(self.boss_defeated),
            "playerDead": bool(self.player_dead),
            "respawnTownId": self.respawn_town_id or "forest_town",
            "unlockedSailing": infer_unlocked_sailing_from_quests(self.quest_states, self.unlocked_sailing),
            "storyFlags": copy.deepcopy(self.story_flags),
            "dailyQuestDateKst": self.daily_quest_date_kst,
            "dailyQuestIds": list(self.daily_quest_ids[:4]),
            "seenCutscenes": list(self.seen_cutscenes),
            "quest": copy.deepcopy(self.quest),
            "questStates": copy.deepcopy(self.quest_states),
            "v": 2,
            "savedAtMs": now_ms,
            "lastSavedAt": now_str,
        }

    def export_save_bundle(self) -> dict[str, Any]:
        slot_payload = self.export_slot_payload()
        if not self.char_slots:
            self.char_slots = [slot_payload]
            self.active_slot_idx = 0
        else:
            self.active_slot_idx = max(0, min(len(self.char_slots) - 1, self.active_slot_idx))
            self.char_slots[self.active_slot_idx] = slot_payload
        return {
            "v": 2,
            "activeSlotIdx": self.active_slot_idx,
            "slots": copy.deepcopy(self.char_slots),
            "savedAtMs": slot_payload["savedAtMs"],
            "lastSavedAt": slot_payload["lastSavedAt"],
        }

    def mark_save_dirty(self):
        self.save_dirty = True
        self.meta_dirty = True

    def grant_title_if_missing(self, title_id: str) -> bool:
        if not title_id or title_id not in ITEMS:
            return False
        p = self.player
        eq_title = p.get("equipment", {}).get("title")
        if isinstance(eq_title, dict) and eq_title.get("id") == title_id:
            return False
        if any(isinstance(i, dict) and i.get("id") == title_id for i in p.get("inventory", [])):
            return False
        self.add_item_to_inventory(title_id, 1)
        return True

    def _apply_retroactive_titles(self) -> list[str]:
        rules = TITLE_UNLOCK_RULES or [
            {"questId": "main_6", "titleId": "title_adventure_start"},
            {"questId": "main_20", "titleId": "title_blue_sea_guardian"},
            {"questId": "technoria_12", "titleId": "title_technoria_archaeologist"},
        ]
        granted: list[str] = []
        for rule in rules:
            qid = rule.get("questId")
            tid = rule.get("titleId")
            if qid and tid and self.quest_states.get(qid, {}).get("status") == "completed":
                if self.grant_title_if_missing(tid):
                    granted.append(tid)
        if granted:
            names = ", ".join(f"「{ITEMS[t]['name']}」" for t in granted if t in ITEMS)
            if names:
                self.add_log(f"🏅 [칭호 복구 지급!] 완료된 퀘스트 기록을 확인하여 {names} 칭호가 인벤토리에 지급되었습니다!")
            self.mark_save_dirty()
        return granted

    def add_item_to_inventory(self, item_id: str, count: int = 1):
        tpl = ITEMS.get(item_id)
        if not tpl:
            return
        for item in self.player["inventory"]:
            if item.get("id") == item_id:
                item["count"] = int(item.get("count", 0)) + count
                return
        self.player["inventory"].append({**tpl, "count": count})

    def build_snapshot_packet(self) -> dict[str, Any]:
        """브라우저 렌더러로 전송할 경량 실시간 월드 스냅샷 패킷 (v2.1 초경량 최적화)"""
        p = self.player
        include_meta = bool(getattr(self, "meta_dirty", True) or self.save_dirty or (self.tick_seq % 90 == 1))
        self.meta_dirty = False

        zone_monsters = []
        for m in self.monsters:
            if m["zone"] != self.zone_id:
                continue
            is_dyn = bool(m.get("isCloneOf") or m.get("summonedBy") or str(m.get("id", "")).startswith("agg_reinf_"))
            mpkt: dict[str, Any] = {
                "id": m["id"],
                "x": round(m["x"], 1),
                "y": round(m["y"], 1),
                "vx": round(m.get("vx", 0.0), 1),
                "vy": round(m.get("vy", 0.0), 1),
                "mvx": round(m.get("mvx", 0.0), 1),
                "mvy": round(m.get("mvy", 0.0), 1),
                "hp": int(m["hp"]),
                "maxHp": int(m["maxHp"]),
                "state": m["state"],
                "timer": round(m.get("timer", 0.0), 2),
                "alive": bool(m["alive"]),
                "enraged": bool(m.get("enraged", False)),
                "flash": round(m.get("flash", 0.0), 2),
                "animPhase": round(m.get("animPhase", 0.0), 2),
                "stealthed": bool(m.get("stealthed", False)),
                "spawnFadeTimer": round(float(m.get("spawnFadeTimer", 0.0)), 2),
                "spawnFadeDuration": round(float(m.get("spawnFadeDuration", 0.95)), 2),
                "invincible": bool(m.get("invincible", False)),
                "phase": int(m.get("phase", 1)),
            }
            if m.get("statusEffects"):
                mpkt["statusEffects"] = m["statusEffects"]
            if include_meta or is_dyn:
                mpkt["name"] = m.get("name", "")
                mpkt["kind"] = m.get("kind", "")
                mpkt["faction"] = m.get("faction", "")
                mpkt["zone"] = m.get("zone", self.zone_id)
                mpkt["r"] = m.get("r", 22)
                mpkt["lv"] = m.get("lv", 1)
                mpkt["element"] = m.get("element", "none")
                mpkt["isBoss"] = bool(m.get("isBoss", False))
            if "dashTx" in m and "dashTy" in m:
                mpkt["dashTx"] = round(float(m["dashTx"]), 1)
                mpkt["dashTy"] = round(float(m["dashTy"]), 1)
                mpkt["dashDirX"] = round(float(m.get("dashDirX", 1.0)), 3)
                mpkt["dashDirY"] = round(float(m.get("dashDirY", 0.0)), 3)
            for extra_k in (
                "leapTargetX", "leapTargetY", "aimAng", "breathAngle", "dashTargetX", "dashTargetY",
                "overloadShieldHp", "overloadShieldMax", "darkBlinkTimer", "armDefDebuffTimer", "tempDefMult",
            ):
                if extra_k in m and m[extra_k] is not None:
                    mpkt[extra_k] = round(float(m[extra_k]), 2)
            for flag_k in ("summonShieldActive", "matchBossSize", "isCloneOf", "summonedBy", "bossPartOf", "armSide"):
                if flag_k in m and m[flag_k]:
                    mpkt[flag_k] = m[flag_k]
            zone_monsters.append(mpkt)

        projs = []
        for pr in self.projectiles:
            pp: dict[str, Any] = {
                "id": pr.get("id", "p_0"),
                "x": round(pr["x"], 1),
                "y": round(pr["y"], 1),
                "vx": round(pr["vx"], 1),
                "vy": round(pr["vy"], 1),
                "r": pr["r"],
                "dmg": pr["dmg"],
                "color": pr.get("color", "#f97316"),
                "ttl": round(pr["ttl"], 2),
                "isEnemy": bool(pr.get("isEnemy", False)),
            }
            if pr.get("kind"):
                pp["kind"] = pr["kind"]
            if pr.get("projKind"):
                pp["projKind"] = pr["projKind"]
            if pr.get("element"):
                pp["element"] = pr["element"]
            if pr.get("homingSpeed"):
                pp["homingSpeed"] = pr["homingSpeed"]
            if pr.get("destroyableByAttack"):
                pp["destroyableByAttack"] = True
            projs.append(pp)

        events = self.pending_events
        self.pending_events = []
        opened_chests = [
            ch["id"]
            for z in self.zones.values()
            for ch in z["chests"]
            if ch.get("opened")
        ] if include_meta else None

        player_pkt: dict[str, Any] = {
            "x": round(p["x"], 1),
            "y": round(p["y"], 1),
            "fx": round(p["fx"], 2),
            "fy": round(p["fy"], 2),
            "hp": round(p["hp"], 1),
            "mp": round(p["mp"], 1),
            "level": p["level"],
            "exp": p["exp"],
            "expNext": p["expNext"],
            "gold": p["gold"],
            "sp": p["sp"],
            "comboStep": p["comboStep"],
            "comboTimer": round(p["comboTimer"], 2),
            "hitCount": p["hitCount"],
            "dodgeTimer": round(p["dodgeTimer"], 2),
            "invulnTimer": round(p["invulnTimer"], 2),
            "hitFlash": round(p["hitFlash"], 2),
            "pirateSetCdTimer": round(float(p.get("pirateSetCdTimer", 0.0)), 2),
            "attackMotionTimer": round(float(p.get("attackMotionTimer", 0.0)), 2),
            "statusEffects": p.get("statusEffects") or {},
        }
        if include_meta:
            player_pkt.update({
                "baseHp": p["baseHp"],
                "baseMp": p["baseMp"],
                "baseAtk": p["baseAtk"],
                "baseDef": p["baseDef"],
                "baseSpd": p["baseSpd"],
                "baseCrit": p["baseCrit"],
                "skills": dict(p["skills"]),
                "equipment": p["equipment"],
                "inventory": p["inventory"],
            })

        pkt: dict[str, Any] = {
            "type": "backend_state",
            "seq": self.tick_seq,
            "zoneId": self.zone_id,
            "kills": self.kills,
            "bossDefeated": self.boss_defeated,
            "gameOver": self.game_over,
            "playerDead": self.player_dead,
            "respawnTownId": self.respawn_town_id,
            "isTalkingToNpc": self.is_talking_to_npc,
            "bulletTimeTimer": round(self.bullet_time_timer, 2),
            "screenShake": round(self.screen_shake, 1),
            "cooldownLeft": {k: round(v, 2) for k, v in self.cooldown_left.items()},
            "player": player_pkt,
            "monsters": zone_monsters,
            "groundHazards": [
                {
                    k: (round(v, 2) if isinstance(v, float) else v)
                    for k, v in h.items()
                }
                for h in self.ground_hazards
                if h.get("zone") == self.zone_id
            ],
            "projectiles": projs,
            "events": events,
        }
        if include_meta:
            pkt["questStates"] = self.quest_states
            pkt["quest"] = self.quest
            pkt["unlockedSailing"] = self.unlocked_sailing
            pkt["storyFlags"] = self.story_flags
            pkt["openedChests"] = opened_chests
            pkt["dailyQuestDateKst"] = self.daily_quest_date_kst
            pkt["dailyQuestIds"] = list(self.daily_quest_ids[:4])
            pkt["seenCutscenes"] = list(self.seen_cutscenes)
        return pkt
