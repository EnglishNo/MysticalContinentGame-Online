// ui/esp32WebSerial.js — USB Web Serial + 블루투스(BLE) 듀얼 연결 지원
// + DTR/RTS 리셋 방지 + 자동 연결 + 실시간 패킷 카운터
// + 터치 10프레임 자동보정/디바운스 + 좌/우 조이스틱 분리
// + 가상 마우스 커서 + 좌클릭(lsw) 창 목록 런처 + 시작창 우클릭(rsw) 캐릭터 생성 + 한글/영문/숫자 가상 키보드
(() => {
  // 연결 상태 (USB 또는 BLE 중 하나라도 연결되면 전용 모드 활성화)
  let activeTransport = null; // 'usb' | 'ble' | null
  let serialPort = null;
  let reader = null;
  let keepReading = false;

  let bleDevice = null;
  let bleChar = null;
  let bleDecoder = null;
  let bleBuf = '';

  let connected = false;
  let connecting = false;
  let manualDisconnected = false;
  let rxCount = 0;
  let lastBtnUpdateMs = 0;
  let autoRetryTimers = [];
  window.ESP32_USB_CONNECTED = false;
  window.ESP32_BLE_CONNECTED = false;

  const LAST_PORT_INFO_KEY = 'esp32_webserial_last_port_v1';
  const KNOWN_ESP32_VIDS = new Set([0x10C4, 0x1A86, 0x303A, 0x0403, 0x2341]);

  // BLE UART 서비스 UUID (Nordic UART Service 표준 + HM-10 호환 + 커스텀 ESP32 UUID)
  const BLE_NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const BLE_NUS_TX_CHAR = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const BLE_HM10_SERVICE = '0000ffe0-0000-1000-8000-00805f9b34fb';
  const BLE_CUSTOM_SERVICE = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
  const BLE_CANDIDATE_SERVICES = [BLE_NUS_SERVICE, BLE_HM10_SERVICE, BLE_CUSTOM_SERVICE];

  const prev = { a: 0, b: 0, x: 0, y: 0, lsw: 0, rsw: 0 };

  // 터치 센서 자동 보정(초기 10프레임) 및 디바운스(2프레임 연속, 0.55초 길게 터치, 650ms 쿨타임)
  const TOUCH_CALIB_FRAMES = 10;
  const TOUCH_DEBOUNCE_FRAMES = 2;
  const TOUCH_LONG_MS = 550;
  const TOUCH_COOLDOWN_MS = 650;
  let touchCalibCount = 0;
  let touchCalibSum = 0;
  let touchIdleLevel = 0;
  let touchActiveFrames = 0;
  let touchPressed = false;
  let prevMinigameTouch = false;
  let prevMinigameDone = false;
  let touchDownAt = 0;
  let touchLongFired = false;
  let lastTouchFireMs = 0;

  // 오른쪽 조이스틱 방향별 메뉴 열기 (중립 복귀 후 재입력, 450ms 쿨타임)
  const RIGHT_MENU_THRESHOLD = 0.80;
  const RIGHT_NEUTRAL_THRESHOLD = 0.35;
  const RIGHT_MENU_COOLDOWN_MS = 450;
  let rightStickNeutral = true;
  let lastRightMenuFireMs = 0;

  // Y 버튼(물약) 흔들림/접촉 노이즈 오작동 방지: 3프레임(약 100ms) 연속 눌림 + 1000ms 쿨타임
  const Y_DEBOUNCE_FRAMES = 3;
  const Y_COOLDOWN_MS = 1000;
  let yHoldFrames = 0;
  let yFiredInHold = false;
  let lastYFireMs = 0;

  // MPU-6050 강공격(흔들기) vs 회피(손목 회전) 오인 방지 (100ms 회피 확인 윈도우)
  const ACCEL_HEAVY_THRESHOLD = 2.05;
  const ACCEL_SHAKE_GUARD = 1.65;
  const GYRO_DODGE_THRESHOLD = 165;
  const DODGE_CONFIRM_MS = 100;
  let lastGyroFire = 0;
  let lastAccelFire = 0;
  let mpuLockUntil = 0;
  let pendingDodgeAt = 0;

  // 가상 마우스 커서 상태
  const vMouse = {
    x: Math.round((typeof window !== 'undefined' ? window.innerWidth : 1280) / 2),
    y: Math.round((typeof window !== 'undefined' ? window.innerHeight : 720) / 2),
    visible: false,
    el: null,
    hoveredEl: null,
    lastFrameMs: 0,
    speedPxPerSec: 680
  };

  // 퀵 메뉴 런처 및 가상 키보드 상태
  let quickMenuOpen = false;
  let activeScrollTarget = null;
  let vkbOpen = false;
  let vkbTargetInput = null;
  let vkbMode = 'ko'; // 'ko' | 'en' | 'num'
  let vkbShift = false;
  let vkbHangulState = { cho: -1, jung: -1, jong: 0 };

  // ==========================================================================
  // 한글 2벌식 조합기 (초성 + 중성 + 종성)
  // ==========================================================================
  const CHO_LIST = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
  const JUNG_LIST = ['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
  const JONG_LIST = ['','ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];

  const COMBINE_JUNG = {
    'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ',
    'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ',
    'ㅡㅣ': 'ㅢ'
  };
  const SPLIT_JUNG = {
    'ㅘ': ['ㅗ', 'ㅏ'], 'ㅙ': ['ㅗ', 'ㅐ'], 'ㅚ': ['ㅗ', 'ㅣ'],
    'ㅝ': ['ㅜ', 'ㅓ'], 'ㅞ': ['ㅜ', 'ㅔ'], 'ㅟ': ['ㅜ', 'ㅣ'],
    'ㅢ': ['ㅡ', 'ㅣ']
  };
  const COMBINE_JONG = {
    'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ',
    'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ',
    'ㅂㅅ': 'ㅄ'
  };
  const SPLIT_JONG = {
    'ㄳ': ['ㄱ', 'ㅅ'], 'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'],
    'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'], 'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'],
    'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'], 'ㅄ': ['ㅂ', 'ㅅ']
  };

  function resetHangulComposition() {
    vkbHangulState = { cho: -1, jung: -1, jong: 0 };
  }

  function composeHangulChar(cho, jung, jong) {
    if (cho >= 0 && jung >= 0) {
      return String.fromCharCode(0xAC00 + (cho * 21 + jung) * 28 + jong);
    }
    if (cho >= 0) return CHO_LIST[cho];
    if (jung >= 0) return JUNG_LIST[jung];
    return '';
  }

  function getVkbMaxLen() {
    if (!vkbTargetInput) return 16;
    const ml = Number(vkbTargetInput.maxLength);
    return (Number.isFinite(ml) && ml > 0) ? ml : 20;
  }

  function setVkbInputValue(nextVal) {
    if (!vkbTargetInput) return;
    const maxLen = getVkbMaxLen();
    const chars = Array.from(String(nextVal || ''));
    const clamped = chars.length > maxLen ? chars.slice(0, maxLen).join('') : chars.join('');
    vkbTargetInput.value = clamped;
    try {
      vkbTargetInput.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (e) {}
    updateVkbPreview();
  }

  function replaceLastChar(ch) {
    const chars = Array.from(String(vkbTargetInput?.value || ''));
    if (chars.length > 0) chars[chars.length - 1] = ch;
    else chars.push(ch);
    setVkbInputValue(chars.join(''));
  }

  function appendCharToInput(ch) {
    const chars = Array.from(String(vkbTargetInput?.value || ''));
    if (chars.length >= getVkbMaxLen()) return false;
    chars.push(ch);
    setVkbInputValue(chars.join(''));
    return true;
  }

  function inputHangulJamo(jamo) {
    if (!vkbTargetInput) return;
    const isCons = CHO_LIST.includes(jamo);
    const isVowel = JUNG_LIST.includes(jamo);
    if (!isCons && !isVowel) {
      resetHangulComposition();
      appendCharToInput(jamo);
      return;
    }

    const st = vkbHangulState;
    if (isCons) {
      const choIdx = CHO_LIST.indexOf(jamo);
      const jongIdx = JONG_LIST.indexOf(jamo);
      if (st.cho < 0) {
        if (appendCharToInput(jamo)) {
          st.cho = choIdx;
          st.jung = -1;
          st.jong = 0;
        }
      } else if (st.jung < 0) {
        if (appendCharToInput(jamo)) {
          st.cho = choIdx;
          st.jung = -1;
          st.jong = 0;
        }
      } else if (st.jong === 0) {
        if (jongIdx > 0) {
          st.jong = jongIdx;
          replaceLastChar(composeHangulChar(st.cho, st.jung, st.jong));
        } else {
          if (appendCharToInput(jamo)) {
            st.cho = choIdx;
            st.jung = -1;
            st.jong = 0;
          }
        }
      } else {
        const curJongChar = JONG_LIST[st.jong];
        const merged = COMBINE_JONG[curJongChar + jamo];
        if (merged) {
          st.jong = JONG_LIST.indexOf(merged);
          replaceLastChar(composeHangulChar(st.cho, st.jung, st.jong));
        } else {
          if (appendCharToInput(jamo)) {
            st.cho = choIdx;
            st.jung = -1;
            st.jong = 0;
          }
        }
      }
      return;
    }

    const jungIdx = JUNG_LIST.indexOf(jamo);
    if (st.cho < 0) {
      resetHangulComposition();
      appendCharToInput(jamo);
    } else if (st.jung < 0) {
      st.jung = jungIdx;
      replaceLastChar(composeHangulChar(st.cho, st.jung, 0));
    } else if (st.jong === 0) {
      const curJungChar = JUNG_LIST[st.jung];
      const mergedV = COMBINE_JUNG[curJungChar + jamo];
      if (mergedV) {
        st.jung = JUNG_LIST.indexOf(mergedV);
        replaceLastChar(composeHangulChar(st.cho, st.jung, 0));
      } else {
        resetHangulComposition();
        appendCharToInput(jamo);
      }
    } else {
      const curJongChar = JONG_LIST[st.jong];
      const split = SPLIT_JONG[curJongChar];
      let nextChoChar = curJongChar;
      if (split) {
        const remainJongIdx = JONG_LIST.indexOf(split[0]);
        nextChoChar = split[1];
        replaceLastChar(composeHangulChar(st.cho, st.jung, remainJongIdx));
      } else {
        replaceLastChar(composeHangulChar(st.cho, st.jung, 0));
      }
      const nextChoIdx = CHO_LIST.indexOf(nextChoChar);
      const nextChar = composeHangulChar(nextChoIdx, jungIdx, 0);
      if (appendCharToInput(nextChar)) {
        st.cho = nextChoIdx;
        st.jung = jungIdx;
        st.jong = 0;
      } else {
        replaceLastChar(composeHangulChar(st.cho, st.jung, st.jong));
      }
    }
  }

  function backspaceVkb() {
    if (!vkbTargetInput) return;
    const st = vkbHangulState;
    if (st.cho >= 0) {
      if (st.jong > 0) {
        const curJongChar = JONG_LIST[st.jong];
        const split = SPLIT_JONG[curJongChar];
        st.jong = split ? JONG_LIST.indexOf(split[0]) : 0;
        replaceLastChar(composeHangulChar(st.cho, st.jung, st.jong));
        return;
      }
      if (st.jung >= 0) {
        const curJungChar = JUNG_LIST[st.jung];
        const splitV = SPLIT_JUNG[curJungChar];
        if (splitV) {
          st.jung = JUNG_LIST.indexOf(splitV[0]);
          replaceLastChar(composeHangulChar(st.cho, st.jung, 0));
        } else {
          st.jung = -1;
          replaceLastChar(CHO_LIST[st.cho]);
        }
        return;
      }
      resetHangulComposition();
    }
    const chars = Array.from(String(vkbTargetInput.value || ''));
    chars.pop();
    setVkbInputValue(chars.join(''));
  }

  // ==========================================================================
  // UI 스타일 & 가상 커서 / 퀵 메뉴 런처 / 가상 키보드 DOM 생성
  // ==========================================================================
  function injectEsp32Styles() {
    if (document.getElementById('esp32VirtualUiStyles')) return;
    const style = document.createElement('style');
    style.id = 'esp32VirtualUiStyles';
    style.textContent = `
      .esp32-vmouse-hover {
        outline: none !important;
        box-shadow: inset 0 0 0 3px #38bdf8, inset 0 0 16px rgba(56, 189, 248, 0.65) !important;
      }
      #esp32VirtualCursor {
        position: fixed;
        top: 0;
        left: 0;
        width: 26px;
        height: 26px;
        pointer-events: none;
        z-index: 99999;
        display: none;
        transform: translate(-3px, -3px);
        filter: drop-shadow(0 0 8px rgba(56, 189, 248, 0.95));
      }
    `;
    document.head.appendChild(style);
  }

  function ensureVirtualCursorEl() {
    if (vMouse.el && document.body.contains(vMouse.el)) return vMouse.el;
    injectEsp32Styles();
    const cur = document.createElement('div');
    cur.id = 'esp32VirtualCursor';
    cur.innerHTML = `
      <svg viewBox="0 0 28 28" width="26" height="26" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M4 3L23 13.5L14.5 16L11.5 24.5L4 3Z" fill="#38bdf8" stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="4" cy="3" r="2.2" fill="#fde047"/>
      </svg>
    `;
    document.body.appendChild(cur);
    vMouse.el = cur;
    return cur;
  }

  function clearVirtualHover() {
    if (vMouse.hoveredEl) {
      try { vMouse.hoveredEl.classList.remove('esp32-vmouse-hover'); } catch (e) {}
      vMouse.hoveredEl = null;
    }
  }

  function setVirtualCursorVisible(show) {
    const cur = ensureVirtualCursorEl();
    if (vMouse.visible === show) return;
    vMouse.visible = show;
    cur.style.display = show ? 'block' : 'none';
    if (show) {
      cur.style.left = `${Math.round(vMouse.x)}px`;
      cur.style.top = `${Math.round(vMouse.y)}px`;
      updateVirtualHover();
    } else {
      clearVirtualHover();
      setActiveScrollTarget(null);
    }
  }

  function centerVirtualCursorOn(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      vMouse.x = Math.max(8, Math.min(window.innerWidth - 8, rect.left + rect.width / 2));
      vMouse.y = Math.max(8, Math.min(window.innerHeight - 8, rect.top + rect.height / 2));
      if (vMouse.el) {
        vMouse.el.style.left = `${Math.round(vMouse.x)}px`;
        vMouse.el.style.top = `${Math.round(vMouse.y)}px`;
      }
      updateVirtualHover();
    }
  }

  function findClickableAtCursor() {
    const el = document.elementFromPoint(vMouse.x, vMouse.y);
    if (!el || typeof el.closest !== 'function') return null;
    return el.closest('button:not([disabled]), input, [data-vk-key], [data-esp32-menu], .class-card, a, label');
  }

  function updateVirtualHover() {
    if (!vMouse.visible) {
      clearVirtualHover();
      return;
    }
    const target = findClickableAtCursor();
    if (target !== vMouse.hoveredEl) {
      clearVirtualHover();
      if (target) {
        target.classList.add('esp32-vmouse-hover');
        vMouse.hoveredEl = target;
      }
    }
  }

  function moveVirtualCursor(normX, normY, now) {
    const cur = ensureVirtualCursorEl();
    const dt = vMouse.lastFrameMs > 0 ? Math.min(0.08, Math.max(0.008, (now - vMouse.lastFrameMs) / 1000)) : 0.033;
    vMouse.lastFrameMs = now;
    if (Math.abs(normX) > 0.08 || Math.abs(normY) > 0.08) {
      vMouse.x = Math.max(8, Math.min(window.innerWidth - 8, vMouse.x + normX * vMouse.speedPxPerSec * dt));
      vMouse.y = Math.max(8, Math.min(window.innerHeight - 8, vMouse.y + normY * vMouse.speedPxPerSec * dt));
      cur.style.left = `${Math.round(vMouse.x)}px`;
      cur.style.top = `${Math.round(vMouse.y)}px`;
      updateVirtualHover();
    }
  }

  function isElementScrollable(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.offsetParent === null) return false;
    if ((el.scrollHeight || 0) <= (el.clientHeight || 0) + 2) return false;
    try {
      const ovY = window.getComputedStyle(el).overflowY;
      return ovY === 'auto' || ovY === 'scroll' || ovY === 'overlay';
    } catch (e) {
      return true;
    }
  }

  function findScrollableAtPoint(x, y) {
    if (typeof document.elementFromPoint !== 'function') return null;
    let el = document.elementFromPoint(x, y);
    while (el && el !== document.body && el !== document.documentElement) {
      if (isElementScrollable(el)) return el;
      el = el.parentElement;
    }
    return null;
  }

  function setActiveScrollTarget(el) {
    activeScrollTarget = el || null;
  }

  function clickAtVirtualCursor() {
    const scrollEl = findScrollableAtPoint(vMouse.x, vMouse.y);
    if (scrollEl) {
      setActiveScrollTarget(scrollEl);
    }
    const target = findClickableAtCursor();
    if (!target) return Boolean(scrollEl);

    const vkKey = target.getAttribute && target.getAttribute('data-vk-key');
    if (vkKey != null) {
      handleVkbKeyPress(vkKey);
      return true;
    }

    const menuAct = target.getAttribute && target.getAttribute('data-esp32-menu');
    if (menuAct) {
      executeQuickMenuAction(menuAct);
      return true;
    }

    if (target.tagName === 'INPUT' && (!target.type || target.type === 'text' || target.type === 'search')) {
      openVirtualKeyboard(target);
      return true;
    }

    if (typeof target.click === 'function') {
      target.click();
      return true;
    }
    return false;
  }

  // ==========================================================================
  // 퀵 메뉴 런처 (왼쪽 조이스틱 가운데 클릭 lsw)
  // ==========================================================================
  function ensureQuickMenuEl() {
    let el = document.getElementById('esp32QuickMenuOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'esp32QuickMenuOverlay';
    el.className = 'hidden fixed inset-0 z-[210] bg-slate-950/80 backdrop-blur-sm items-center justify-center p-4';
    el.innerHTML = `
      <div class="bg-slate-900 border-2 border-cyan-400/90 rounded-2xl max-w-md w-full p-5 shadow-2xl flex flex-col gap-3">
        <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <h3 class="text-base font-extrabold text-cyan-300">🎮 ESP32 창 목록 메뉴</h3>
            <p class="text-[11px] text-slate-400 mt-0.5">왼쪽 스틱으로 커서 이동 · <strong>A 버튼</strong> 선택 · <strong>B 버튼</strong> 닫기</p>
          </div>
          <button type="button" data-esp32-menu="close" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold">✕ 닫기</button>
        </div>
        <div class="grid grid-cols-2 gap-2.5" id="esp32QuickMenuGrid">
          <button type="button" data-esp32-menu="inventory" class="p-3.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 font-extrabold text-xs text-left transition">🎒 인벤토리 / 장비</button>
          <button type="button" data-esp32-menu="quest" class="p-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 font-extrabold text-xs text-left transition">📜 퀘스트 창</button>
          <button type="button" data-esp32-menu="skill" class="p-3.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-200 font-extrabold text-xs text-left transition">⚡ 스킬 강화 창</button>
          <button type="button" data-esp32-menu="start" class="p-3.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/60 text-indigo-200 font-extrabold text-xs text-left transition">🏠 시작 / 상태창</button>
          <button type="button" data-esp32-menu="create_char" class="p-3.5 rounded-xl bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/60 text-pink-200 font-extrabold text-xs text-left transition">✨ 새 캐릭터 생성</button>
          <button type="button" data-esp32-menu="game" class="p-3.5 rounded-xl bg-teal-500/20 hover:bg-teal-500/35 border border-teal-400/60 text-teal-200 font-extrabold text-xs text-left transition">⚔️ 게임 화면으로</button>
          <button type="button" data-esp32-menu="save" class="col-span-2 p-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-extrabold text-xs text-center transition">💾 현재 진행도 즉시 저장</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    return el;
  }

  function openQuickMenu() {
    const el = ensureQuickMenuEl();
    quickMenuOpen = true;
    if (typeof state !== 'undefined' && state) state.isEsp32QuickMenuOpen = true;
    el.classList.remove('hidden');
    el.classList.add('flex');
    setVirtualCursorVisible(true);
    const firstBtn = el.querySelector('[data-esp32-menu="inventory"]');
    if (firstBtn) centerVirtualCursorOn(firstBtn);
  }

  function closeQuickMenu() {
    const el = document.getElementById('esp32QuickMenuOverlay');
    quickMenuOpen = false;
    if (typeof state !== 'undefined' && state) state.isEsp32QuickMenuOpen = false;
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('flex');
    }
  }

  function executeQuickMenuAction(action) {
    closeQuickMenu();
    if (action === 'close') return;
    if (action === 'inventory') {
      if (typeof isGameViewVisible === 'function' && !isGameViewVisible()) {
        if (typeof showMainView === 'function') showMainView('game');
      }
      if (typeof toggleInventoryModal === 'function') toggleInventoryModal();
      const invEl = document.getElementById('inventoryGrid');
      if (invEl) setTimeout(() => centerVirtualCursorOn(invEl), 40);
    } else if (action === 'quest') {
      if (typeof toggleQuestModal === 'function') toggleQuestModal();
      const qEl = document.getElementById('questCatMain');
      if (qEl) setTimeout(() => centerVirtualCursorOn(qEl), 40);
    } else if (action === 'skill') {
      if (typeof toggleSkillUpgradeModal === 'function') toggleSkillUpgradeModal();
      const sEl = document.getElementById('upBtn_basic_attack');
      if (sEl) setTimeout(() => centerVirtualCursorOn(sEl), 40);
    } else if (action === 'start') {
      openStartStatusViewFromEsp32();
      const startBtn = document.getElementById('btnStartAdventure');
      if (startBtn) setTimeout(() => centerVirtualCursorOn(startBtn), 40);
    } else if (action === 'create_char') {
      if (typeof openCreateCharModal === 'function') {
        openCreateCharModal();
        const nameInp = document.getElementById('inputNewCharName');
        if (nameInp) setTimeout(() => centerVirtualCursorOn(nameInp), 40);
      }
    } else if (action === 'game') {
      if (typeof closeModals === 'function') closeModals();
      if (typeof isGameViewVisible === 'function' && !isGameViewVisible()) {
        const startBtn = document.getElementById('btnStartAdventure');
        if (startBtn) startBtn.click();
        else if (typeof showMainView === 'function') showMainView('game');
      }
    } else if (action === 'save') {
      const saveBtn = document.getElementById('btnManualSaveHeader');
      if (saveBtn) saveBtn.click();
      else if (typeof savePlayerProgress === 'function') savePlayerProgress('ESP32 수동 저장');
    }
  }

  // ==========================================================================
  // 가상 키보드 (한글 2벌식 / 영문 / 숫자)
  // ==========================================================================
  const VKB_LAYOUTS = {
    ko: {
      normal: [
        ['ㅂ','ㅈ','ㄷ','ㄱ','ㅅ','ㅛ','ㅕ','ㅑ','ㅐ','ㅔ'],
        ['ㅁ','ㄴ','ㅇ','ㄹ','ㅎ','ㅗ','ㅓ','ㅏ','ㅣ'],
        ['SHIFT','ㅋ','ㅌ','ㅊ','ㅍ','ㅠ','ㅜ','ㅡ','BS'],
        ['MODE_EN','MODE_NUM','SPACE','CLEAR','DONE']
      ],
      shift: [
        ['ㅃ','ㅉ','ㄸ','ㄲ','ㅆ','ㅛ','ㅕ','ㅑ','ㅒ','ㅖ'],
        ['ㅁ','ㄴ','ㅇ','ㄹ','ㅎ','ㅗ','ㅓ','ㅏ','ㅣ'],
        ['SHIFT','ㅋ','ㅌ','ㅊ','ㅍ','ㅠ','ㅜ','ㅡ','BS'],
        ['MODE_EN','MODE_NUM','SPACE','CLEAR','DONE']
      ]
    },
    en: {
      normal: [
        ['q','w','e','r','t','y','u','i','o','p'],
        ['a','s','d','f','g','h','j','k','l'],
        ['SHIFT','z','x','c','v','b','n','m','BS'],
        ['MODE_KO','MODE_NUM','SPACE','CLEAR','DONE']
      ],
      shift: [
        ['Q','W','E','R','T','Y','U','I','O','P'],
        ['A','S','D','F','G','H','J','K','L'],
        ['SHIFT','Z','X','C','V','B','N','M','BS'],
        ['MODE_KO','MODE_NUM','SPACE','CLEAR','DONE']
      ]
    },
    num: {
      normal: [
        ['1','2','3','4','5','6','7','8','9','0'],
        ['-','_','!','?','~','@','#','$','%'],
        ['MODE_KO','MODE_EN','*','+','=','.',',','BS'],
        ['SPACE','CLEAR','DONE']
      ],
      shift: [
        ['1','2','3','4','5','6','7','8','9','0'],
        ['-','_','!','?','~','@','#','$','%'],
        ['MODE_KO','MODE_EN','*','+','=','.',',','BS'],
        ['SPACE','CLEAR','DONE']
      ]
    }
  };

  function ensureVirtualKeyboardEl() {
    let el = document.getElementById('esp32VirtualKeyboard');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'esp32VirtualKeyboard';
    el.className = 'hidden fixed inset-0 z-[220] bg-slate-950/80 backdrop-blur-sm items-end sm:items-center justify-center p-3';
    el.innerHTML = `
      <div class="bg-slate-900 border-2 border-amber-400/90 rounded-2xl max-w-xl w-full p-4 shadow-2xl flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div>
            <h3 class="text-sm font-extrabold text-amber-300">⌨️ ESP32 가상 키보드</h3>
            <p class="text-[11px] text-slate-400">왼쪽 스틱 이동 · <strong>A 버튼</strong> 글자 입력 · <strong>B 버튼</strong> 닫기</p>
          </div>
          <span id="esp32VkbCount" class="px-2 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-xs font-bold">0/6</span>
        </div>
        <div class="px-3 py-2.5 rounded-xl bg-slate-950 border border-sky-500/60 text-base font-extrabold text-white tracking-wide min-h-[42px] flex items-center justify-between">
          <span id="esp32VkbPreviewText" class="truncate"></span>
          <span class="text-sky-400 animate-pulse text-sm">▌</span>
        </div>
        <div id="esp32VkbKeysContainer" class="flex flex-col gap-1.5"></div>
      </div>
    `;
    document.body.appendChild(el);
    return el;
  }

  function updateVkbPreview() {
    const prevEl = document.getElementById('esp32VkbPreviewText');
    const cntEl = document.getElementById('esp32VkbCount');
    const val = String(vkbTargetInput?.value || '');
    const maxLen = getVkbMaxLen();
    if (prevEl) prevEl.textContent = val || '(이름을 입력하세요)';
    if (cntEl) cntEl.textContent = `${Array.from(val).length}/${maxLen}`;
  }

  function renderVirtualKeyboardKeys() {
    const container = document.getElementById('esp32VkbKeysContainer');
    if (!container) return;
    const layoutObj = VKB_LAYOUTS[vkbMode] || VKB_LAYOUTS.ko;
    const rows = vkbShift ? layoutObj.shift : layoutObj.normal;

    const labelMap = {
      SHIFT: vkbShift ? '⇧ Shift ON' : '⇧ Shift',
      BS: '⌫ 지우기',
      MODE_KO: '한글',
      MODE_EN: 'ENG',
      MODE_NUM: '123',
      SPACE: '␣ 띄어쓰기',
      CLEAR: '전체삭제',
      DONE: '✔ 입력 완료'
    };

    container.innerHTML = '';
    rows.forEach((row) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'flex items-center justify-center gap-1.5';
      row.forEach((keyCode) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-vk-key', keyCode);
        let cls = 'flex-1 py-2.5 px-1.5 rounded-lg font-extrabold text-sm transition text-center select-none border ';
        if (keyCode === 'DONE') {
          cls += 'flex-[1.8] bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400';
        } else if (keyCode === 'BS' || keyCode === 'CLEAR') {
          cls += 'flex-[1.3] bg-rose-900/70 hover:bg-rose-700 text-rose-100 border-rose-500/50 text-xs';
        } else if (keyCode === 'SHIFT') {
          cls += vkbShift
            ? 'flex-[1.4] bg-amber-500 text-slate-950 border-amber-300 text-xs'
            : 'flex-[1.4] bg-slate-800 hover:bg-slate-700 text-amber-200 border-slate-600 text-xs';
        } else if (keyCode === 'MODE_KO' || keyCode === 'MODE_EN' || keyCode === 'MODE_NUM') {
          cls += 'flex-[1.2] bg-indigo-700/80 hover:bg-indigo-600 text-white border-indigo-400/60 text-xs';
        } else if (keyCode === 'SPACE') {
          cls += 'flex-[2.2] bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600 text-xs';
        } else {
          cls += 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700';
        }
        btn.className = cls;
        btn.textContent = labelMap[keyCode] || keyCode;
        rowEl.appendChild(btn);
      });
      container.appendChild(rowEl);
    });
    updateVkbPreview();
    updateVirtualHover();
  }

  function openVirtualKeyboard(inputEl) {
    vkbTargetInput = inputEl;
    vkbOpen = true;
    vkbShift = false;
    resetHangulComposition();
    const el = ensureVirtualKeyboardEl();
    el.classList.remove('hidden');
    el.classList.add('flex');
    renderVirtualKeyboardKeys();
    setVirtualCursorVisible(true);
    const firstKey = el.querySelector('[data-vk-key]');
    if (firstKey) setTimeout(() => centerVirtualCursorOn(firstKey), 30);
  }

  function closeVirtualKeyboard() {
    vkbOpen = false;
    resetHangulComposition();
    const prevTarget = vkbTargetInput;
    vkbTargetInput = null;
    const el = document.getElementById('esp32VirtualKeyboard');
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('flex');
    }
    if (prevTarget) {
      setTimeout(() => centerVirtualCursorOn(prevTarget), 30);
    }
  }

  function handleVkbKeyPress(keyCode) {
    if (!vkbTargetInput) return;
    if (keyCode === 'DONE') {
      closeVirtualKeyboard();
      return;
    }
    if (keyCode === 'CLEAR') {
      resetHangulComposition();
      setVkbInputValue('');
      return;
    }
    if (keyCode === 'BS') {
      backspaceVkb();
      return;
    }
    if (keyCode === 'SPACE') {
      resetHangulComposition();
      appendCharToInput(' ');
      return;
    }
    if (keyCode === 'SHIFT') {
      vkbShift = !vkbShift;
      renderVirtualKeyboardKeys();
      return;
    }
    if (keyCode === 'MODE_KO') {
      resetHangulComposition();
      vkbMode = 'ko';
      vkbShift = false;
      renderVirtualKeyboardKeys();
      return;
    }
    if (keyCode === 'MODE_EN') {
      resetHangulComposition();
      vkbMode = 'en';
      vkbShift = false;
      renderVirtualKeyboardKeys();
      return;
    }
    if (keyCode === 'MODE_NUM') {
      resetHangulComposition();
      vkbMode = 'num';
      vkbShift = false;
      renderVirtualKeyboardKeys();
      return;
    }

    if (vkbMode === 'ko') {
      inputHangulJamo(keyCode);
      if (vkbShift) {
        vkbShift = false;
        renderVirtualKeyboardKeys();
      }
    } else {
      resetHangulComposition();
      appendCharToInput(keyCode);
    }
  }

  // ==========================================================================
  // 입력 상태 초기화 & USB / BLE 버튼 UI 동기화
  // ==========================================================================
  function resetInputStates() {
    prev.a = 0;
    prev.b = 0;
    prev.x = 0;
    prev.y = 0;
    prev.lsw = 0;
    prev.rsw = 0;

    touchCalibCount = 0;
    touchCalibSum = 0;
    touchIdleLevel = 0;
    touchActiveFrames = 0;
    touchPressed = false;
    prevMinigameTouch = false;
    prevMinigameDone = false;
    touchDownAt = 0;
    touchLongFired = false;
    lastTouchFireMs = 0;

    rightStickNeutral = true;
    lastRightMenuFireMs = 0;
    yHoldFrames = 0;
    yFiredInHold = false;
    lastYFireMs = 0;
    lastGyroFire = 0;
    lastAccelFire = 0;
    mpuLockUntil = 0;
    pendingDodgeAt = 0;
    lastBtnUpdateMs = 0;
    vMouse.lastFrameMs = 0;
  }

  function clearAutoRetryTimers() {
    autoRetryTimers.forEach((id) => clearTimeout(id));
    autoRetryTimers = [];
  }

  function updateConnectionButtonsUI(statusLabel) {
    const usbBtn = document.getElementById('btnConnectEsp32Usb');
    const bleBtn = document.getElementById('btnConnectEsp32Ble');
    if (usbBtn) {
      const usbActive = connected && activeTransport === 'usb';
      usbBtn.textContent = usbActive
        ? (statusLabel || '🎮 ESP32 연결됨 (해제)')
        : '🔌 ESP32 USB 연결';
      usbBtn.className = usbActive
        ? 'px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold border border-emerald-400 transition whitespace-nowrap shrink-0'
        : 'px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600 text-cyan-200 hover:text-white text-[11px] font-extrabold border border-cyan-500/50 transition whitespace-nowrap shrink-0';
    }
    if (bleBtn) {
      const bleActive = connected && activeTransport === 'ble';
      bleBtn.textContent = bleActive
        ? (statusLabel || '📶 BLE 연결됨 (해제)')
        : '📶 블루투스 연결';
      bleBtn.className = bleActive
        ? 'px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-extrabold border border-indigo-400 transition whitespace-nowrap shrink-0'
        : 'px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600 text-indigo-200 hover:text-white text-[11px] font-extrabold border border-indigo-500/50 transition whitespace-nowrap shrink-0';
    }
  }

  function isAllowedWhileEsp32Connected(target) {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(target.closest('#btnConnectEsp32Usb, #btnConnectEsp32Ble'));
  }

  function blockKeyboardWhenEsp32(e) {
    if (!connected || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function blockMouseWhenEsp32(e) {
    if (!connected || !e.isTrusted) return;
    if (isAllowedWhileEsp32Connected(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  ['keydown', 'keyup', 'keypress'].forEach((ev) => {
    window.addEventListener(ev, blockKeyboardWhenEsp32, true);
  });
  ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart', 'touchmove'].forEach((ev) => {
    window.addEventListener(ev, blockMouseWhenEsp32, true);
  });

  function scrollActiveModal(deltaY) {
    if (Math.abs(deltaY) < 0.25) return;
    if (activeScrollTarget) {
      if (document.body.contains(activeScrollTarget) && isElementScrollable(activeScrollTarget)) {
        activeScrollTarget.scrollTop += deltaY * 18;
        return;
      }
      setActiveScrollTarget(null);
    }
    const hoveredScroll = findScrollableAtPoint(vMouse.x, vMouse.y);
    if (hoveredScroll) {
      hoveredScroll.scrollTop += deltaY * 18;
      return;
    }
    const selectors = [
      '#inventoryGrid',
      '#questModalListContainer',
      '#skillUpgradeModal .overflow-y-auto',
      '#craftRecipesGrid',
      '#sailingDestinationsGrid',
      '#shopItemsGrid',
      '#viewStart'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        el.scrollTop += deltaY * 18;
        return;
      }
    }
  }

  function openStartStatusViewFromEsp32() {
    if (typeof isGameViewVisible === 'function' && isGameViewVisible()) {
      if (typeof savePlayerProgress === 'function') savePlayerProgress('시작/상태창 이동');
      if (typeof sendServerSave === 'function') sendServerSave(true);
    }
    if (typeof showMainView === 'function') {
      showMainView('start');
    }
  }

  function readCalibratedTouchActive(rawTouchVal) {
    const rawT = Number(rawTouchVal) ? 1 : 0;
    if (touchCalibCount < TOUCH_CALIB_FRAMES) {
      touchCalibCount += 1;
      touchCalibSum += rawT;
      if (touchCalibCount === TOUCH_CALIB_FRAMES) {
        touchIdleLevel = touchCalibSum >= Math.ceil(TOUCH_CALIB_FRAMES / 2) ? 1 : 0;
      }
      return null;
    }
    return rawT !== touchIdleLevel;
  }

  function handleTouchSensor(rawTouchVal, now) {
    const isTouchActive = readCalibratedTouchActive(rawTouchVal);
    if (isTouchActive === null) {
      touchActiveFrames = 0;
      touchPressed = false;
      touchLongFired = false;
      return;
    }
    if (isTouchActive) {
      touchActiveFrames += 1;
      if (!touchPressed && touchActiveFrames >= TOUCH_DEBOUNCE_FRAMES) {
        touchPressed = true;
        touchDownAt = now;
        touchLongFired = false;
      } else if (touchPressed && !touchLongFired && (now - touchDownAt) >= TOUCH_LONG_MS) {
        touchLongFired = true;
        if ((now - lastTouchFireMs) >= TOUCH_COOLDOWN_MS) {
          lastTouchFireMs = now;
          if (typeof triggerSensorAction === 'function') {
            triggerSensorAction('special_skill', 'ESP32_TOUCH_HOLD');
          }
        }
      }
    } else {
      if (touchPressed && !touchLongFired && (now - lastTouchFireMs) >= TOUCH_COOLDOWN_MS) {
        lastTouchFireMs = now;
        if (typeof triggerSensorAction === 'function') {
          triggerSensorAction('magic_skill', 'ESP32_TOUCH_TAP');
        }
      }
      touchActiveFrames = 0;
      touchPressed = false;
      touchLongFired = false;
    }
  }

  function handleEsp32Packet(d) {
    if (!d || typeof d !== 'object') return;
    const now = performance.now();
    rxCount += 1;

    if (rxCount === 1) {
      lastBtnUpdateMs = now;
      updateConnectionButtonsUI(activeTransport === 'ble' ? '📶 BLE 연결됨 (해제)' : '🎮 ESP32 연결됨 (해제)');
      if (typeof addLog === 'function') {
        addLog(`✅ [${activeTransport === 'ble' ? 'ESP32 BLE' : 'ESP32 USB'}] 센서 데이터 수신 시작! 조이스틱·버튼으로 조작 가능합니다.`);
      }
    }

    const startView = document.getElementById('viewStart');
    const resultModal = document.getElementById('resultModal');
    const isStartOpen = Boolean(startView && !startView.classList.contains('hidden'));
    const isResultOpen = Boolean(resultModal && !resultModal.classList.contains('hidden'));
    const isAnyModalOpen = Boolean((typeof state !== 'undefined' && state.isModalOpen) || isResultOpen);
    const isNpcDialog = Boolean(typeof state !== 'undefined' && state.isTalkingToNpc);
    const isGameVisible = (typeof isGameViewVisible === 'function') ? isGameViewVisible() : !isStartOpen;
    const isUiCursorMode = vkbOpen || quickMenuOpen || isAnyModalOpen || isStartOpen;
    const isInField = isGameVisible && !isUiCursorMode && !isNpcDialog;

    // 1) 왼쪽 조이스틱(lx/ly) -> 방향 보정: 좌우 = -ly, 상하 = lx
    const rawLy = Number(d.ly);
    const rawLx = Number(d.lx);
    const moveX = Number.isFinite(rawLy) ? Math.max(-1, Math.min(1, -rawLy)) : 0;
    const moveY = Number.isFinite(rawLx) ? Math.max(-1, Math.min(1, rawLx)) : 0;

    // v2.1 컷씬 / 미니게임 전용 ESP32 입력 라우팅
    if (typeof isCutsceneActive === 'function' && isCutsceneActive()) {
      const bA = Number(d.a) ? 1 : 0;
      const bB = Number(d.b) ? 1 : 0;
      if (bA === 1 && prev.a === 0 && typeof advanceCutsceneLineManual === 'function') {
        advanceCutsceneLineManual();
      }
      if (bB === 1 && prev.b === 0 && typeof openCutsceneSkipConfirm === 'function') {
        openCutsceneSkipConfirm();
      }
      prev.a = bA; prev.b = bB;
      return;
    }
    if (typeof isMinigameActive === 'function' && isMinigameActive() && typeof handleMinigameEsp32Input === 'function') {
      const bA = Number(d.a) ? 1 : 0;
      const bB = Number(d.b) ? 1 : 0;
      const bX = Number(d.x) ? 1 : 0;
      const rawTouchField = (d.t !== undefined ? d.t : (d.touch !== undefined ? d.touch : (d.t0 !== undefined ? d.t0 : d.t3)));
      const calibratedTouch = readCalibratedTouchActive(rawTouchField);
      const touchNow = calibratedTouch === true;
      const touchEdge = touchNow && !prevMinigameTouch;
      const bAEdge = bA === 1 && prev.a === 0;
      const bBEdge = bB === 1 && prev.b === 0;
      const bXEdge = bX === 1 && prev.x === 0;

      // 미니게임 진행 중에는 가상 마우스 숨김, 종료(결과/다시하기 선택) 후부터 표시 및 클릭 지원
      const mgDone = (typeof isMinigameDone === 'function') ? isMinigameDone() : false;
      let clickedUi = false;
      if (mgDone) {
        setVirtualCursorVisible(true);
        if (!prevMinigameDone) {
          const focusBtn = document.getElementById('btnMgRetry') || document.getElementById('btnMgDoneOk');
          if (focusBtn) centerVirtualCursorOn(focusBtn);
        }
        moveVirtualCursor(moveX, moveY, now);
        if (bAEdge) {
          clickedUi = clickAtVirtualCursor();
        }
      } else {
        setVirtualCursorVisible(false);
      }
      prevMinigameDone = mgDone;

      // 터치·가속도·자이로 입력을 DOM 갱신보다 먼저 즉시 미니게임에 전달
      if (isMinigameActive()) {
        handleMinigameEsp32Input(d, moveX, moveY, bA, bAEdge && !clickedUi, bBEdge, touchNow, touchEdge, bXEdge);
      }

      // 가속도·자이로·터치 텔레메트리 반영
      const gyroVal = Number(d.gyro || 0);
      const rawAccelVal = Number(d.accel !== undefined ? d.accel : d.accelG);
      const accelVal = Number.isFinite(rawAccelVal) ? rawAccelVal : 1.0;
      if (typeof state !== 'undefined' && state.sensor) {
        if (Number.isFinite(gyroVal)) state.sensor.gyroDeg = gyroVal;
        state.sensor.accelG = accelVal;
        state.sensor.touch0Active = touchNow;
      }
      const gvEl = document.getElementById('teleGyroVal');
      const avEl = document.getElementById('teleAccelVal');
      if (gvEl && Number.isFinite(gyroVal)) gvEl.textContent = `${gyroVal.toFixed(1)} °/s`;
      if (avEl) avEl.textContent = `${accelVal.toFixed(2)} G`;

      prev.a = bA;
      prev.b = bB;
      prev.x = bX;
      prev.y = Number(d.y) ? 1 : 0;
      prev.lsw = Number(d.lsw) ? 1 : 0;
      prev.rsw = Number(d.rsw) ? 1 : 0;
      prevMinigameTouch = touchNow;
      return;
    }
    prevMinigameTouch = false;
    prevMinigameDone = false;

    if (isUiCursorMode) {
      setVirtualCursorVisible(true);
      moveVirtualCursor(moveX, moveY, now);
    } else {
      setVirtualCursorVisible(false);
    }

    const jx = (isInField && Math.abs(moveX) > 0.05) ? moveX : 0;
    const jy = (isInField && Math.abs(moveY) > 0.05) ? moveY : 0;

    if (typeof state !== 'undefined' && state.sensor) {
      state.sensor.joyX = jx;
      state.sensor.joyY = jy;
      if (typeof lastExtInputMs !== 'undefined') lastExtInputMs = now;
    }
    const tx = document.getElementById('teleJoyX');
    const ty = document.getElementById('teleJoyY');
    if (tx) tx.textContent = jx.toFixed(2);
    if (ty) ty.textContent = jy.toFixed(2);

    // 2) 오른쪽 조이스틱(rx/ry) -> 메뉴 열기 & 목록 스크롤
    const rawRy = Number(d.ry);
    const rawRx = Number(d.rx);
    const rightX = Number.isFinite(rawRy) ? Math.max(-1, Math.min(1, -rawRy)) : 0;
    const rightY = Number.isFinite(rawRx) ? Math.max(-1, Math.min(1, rawRx)) : 0;

    if (Math.abs(rightX) < RIGHT_NEUTRAL_THRESHOLD && Math.abs(rightY) < RIGHT_NEUTRAL_THRESHOLD) {
      rightStickNeutral = true;
    }

    if ((isAnyModalOpen || isStartOpen) && !vkbOpen && !quickMenuOpen) {
      scrollActiveModal(rightY);
    } else if (isInField && rightStickNeutral && (now - lastRightMenuFireMs) >= RIGHT_MENU_COOLDOWN_MS) {
      const absX = Math.abs(rightX);
      const absY = Math.abs(rightY);
      if (absY >= RIGHT_MENU_THRESHOLD && absY >= absX) {
        if (rightY < 0) {
          if (typeof toggleInventoryModal === 'function') toggleInventoryModal();
        } else {
          if (typeof toggleSkillUpgradeModal === 'function') toggleSkillUpgradeModal();
        }
        rightStickNeutral = false;
        lastRightMenuFireMs = now;
      } else if (absX >= RIGHT_MENU_THRESHOLD && absX > absY) {
        if (rightX > 0) {
          if (typeof toggleQuestModal === 'function') toggleQuestModal();
        } else {
          openStartStatusViewFromEsp32();
        }
        rightStickNeutral = false;
        lastRightMenuFireMs = now;
      }
    }

    // 3) A 버튼
    const btnA = Number(d.a) ? 1 : 0;
    if (btnA === 1 && prev.a === 0) {
      if (isUiCursorMode) {
        const clicked = clickAtVirtualCursor();
        if (!clicked && isStartOpen && !isAnyModalOpen && !quickMenuOpen && !vkbOpen) {
          const startBtn = document.getElementById('btnStartAdventure');
          if (startBtn) startBtn.click();
        }
      } else if (isNpcDialog && typeof advanceOrCloseNpcDialog === 'function') {
        advanceOrCloseNpcDialog(false);
      } else if (typeof triggerSensorAction === 'function') {
        triggerSensorAction('basic_attack', 'ESP32_BTN_A');
      }
    }

    // 4) B 버튼
    const btnB = Number(d.b) ? 1 : 0;
    if (btnB === 1 && prev.b === 0) {
      if (vkbOpen) {
        closeVirtualKeyboard();
      } else if (quickMenuOpen) {
        closeQuickMenu();
      } else if (isNpcDialog && typeof closeNpcDialog === 'function') {
        closeNpcDialog();
      } else if (isAnyModalOpen && typeof closeModals === 'function') {
        closeModals();
      } else if (isStartOpen && typeof showMainView === 'function' && typeof state !== 'undefined' && state.player && state.player.adventureStarted) {
        showMainView('game');
      }
    }

    // 5) X 버튼
    const btnX = Number(d.x) ? 1 : 0;
    if (btnX === 1 && prev.x === 0 && !isUiCursorMode) {
      if (typeof triggerSensorAction === 'function') {
        triggerSensorAction('interact', 'ESP32_BTN_X');
      }
    }

    // 6) Y 버튼: 물약 즉시 사용 (3프레임 연속 + 1초 쿨타임)
    const btnY = Number(d.y) ? 1 : 0;
    if (btnY === 1 && isInField) {
      yHoldFrames += 1;
      if (!yFiredInHold && yHoldFrames >= Y_DEBOUNCE_FRAMES && (now - lastYFireMs) >= Y_COOLDOWN_MS) {
        yFiredInHold = true;
        lastYFireMs = now;
        const potBtn = document.getElementById('btnQuickPotion');
        if (potBtn) potBtn.click();
      }
    } else {
      yHoldFrames = 0;
      yFiredInHold = false;
    }

    // 7) 조이스틱 푸시 스위치 (lsw: 창 목록 런처, rsw: 시작창 캐릭터 생성 / 필드 인벤토리)
    const btnLsw = Number(d.lsw) ? 1 : 0;
    const btnRsw = Number(d.rsw) ? 1 : 0;
    if (btnLsw === 1 && prev.lsw === 0) {
      if (vkbOpen) {
        closeVirtualKeyboard();
      } else if (quickMenuOpen) {
        closeQuickMenu();
      } else {
        openQuickMenu();
      }
    }
    if (btnRsw === 1 && prev.rsw === 0) {
      if (vkbOpen) {
        closeVirtualKeyboard();
      } else if (isStartOpen && !isAnyModalOpen) {
        if (typeof openCreateCharModal === 'function') {
          openCreateCharModal();
          const nameInp = document.getElementById('inputNewCharName');
          if (nameInp) setTimeout(() => centerVirtualCursorOn(nameInp), 40);
        }
      } else if (isInField && typeof toggleInventoryModal === 'function') {
        toggleInventoryModal();
      }
    }

    // 8) 터치 센서
    if (isInField) {
      handleTouchSensor(d.t, now);
    } else if (touchCalibCount < TOUCH_CALIB_FRAMES) {
      handleTouchSensor(d.t, now);
    }

    // 9) MPU-6050 강공격 vs 회피 (100ms 확인 윈도우 + 상호 배타 잠금)
    const gyro = Number(d.gyro || 0);
    const accel = Number(d.accel || 1.0);
    const gv = document.getElementById('teleGyroVal');
    const av = document.getElementById('teleAccelVal');
    if (gv) gv.textContent = `${gyro.toFixed(1)} °/s`;
    if (av) av.textContent = `${accel.toFixed(2)} G`;

    if (!isInField || now < mpuLockUntil) {
      pendingDodgeAt = 0;
    } else if (accel >= ACCEL_HEAVY_THRESHOLD) {
      pendingDodgeAt = 0;
      if ((now - lastAccelFire) > 750) {
        lastAccelFire = now;
        mpuLockUntil = now + 900;
        if (typeof triggerSensorAction === 'function') {
          triggerSensorAction('heavy_attack', 'ESP32_ACCEL');
        }
      }
    } else if (accel >= ACCEL_SHAKE_GUARD) {
      pendingDodgeAt = 0;
    } else {
      if (pendingDodgeAt === 0) {
        if (gyro >= GYRO_DODGE_THRESHOLD && (now - lastGyroFire) > 700) {
          pendingDodgeAt = now;
        }
      } else if ((now - pendingDodgeAt) >= DODGE_CONFIRM_MS) {
        pendingDodgeAt = 0;
        lastGyroFire = now;
        mpuLockUntil = now + 500;
        if (typeof triggerSensorAction === 'function') {
          triggerSensorAction('dodge', 'ESP32_GYRO');
        }
      }
    }

    prev.a = btnA;
    prev.b = btnB;
    prev.x = btnX;
    prev.y = btnY;
    prev.lsw = btnLsw;
    prev.rsw = btnRsw;
  }

  // ==========================================================================
  // 공통 연결 해제 및 USB Web Serial 연결
  // ==========================================================================
  function saveLastPortInfo(port) {
    try {
      if (!port || typeof port.getInfo !== 'function') return;
      const info = port.getInfo() || {};
      if (info.usbVendorId != null) {
        localStorage.setItem(LAST_PORT_INFO_KEY, JSON.stringify({
          usbVendorId: info.usbVendorId,
          usbProductId: info.usbProductId ?? null
        }));
      }
    } catch (e) {}
  }

  function sortCandidatePorts(ports) {
    let lastInfo = null;
    try {
      const raw = localStorage.getItem(LAST_PORT_INFO_KEY);
      if (raw) lastInfo = JSON.parse(raw);
    } catch (e) {}

    const scorePort = (port) => {
      try {
        const info = (port && typeof port.getInfo === 'function') ? (port.getInfo() || {}) : {};
        const vid = info.usbVendorId;
        const pid = info.usbProductId;
        if (lastInfo && vid != null && vid === lastInfo.usbVendorId && (lastInfo.usbProductId == null || pid === lastInfo.usbProductId)) {
          return 100;
        }
        if (vid != null && KNOWN_ESP32_VIDS.has(vid)) return 50;
        if (vid != null) return 10;
      } catch (e) {}
      return 0;
    };

    return [...ports].sort((a, b) => scorePort(b) - scorePort(a));
  }

  async function disconnectAllEsp32(silent = false) {
    const wasConnected = connected || Boolean(serialPort) || Boolean(bleDevice && bleDevice.gatt && bleDevice.gatt.connected);
    const prevTransport = activeTransport;

    keepReading = false;
    connected = false;
    connecting = false;
    activeTransport = null;
    rxCount = 0;
    window.ESP32_USB_CONNECTED = false;
    window.ESP32_BLE_CONNECTED = false;
    resetInputStates();
    closeVirtualKeyboard();
    closeQuickMenu();
    setActiveScrollTarget(null);
    setVirtualCursorVisible(false);

    // USB 정리
    const curReader = reader;
    const curPort = serialPort;
    reader = null;
    serialPort = null;
    try { if (curReader) await curReader.cancel(); } catch (e) {}
    try { if (curPort) await curPort.close(); } catch (e) {}

    // BLE 정리
    const curChar = bleChar;
    const curDev = bleDevice;
    bleChar = null;
    bleBuf = '';
    if (curChar) {
      try { curChar.removeEventListener('characteristicvaluechanged', onBleCharacteristicValueChanged); } catch (e) {}
      try { await curChar.stopNotifications(); } catch (e) {}
    }
    if (curDev && curDev.gatt && curDev.gatt.connected) {
      try { curDev.gatt.disconnect(); } catch (e) {}
    }
    bleDevice = null;

    if (typeof state !== 'undefined' && state.sensor) {
      state.sensor.joyX = 0;
      state.sensor.joyY = 0;
    }
    updateConnectionButtonsUI();
    if (!silent && wasConnected && typeof addLog === 'function') {
      const label = prevTransport === 'ble' ? 'ESP32 BLE' : 'ESP32 USB';
      addLog(`[${label}] 연결 해제됨 — 일반 조작 모드(키보드·마우스·터치)로 복귀했습니다.`);
    }
  }

  async function openAndReadPort(port, isAuto = false) {
    if (!port || connected || connecting) return false;
    connecting = true;
    let opened = false;
    try {
      serialPort = port;
      try {
        await serialPort.open({ baudRate: 115200 });
      } catch (openErr) {
        if (!openErr || openErr.name !== 'InvalidStateError') {
          throw openErr;
        }
      }

      try {
        await serialPort.setSignals({ dataTerminalReady: false, requestToSend: false });
      } catch (e) {}

      saveLastPortInfo(serialPort);
      clearAutoRetryTimers();
      opened = true;
      connected = true;
      connecting = false;
      activeTransport = 'usb';
      manualDisconnected = false;
      rxCount = 0;
      resetInputStates();
      window.ESP32_USB_CONNECTED = true;
      window.ESP32_BLE_CONNECTED = false;
      keepReading = true;

      if (typeof keysDown !== 'undefined' && typeof keysDown.clear === 'function') {
        keysDown.clear();
      }
      if (typeof state !== 'undefined' && state.sensor) {
        state.sensor.joyX = 0;
        state.sensor.joyY = 0;
      }

      updateConnectionButtonsUI('🎮 ESP32 대기중 (해제)');
      if (typeof addLog === 'function') {
        addLog(isAuto
          ? '🎮 [ESP32 USB] 허용된 USB 포트 자동 연결 완료 — 데이터 수신 대기 중...'
          : '🎮 [ESP32 USB] 포트 연결 완료 — 데이터 수신 대기 중...');
      }

      const decoder = new TextDecoderStream();
      serialPort.readable.pipeTo(decoder.writable).catch(() => {});
      reader = decoder.readable.getReader();

      let buf = '';
      while (keepReading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buf += value;
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('{')) continue;
            try { handleEsp32Packet(JSON.parse(trimmed)); } catch (e) {}
          }
        }
      }
      return true;
    } catch (err) {
      if (!isAuto && err && err.name !== 'NotFoundError') {
        alert('ESP32 USB 연결 실패: 아두이노 IDE 시리얼 모니터가 열려 있다면 먼저 닫아주세요!\n(' + err.message + ')');
      }
      return false;
    } finally {
      connecting = false;
      if (opened || (activeTransport === 'usb' && serialPort === port)) {
        await disconnectAllEsp32(isAuto && !opened);
      }
    }
  }

  // ==========================================================================
  // 블루투스(BLE - Web Bluetooth API) 연결 지원 (PC + 안드로이드 Chrome/Edge)
  // ==========================================================================
  function onBleCharacteristicValueChanged(event) {
    try {
      const dv = event?.target?.value;
      if (!dv) return;
      if (!bleDecoder) bleDecoder = new TextDecoder('utf-8');
      const chunk = bleDecoder.decode(dv, { stream: true });
      if (!chunk) return;
      bleBuf += chunk;
      const lines = bleBuf.split('\n');
      bleBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try { handleEsp32Packet(JSON.parse(trimmed)); } catch (e) {}
      }
    } catch (e) {}
  }

  function onBleGattDisconnected() {
    if (activeTransport === 'ble' && connected) {
      if (typeof addLog === 'function') {
        addLog('📶 [ESP32 BLE] 블루투스 연결이 끊어졌습니다. 일반 조작 모드로 복귀합니다.');
      }
      disconnectAllEsp32(true);
    }
  }

  async function findBleNotifyCharacteristic(server) {
    // 1) 알려진 UART 서비스 우선 탐색
    for (const svcUuid of BLE_CANDIDATE_SERVICES) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        if (!svc) continue;
        if (svcUuid === BLE_NUS_SERVICE) {
          try {
            const txChar = await svc.getCharacteristic(BLE_NUS_TX_CHAR);
            if (txChar && txChar.properties && txChar.properties.notify) return txChar;
          } catch (e) {}
        }
        const chars = await svc.getCharacteristics();
        const notifyChar = chars.find(c => c.properties && (c.properties.notify || c.properties.indicate));
        if (notifyChar) return notifyChar;
      } catch (e) {}
    }
    // 2) 전체 서비스에서 Notify 가능한 특성 탐색
    try {
      const svcs = await server.getPrimaryServices();
      for (const svc of svcs) {
        try {
          const chars = await svc.getCharacteristics();
          const notifyChar = chars.find(c => c.properties && (c.properties.notify || c.properties.indicate));
          if (notifyChar) return notifyChar;
        } catch (e) {}
      }
    } catch (e) {}
    return null;
  }

  async function openAndReadBleDevice(device, isAuto = false) {
    if (!device || connected || connecting) return false;
    connecting = true;
    try {
      bleDevice = device;
      bleDevice.removeEventListener('gattserverdisconnected', onBleGattDisconnected);
      bleDevice.addEventListener('gattserverdisconnected', onBleGattDisconnected);

      const server = await bleDevice.gatt.connect();
      const notifyChar = await findBleNotifyCharacteristic(server);
      if (!notifyChar) {
        throw new Error('ESP32 BLE 장치에서 데이터 수신(Notify) 특성을 찾지 못했습니다. (Nordic UART UUID 확인 필요)');
      }

      bleChar = notifyChar;
      bleDecoder = new TextDecoder('utf-8');
      bleBuf = '';
      bleChar.addEventListener('characteristicvaluechanged', onBleCharacteristicValueChanged);
      await bleChar.startNotifications();

      clearAutoRetryTimers();
      connected = true;
      connecting = false;
      activeTransport = 'ble';
      manualDisconnected = false;
      rxCount = 0;
      resetInputStates();
      window.ESP32_USB_CONNECTED = true;
      window.ESP32_BLE_CONNECTED = true;

      if (typeof keysDown !== 'undefined' && typeof keysDown.clear === 'function') {
        keysDown.clear();
      }
      if (typeof state !== 'undefined' && state.sensor) {
        state.sensor.joyX = 0;
        state.sensor.joyY = 0;
      }

      const devName = bleDevice.name || 'ESP32';
      updateConnectionButtonsUI('📶 BLE 대기중 (해제)');
      if (typeof addLog === 'function') {
        addLog(`📶 [ESP32 BLE] "${devName}" 블루투스 연결 완료 — 데이터 수신 대기 중...`);
      }
      return true;
    } catch (err) {
      connecting = false;
      await disconnectAllEsp32(true);
      if (!isAuto && err && err.name !== 'NotFoundError') {
        alert('ESP32 블루투스 연결 실패: ' + (err.message || err));
      }
      return false;
    }
  }

  async function connectEsp32Ble() {
    if (connected && activeTransport === 'ble') {
      manualDisconnected = true;
      clearAutoRetryTimers();
      await disconnectAllEsp32(false);
      return;
    }
    if (connected) {
      await disconnectAllEsp32(true);
    }
    if (connecting) return;
    if (!('bluetooth' in navigator)) {
      alert('이 브라우저는 Web Bluetooth API를 지원하지 않습니다. 안드로이드 Chrome/Edge 또는 PC Chrome/Edge에서 접속해 주세요. (iOS Safari는 미지원)');
      return;
    }
    try {
      manualDisconnected = false;
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_CANDIDATE_SERVICES
      });
      await openAndReadBleDevice(device, false);
    } catch (err) {
      if (err && err.name !== 'NotFoundError') {
        alert('ESP32 블루투스 연결 실패: ' + (err.message || err));
      }
    }
  }

  // ==========================================================================
  // 자동 연결 (USB getPorts + BLE getDevices)
  // ==========================================================================
  let autoDiagLogged = false;
  async function autoConnectExistingDevice(isFinalRetry = false) {
    if (connected || connecting || manualDisconnected) return;

    // 1) USB Web Serial 자동 연결 시도
    if ('serial' in navigator && typeof navigator.serial.getPorts === 'function') {
      try {
        const ports = await navigator.serial.getPorts();
        if (Array.isArray(ports) && ports.length > 0) {
          const ordered = sortCandidatePorts(ports);
          for (const candidate of ordered) {
            if (connected || connecting || manualDisconnected) return;
            const ok = await openAndReadPort(candidate, true);
            if (ok) return;
          }
        }
      } catch (e) {}
    }

    // 2) BLE 허용된 기기 자동 재연결 시도 (지원 브라우저 한정)
    if ('bluetooth' in navigator && typeof navigator.bluetooth.getDevices === 'function') {
      try {
        const devs = await navigator.bluetooth.getDevices();
        if (Array.isArray(devs) && devs.length > 0) {
          for (const dev of devs) {
            if (connected || connecting || manualDisconnected) return;
            const ok = await openAndReadBleDevice(dev, true);
            if (ok) return;
          }
        }
      } catch (e) {}
    }

    if (isFinalRetry && !autoDiagLogged && typeof addLog === 'function') {
      autoDiagLogged = true;
      const hasSerial = 'serial' in navigator;
      const hasBle = 'bluetooth' in navigator;
      if (!hasSerial && !hasBle) {
        addLog('ℹ️ [ESP32] 현재 브라우저는 USB·블루투스 직접 연결을 지원하지 않습니다. (안드로이드/PC Chrome 또는 Edge 권장)');
      }
    }
  }

  async function connectEsp32Usb() {
    if (connected && activeTransport === 'usb') {
      manualDisconnected = true;
      clearAutoRetryTimers();
      await disconnectAllEsp32(false);
      return;
    }
    if (connected) {
      await disconnectAllEsp32(true);
    }
    if (connecting) return;
    if (!('serial' in navigator)) {
      alert('이 브라우저는 USB Web Serial API를 지원하지 않습니다. PC Chrome/Edge를 사용하거나 옆의 [📶 블루투스 연결]을 이용해 주세요.');
      return;
    }
    try {
      manualDisconnected = false;
      const port = await navigator.serial.requestPort();
      await openAndReadPort(port, false);
    } catch (err) {
      if (err && err.name !== 'NotFoundError') {
        alert('ESP32 연결 실패: 아두이노 IDE 시리얼 모니터가 열려 있다면 먼저 닫아주세요!\n(' + err.message + ')');
      }
    }
  }

  if ('serial' in navigator && typeof navigator.serial.addEventListener === 'function') {
    navigator.serial.addEventListener('connect', (e) => {
      if (connected || connecting) return;
      manualDisconnected = false;
      const pluggedPort = (e && (e.target || e.port)) || null;
      if (pluggedPort && typeof pluggedPort.open === 'function') {
        openAndReadPort(pluggedPort, true);
      } else {
        autoConnectExistingDevice(false);
      }
    });

    navigator.serial.addEventListener('disconnect', (e) => {
      const removedPort = (e && (e.target || e.port)) || null;
      if (connected && activeTransport === 'usb' && (!serialPort || !removedPort || removedPort === serialPort)) {
        if (typeof addLog === 'function') {
          addLog('🔌 [ESP32 USB] 연결이 분리되었습니다. 즉시 일반 조작 모드로 복귀합니다.');
        }
        disconnectAllEsp32(true);
      }
    });
  }

  let bootstrapped = false;
  function bootstrapEsp32Ui() {
    if (bootstrapped) return;
    bootstrapped = true;
    injectEsp32Styles();
    const audioBtn = document.getElementById('btnToggleAudio');
    if (audioBtn) {
      if (!document.getElementById('btnConnectEsp32Usb')) {
        const usbBtn = document.createElement('button');
        usbBtn.id = 'btnConnectEsp32Usb';
        usbBtn.type = 'button';
        usbBtn.addEventListener('click', connectEsp32Usb);
        audioBtn.parentNode.insertBefore(usbBtn, audioBtn);
      }
      if (!document.getElementById('btnConnectEsp32Ble')) {
        const bleBtn = document.createElement('button');
        bleBtn.id = 'btnConnectEsp32Ble';
        bleBtn.type = 'button';
        bleBtn.addEventListener('click', connectEsp32Ble);
        audioBtn.parentNode.insertBefore(bleBtn, audioBtn);
      }
      updateConnectionButtonsUI();
    }

    window.addEventListener('pagehide', () => {
      if (connected || serialPort || bleDevice) {
        disconnectAllEsp32(true);
      }
    });

    autoConnectExistingDevice(false);
    clearAutoRetryTimers();
    autoRetryTimers.push(setTimeout(() => autoConnectExistingDevice(false), 350));
    autoRetryTimers.push(setTimeout(() => autoConnectExistingDevice(false), 1100));
    autoRetryTimers.push(setTimeout(() => autoConnectExistingDevice(true), 2600));

    window.addEventListener('focus', () => {
      if (!connected && !connecting && !manualDisconnected) {
        autoConnectExistingDevice(false);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !connected && !connecting && !manualDisconnected) {
        autoConnectExistingDevice(false);
      }
    });
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bootstrapEsp32Ui, { once: true });
  } else {
    bootstrapEsp32Ui();
  }
})();