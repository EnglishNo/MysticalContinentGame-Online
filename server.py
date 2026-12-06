#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AetherBlade 64 / Mystical Continent - Raspberry Pi 4 모듈형 엣지 & 백엔드 게임 서버 (server.py)
"""
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

# [자동 폴더 정리 & 복구] scp 전송 시 파일이 루트 폴더(~/mysterious-continent/)에 평면으로 들어왔더라도
# 자동으로 data/, core/, graphics/, storage/, ui/, styles/ 폴더를 생성하고 제자리로 배치합니다.
FOLDER_FILE_MAP = {
    "styles": ["main.css"],
    "data": ["items.js", "quests.js", "zones.js", "monsterStats.js", "monsters.js", "v21_data.json", "__init__.py", "items_db.py", "quests_db.py", "zones_db.py", "monsters_db.py"],
    "graphics": ["soundEngine.js", "pixelShader.js", "characterRenderer.js", "spriteEngine.js", "environmentRenderer.js", "canvasRenderer.js"],
    "core": ["state.js", "combatAndQuests.js", "physicsAndLoop.js", "elementAndStatus.js", "technoriaBossAI.js", "cutsceneEngine.js", "minigameEngine.js", "__init__.py", "state_engine.py", "combat_and_quests.py", "physics_and_ai.py", "element_and_status.py", "technoria_boss_ai.py", "sensor_handler.py"],
    "storage": ["saveManager.js", "__init__.py", "security.py", "save_repository.py"],
    "ui": ["hudAndModals.js", "inputAndEvents.js", "esp32WebSerial.js"],
}

def ensure_modular_folders():
    for folder, fnames in FOLDER_FILE_MAP.items():
        dpath = HERE / folder
        dpath.mkdir(parents=True, exist_ok=True)
        if folder in ("data", "core", "storage"):
            init_f = dpath / "__init__.py"
            if not init_f.exists():
                init_f.write_text("# -*- coding: utf-8 -*-\n", encoding="utf-8")
        for fn in fnames:
            if fn == "__init__.py":
                continue
            root_candidate = HERE / fn
            target_file = dpath / fn
            # 루트에 동명의 파일이 잘못 복사되어 있고, 하위 폴더에 없거나 루트 파일이 더 최신이면 하위 폴더로 복사
            if root_candidate.exists() and root_candidate.is_file():
                if not target_file.exists() or root_candidate.stat().st_mtime > target_file.stat().st_mtime:
                    shutil.copy2(root_candidate, target_file)

ensure_modular_folders()
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import asyncio
import functools
import http.server
import json
import re
import select
import socket
import socketserver
import threading
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import websockets

from core.sensor_handler import SensorHandler, num
from core.state_engine import PlayerWorldSession
from storage.security import (
    AUTH_PATH, DEVICE_TOKEN, same_secret, is_same_origin, RateLimiter, guard,
)
from storage.save_repository import (
    SAVE_DIR, BACKUP_DIR, MAX_SAVE_BYTES, USER_ID_COOKIE,
    parse_uuid_str, valid_save, compute_device_fp, compute_device_fp_alt, compute_device_fp_hw, load_user_save,
    resolve_user_save_for_client, write_user_save, get_user_lock,
    get_browser_user_id, validate_and_extract_save_request, _reject_const, count_save_files,
)

HERE = Path(__file__).resolve().parent
WS_PORT, HTTP_PORT = 8765, 8081
WATCHDOG_SEC = 0.5
MAX_BROWSERS, MAX_CONTROLLERS = 8, 2
MAX_QUEUE_WAITERS = 64
MAX_WS_MESSAGE = 1_100_000
CTRL_MAX_PPS, BROWSER_MAX_MPS = 90, 120

browsers: set = set()           # 현재 활성 접속 중인 브라우저 (최대 MAX_BROWSERS = 8명)
browser_users: dict = {}        # websocket -> user_id (활성 + 대기열 공통)
ws_presence: dict = {}          # websocket -> 실시간 위치/외형/안전지대 표시 정보 (타 플레이어 가시성 보장)
waiting_queue: list = []        # 정원(8명) 초과 시 순서대로 대기하는 FIFO 큐 [ws1, ws2, ...]
waiting_load_meta: dict = {}    # 대기 중 요청된 load_user_save 메타데이터 보관 (입장 즉시 처리)
waiting_events: dict = {}       # websocket -> asyncio.Event (대기열 통과 시그널)
world_sessions: dict = {}       # user_id -> PlayerWorldSession
controllers: dict = {}          # websocket -> LinkContext


class LinkContext:
    """ESP32 한 대의 연결 상태 + 통신 품질 통계"""
    def __init__(self, ws):
        self.ws = ws
        self.handler = SensorHandler()
        self.last_packet = time.monotonic()
        self.zeroed = False
        self.invalid = 0
        self.reset_stats()

    def reset_stats(self):
        self.n = 0
        self.events = 0
        self.first_arr = None
        self.last_arr = None
        self.last_ts = None
        self.max_interval = 0.0
        self.sum_jitter = 0.0
        self.max_jitter = 0.0
        self.rejected_base = self.handler.rejected

    def on_packet(self, arr, ts):
        self.n += 1
        if self.first_arr is None:
            self.first_arr = arr
        if self.last_arr is not None:
            self.max_interval = max(self.max_interval, arr - self.last_arr)
            if ts is not None and self.last_ts is not None:
                jitter = abs((arr - self.last_arr) - (ts - self.last_ts) / 1000.0)
                self.sum_jitter += jitter
                self.max_jitter = max(self.max_jitter, jitter)
        self.last_arr, self.last_ts = arr, ts



def get_active_session_uids() -> set[str]:
    """현재 WebSocket으로 연결되어 있거나 최근 15초 이내 HTTP 폴백(/api/backend) 통신을 수행한 활성 사용자 UUID 집합"""
    now = time.monotonic()
    uids = {browser_users[w] for w in list(browsers) if w in browser_users}
    for uid, sess in list(world_sessions.items()):
        if now - getattr(sess, "last_seen_mono", 0.0) <= 15.0:
            uids.add(uid)
    return uids


def update_ws_presence_from_session(ws, uid: str, sess: PlayerWorldSession, client_msg: dict | None = None):
    op = sess.player
    oderived = sess.get_derived_stats()
    m = client_msg if isinstance(client_msg, dict) else {}
    zone_id = str(sess.zone_id or m.get("zoneId") or "home_interior")
    if zone_id not in sess.zones:
        zone_id = sess.zone_id
    ws_presence[ws] = {
        "uid": uid,
        "peerId": f"{uid[:8]}_{id(ws) & 0xFFFF:04x}",
        "name": str(m.get("charName") or op.get("name") or "모험가")[:16],
        "gender": "female" if (m.get("gender") or op.get("gender")) == "female" else "male",
        "charClass": str(m.get("charClass") or getattr(sess, "selected_class", "knight") or "knight"),
        "level": int(m.get("level") or op.get("level", 1) or 1),
        "zoneId": zone_id,
        "x": round(float(m.get("px") if m.get("px") is not None else op.get("x", 310.0)), 1),
        "y": round(float(m.get("py") if m.get("py") is not None else op.get("y", 300.0)), 1),
        "fx": round(float(m.get("fx") if m.get("fx") is not None else op.get("fx", 1.0)), 2),
        "fy": round(float(m.get("fy") if m.get("fy") is not None else op.get("fy", 0.0)), 2),
        "hp": int(round(float(op.get("hp", 240.0)))),
        "maxHp": int(oderived.get("maxHp", 240)),
        "dodgeTimer": round(float(op.get("dodgeTimer", 0.0)), 2),
        "isGameView": bool(m.get("isGameView")) if "isGameView" in m else bool(sess.is_game_view),
        "updatedAt": time.monotonic(),
    }


def get_safe_zone_other_players(for_uid: str, zone_id: str, exclude_ws=None) -> list[dict]:
    """현재 구역이 안전지대(isSafeZone)일 때만, 같은 안전지대에 접속 중인 다른 플레이어의
    읽기 전용 시각 정보(캐릭터명, 레벨, 성별, 직업, 위치, 방향, 체력)를 반환합니다.
    (각 플레이어는 오직 자기 캐릭터만 조작하며, 타 플레이어 데이터는 화면 표시용으로만 전달됩니다.)"""
    my_sess = world_sessions.get(for_uid)
    if not my_sess:
        return []
    z_info = my_sess.zones.get(zone_id)
    if not z_info or not z_info.get("isSafeZone"):
        return []

    others: list[dict] = []
    seen_uids: set[str] = set()
    # 1) 활성 WebSocket 접속자 기준 (소켓별 최신 presence)
    for w in list(browsers):
        if exclude_ws is not None and w is exclude_ws:
            continue
        other_uid = browser_users.get(w)
        if not other_uid:
            continue
        if exclude_ws is None and other_uid == for_uid:
            continue
        pres = ws_presence.get(w)
        other_sess = world_sessions.get(other_uid)
        if pres:
            if not pres.get("isGameView"):
                continue
            if pres.get("zoneId") != zone_id:
                continue
            others.append({
                "uid": pres["peerId"],
                "name": pres["name"],
                "gender": pres["gender"],
                "charClass": pres["charClass"],
                "level": pres["level"],
                "x": pres["x"],
                "y": pres["y"],
                "fx": pres["fx"],
                "fy": pres["fy"],
                "hp": pres["hp"],
                "maxHp": pres["maxHp"],
                "dodgeTimer": pres["dodgeTimer"],
            })
            seen_uids.add(other_uid)
        elif other_sess and other_sess.is_game_view and other_sess.zone_id == zone_id:
            op = other_sess.player
            oderived = other_sess.get_derived_stats()
            others.append({
                "uid": f"{other_uid[:8]}_{id(w) & 0xFFFF:04x}",
                "name": str(op.get("name") or "모험가")[:16],
                "gender": "female" if op.get("gender") == "female" else "male",
                "charClass": str(getattr(other_sess, "selected_class", "knight") or "knight"),
                "level": int(op.get("level", 1) or 1),
                "x": round(float(op.get("x", 310.0)), 1),
                "y": round(float(op.get("y", 300.0)), 1),
                "fx": round(float(op.get("fx", 1.0)), 2),
                "fy": round(float(op.get("fy", 0.0)), 2),
                "hp": int(round(float(op.get("hp", 240.0)))),
                "maxHp": int(oderived.get("maxHp", 240)),
                "dodgeTimer": round(float(op.get("dodgeTimer", 0.0)), 2),
            })
            seen_uids.add(other_uid)

    # 2) HTTP 폴백 세션(최근 15초 내 활동)도 포함
    now = time.monotonic()
    for other_uid, other_sess in list(world_sessions.items()):
        if not other_uid or other_uid == for_uid or other_uid in seen_uids:
            continue
        if now - getattr(other_sess, "last_seen_mono", 0.0) > 15.0:
            continue
        if not other_sess.is_game_view or other_sess.zone_id != zone_id:
            continue
        op = other_sess.player
        oderived = other_sess.get_derived_stats()
        others.append({
            "uid": other_uid[:8],
            "name": str(op.get("name") or "모험가")[:16],
            "gender": "female" if op.get("gender") == "female" else "male",
            "charClass": str(getattr(other_sess, "selected_class", "knight") or "knight"),
            "level": int(op.get("level", 1) or 1),
            "x": round(float(op.get("x", 310.0)), 1),
            "y": round(float(op.get("y", 300.0)), 1),
            "fx": round(float(op.get("fx", 1.0)), 2),
            "fy": round(float(op.get("fy", 0.0)), 2),
            "hp": int(round(float(op.get("hp", 240.0)))),
            "maxHp": int(oderived.get("maxHp", 240)),
            "dodgeTimer": round(float(op.get("dodgeTimer", 0.0)), 2),
        })
    return others


def get_online_players_summary(for_uid: str, exclude_ws=None) -> list[dict]:
    """현재 서버에 접속해 게임 화면(is_game_view)에 있는 다른 모험가들의 이름·레벨·현재 맵 요약"""
    summary: list[dict] = []
    seen_uids: set[str] = set()
    my_sess = world_sessions.get(for_uid)
    zones_ref = my_sess.zones if my_sess else {}

    for w in list(browsers):
        if exclude_ws is not None and w is exclude_ws:
            continue
        other_uid = browser_users.get(w)
        if not other_uid:
            continue
        if exclude_ws is None and other_uid == for_uid:
            continue
        pres = ws_presence.get(w)
        other_sess = world_sessions.get(other_uid)
        if pres and pres.get("isGameView"):
            zid = pres.get("zoneId", "home_interior")
            z_name = zones_ref.get(zid, {}).get("name", zid)
            summary.append({
                "uid": pres["peerId"],
                "name": pres["name"],
                "level": pres["level"],
                "zoneId": zid,
                "zoneName": z_name,
            })
            seen_uids.add(other_uid)
        elif other_sess and other_sess.is_game_view:
            op = other_sess.player
            z_name = other_sess.zones.get(other_sess.zone_id, {}).get("name", other_sess.zone_id)
            summary.append({
                "uid": other_uid[:8],
                "name": str(op.get("name") or "모험가")[:16],
                "level": int(op.get("level", 1) or 1),
                "zoneId": other_sess.zone_id,
                "zoneName": z_name,
            })
            seen_uids.add(other_uid)

    now = time.monotonic()
    for other_uid, other_sess in list(world_sessions.items()):
        if not other_uid or other_uid == for_uid or other_uid in seen_uids:
            continue
        if now - getattr(other_sess, "last_seen_mono", 0.0) > 15.0:
            continue
        if not other_sess.is_game_view:
            continue
        op = other_sess.player
        z_name = other_sess.zones.get(other_sess.zone_id, {}).get("name", other_sess.zone_id)
        summary.append({
            "uid": other_uid[:8],
            "name": str(op.get("name") or "모험가")[:16],
            "level": int(op.get("level", 1) or 1),
            "zoneId": other_sess.zone_id,
            "zoneName": z_name,
        })
    return summary


def get_or_create_world_session(user_id: str) -> PlayerWorldSession:
    sess = world_sessions.get(user_id)
    if sess is None:
        sess = PlayerWorldSession(user_id)
        save, _ = load_user_save(user_id)
        if save:
            sess.sync_from_save_bundle(save)
        world_sessions[user_id] = sess
    return sess


def send_to_user_browsers(user_id: str, msg: dict):
    targets = [w for w, uid in list(browser_users.items()) if uid == user_id and w in browsers]
    if targets:
        websockets.broadcast(targets, json.dumps(msg, ensure_ascii=False, separators=(",", ":")))


def to_browsers(msg: dict):
    websockets.broadcast(browsers, json.dumps(msg))


def zero_axis():
    for sess in list(world_sessions.values()):
        sess.ext_joy_x = 0.0
        sess.ext_joy_y = 0.0
    to_browsers({"type": "sensor_axis", "joyX": 0, "joyY": 0})


async def handle_save(ws, user_id: str, m: dict, raw):
    """save_progress 처리. 성공/실패 모두 반드시 응답한다."""
    ok_req, save_id, data, base_rev, writer, err_msg = validate_and_extract_save_request(m, len(raw))

    async def fail(reason, message):
        print(f"[save] {user_id[:8]} 저장 거부: {reason}")
        await ws.send(json.dumps({"type": "save_failed", "saveId": save_id,
                                  "reason": reason, "message": message}, ensure_ascii=False))

    if not ok_req:
        await fail("invalid", err_msg)
        return

    client_meta = m.get("clientMeta") if isinstance(m.get("clientMeta"), dict) else None
    device_fp = compute_device_fp(client_meta, ws.request.headers)
    device_fp_alt = compute_device_fp_alt(client_meta, ws.request.headers)
    device_fp_hw = compute_device_fp_hw(client_meta, ws.request.headers)
    bound_host = str(client_meta.get("host") or "").strip().lower() if client_meta else ""

    slots = data["slots"]
    async with get_user_lock(user_id):
        try:
            force_ow = bool(m.get("forceOverwrite") or data.get("forceOverwrite"))
            status, rev = await asyncio.to_thread(
                write_user_save, user_id, data, base_rev, writer, device_fp, bound_host, force_ow, device_fp_alt, device_fp_hw
            )
        except Exception as exc:
            print(f"[save] {user_id[:8]} 파일 쓰기 실패: {exc!r}")
            await fail("io_error", "서버가 파일을 쓰지 못했습니다 (디스크/권한 확인)")
            return

    if status == "ok":
        sess_after = get_or_create_world_session(user_id)
        # 게임 플레이 중(is_game_view=True)에는 비동기 디스크 저장 완료 시점에 구버전 세이브로
        # 실시간 세션(존/좌표/HP/상자 등)을 되감아 포탈 역주행(이전 맵 복귀)이 발생하지 않도록 차단
        if not sess_after.is_game_view:
            sess_after.sync_from_save_bundle(data)
        print(f"[save] {user_id[:8]} rev {rev} 저장 ({len(slots)}슬롯)")
        await ws.send(json.dumps({"type": "save_confirmed", "saveId": save_id, "rev": rev,
                                  "userId": user_id, "lastSavedAt": time.strftime("%H:%M:%S")}))
    elif status == "conflict":
        await fail("conflict", "다른 창/기기에서 더 최신 저장이 있어 덮어쓰지 않았습니다")
    elif status == "empty":
        await fail("empty_rejected", "빈 캐릭터 목록으로 기존 세이브를 덮어쓸 수 없습니다")
    else:
        await fail("storage_full", "서버 세이브 보관 한도에 도달했습니다")



async def broadcast_queue_status():
    """대기열에 있는 모든 클라이언트에게 자신의 현재 순번(position)과 내 앞 대기 인원(aheadCount)을 실시간 전송하고,
    활성 접속자에게도 현재 접속 인원/대기 인원 현황을 브로드캐스트합니다."""
    active_cnt = len(browsers)
    # 끊어진 소켓 정리
    alive_waiters = []
    for w in waiting_queue:
        if getattr(w, "close_code", None) is None:
            alive_waiters.append(w)
    waiting_queue[:] = alive_waiters
    total_waiting = len(waiting_queue)

    for idx, w in enumerate(list(waiting_queue)):
        pos = idx + 1
        ahead = idx
        pkt = json.dumps({
            "type": "queue_status",
            "queued": True,
            "position": pos,
            "aheadCount": ahead,
            "totalWaiting": total_waiting,
            "activeCount": active_cnt,
            "maxActive": MAX_BROWSERS,
        }, ensure_ascii=False)
        try:
            await w.send(pkt)
        except Exception:
            pass

    if browsers:
        cap_pkt = json.dumps({
            "type": "server_capacity",
            "activeCount": active_cnt,
            "maxActive": MAX_BROWSERS,
            "totalWaiting": total_waiting,
        }, ensure_ascii=False)
        websockets.broadcast(browsers, cap_pkt)


async def promote_next_from_queue():
    """활성 접속자 자리가 비었을 때(len(browsers) < MAX_BROWSERS) 대기열 맨 앞 사용자를 즉시 입장시킵니다."""
    promoted = False
    while len(browsers) < MAX_BROWSERS and waiting_queue:
        next_ws = waiting_queue.pop(0)
        if getattr(next_ws, "close_code", None) is not None:
            waiting_events.pop(next_ws, None)
            waiting_load_meta.pop(next_ws, None)
            continue
        browsers.add(next_ws)
        promoted = True
        ev = waiting_events.get(next_ws)
        if ev:
            ev.set()
        try:
            await next_ws.send(json.dumps({
                "type": "queue_status",
                "queued": False,
                "position": 0,
                "aheadCount": 0,
                "totalWaiting": len(waiting_queue),
                "activeCount": len(browsers),
                "maxActive": MAX_BROWSERS,
            }, ensure_ascii=False))
        except Exception:
            pass
    await broadcast_queue_status()
    return promoted


async def _process_load_user_save(ws, user_id: str, client_meta):
    async with get_user_lock(user_id):
        resolved_uid, save, load_error, force_new_user = await asyncio.to_thread(
            resolve_user_save_for_client, user_id, client_meta, ws.request.headers
        )
    browser_users[ws] = resolved_uid
    sess = get_or_create_world_session(resolved_uid)
    if save:
        sess.sync_from_save_bundle(save)
    await ws.send(json.dumps({
        "type": "saved_progress_sync",
        "userId": resolved_uid,
        "forceNewUser": force_new_user,
        "saveData": save,
        "loadError": load_error,
    }, ensure_ascii=False))
    return resolved_uid


async def handle_browser(ws):
    user_id = get_browser_user_id(ws.request.path)
    if not user_id:
        await ws.close(code=1008, reason="valid user id required")
        return

    browser_users[ws] = user_id

    # 동시 접속자 8명 미만이면 즉시 입장, 8명이 모두 차 있으면 대기열(waiting_queue)에 등록
    if len(browsers) < MAX_BROWSERS:
        browsers.add(ws)
        get_or_create_world_session(user_id)
        print(f"[browser] 즉시 입장 ({len(browsers)}/{MAX_BROWSERS}명, 대기 {len(waiting_queue)}명, 사용자 {user_id[:8]})")
        await ws.send(json.dumps({
            "type": "queue_status",
            "queued": False,
            "position": 0,
            "aheadCount": 0,
            "totalWaiting": len(waiting_queue),
            "activeCount": len(browsers),
            "maxActive": MAX_BROWSERS,
        }, ensure_ascii=False))
        await broadcast_queue_status()
    else:
        waiting_queue.append(ws)
        waiting_events[ws] = asyncio.Event()
        pos = len(waiting_queue)
        print(f"[queue] 정원({MAX_BROWSERS}명) 초과 -> 대기열 {pos}번 등록 (내 앞 {pos - 1}명, 사용자 {user_id[:8]})")
        await broadcast_queue_status()

    try:
        rl = RateLimiter(BROWSER_MAX_MPS)
        async for raw in ws:
            if not rl.allow():
                continue
            try:
                m = json.loads(raw, parse_constant=_reject_const)
            except ValueError:
                continue
            if not isinstance(m, dict):
                continue
            t = m.get("type")
            if t == "ping":
                await ws.send(json.dumps({
                    "type": "pong",
                    "t": m.get("t"),
                    "activeCount": len(browsers),
                    "maxActive": MAX_BROWSERS,
                    "totalWaiting": len(waiting_queue),
                }))
                continue

            # 아직 대기열(waiting_queue)에서 순서 대기 중인 경우:
            # load_user_save 요청 메타데이터를 보관해 두고 현재 대기열 상태를 다시 알려줍니다.
            if ws not in browsers:
                if t == "load_user_save":
                    waiting_load_meta[ws] = m.get("clientMeta")
                await broadcast_queue_status()
                continue

            # 대기열에서 승격된 직후 보류된 load_user_save가 있으면 우선 처리
            if ws in waiting_load_meta and t != "load_user_save":
                pending_meta = waiting_load_meta.pop(ws, None)
                user_id = await _process_load_user_save(ws, user_id, pending_meta)

            if t == "load_user_save":
                waiting_load_meta.pop(ws, None)
                user_id = await _process_load_user_save(ws, user_id, m.get("clientMeta"))
            elif t == "save_progress":
                await handle_save(ws, user_id, m, raw)
            elif t == "backend_input":
                sess = get_or_create_world_session(user_id)
                sess.handle_client_command({"cmd": "input", **m})
                update_ws_presence_from_session(ws, user_id, sess, m)
            elif t == "backend_action":
                sess = get_or_create_world_session(user_id)
                sess.handle_client_command(m)
                update_ws_presence_from_session(ws, user_id, sess, m)
                pkt = sess.build_snapshot_packet()
                pkt["otherPlayers"] = get_safe_zone_other_players(user_id, sess.zone_id, exclude_ws=ws)
                pkt["onlinePeers"] = get_online_players_summary(user_id, exclude_ws=ws)
                if sess.save_dirty:
                    pkt["saveDirty"] = True
                    sess.save_dirty = False
                await ws.send(json.dumps(pkt, ensure_ascii=False, separators=(",", ":")))
    finally:
        was_active = ws in browsers
        browsers.discard(ws)
        if ws in waiting_queue:
            waiting_queue.remove(ws)
        waiting_events.pop(ws, None)
        waiting_load_meta.pop(ws, None)
        browser_users.pop(ws, None)
        ws_presence.pop(ws, None)
        # 해당 유저의 다른 활성 WebSocket 연결이 없으면 즉시 게임 화면 상태(is_game_view)를 꺼서
        # 다른 이용자 화면에서 접속 종료한 플레이어가 유령처럼 남지 않고 즉시 사라지게 합니다.
        still_connected = any(browser_users.get(w) == user_id for w in list(browsers))
        if not still_connected:
            sess_closed = world_sessions.get(user_id)
            if sess_closed:
                sess_closed.is_game_view = False
                sess_closed.last_seen_mono = 0.0
        print(f"[browser] 종료 (활성 {len(browsers)}/{MAX_BROWSERS}명, 대기 {len(waiting_queue)}명, 사용자 {user_id[:8]})")
        if was_active:
            # 활성 유저가 나갔으므로 대기열 1번 유저를 즉시 승격시키고 보류된 세이브 로드를 실행
            while len(browsers) < MAX_BROWSERS and waiting_queue:
                next_ws = waiting_queue.pop(0)
                waiting_events.pop(next_ws, None)
                if getattr(next_ws, "close_code", None) is not None:
                    waiting_load_meta.pop(next_ws, None)
                    continue
                browsers.add(next_ws)
                next_uid = browser_users.get(next_ws, "")
                print(f"[queue] 대기열 1번 승격 입장! ({len(browsers)}/{MAX_BROWSERS}명, 사용자 {next_uid[:8]})")
                try:
                    await next_ws.send(json.dumps({
                        "type": "queue_status",
                        "queued": False,
                        "position": 0,
                        "aheadCount": 0,
                        "totalWaiting": len(waiting_queue),
                        "activeCount": len(browsers),
                        "maxActive": MAX_BROWSERS,
                    }, ensure_ascii=False))
                    if next_ws in waiting_load_meta:
                        p_meta = waiting_load_meta.pop(next_ws, None)
                        await _process_load_user_save(next_ws, next_uid, p_meta)
                except Exception:
                    browsers.discard(next_ws)
        await broadcast_queue_status()


async def handle_controller(ws):
    ctx = LinkContext(ws)
    controllers[ws] = ctx
    print(f"[esp32] 접속 ({len(controllers)}대)")
    rl = RateLimiter(CTRL_MAX_PPS)
    try:
        async for raw in ws:
            if not rl.allow():
                ctx.invalid += 1
                continue
            try:
                p = json.loads(raw)
            except ValueError:
                ctx.invalid += 1
                continue
            if not isinstance(p, dict):
                ctx.invalid += 1
                continue
            if p.get("type") == "register":
                print(f"[esp32] register: {str(p.get('role'))[:32]}")
                continue
            if p.get("type") != "sensor_input":
                ctx.invalid += 1
                continue

            now = time.monotonic()
            ts = p.get("ts")
            ts = num(ts, None, 0, 4e9) if ts is not None else None
            ctx.on_packet(now, ts)
            ctx.last_packet, ctx.zeroed = now, False

            out = ctx.handler.process(p, now)
            ax_x, ax_y = out["axis"][0], out["axis"][1]
            # ESP32 컨트롤러가 특정 사용자(target_uid)만 조작하도록 격리하여 다른 접속자의 캐릭터가 움직이지 않게 보장
            target_uid = parse_uuid_str(p.get("user"))
            if not target_uid:
                for w in list(browsers):
                    u = browser_users.get(w)
                    if u and world_sessions.get(u) and world_sessions[u].is_game_view:
                        target_uid = u
                        break
            if target_uid:
                sess = world_sessions.get(target_uid)
                if sess and sess.is_game_view:
                    sess.ext_joy_x = ax_x
                    sess.ext_joy_y = ax_y
                send_to_user_browsers(target_uid, {"type": "sensor_axis", "joyX": ax_x, "joyY": ax_y, **out["telemetry"]})
                for action, src in out["events"]:
                    ctx.events += 1
                    if sess and sess.is_game_view:
                        sess.trigger_action(action, f"ESP32_{str(src).upper()}")
                    send_to_user_browsers(target_uid, {"type": "sensor_event", "action": action, "src": src})
    finally:
        controllers.pop(ws, None)
        zero_axis()
        print("[esp32] 종료")


async def router(ws):
    path = urlparse(ws.request.path).path
    try:
        if path.endswith("/controller"):
            await handle_controller(ws)
        elif path.endswith("/client"):
            await handle_browser(ws)
        else:
            await ws.close(code=1008, reason="unknown path")
    except websockets.ConnectionClosed:
        pass


async def authenticate(connection, request):
    ra = connection.remote_address
    ip = ra[0] if ra else "?"
    if guard.is_blocked(ip):
        return connection.respond(HTTPStatus.TOO_MANY_REQUESTS, "blocked\n")
    u = urlparse(request.path)
    q = parse_qs(u.query)

    if u.path.endswith("/controller"):
        if len(controllers) >= MAX_CONTROLLERS:
            return connection.respond(HTTPStatus.SERVICE_UNAVAILABLE, "too many controllers\n")
        if not same_secret(q.get("token", [""])[0], DEVICE_TOKEN):
            guard.record(ip)
            print(f"[보안] ESP32 토큰 불일치 거부 ({ip})")
            return connection.respond(HTTPStatus.UNAUTHORIZED, "unauthorized\n")
        return None

    if u.path.endswith("/client"):
        origin = request.headers.get("Origin")
        host = request.headers.get("X-Forwarded-Host") or request.headers.get("Host", "")
        host = host.split(",")[0].strip()
        if not is_same_origin(origin, host):
            print(f"[보안] 다른 출처의 접속 거부: {str(origin)[:60]} ({ip})")
            return connection.respond(HTTPStatus.FORBIDDEN, "bad origin\n")
        if len(browsers) + len(waiting_queue) >= MAX_BROWSERS + MAX_QUEUE_WAITERS:
            return connection.respond(HTTPStatus.SERVICE_UNAVAILABLE, "server and waiting queue full\n")
        if not parse_uuid_str(q.get("user", [""])[0]):
            return connection.respond(HTTPStatus.BAD_REQUEST, "valid user id required\n")
        return None

    return connection.respond(HTTPStatus.NOT_FOUND, "not found\n")


async def backend_game_loop():
    """라즈베리 파이 4 중앙 백엔드 게임 루프 (30Hz):
    core/state_engine.py, core/physics_and_ai.py, core/combat_and_quests.py를 통해
    접속 중인 각 사용자의 물리 충돌, 몬스터 AI, 투사체, 체력/마나 회복 및 전투 판정을 파이에서 직접 연산."""
    tick_dt = 1.0 / 30.0
    last_t = time.monotonic()
    while True:
        await asyncio.sleep(tick_dt)
        now = time.monotonic()
        dt = min(0.05, max(0.005, now - last_t))
        last_t = now
        active_browsers = [w for w in list(browsers) if w in browser_users]
        stepped_uids: set[str] = set()
        base_pkts: dict[str, dict] = {}
        for w in active_browsers:
            uid = browser_users.get(w)
            if not uid:
                continue
            sess = world_sessions.get(uid)
            if not sess or not sess.is_game_view:
                continue
            try:
                if uid not in stepped_uids:
                    stepped_uids.add(uid)
                    sess.step(dt)
                    pkt = sess.build_snapshot_packet()
                    if sess.save_dirty:
                        pkt["saveDirty"] = True
                        sess.save_dirty = False
                    base_pkts[uid] = pkt
                pkt_for_ws = dict(base_pkts[uid])
                pkt_for_ws["otherPlayers"] = get_safe_zone_other_players(uid, sess.zone_id, exclude_ws=w)
                pkt_for_ws["onlinePeers"] = get_online_players_summary(uid, exclude_ws=w)
                await w.send(json.dumps(pkt_for_ws, ensure_ascii=False, separators=(",", ":")))
            except Exception:
                pass


async def watchdog():
    while True:
        await asyncio.sleep(0.1)
        now = time.monotonic()
        for ctx in list(controllers.values()):
            if not ctx.zeroed and now - ctx.last_packet > WATCHDOG_SEC:
                ctx.zeroed = True
                zero_axis()
                print("[watchdog] 센서 패킷 없음 -> 조이스틱 0")


async def report_stats():
    while True:
        await asyncio.sleep(5)
        for ctx in list(controllers.values()):
            n = ctx.n
            if n > 1 and ctx.last_arr > ctx.first_arr:
                rate = (n - 1) / (ctx.last_arr - ctx.first_arr)
                avg_j = ctx.sum_jitter / (n - 1) * 1000
                rtt = getattr(ctx.ws, "latency", 0) or 0
                rtt_s = f"{rtt*1000:.0f}ms" if rtt else "n/a"
                print(f"[stats] {rate:5.1f} pkt/s | 최대 간격 {ctx.max_interval*1000:4.0f}ms | "
                      f"지터 평균 {avg_j:4.1f}ms 최대 {ctx.max_jitter*1000:4.0f}ms | "
                      f"파이↔ESP32 RTT {rtt_s} | 이벤트 {ctx.events}회 | 쿨타임 거절 "
                      f"{ctx.handler.rejected - ctx.rejected_base}회 | 불량 패킷 {ctx.invalid}개", flush=True)
            ctx.reset_stats()


class QuietServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    def handle_error(self, request, client_address):
        import sys
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """index.html, 모듈화된 정적 폴더(styles/, data/, graphics/, core/, storage/, ui/) 및 /api/save 제공.
    (server.py, auth.json, saves/, *.py 등 백엔드 파일은 절대 HTTP로 노출되지 않음)"""
    timeout = 10

    def _cookie_uid(self) -> str | None:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        try:
            c = SimpleCookie()
            c.load(raw_cookie)
            if USER_ID_COOKIE in c:
                return parse_uuid_str(c[USER_ID_COOKIE].value)
        except Exception:
            pass
        return None

    def _check_http_origin(self) -> bool:
        origin = self.headers.get("Origin")
        host = (self.headers.get("X-Forwarded-Host") or self.headers.get("Host", "")).split(",")[0].strip()
        return is_same_origin(origin, host)

    def _send_json(self, status_code: int, payload: dict, set_uid_cookie: str | None = None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if set_uid_cookie:
            self.send_header(
                "Set-Cookie",
                f"{USER_ID_COOKIE}={set_uid_cookie}; Max-Age=315360000; Path=/; SameSite=Lax",
            )
        self.end_headers()
        self.wfile.write(body)

    def _proxy_websocket_to_local_ws_port(self):
        """Nginx 없이 8081 포트 단독(또는 cloudflared tunnel --url http://localhost:8081)으로 실행할 때
        8081 포트로 들어온 /ws/* WebSocket 업그레이드 요청을 내부 8765 WebSocket 포트로 양방향 중계합니다."""
        try:
            upstream = socket.create_connection(("127.0.0.1", WS_PORT), timeout=5)
        except Exception:
            self.send_error(502, "WebSocket backend unavailable")
            return
        try:
            req_lines = [f"{self.command} {self.path} {self.request_version}\r\n"]
            for k, v in self.headers.items():
                req_lines.append(f"{k}: {v}\r\n")
            req_lines.append("\r\n")
            upstream.sendall("".join(req_lines).encode("utf-8", "ignore"))

            # [핵심 네트워크 최적화] select.select()로 읽을 데이터가 준비된 소켓만 감지하고,
            # sendall() 호출 시 패킷 유실(BlockingIOError)로 WebSocket이 끊기지 않도록 블로킹 전송을 유지합니다.
            client_sock = self.connection
            client_sock.setblocking(True)
            upstream.setblocking(True)
            for sock_item in (client_sock, upstream):
                try:
                    sock_item.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except Exception:
                    pass
            sockets = [client_sock, upstream]
            while True:
                readable, _, exceptional = select.select(sockets, [], sockets, 60.0)
                if exceptional or not readable:
                    break
                for s in readable:
                    try:
                        data = s.recv(65536)
                    except Exception:
                        data = b""
                    if not data:
                        return
                    target = upstream if s is client_sock else client_sock
                    target.sendall(data)
        except Exception:
            pass
        finally:
            try:
                upstream.close()
            except Exception:
                pass
            self.close_connection = True

    def do_GET(self):
        parsed = urlparse(self.path)
        route = parsed.path
        if route.startswith("/ws/") or (self.headers.get("Upgrade", "").lower() == "websocket"):
            return self._proxy_websocket_to_local_ws_port()
        if route in ("/", "/index.html"):
            q = parse_qs(parsed.query)
            uid = parse_uuid_str(q.get("user", [""])[0]) or self._cookie_uid()
            if uid:
                self._pending_uid_cookie = uid
            self.path = "/index.html"
            return super().do_GET()

        if re.match(r"^/(styles|data|graphics|core|storage|ui)/[a-zA-Z0-9_.-]+\.(js|css)$", route):
            rel = route.lstrip("/")
            if (HERE / rel).exists():
                self.path = route
                return super().do_GET()
            basename = os.path.basename(rel)
            if (HERE / basename).exists():
                self.path = "/" + basename
                return super().do_GET()
            self.path = route
            return super().do_GET()

        if route == "/api/save":
            if not self._check_http_origin():
                return self._send_json(HTTPStatus.FORBIDDEN, {"type": "save_failed", "reason": "bad_origin"})
            q = parse_qs(parsed.query)
            uid = parse_uuid_str(q.get("user", [""])[0]) or self._cookie_uid()
            if not uid:
                return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid_user"})
            save, load_error = load_user_save(uid)
            return self._send_json(
                HTTPStatus.OK,
                {
                    "type": "saved_progress_sync",
                    "userId": uid,
                    "saveData": save,
                    "loadError": load_error,
                },
                set_uid_cookie=uid,
            )

        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/backend":
            if not self._check_http_origin():
                return self._send_json(HTTPStatus.FORBIDDEN, {"type": "save_failed", "reason": "bad_origin"})
            q = parse_qs(parsed.query)
            uid = parse_uuid_str(q.get("user", [""])[0]) or self._cookie_uid()
            if not uid:
                return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid_user"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length) if length > 0 else b"{}"
                m = json.loads(raw.decode("utf-8"), parse_constant=_reject_const)
            except Exception:
                return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "error"})
            t = m.get("type")
            if t == "load_user_save":
                client_meta = m.get("clientMeta")
                resolved_uid, save, load_error, force_new_user = resolve_user_save_for_client(uid, client_meta, self.headers)
                sess = get_or_create_world_session(resolved_uid)
                if save:
                    sess.sync_from_save_bundle(save)
                return self._send_json(HTTPStatus.OK, {
                    "type": "saved_progress_sync",
                    "userId": resolved_uid,
                    "forceNewUser": force_new_user,
                    "saveData": save,
                    "loadError": load_error,
                }, set_uid_cookie=resolved_uid)
            sess = get_or_create_world_session(uid)
            if t == "backend_input":
                sess.handle_client_command({"cmd": "input", **m})
                dt = min(0.05, max(0.016, float(m.get("dt") or 0.033)))
                if sess.is_game_view:
                    sess.step(dt)
            elif t == "backend_action":
                sess.handle_client_command(m)
            pkt = sess.build_snapshot_packet()
            pkt["otherPlayers"] = get_safe_zone_other_players(uid, sess.zone_id)
            pkt["onlinePeers"] = get_online_players_summary(uid)
            if sess.save_dirty:
                pkt["saveDirty"] = True
                sess.save_dirty = False
            return self._send_json(HTTPStatus.OK, pkt, set_uid_cookie=uid)

        if parsed.path != "/api/save":
            self.send_error(404)
            return
        if not self._check_http_origin():
            return self._send_json(HTTPStatus.FORBIDDEN, {"type": "save_failed", "reason": "bad_origin", "message": "출처가 올바르지 않습니다"})

        q = parse_qs(parsed.query)
        uid = parse_uuid_str(q.get("user", [""])[0]) or self._cookie_uid()
        if not uid:
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid_user", "message": "유효한 사용자 UUID가 필요합니다"})

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_SAVE_BYTES:
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid", "message": "잘못된 요청 크기"})

        raw = self.rfile.read(length)
        try:
            m = json.loads(raw.decode("utf-8"), parse_constant=_reject_const)
        except Exception:
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid", "message": "JSON 파싱 실패"})
        if not isinstance(m, dict):
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "reason": "invalid", "message": "잘못된 요청 형식"})

        ok_req, save_id, data, base_rev, writer, err_msg = validate_and_extract_save_request(m, len(raw))
        if not ok_req:
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "saveId": save_id, "reason": "invalid", "message": err_msg})

        client_meta = m.get("clientMeta") if isinstance(m.get("clientMeta"), dict) else None
        device_fp = compute_device_fp(client_meta, self.headers)
        device_fp_alt = compute_device_fp_alt(client_meta, self.headers)
        device_fp_hw = compute_device_fp_hw(client_meta, self.headers)
        bound_host = str(client_meta.get("host") or "").strip().lower() if client_meta else ""

        try:
            force_ow = bool(m.get("forceOverwrite") or data.get("forceOverwrite"))
            status, rev = write_user_save(uid, data, base_rev, writer, device_fp, bound_host, force_ow, device_fp_alt, device_fp_hw)
        except Exception as exc:
            print(f"[save-http] {uid[:8]} 파일 쓰기 실패: {exc!r}")
            return self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"type": "save_failed", "saveId": save_id, "reason": "io_error", "message": "서버 파일 저장 실패"})

        if status == "ok":
            get_or_create_world_session(uid).sync_from_save_bundle(data)
            print(f"[save-http] {uid[:8]} rev {rev} 저장 ({len(data['slots'])}슬롯)")
            return self._send_json(
                HTTPStatus.OK,
                {
                    "type": "save_confirmed",
                    "saveId": save_id,
                    "rev": rev,
                    "userId": uid,
                    "lastSavedAt": time.strftime("%H:%M:%S"),
                },
                set_uid_cookie=uid,
            )
        if status == "conflict":
            return self._send_json(HTTPStatus.CONFLICT, {"type": "save_failed", "saveId": save_id, "reason": "conflict", "message": "다른 창/기기에서 더 최신 저장이 있어 덮어쓰지 않았습니다"})
        if status == "empty":
            return self._send_json(HTTPStatus.BAD_REQUEST, {"type": "save_failed", "saveId": save_id, "reason": "empty_rejected", "message": "빈 캐릭터 목록으로 기존 세이브를 덮어쓸 수 없습니다"})
        return self._send_json(HTTPStatus.INSUFFICIENT_STORAGE, {"type": "save_failed", "saveId": save_id, "reason": "storage_full", "message": "서버 세이브 보관 한도에 도달했습니다"})

    def end_headers(self):
        uid_cookie = getattr(self, "_pending_uid_cookie", None)
        if uid_cookie:
            self.send_header(
                "Set-Cookie",
                f"{USER_ID_COOKIE}={uid_cookie}; Max-Age=315360000; Path=/; SameSite=Lax",
            )
            self._pending_uid_cookie = None
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, *a, **k):
        pass


def start_http():
    handler = functools.partial(QuietHandler, directory=str(HERE))
    srv = QuietServer(("0.0.0.0", HTTP_PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()


def free_existing_server_ports():
    """이전에 백그라운드에서 실행 중이던 구버전 server.py 프로세스가 포트(8081/8765)를 점유하고 있으면 자동 종료"""
    my_pid = os.getpid()
    try:
        out = subprocess.check_output(["pgrep", "-f", "server.py"], text=True)
        for line in out.splitlines():
            pid = int(line.strip())
            if pid != my_pid:
                print(f"[자동 정리] 기존에 실행 중이던 구버전 server.py (PID {pid}) 프로세스를 종료합니다.")
                try:
                    os.kill(pid, signal.SIGTERM)
                except OSError:
                    pass
        time.sleep(0.4)
    except Exception:
        pass


async def main():
    free_existing_server_ports()
    start_http()
    async with websockets.serve(router, "0.0.0.0", WS_PORT, ping_interval=5, ping_timeout=10,
                                process_request=authenticate, max_size=MAX_WS_MESSAGE,
                                open_timeout=5, close_timeout=2):
        print(f"HTTP  http://0.0.0.0:{HTTP_PORT}/")
        print(f"WS    ws://0.0.0.0:{WS_PORT}/ws/controller (ESP32) , /ws/client (브라우저)")
        print(f"[접속] 브라우저 접속 주소 : http://<파이IP>:8080/  (접속 키 없음, 이용자별 세이브 완전 분리)")
        SAVE_DIR.mkdir(parents=True, exist_ok=True)
        print(f"[저장] 사용자별 세이브 폴더 : {SAVE_DIR}  (기존 세이브 {count_save_files()}개 발견)")
        print(f"[보안] ESP32 기기 토큰   : {DEVICE_TOKEN}   (펌웨어 RPI_DEVICE_TOKEN 에 입력)")
        print(f"[보안] 키/토큰 파일      : {AUTH_PATH}  (다른 사람에게 공유하지 말 것)")
        await asyncio.gather(watchdog(), report_stats(), backend_game_loop())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
