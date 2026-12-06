// ============================================================================
// [core/cutsceneEngine.js] 신비의 대륙 v2.1 애니메이션 컷씬 엔진
//  - 컷씬 전용 캔버스 애니메이션(지진·하강·점등·도킹·EMP 방전)
//  - 타자기 자동 출력 + 문장 길이 비례 자동 넘김
//  - ESC 키 스킵 확인 경고창(컷씬 설명 문장 표시) + 완료 퀘스트 다시보기 지원
// ============================================================================

const cutsceneState = {
  active: false,
  paused: false,
  cutscene: null,
  stepIdx: 0,
  charIdx: 0,
  charTimer: 0,
  autoAdvanceTimer: 0,
  animClock: 0,
  rafId: null,
  lastTs: 0,
  onComplete: null
};

function ensureCutsceneOverlayDom() {
  let el = document.getElementById('cutsceneOverlay');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'cutsceneOverlay';
  el.className = 'hidden fixed inset-0 z-[90] bg-black/95 flex flex-col items-center justify-center p-3 sm:p-6 select-none';
  el.innerHTML = `
    <div class="w-full max-w-4xl bg-slate-950 border-2 border-sky-500/50 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
      <div class="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40 text-[11px] font-extrabold">🎬 CUTSCENE</span>
          <span id="cutsceneTitleEl" class="text-sm font-extrabold text-white"></span>
        </div>
        <button id="btnCutsceneSkipReq" type="button" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white text-xs font-extrabold border border-slate-700 transition">
          ⏭️ 스킵 (ESC)
        </button>
      </div>
      <div class="relative w-full aspect-[16/9] bg-black overflow-hidden">
        <canvas id="cutsceneCanvas" width="960" height="540" class="w-full h-full block"></canvas>
        <div id="cutsceneSkipModal" class="hidden absolute inset-0 bg-slate-950/90 flex items-center justify-center p-4 z-20">
          <div class="max-w-lg w-full bg-slate-900 border-2 border-amber-400/70 rounded-2xl p-5 shadow-2xl flex flex-col gap-3">
            <h3 class="text-base font-extrabold text-amber-300">⚠️ 컷씬을 건너뛰시겠습니까?</h3>
            <p id="cutsceneSkipDescEl" class="text-xs sm:text-sm text-slate-200 leading-relaxed bg-slate-950 p-3 rounded-xl border border-slate-800"></p>
            <div class="flex items-center justify-end gap-2 mt-1">
              <button id="btnCutsceneResume" type="button" class="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-extrabold">계속 보기</button>
              <button id="btnCutsceneConfirmSkip" type="button" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold">건너뛰기</button>
            </div>
          </div>
        </div>
      </div>
      <div id="cutsceneSubtitleBox" class="p-4 sm:p-5 bg-slate-900/95 border-t border-slate-800 min-h-[116px] flex flex-col justify-between cursor-pointer">
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <span id="cutsceneSpeakerEl" class="text-xs sm:text-sm font-extrabold text-amber-300"></span>
            <span id="cutsceneProgressEl" class="text-[11px] text-slate-400 font-mono"></span>
          </div>
          <p id="cutsceneTextEl" class="text-sm sm:text-base text-slate-100 leading-relaxed font-medium"></p>
        </div>
        <div class="flex items-center justify-between mt-2 text-[11px] text-slate-400">
          <span id="cutsceneAutoHintEl">자동 진행 중… (클릭/Space로 즉시 넘김)</span>
          <span>ESC: 스킵 경고창</span>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  document.getElementById('btnCutsceneSkipReq').addEventListener('click', () => openCutsceneSkipConfirm());
  document.getElementById('btnCutsceneResume').addEventListener('click', () => closeCutsceneSkipConfirm());
  document.getElementById('btnCutsceneConfirmSkip').addEventListener('click', () => finishCutscene(true));
  document.getElementById('cutsceneSubtitleBox').addEventListener('click', () => advanceCutsceneLineManual());
  return el;
}

function playCutscene(cutsceneId, onComplete = null) {
  if (typeof V21_CUTSCENES === 'undefined' || !V21_CUTSCENES[cutsceneId]) {
    if (typeof onComplete === 'function') onComplete();
    return false;
  }
  const cs = V21_CUTSCENES[cutsceneId];
  const overlay = ensureCutsceneOverlayDom();
  cutsceneState.active = true;
  cutsceneState.paused = false;
  cutsceneState.cutscene = cs;
  cutsceneState.stepIdx = 0;
  cutsceneState.charIdx = 0;
  cutsceneState.charTimer = 0;
  cutsceneState.autoAdvanceTimer = 0;
  cutsceneState.animClock = 0;
  cutsceneState.lastTs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  cutsceneState.onComplete = onComplete;

  if (typeof state !== 'undefined') {
    state.isModalOpen = true;
    if (!Array.isArray(state.seenCutscenes)) state.seenCutscenes = [];
    if (!state.seenCutscenes.includes(cutsceneId)) state.seenCutscenes.push(cutsceneId);
  }

  document.getElementById('cutsceneTitleEl').textContent = cs.title;
  document.getElementById('cutsceneSkipDescEl').textContent = cs.description;
  document.getElementById('cutsceneSkipModal').classList.add('hidden');
  overlay.classList.remove('hidden');

  updateCutsceneSubtitleDom();
  if (cutsceneState.rafId) cancelAnimationFrame(cutsceneState.rafId);
  cutsceneState.rafId = requestAnimationFrame(stepCutsceneLoop);
  return true;
}

function openCutsceneSkipConfirm() {
  if (!cutsceneState.active) return;
  cutsceneState.paused = true;
  const m = document.getElementById('cutsceneSkipModal');
  if (m) m.classList.remove('hidden');
}

function closeCutsceneSkipConfirm() {
  if (!cutsceneState.active) return;
  cutsceneState.paused = false;
  cutsceneState.lastTs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const m = document.getElementById('cutsceneSkipModal');
  if (m) m.classList.add('hidden');
}

function advanceCutsceneLineManual() {
  if (!cutsceneState.active || cutsceneState.paused || !cutsceneState.cutscene) return;
  const step = cutsceneState.cutscene.steps[cutsceneState.stepIdx];
  if (!step) { finishCutscene(false); return; }
  if (cutsceneState.charIdx < step.text.length) {
    cutsceneState.charIdx = step.text.length;
    cutsceneState.autoAdvanceTimer = Math.max(1.4, Math.min(4.0, step.text.length * 0.055));
    updateCutsceneSubtitleDom();
    return;
  }
  cutsceneState.stepIdx += 1;
  if (cutsceneState.stepIdx >= cutsceneState.cutscene.steps.length) {
    finishCutscene(false);
    return;
  }
  cutsceneState.charIdx = 0;
  cutsceneState.autoAdvanceTimer = 0;
  updateCutsceneSubtitleDom();
}

function updateCutsceneSubtitleDom() {
  if (!cutsceneState.cutscene) return;
  const step = cutsceneState.cutscene.steps[cutsceneState.stepIdx];
  if (!step) return;
  const spEl = document.getElementById('cutsceneSpeakerEl');
  const txEl = document.getElementById('cutsceneTextEl');
  const prEl = document.getElementById('cutsceneProgressEl');
  if (spEl) spEl.textContent = step.speaker;
  if (txEl) txEl.textContent = step.text.slice(0, cutsceneState.charIdx);
  if (prEl) prEl.textContent = `${cutsceneState.stepIdx + 1} / ${cutsceneState.cutscene.steps.length}`;
}

function finishCutscene(skipped = false) {
  if (!cutsceneState.active) return;
  cutsceneState.active = false;
  cutsceneState.paused = false;
  if (cutsceneState.rafId) {
    cancelAnimationFrame(cutsceneState.rafId);
    cutsceneState.rafId = null;
  }
  const overlay = document.getElementById('cutsceneOverlay');
  if (overlay) overlay.classList.add('hidden');
  if (typeof state !== 'undefined') {
    const qm = document.getElementById('questListModal');
    const stillOpen = Boolean(qm && !qm.classList.contains('hidden'));
    state.isModalOpen = stillOpen;
  }
  if (typeof savePlayerProgress === 'function') savePlayerProgress('컷씬 시청');
  if (typeof renderQuestUI === 'function') renderQuestUI();
  const cb = cutsceneState.onComplete;
  cutsceneState.onComplete = null;
  if (typeof cb === 'function') cb(skipped);
}

function renderCutsceneFrame(cs, step, t) {
  const canvasEl = document.getElementById('cutsceneCanvas');
  if (!canvasEl) return;
  const c = canvasEl.getContext('2d');
  if (!c) return;
  const W = 960, H = 540;
  c.save();

  // 화면 흔들림 (지진 / 포효 / EMP 폭발)
  const anim = step ? step.anim : 'calm';
  let shake = 0;
  if (anim === 'quake_heavy') shake = 9;
  else if (anim === 'quake_extreme' || anim === 'emp_blast') shake = 15;
  else if (anim === 'boss_charge' || anim === 'core_critical') shake = 5;
  if (shake > 0) {
    c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
  }

  // 배경 테마 렌더링 (컷씬 발생 맵의 실제 환경·조명·안개 반영)
  const theme = cs.sceneTheme;
  if (theme === 'ruins_entrance_quake') {
    // 유적지 입구 (야외 — 짙은 안개가 자욱한 고대 석문 앞)
    const sky = c.createLinearGradient(0, 0, 0, 385);
    sky.addColorStop(0, '#475569');
    sky.addColorStop(0.55, '#64748b');
    sky.addColorStop(1, '#94a3b8');
    c.fillStyle = sky; c.fillRect(0, 0, W, 385);
    // 먼 안개 속 고대 기둥 실루엣
    c.fillStyle = 'rgba(30, 41, 59, 0.42)';
    [110, 230, 740, 860].forEach((px, idx) => {
      c.fillRect(px, 110 + (idx % 2) * 35, 44, 275);
    });
    // 왼쪽에 열린 거대 고대 유적 석문 아치 & 출입 장치
    c.fillStyle = '#334155'; c.fillRect(36, 125, 170, 260);
    c.fillStyle = '#0f172a'; c.fillRect(68, 175, 106, 210);
    c.strokeStyle = '#38bdf8'; c.lineWidth = 3; c.strokeRect(68, 175, 106, 210);
    c.fillStyle = '#1e293b'; c.fillRect(216, 295, 28, 90);
    c.fillStyle = '#22c55e'; c.fillRect(222, 308, 16, 12);
    // 고대 석조 바닥
    const floorG = c.createLinearGradient(0, 385, 0, H);
    floorG.addColorStop(0, '#475569'); floorG.addColorStop(1, '#1e293b');
    c.fillStyle = floorG; c.fillRect(0, 385, W, H - 385);
    c.strokeStyle = 'rgba(148,163,184,0.22)'; c.lineWidth = 2;
    for (let x = 0; x < W; x += 80) { c.beginPath(); c.moveTo(x, 385); c.lineTo(x - 30, H); c.stroke(); }
    // 야외 짙은 안개 구름층 (배경 위를 천천히 흐름)
    for (let i = 0; i < 9; i++) {
      const fx = ((t * (22 + (i % 3) * 10) + i * 165) % (W + 320)) - 160;
      const fy = 95 + (i % 4) * 72;
      const fg = c.createRadialGradient(fx, fy, 15, fx, fy, 140 + (i % 3) * 35);
      fg.addColorStop(0, 'rgba(226, 232, 240, 0.34)');
      fg.addColorStop(1, 'rgba(226, 232, 240, 0)');
      c.fillStyle = fg;
      c.beginPath(); c.arc(fx, fy, 175, 0, Math.PI * 2); c.fill();
    }
    if (anim === 'quake_heavy') {
      c.fillStyle = 'rgba(203, 213, 225, 0.65)';
      for (let i = 0; i < 16; i++) {
        c.fillRect((i * 73 + t * 40) % W, (t * 280 + i * 47) % 390, 5, 5);
      }
    }
  } else if (theme === 'elevator_descent') {
    // 유적지 중앙지 -> 녹색으로 가득 찬 지하 중앙 하강 갱도
    const isGreen = anim === 'elevator_green' || anim === 'indiana_cough';
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, isGreen ? '#065f46' : '#1e293b');
    g.addColorStop(0.6, isGreen ? '#047857' : '#0f172a');
    g.addColorStop(1, isGreen ? '#10b981' : '#020617');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // 좌우 암벽 & 수직 강철 가이드 레일
    c.fillStyle = isGreen ? '#022c22' : '#0b1120';
    c.fillRect(0, 0, 145, H); c.fillRect(W - 145, 0, 145, H);
    c.fillStyle = '#334155';
    c.fillRect(245, 0, 16, H); c.fillRect(W - 261, 0, 16, H);
    // 하강 속도감용 가로 지지대 & 녹광석 결정
    for (let i = 0; i < 7; i++) {
      const by = (H + 90) - ((t * 320 + i * 95) % (H + 90));
      c.fillStyle = 'rgba(51, 65, 85, 0.55)';
      c.fillRect(145, by, W - 290, 10);
      if (isGreen) {
        c.fillStyle = 'rgba(74, 222, 128, 0.85)';
        c.beginPath(); c.moveTo(145, by); c.lineTo(185, by - 14); c.lineTo(175, by + 16); c.closePath(); c.fill();
        c.beginPath(); c.moveTo(W - 145, by + 20); c.lineTo(W - 190, by + 6); c.lineTo(W - 178, by + 34); c.closePath(); c.fill();
      }
    }
    if (isGreen) {
      // 아래에서 치솟는 눈부신 녹광석 방사광
      const glow = c.createRadialGradient(W / 2, H + 20, 40, W / 2, H * 0.72, 480);
      glow.addColorStop(0, 'rgba(134, 239, 172, 0.72)');
      glow.addColorStop(0.55, 'rgba(34, 197, 94, 0.28)');
      glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
      c.fillStyle = glow; c.fillRect(0, 0, W, H);
    }
    // 중앙 승강기 발판
    c.fillStyle = '#334155'; c.strokeStyle = isGreen ? '#4ade80' : '#38bdf8'; c.lineWidth = 3;
    c.fillRect(270, 355, 420, 32); c.strokeRect(270, 355, 420, 32);
  } else if (theme === 'abomination_ambush') {
    // 고대의 장치들로 둘러싸인 통로 (어둡고 음침한 고대 기계 실험실 통로)
    const bg = c.createLinearGradient(0, 0, 0, 385);
    bg.addColorStop(0, '#070b10'); bg.addColorStop(1, '#0f2219');
    c.fillStyle = bg; c.fillRect(0, 0, W, 385);
    // 벽면 고대 장치·배관·파손된 녹광 배양관
    for (let i = 0; i < 5; i++) {
      const bx = 55 + i * 190;
      c.fillStyle = '#1e293b'; c.fillRect(bx, 75, 110, 310);
      c.fillStyle = i === 3 ? 'rgba(168, 85, 247, 0.28)' : 'rgba(34, 197, 94, 0.22)';
      c.fillRect(bx + 18, 105, 74, 210);
      c.strokeStyle = '#334155'; c.lineWidth = 3; c.strokeRect(bx + 18, 105, 74, 210);
      // 천장 깜박이는 희미한 녹색 형광등
      const lampOn = Math.sin(t * 9 + i * 2) > -0.6;
      c.fillStyle = lampOn ? 'rgba(74, 222, 128, 0.55)' : 'rgba(30, 41, 59, 0.5)';
      c.fillRect(bx + 25, 42, 60, 10);
    }
    // 어두운 금속 격자 바닥
    c.fillStyle = '#0b1316'; c.fillRect(0, 385, W, H - 385);
    c.strokeStyle = 'rgba(34, 197, 94, 0.16)'; c.lineWidth = 1.5;
    for (let x = 0; x < W; x += 64) { c.beginPath(); c.moveTo(x, 385); c.lineTo(x, H); c.stroke(); }
    // 우측 깊은 어둠에서 스며 나오는 불길한 독기
    const shadow = c.createRadialGradient(W * 0.85, 290, 30, W * 0.85, 290, 360);
    shadow.addColorStop(0, 'rgba(88, 28, 135, 0.45)'); shadow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = shadow; c.fillRect(0, 0, W, H);
  } else if (theme === 'golem_hub_quake') {
    // 골렘 제조실 중앙 (거대한 어두운 강철 공장 홀 + 북쪽 봉인 최심부 대문)
    const bg = c.createLinearGradient(0, 0, 0, 385);
    bg.addColorStop(0, '#0f172a'); bg.addColorStop(1, '#1e293b');
    c.fillStyle = bg; c.fillRect(0, 0, W, 385);
    // 천장 대형 조립 크레인 트러스
    c.strokeStyle = '#334155'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(0, 58); c.lineTo(W, 58); c.stroke();
    for (let x = 30; x < W; x += 90) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 45, 58); c.stroke(); }
    // 좌우 정지된 고대 골렘 실루엣
    c.fillStyle = 'rgba(15, 23, 42, 0.72)';
    c.fillRect(85, 165, 95, 220); c.fillRect(W - 180, 165, 95, 220);
    // 북쪽 최심부 거대 봉인 철문
    c.fillStyle = '#334155'; c.fillRect(340, 88, 280, 297);
    c.strokeStyle = anim === 'quake_extreme' ? '#ef4444' : '#38bdf8'; c.lineWidth = 4;
    c.strokeRect(340, 88, 280, 297);
    c.beginPath(); c.moveTo(480, 88); c.lineTo(480, 385); c.stroke();
    // 공장 강철 바닥
    c.fillStyle = '#111827'; c.fillRect(0, 385, W, H - 385);
    c.fillStyle = 'rgba(250, 204, 21, 0.28)';
    for (let x = 20; x < W; x += 70) c.fillRect(x, 385, 36, 8);
  } else if (theme === 'aggd0_awakening') {
    if (anim === 'dark_room') {
      // 칠흑 같은 완전 암흑의 통제실
      c.fillStyle = '#020307'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#060913'; c.fillRect(0, 385, W, H - 385);
    } else if (anim === 'lights_on') {
      // 시설 전체 일제 점등! 밝고 눈부신 발전소 통제실
      const bright = c.createLinearGradient(0, 0, 0, H);
      bright.addColorStop(0, '#e0f2fe');
      bright.addColorStop(0.35, '#38bdf8');
      bright.addColorStop(0.75, '#1e293b');
      bright.addColorStop(1, '#0f172a');
      c.fillStyle = bright; c.fillRect(0, 0, W, H);
      // 천장 대형 투광등 5개 일제 발광
      for (let i = 0; i < 5; i++) {
        const lx = 120 + i * 180;
        c.fillStyle = '#ffffff'; c.fillRect(lx - 38, 18, 76, 16);
        const cone = c.createLinearGradient(lx, 34, lx, 385);
        cone.addColorStop(0, 'rgba(255,255,255,0.42)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = cone;
        c.beginPath(); c.moveTo(lx - 36, 34); c.lineTo(lx + 36, 34); c.lineTo(lx + 110, 385); c.lineTo(lx - 110, 385); c.closePath(); c.fill();
      }
      c.fillStyle = 'rgba(15,23,42,0.72)'; c.fillRect(0, 385, W, H - 385);
    } else {
      // 중앙 발전소 통제실 (거대 원자로 기둥 + 붉게 점멸하는 통제실 조명)
      const g = c.createRadialGradient(W * 0.5, 195, 50, W * 0.5, H * 0.5, 580);
      g.addColorStop(0, '#450a0a'); g.addColorStop(0.55, '#1e1b4b'); g.addColorStop(1, '#07080f');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      // 좌우 발전기 코어 기둥
      [115, 225, W - 265, W - 155].forEach(px => {
        c.fillStyle = '#1e293b'; c.fillRect(px, 30, 40, 355);
        c.fillStyle = 'rgba(239, 68, 68, 0.55)'; c.fillRect(px + 12, 60, 16, 290);
      });
      c.fillStyle = '#0c111d'; c.fillRect(0, 385, W, H - 385);
    }
  } else if (theme === 'aggd0_emp_ending') {
    const isEmp = anim === 'emp_blast' || anim === 'emp_spark';
    const isOff = anim === 'emp_shutdown' || anim === 'indiana_hero';
    const g = c.createRadialGradient(W * 0.5, 210, 40, W * 0.5, H * 0.5, 580);
    if (isEmp) {
      g.addColorStop(0, '#0284c7'); g.addColorStop(0.5, '#0c4a6e'); g.addColorStop(1, '#040914');
    } else if (isOff) {
      g.addColorStop(0, '#1e293b'); g.addColorStop(1, '#05070e');
    } else {
      // core_critical: 붉은 비상 경보등 점멸
      const siren = Math.abs(Math.sin(t * 8)) > 0.5;
      g.addColorStop(0, siren ? '#7f1d1d' : '#450a0a'); g.addColorStop(1, '#09070c');
    }
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // 발전소 기둥
    [115, W - 155].forEach(px => {
      c.fillStyle = '#1e293b'; c.fillRect(px, 30, 40, 355);
      c.fillStyle = isEmp ? 'rgba(56,189,248,0.8)' : (isOff ? 'rgba(100,116,139,0.25)' : 'rgba(239,68,68,0.75)');
      c.fillRect(px + 12, 60, 16, 290);
    });
    if (isOff) {
      // 정전 후 피어오르는 연기 구름
      for (let i = 0; i < 6; i++) {
        const sx = 240 + i * 105 + Math.sin(t * 1.4 + i) * 28;
        const sy = 330 - ((t * 36 + i * 45) % 240);
        const sg = c.createRadialGradient(sx, sy, 10, sx, sy, 95);
        sg.addColorStop(0, 'rgba(148, 163, 184, 0.28)'); sg.addColorStop(1, 'rgba(148, 163, 184, 0)');
        c.fillStyle = sg; c.beginPath(); c.arc(sx, sy, 95, 0, Math.PI * 2); c.fill();
      }
    }
    c.fillStyle = '#0c111d'; c.fillRect(0, 385, W, H - 385);
  } else {
    // 맑고 밝은 야외 기본 배경
    const g = c.createLinearGradient(0, 0, 0, 385);
    g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#bae6fd');
    c.fillStyle = g; c.fillRect(0, 0, W, 385);
    c.fillStyle = '#15803d'; c.fillRect(0, 385, W, H - 385);
  }

  const drawActor = (kind, x, y, sz = 124, flip = false) => {
    if (typeof getHD64Sprite !== 'function') return;
    const pCls = (kind === 'player') ? ((state && state.player && state.player.charClass) || 'knight') : kind;
    const spr = getHD64Sprite(pCls, false);
    c.save();
    c.translate(x, y);
    if (flip) c.scale(-1, 1);
    c.drawImage(spr, -sz / 2, -sz / 2, sz, sz);
    c.restore();
  };

  const bob = Math.sin(t * 4.5) * 4;
  if (theme === 'ruins_entrance_quake') {
    drawActor('player', 310, 325 + bob, 128);
    if (anim !== 'wait') {
      drawActor('npc_indiana', 560, 325 + bob, 128, true);
      drawActor('npc_johnson', 670, 330 - bob, 122, true);
      drawActor('npc_archaeologist', 780, 335 + bob, 118, true);
    }
  } else if (theme === 'elevator_descent') {
    drawActor('player', 400, 305 + bob * 0.5, 126);
    const indShake = anim === 'indiana_cough' ? Math.sin(t * 25) * 5 : 0;
    drawActor('npc_indiana', 560, 305 + indShake, 126, true);
    if (anim === 'indiana_cough') {
      const mouthX = 558;
      const mouthY = 284 + indShake;
      c.save();
      // 입 부위 가운데에서 뿜어져 나오는 각혈 연출
      c.fillStyle = 'rgba(220, 38, 38, 0.88)';
      c.beginPath(); c.arc(mouthX, mouthY, 4.5, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 8; i++) {
        const prog = ((t * 2.2 + i * 0.14) % 1.0);
        const spreadX = (i - 3.5) * 4.2 * prog;
        const dropY = prog * prog * 42 + prog * 8;
        const r = Math.max(1.8, (1 - prog * 0.55) * 4.2);
        c.fillStyle = `rgba(220, 38, 38, ${(0.92 - prog * 0.65).toFixed(2)})`;
        c.beginPath();
        c.arc(mouthX + spreadX, mouthY + dropY, r, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  } else if (theme === 'abomination_ambush') {
    drawActor('player', 260, 325 + bob, 124);
    drawActor('npc_indiana', 385, 325 + bob, 124);
    if (anim === 'boss_charge' || anim === 'shadow_roar') {
      const bx = anim === 'boss_charge' ? 680 - Math.min(120, (t % 2) * 80) : 770;
      c.save();
      if (anim === 'shadow_roar') c.globalAlpha = 0.45;
      drawActor('boss_abomination', bx, 285, 220, true);
      c.restore();
    }
  } else if (theme === 'golem_hub_quake') {
    drawActor('player', 380, 325 + bob, 126);
    drawActor('npc_indiana', 560, 325 + bob, 126, true);
    if (anim === 'quake_extreme') {
      c.strokeStyle = 'rgba(239,68,68,0.65)'; c.lineWidth = 5;
      c.beginPath(); c.arc(W / 2, 160, ((t * 280) % 420) + 40, 0, Math.PI * 2); c.stroke();
    }
  } else if (theme === 'aggd0_awakening') {
    drawActor('player', 480, 410 + bob * 0.5, 112);
    if (anim === 'monitor_glow') {
      c.fillStyle = 'rgba(239, 68, 68, 0.85)';
      c.fillRect(420, 120, 120, 46);
    } else if (anim === 'boss_reveal' || anim === 'arms_dock') {
      drawActor('boss_agg_d0', 480, 195, 260);
      if (anim === 'arms_dock') {
        drawActor('boss_agg_d0_arm_left', 260, 235 + bob, 150);
        drawActor('boss_agg_d0_arm_right', 700, 235 - bob, 150);
      }
    }
  } else if (theme === 'aggd0_emp_ending') {
    drawActor('boss_agg_d0', 480, 195, 260);
    drawActor('player', 340, 405, 112);
    if (anim === 'core_critical') {
      c.fillStyle = `rgba(74, 222, 128, ${0.35 + 0.35 * Math.sin(t * 14)})`;
      c.beginPath(); c.arc(480, 230, 95, 0, Math.PI * 2); c.fill();
    } else if (anim === 'emp_blast' || anim === 'emp_spark') {
      c.strokeStyle = '#38bdf8'; c.lineWidth = 4;
      for (let i = 0; i < 8; i++) {
        const ang = (Math.PI * 2 * i) / 8 + t * 4;
        c.beginPath(); c.moveTo(480, 220); c.lineTo(480 + Math.cos(ang) * 165, 220 + Math.sin(ang) * 135); c.stroke();
      }
    } else if (anim === 'indiana_hero') {
      drawActor('npc_indiana', 610, 405 + bob * 0.5, 116, true);
    }
  }

  c.restore();
}

function stepCutsceneLoop(ts) {
  if (!cutsceneState.active) return;
  const dt = Math.min(0.1, Math.max(0.001, (ts - cutsceneState.lastTs) * 0.001));
  cutsceneState.lastTs = ts;

  if (!cutsceneState.paused && cutsceneState.cutscene) {
    cutsceneState.animClock += dt;
    const step = cutsceneState.cutscene.steps[cutsceneState.stepIdx];
    if (step) {
      if (cutsceneState.charIdx < step.text.length) {
        cutsceneState.charTimer += dt;
        while (cutsceneState.charTimer >= 0.028 && cutsceneState.charIdx < step.text.length) {
          cutsceneState.charTimer -= 0.028;
          cutsceneState.charIdx += 1;
        }
        updateCutsceneSubtitleDom();
        if (cutsceneState.charIdx >= step.text.length) {
          // 출력이 끝나면 문장 길이에 비례하여 자동 넘김 타이머 설정
          cutsceneState.autoAdvanceTimer = Math.max(1.5, Math.min(4.2, step.text.length * 0.055));
        }
      } else {
        cutsceneState.autoAdvanceTimer -= dt;
        if (cutsceneState.autoAdvanceTimer <= 0) {
          cutsceneState.stepIdx += 1;
          if (cutsceneState.stepIdx >= cutsceneState.cutscene.steps.length) {
            finishCutscene(false);
            return;
          }
          cutsceneState.charIdx = 0;
          cutsceneState.charTimer = 0;
          cutsceneState.autoAdvanceTimer = 0;
          updateCutsceneSubtitleDom();
        }
      }
      renderCutsceneFrame(cutsceneState.cutscene, step, cutsceneState.animClock);
    }
  }
  cutsceneState.rafId = requestAnimationFrame(stepCutsceneLoop);
}

// 컷씬 전용 키보드 핸들러 (ESC 스킵 경고창 / Space·Enter 즉시 넘김)
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e) => {
    if (!cutsceneState.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      if (cutsceneState.paused) closeCutsceneSkipConfirm();
      else openCutsceneSkipConfirm();
    } else if ((e.key === ' ' || e.key === 'Enter') && !cutsceneState.paused) {
      e.preventDefault();
      advanceCutsceneLineManual();
    }
  }, true);
}

function isCutsceneActive() {
  return Boolean(cutsceneState && cutsceneState.active);
}
