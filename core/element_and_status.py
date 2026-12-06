# -*- coding: utf-8 -*-
"""[core/element_and_status.py] 신비의 대륙 v2.1 — 6속성 상성 및 상태이상(기절·녹광) 백엔드 엔진"""
from __future__ import annotations
from typing import Any, Callable

# 속성 상성표: 공격자 속성 -> 방어자 속성 -> 배율 (유리 1.30 / 불리 0.75)
ELEMENT_ADVANTAGE: dict[str, set[str]] = {
    "water": {"fire"},
    "fire": {"grass", "steel"},
    "grass": {"water"},
    "steel": {"poison"},
    "poison": {"grass"},
}

ELEMENT_DISADVANTAGE: dict[str, set[str]] = {
    "water": {"grass"},
    "fire": {"water"},
    "grass": {"fire", "poison"},
    "steel": {"fire"},
    "poison": {"steel"},
}


def get_player_element_profile(equipment: dict[str, Any] | None) -> dict[str, Any]:
    eq = equipment if isinstance(equipment, dict) else {}
    bonuses = {"water": 0.0, "fire": 0.0, "grass": 0.0, "steel": 0.0, "poison": 0.0}
    basic_elem = "none"
    weapon = eq.get("weapon")
    if isinstance(weapon, dict) and weapon.get("basicElement"):
        basic_elem = str(weapon["basicElement"])
    for slot_key in ("weapon", "armor", "accessory", "title"):
        it = eq.get(slot_key)
        if not isinstance(it, dict):
            continue
        eb = it.get("elemBonus")
        if isinstance(eb, dict):
            for k, v in eb.items():
                if k in bonuses:
                    bonuses[k] += float(v or 0.0)
    return {"basicElement": basic_elem, "bonuses": bonuses}


def compute_element_damage_multiplier(
    atk_elem: str | None,
    def_elem: str | None,
    attacker_bonuses: dict[str, float] | None = None,
) -> tuple[float, str]:
    ae = str(atk_elem or "none")
    de = str(def_elem or "none")
    mult = 1.0
    rel = "neutral"
    if ae != "none" and de != "none":
        if de in ELEMENT_ADVANTAGE.get(ae, set()):
            mult = 1.30
            rel = "advantage"
        elif de in ELEMENT_DISADVANTAGE.get(ae, set()):
            mult = 0.75
            rel = "disadvantage"
    if ae != "none" and isinstance(attacker_bonuses, dict):
        bonus = float(attacker_bonuses.get(ae, 0.0) or 0.0)
        if bonus > 0:
            mult *= (1.0 + bonus)
    return mult, rel


def _ensure_status_map(entity: dict[str, Any]) -> dict[str, Any]:
    sm = entity.get("statusEffects")
    if not isinstance(sm, dict):
        sm = {}
        entity["statusEffects"] = sm
    return sm


def calculate_elemental_damage(raw_dmg: float, atk_elem: str | None, def_elem: str | None, attacker_bonuses: dict[str, float] | None = None) -> dict[str, Any]:
    mult, rel = compute_element_damage_multiplier(atk_elem, def_elem, attacker_bonuses)
    return {"finalDmg": max(1, int(round(float(raw_dmg) * mult))), "mult": mult, "relation": rel}


def get_monster_effective_stats(m: dict[str, Any]) -> dict[str, Any]:
    temp_def_mult = float(m.get("tempDefMult", 1.0) if m.get("tempDefMult") is not None else 1.0)
    return {
        "atk": int(round(float(m.get("atk", 20) or 20))),
        "def": max(0, int(round(float(m.get("def", 0) or 0) * temp_def_mult))),
        "spd": float(m.get("spd", 100) or 100),
    }


def apply_status_effect(entity: dict[str, Any], kind: str, duration: float, is_boss: bool = False, is_player: bool = False, bypass_immunity: bool = False) -> bool:
    if not isinstance(entity, dict) or duration <= 0:
        return False
    sm = _ensure_status_map(entity)
    if kind == "stun":
        cur = sm.get("stun")
        rem = float(cur.get("timer", 0.0)) if isinstance(cur, dict) else 0.0
        sm["stun"] = {"timer": max(rem, float(duration))}
        return True
    if kind == "verdant_glow":
        cur = sm.get("verdant_glow")
        rem = float(cur.get("timer", 0.0)) if isinstance(cur, dict) else 0.0
        dot_t = float(cur.get("dotTimer", 2.0)) if isinstance(cur, dict) else 2.0
        sm["verdant_glow"] = {
            "timer": max(rem, float(duration)),
            "dotTimer": dot_t,
            "isBoss": bool(is_boss),
        }
        return True
    return False


def clear_status_effects(entity: dict[str, Any]):
    if isinstance(entity, dict):
        entity["statusEffects"] = {}


def is_entity_stunned(entity: dict[str, Any] | None) -> bool:
    if not isinstance(entity, dict):
        return False
    sm = entity.get("statusEffects")
    if not isinstance(sm, dict):
        return False
    st = sm.get("stun")
    return isinstance(st, dict) and float(st.get("timer", 0.0)) > 0.0


def has_verdant_glow(entity: dict[str, Any] | None) -> bool:
    if not isinstance(entity, dict):
        return False
    sm = entity.get("statusEffects")
    if not isinstance(sm, dict):
        return False
    vg = sm.get("verdant_glow")
    return isinstance(vg, dict) and float(vg.get("timer", 0.0)) > 0.0


def tick_status_effects(
    entity: dict[str, Any],
    dt: float,
    is_player: bool = False,
    on_dot_damage: Callable[[dict[str, Any], int], None] | None = None,
):
    if not isinstance(entity, dict) or dt <= 0:
        return
    sm = entity.get("statusEffects")
    if not isinstance(sm, dict) or not sm:
        return

    st = sm.get("stun")
    if isinstance(st, dict):
        st["timer"] = float(st.get("timer", 0.0)) - dt
        if st["timer"] <= 0:
            sm.pop("stun", None)

    vg = sm.get("verdant_glow")
    if isinstance(vg, dict):
        vg["timer"] = float(vg.get("timer", 0.0)) - dt
        is_boss = bool(vg.get("isBoss") or entity.get("isBoss"))
        if not is_boss:
            vg["dotTimer"] = float(vg.get("dotTimer", 2.0)) - dt
            if vg["dotTimer"] <= 0:
                vg["dotTimer"] += 2.0
                max_hp = float(entity.get("maxHp", 100.0) or 100.0)
                dot_dmg = max(1, int(round(max_hp * (0.04 if is_player else 0.03))))
                if on_dot_damage:
                    on_dot_damage(entity, dot_dmg)
        if vg["timer"] <= 0:
            sm.pop("verdant_glow", None)
