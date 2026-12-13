// ============================================================================
// [core/minigameEngine.js] 신비의 대륙 v2.1 미니게임 5종 통합 엔진 (키보드 + ESP32 지원)
//  1) snake    : 뱀 게임 (과일 10개 획득, 방향키 / ESP32 조이스틱)
//  2) pencil   : 샤프심 빨리 누르기 (3초 카운트다운 + 10초 AI 대결, Space / ESP32 터치 연타)
//  3) homerun  : 더 멀리 홈런 (3초 카운트다운 + 3회 타격, Space 홀드&릴리즈 / ESP32 터치)
//  4) cocktail : 칵테일 더 많이 흔들기 (3초 카운트다운 + 10초 AI 대결, ←→ 교대 / ESP32 가속도)
//  5) maze     : 미로 탈출 (3초 카운트다운 + 60초 제한, 방향키 / ESP32 자이로 기울기)
// ============================================================================

const mgState = {
  active: false,
  type: null,
  phase: 'countdown', // countdown | playing | done
  countdown: 3.0,
  won: false,
  resultText: '',
  onFinish: null,
  rafId: null,
  lastTs: 0,
  data: {}
};

function ensureMinigameOverlayDom() {
  let el = document.getElementById('minigameOverlay');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'minigameOverlay';
  el.className = 'hidden fixed inset-0 z-[95] bg-slate-950/90 flex items-center justify-center p-3 sm:p-6 select-none';
  el.innerHTML = `
    <div class="w-full max-w-2xl bg-slate-900 border-2 border-cyan-500/60 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
      <div class="flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800">
        <div>
          <h3 id="mgTitleEl" class="text-sm sm:text-base font-extrabold text-cyan-300"></h3>
          <p id="mgRuleEl" class="text-[11px] text-slate-400 mt-0.5"></p>
        </div>
        <button id="btnMgClose" type="button" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 text-xs font-extrabold">닫기</button>
      </div>
      <div class="p-3 bg-slate-950 flex flex-col items-center gap-2">
        <div id="mgHudBar" class="w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-extrabold text-slate-200"></div>
        <canvas id="mgCanvas" width="600" height="420" class="w-full max-w-[600px] aspect-[600/420] rounded-xl border border-slate-800 bg-black block"></canvas>
        <div id="mgControlsRow" class="w-full flex items-center justify-center gap-2 pt-1"></div>
      </div>
    </div>
  `;
  document.body.appendChild(el);
  document.getElementById('btnMgClose').addEventListener('click', () => closeMinigame(false));
  return el;
}

const MG_META = {
  snake:    { title: '🐍 보안 인증 : 뱀 게임', rule: '방향키(WASD) 또는 ESP32 조이스틱으로 과일 10개를 먹으세요! (후진·벽/몸 충돌 시 패배)', countdown: 3.0 },
  pencil:   { title: '✏️ 보안 인증 : 샤프심 빨리 누르기', rule: '10초 동안 Space 연타(또는 버튼 클릭 / ESP32 터치 연타)로 AI보다 길게 뽑으세요!', countdown: 3.0 },
  homerun:  { title: '⚾ 보안 인증 : 더 멀리 홈런', rule: '기회 3회! Space(또는 버튼/ESP32 터치)를 꾹 눌렀다가 게이지 최대치에서 떼어 AI를 이기세요!', countdown: 3.0 },
  cocktail: { title: '🍸 보안 인증 : 칵테일 더 많이 흔들기', rule: '10초 동안 ← / → 키를 번갈아 빠르게 입력(또는 ESP32 가속도 센서 흔들기)하여 AI보다 많이 흔드세요!', countdown: 3.0 },
  maze:     { title: '🧭 보안 인증 : 미로 탈출', rule: '60초 안에 방향키(WASD) 또는 ESP32 자이로 기울기로 구슬을 비상구(EXIT)까지 유도하세요!', countdown: 3.0 }
};

function initMinigameData(type) {
  if (type === 'snake') {
    const snake = [{ x: 10, y: 7 }, { x: 9, y: 7 }, { x: 8, y: 7 }];
    return { cols: 20, rows: 14, snake, dir: { x: 1, y: 0 }, nextDir: { x: 1, y: 0 }, fruit: { x: 15, y: 7 }, score: 0, goal: 10, stepAcc: 0 };
  }
  if (type === 'pencil') {
    return { timeLeft: 10.0, playerScore: 0, aiScore: 0, aiRate: 4.8, prevTouch: false, prevEspTouch: false, espTouchNow: false, espWebSerialActive: false, tapFlash: 0 };
  }
  if (type === 'homerun') {
    return { triesLeft: 3, holding: false, gauge: 0, gaugeDir: 1, bestPlayer: 0, aiBest: 118, lastHit: 0, ballAnim: 0, prevTouch: false, prevEspTouch: false, espTouchNow: false, espWebSerialActive: false, gaugeHist: [] };
  }
  if (type === 'cocktail') {
    return { timeLeft: 10.0, playerShakes: 0, aiShakes: 0, aiRate: 6.4, lastKey: null, shakeCool: 0, tilt: 0, lastAccelG: 1.0 };
  }
  if (type === 'maze') {
    // 15 x 10 고난도 절차적 미로 (Recursive Backtracker + 막다른 길 함정 4개)
    const cols = 15, rows = 10;
    const ox = 15, oy = 10, cw = 38, ch = 40, wt = 6;
    const grid = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => ({ visited: false, N: true, S: true, E: true, W: true }))
    );
    const stack = [[0, 0]];
    grid[0][0].visited = true;
    const dirs = [
      { dx: 0, dy: -1, k: 'N', opp: 'S' },
      { dx: 0, dy: 1,  k: 'S', opp: 'N' },
      { dx: 1, dy: 0,  k: 'E', opp: 'W' },
      { dx: -1, dy: 0, k: 'W', opp: 'E' }
    ];
    while (stack.length > 0) {
      const [cx, cy] = stack[stack.length - 1];
      const neighbors = dirs
        .map(d => ({ ...d, nx: cx + d.dx, ny: cy + d.dy }))
        .filter(n => n.nx >= 0 && n.nx < cols && n.ny >= 0 && n.ny < rows && !grid[n.ny][n.nx].visited);
      if (neighbors.length === 0) {
        stack.pop();
      } else {
        const pick = neighbors[Math.floor(Math.random() * neighbors.length)];
        grid[cy][cx][pick.k] = false;
        grid[pick.ny][pick.nx][pick.opp] = false;
        grid[pick.ny][pick.nx].visited = true;
        stack.push([pick.nx, pick.ny]);
      }
    }

    const walls = [
      { x: 0, y: 0, w: 600, h: oy + wt / 2 },
      { x: 0, y: oy + rows * ch - wt / 2, w: 600, h: 420 - (oy + rows * ch - wt / 2) },
      { x: 0, y: 0, w: ox + wt / 2, h: 420 },
      { x: ox + cols * cw - wt / 2, y: 0, w: 600 - (ox + cols * cw - wt / 2), h: 420 }
    ];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = grid[r][c];
        const x = ox + c * cw;
        const y = oy + r * ch;
        if (cell.E && c < cols - 1) walls.push({ x: x + cw - wt / 2, y: y - wt / 2, w: wt, h: ch + wt });
        if (cell.S && r < rows - 1) walls.push({ x: x - wt / 2, y: y + ch - wt / 2, w: cw + wt, h: wt });
      }
    }

    // 막다른 길(3면이 벽인 칸, 시작/출구 제외) 중 최대 4곳에 리셋 함정 배치
    const deadEnds = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((c === 0 && r === 0) || (c === cols - 1 && r === rows - 1)) continue;
        const cell = grid[r][c];
        const wallCnt = (cell.N ? 1 : 0) + (cell.S ? 1 : 0) + (cell.E ? 1 : 0) + (cell.W ? 1 : 0);
        if (wallCnt === 3) {
          deadEnds.push({ x: ox + c * cw + cw / 2, y: oy + r * ch + ch / 2, r: 9 });
        }
      }
    }
    for (let i = deadEnds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deadEnds[i], deadEnds[j]] = [deadEnds[j], deadEnds[i]];
    }
    const traps = deadEnds.slice(0, 4);

    const startX = ox + cw / 2;
    const startY = oy + ch / 2;
    const exitX = ox + (cols - 1) * cw + cw / 2;
    const exitY = oy + (rows - 1) * ch + ch / 2;
    return {
      timeLeft: 60.0, startX, startY, bx: startX, by: startY,
      vx: 0, vy: 0, br: 8, exitX, exitY, exitR: 13,
      walls, traps, trapFlash: 0, keys: {}, tiltX: 0, tiltY: 0, espTiltActive: false
    };
  }
  return {};
}

function launchMinigame(type, onFinish = null) {
  const meta = MG_META[type];
  if (!meta) return false;
  const overlay = ensureMinigameOverlayDom();
  mgState.active = true;
  mgState.type = type;
  mgState.countdown = meta.countdown;
  mgState.phase = meta.countdown > 0 ? 'countdown' : 'playing';
  mgState.won = false;
  mgState.resultText = '';
  mgState.onFinish = onFinish;
  mgState.data = initMinigameData(type);
  mgState.lastTs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (typeof state !== 'undefined') state.isModalOpen = true;

  document.getElementById('mgTitleEl').textContent = meta.title;
  document.getElementById('mgRuleEl').textContent = meta.rule;
  renderMinigameControlButtons();
  overlay.classList.remove('hidden');

  if (mgState.rafId) cancelAnimationFrame(mgState.rafId);
  mgState.rafId = requestAnimationFrame(stepMinigameLoop);
  return true;
}

function renderMinigameControlButtons() {
  const row = document.getElementById('mgControlsRow');
  if (!row) return;
  if (mgState.phase === 'done') {
    row.innerHTML = mgState.won
      ? `<button id="btnMgDoneOk" class="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm">✅ 인증 완료 및 계속하기</button>`
      : `<button id="btnMgRetry" type="button" class="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm">🔄 다시 도전 (X / F)</button>
         <button id="btnMgGiveUp" type="button" class="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-extrabold text-sm">나가기</button>`;
    const okBtn = document.getElementById('btnMgDoneOk');
    if (okBtn) okBtn.addEventListener('click', () => closeMinigame(true));
    const reBtn = document.getElementById('btnMgRetry');
    if (reBtn) reBtn.addEventListener('click', () => launchMinigame(mgState.type, mgState.onFinish));
    const guBtn = document.getElementById('btnMgGiveUp');
    if (guBtn) guBtn.addEventListener('click', () => closeMinigame(false));
    return;
  }
  if (mgState.type === 'pencil') {
    row.innerHTML = `<button id="btnMgTap" class="px-6 py-2.5 rounded-xl bg-sky-500 active:scale-95 text-slate-950 font-extrabold text-sm">✏️ 클릭 / Space 연타!</button>`;
    document.getElementById('btnMgTap').addEventListener('click', () => { if (mgState.phase === 'playing') mgState.data.playerScore += 1; });
  } else if (mgState.type === 'homerun') {
    row.innerHTML = `<button id="btnMgHold" class="px-6 py-2.5 rounded-xl bg-amber-500 active:scale-95 text-slate-950 font-extrabold text-sm">⚾ 꾹 눌렀다가 떼기 (Space)</button>`;
    const hb = document.getElementById('btnMgHold');
    hb.addEventListener('mousedown', () => { if (mgState.phase === 'playing') mgState.data.holding = true; });
    hb.addEventListener('mouseup', () => releaseHomerunSwing());
    hb.addEventListener('touchstart', (e) => { e.preventDefault(); if (mgState.phase === 'playing') mgState.data.holding = true; });
    hb.addEventListener('touchend', (e) => { e.preventDefault(); releaseHomerunSwing(); });
  } else if (mgState.type === 'cocktail') {
    row.innerHTML = `<button id="btnMgLeft" class="px-5 py-2 rounded-xl bg-teal-500 text-slate-950 font-extrabold text-sm">⬅️ 왼쪽 (←)</button>
                     <button id="btnMgRight" class="px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-extrabold text-sm">오른쪽 (→) ➡️</button>`;
    document.getElementById('btnMgLeft').addEventListener('click', () => registerCocktailKey('L'));
    document.getElementById('btnMgRight').addEventListener('click', () => registerCocktailKey('R'));
  } else {
    row.innerHTML = `<span class="text-xs text-slate-400">키보드 방향키(WASD) 또는 연결된 ESP32 센서로 조작하세요.</span>`;
  }
}

function registerCocktailKey(side) {
  if (!mgState.active || mgState.type !== 'cocktail' || mgState.phase !== 'playing') return;
  if (mgState.data.lastKey !== side) {
    mgState.data.lastKey = side;
    mgState.data.playerShakes += 1;
    mgState.data.tilt = side === 'L' ? -0.35 : 0.35;
  }
}

function releaseHomerunSwing(useTouchGrace = false) {
  if (!mgState.active || mgState.type !== 'homerun' || mgState.phase !== 'playing' || !mgState.data.holding) return;
  const d = mgState.data;
  d.holding = false;
  let effectiveGauge = d.gauge;
  if (useTouchGrace && Array.isArray(d.gaugeHist) && d.gaugeHist.length > 0) {
    const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    for (const h of d.gaugeHist) {
      if ((nowMs - h.t) <= 110 && h.g > effectiveGauge) {
        effectiveGauge = h.g;
      }
    }
  }
  d.gaugeHist = [];
  const dist = Math.round(40 + effectiveGauge * 115);
  d.lastHit = dist;
  d.bestPlayer = Math.max(d.bestPlayer, dist);
  d.triesLeft -= 1;
  d.gauge = 0;
  d.gaugeDir = 1;
  d.ballAnim = 1.0;
  if (d.triesLeft <= 0) {
    finishMinigame(d.bestPlayer > d.aiBest, d.bestPlayer > d.aiBest ? `🎉 승리! 최고 비거리 ${d.bestPlayer}m (AI ${d.aiBest}m)` : `💥 패배! 최고 비거리 ${d.bestPlayer}m (AI ${d.aiBest}m)`);
  }
}

function finishMinigame(won, text) {
  mgState.phase = 'done';
  mgState.won = Boolean(won);
  mgState.resultText = text;
  renderMinigameControlButtons();
}

function closeMinigame(wonFlag) {
  if (!mgState.active) return;
  mgState.active = false;
  if (mgState.rafId) { cancelAnimationFrame(mgState.rafId); mgState.rafId = null; }
  const overlay = document.getElementById('minigameOverlay');
  if (overlay) overlay.classList.add('hidden');
  if (typeof state !== 'undefined') state.isModalOpen = false;
  const cb = mgState.onFinish;
  mgState.onFinish = null;
  if (typeof cb === 'function') cb(Boolean(wonFlag));
}

function stepMinigameLoop(ts) {
  if (!mgState.active) return;
  const dt = Math.min(0.08, Math.max(0.001, (ts - mgState.lastTs) * 0.001));
  mgState.lastTs = ts;

  if (mgState.phase === 'countdown') {
    mgState.countdown -= dt;
    if (mgState.countdown <= 0) {
      mgState.phase = 'playing';
      renderMinigameControlButtons();
    }
  } else if (mgState.phase === 'playing') {
    updateMinigameLogic(dt);
  }
  renderMinigameCanvas();
  mgState.rafId = requestAnimationFrame(stepMinigameLoop);
}

function updateMinigameLogic(dt) {
  const d = mgState.data;
  const sens = (typeof state !== 'undefined' && state.sensor) ? state.sensor : {};

  if (mgState.type === 'snake') {
    // ESP32 조이스틱 지원
    if (Math.abs(sens.extJoyX || 0) > 0.45 || Math.abs(sens.extJoyY || 0) > 0.45) {
      if (Math.abs(sens.extJoyX) > Math.abs(sens.extJoyY)) {
        const nx = sens.extJoyX > 0 ? 1 : -1;
        if (d.dir.x !== -nx) d.nextDir = { x: nx, y: 0 };
      } else {
        const ny = sens.extJoyY > 0 ? 1 : -1;
        if (d.dir.y !== -ny) d.nextDir = { x: 0, y: ny };
      }
    }
    d.stepAcc += dt;
    if (d.stepAcc >= 0.13) {
      d.stepAcc -= 0.13;
      d.dir = d.nextDir;
      const head = { x: d.snake[0].x + d.dir.x, y: d.snake[0].y + d.dir.y };
      if (head.x < 0 || head.x >= d.cols || head.y < 0 || head.y >= d.rows || d.snake.some(s => s.x === head.x && s.y === head.y)) {
        finishMinigame(false, '💥 벽 또는 몸체에 충돌하여 인증에 실패했습니다!');
        return;
      }
      d.snake.unshift(head);
      if (head.x === d.fruit.x && head.y === d.fruit.y) {
        d.score += 1;
        if (d.score >= d.goal) {
          finishMinigame(true, '🎉 과일 10개 섭취 완료! 보안 인증 성공!');
          return;
        }
        let fx, fy;
        do {
          fx = Math.floor(Math.random() * d.cols);
          fy = Math.floor(Math.random() * d.rows);
        } while (d.snake.some(s => s.x === fx && s.y === fy));
        d.fruit = { x: fx, y: fy };
      } else {
        d.snake.pop();
      }
    }
  } else if (mgState.type === 'pencil') {
    if (!d.espWebSerialActive) {
      const touchNow = Boolean(sens.touchT0 || sens.touchT3 || sens.touch0Active || sens.touch3Active);
      if (touchNow && !d.prevTouch) {
        d.playerScore += 2;
        d.tapFlash = 0.16;
      }
      d.prevTouch = touchNow;
    }
    if (d.tapFlash > 0) d.tapFlash = Math.max(0, d.tapFlash - dt);
    d.timeLeft = Math.max(0, d.timeLeft - dt);
    d.aiScore += d.aiRate * dt;
    if (d.timeLeft <= 0) {
      const pVal = Math.round(d.playerScore), aVal = Math.round(d.aiScore);
      finishMinigame(pVal > aVal, pVal > aVal ? `🎉 승리! 플레이어 ${pVal}mm vs AI ${aVal}mm` : `💥 패배! 플레이어 ${pVal}mm vs AI ${aVal}mm`);
    }
  } else if (mgState.type === 'homerun') {
    if (!d.espWebSerialActive) {
      const touchNow = Boolean(sens.touchT0 || sens.touchT3 || sens.touch0Active || sens.touch3Active);
      if (touchNow && !d.prevTouch) { d.holding = true; d.gaugeHist = []; }
      if (!touchNow && d.prevTouch && d.holding) releaseHomerunSwing(true);
      d.prevTouch = touchNow;
    }
    if (d.holding) {
      const isEsp = Boolean(d.espWebSerialActive || (typeof window !== 'undefined' && (window.ESP32_USB_CONNECTED || window.ESP32_BLE_CONNECTED)));
      const spd = isEsp
        ? (d.triesLeft === 3 ? 1.25 : (d.triesLeft === 2 ? 1.75 : 2.25))
        : (d.triesLeft === 3 ? 1.8 : (d.triesLeft === 2 ? 2.6 : 3.5));
      d.gauge += d.gaugeDir * spd * dt;
      if (d.gauge >= 1) { d.gauge = 1; d.gaugeDir = -1; }
      if (d.gauge <= 0) { d.gauge = 0; d.gaugeDir = 1; }
      const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (!Array.isArray(d.gaugeHist)) d.gaugeHist = [];
      d.gaugeHist.push({ t: nowMs, g: d.gauge });
      while (d.gaugeHist.length > 0 && (nowMs - d.gaugeHist[0].t) > 120) {
        d.gaugeHist.shift();
      }
    }
    if (d.ballAnim > 0) d.ballAnim = Math.max(0, d.ballAnim - dt * 1.4);
  } else if (mgState.type === 'cocktail') {
    d.timeLeft = Math.max(0, d.timeLeft - dt);
    d.aiShakes += d.aiRate * dt;
    d.tilt *= 0.85;
    if (d.shakeCool > 0) d.shakeCool -= dt;
    const sensAccel = Number(sens.accelG);
    if (Number.isFinite(sensAccel) && Math.abs(sensAccel - 1.0) >= 0.45 && d.shakeCool <= 0) {
      d.playerShakes += 1;
      d.shakeCool = 0.09;
      d.tilt = (d.playerShakes % 2 === 0 ? 0.35 : -0.35);
    }
    if (d.timeLeft <= 0) {
      const pVal = Math.round(d.playerShakes), aVal = Math.round(d.aiShakes);
      finishMinigame(pVal > aVal, pVal > aVal ? `🎉 승리! 플레이어 ${pVal}회 vs AI ${aVal}회` : `💥 패배! 플레이어 ${pVal}회 vs AI ${aVal}회`);
    }
  } else if (mgState.type === 'maze') {
    d.timeLeft = Math.max(0, d.timeLeft - dt);
    if (d.timeLeft <= 0) { finishMinigame(false, '⏰ 제한 시간 60초 초과! 미로 탈출 실패!'); return; }
    let ax = d.espTiltActive ? ((d.tiltX || 0) * 520) : ((sens.roll || 0) * 18);
    let ay = d.espTiltActive ? ((d.tiltY || 0) * 520) : ((sens.pitch || 0) * 18);
    if (d.keys['ArrowLeft'] || d.keys['a'] || d.keys['A']) ax -= 520;
    if (d.keys['ArrowRight'] || d.keys['d'] || d.keys['D']) ax += 520;
    if (d.keys['ArrowUp'] || d.keys['w'] || d.keys['W']) ay -= 520;
    if (d.keys['ArrowDown'] || d.keys['s'] || d.keys['S']) ay += 520;
    d.vx = (d.vx + ax * dt) * Math.pow(0.18, dt);
    d.vy = (d.vy + ay * dt) * Math.pow(0.18, dt);
    const nx = d.bx + d.vx * dt;
    const ny = d.by + d.vy * dt;
    const hitWall = (cx, cy) => d.walls.some(w => {
      const px = Math.max(w.x, Math.min(cx, w.x + w.w));
      const py = Math.max(w.y, Math.min(cy, w.y + w.h));
      return Math.hypot(cx - px, cy - py) < d.br;
    });
    if (!hitWall(nx, d.by)) d.bx = nx; else d.vx = 0;
    if (!hitWall(d.bx, ny)) d.by = ny; else d.vy = 0;
    if (d.trapFlash > 0) d.trapFlash = Math.max(0, d.trapFlash - dt);
    if (Array.isArray(d.traps) && d.traps.some(tr => Math.hypot(d.bx - tr.x, d.by - tr.y) < d.br + tr.r - 2)) {
      d.bx = d.startX; d.by = d.startY; d.vx = 0; d.vy = 0; d.trapFlash = 0.45;
    }
    if (Math.hypot(d.bx - d.exitX, d.by - d.exitY) <= d.br + d.exitR) {
      finishMinigame(true, `🎉 미로 탈출 성공! (남은 시간 ${d.timeLeft.toFixed(1)}초)`);
    }
  }
}

function renderMinigameCanvas() {
  const cv = document.getElementById('mgCanvas');
  const hud = document.getElementById('mgHudBar');
  if (!cv) return;
  const c = cv.getContext('2d');
  if (!c) return;
  const W = 600, H = 420;
  const d = mgState.data;
  c.fillStyle = '#090d16';
  c.fillRect(0, 0, W, H);

  if (mgState.type === 'snake') {
    if (hud) hud.textContent = `🍎 획득한 과일: ${d.score} / ${d.goal}`;
    const cw = W / d.cols, ch = H / d.rows;
    c.strokeStyle = 'rgba(148,163,184,0.12)';
    for (let x = 0; x <= d.cols; x++) { c.beginPath(); c.moveTo(x * cw, 0); c.lineTo(x * cw, H); c.stroke(); }
    for (let y = 0; y <= d.rows; y++) { c.beginPath(); c.moveTo(0, y * ch); c.lineTo(W, y * ch); c.stroke(); }
    c.fillStyle = '#f43f5e';
    c.beginPath(); c.arc((d.fruit.x + 0.5) * cw, (d.fruit.y + 0.5) * ch, 10, 0, Math.PI * 2); c.fill();
    d.snake.forEach((s, idx) => {
      c.fillStyle = idx === 0 ? '#38bdf8' : '#22c55e';
      c.fillRect(s.x * cw + 2, s.y * ch + 2, cw - 4, ch - 4);
    });
  } else if (mgState.type === 'pencil') {
    if (hud) hud.textContent = `⏱️ 남은 시간: ${d.timeLeft.toFixed(1)}초  |  플레이어: ${Math.round(d.playerScore)}mm  vs  AI: ${Math.round(d.aiScore)}mm`;
    const pLen = Math.min(240, d.playerScore * 3.2);
    const aLen = Math.min(240, d.aiScore * 3.2);
    c.fillStyle = '#38bdf8'; c.fillRect(160, 290, 60, 110);
    c.fillStyle = '#e2e8f0'; c.fillRect(184, 290 - pLen, 12, pLen);
    c.fillStyle = '#f43f5e'; c.fillRect(380, 290, 60, 110);
    c.fillStyle = '#fca5a5'; c.fillRect(404, 290 - aLen, 12, aLen);
    c.fillStyle = '#fff'; c.font = 'bold 14px sans-serif';
    c.fillText('플레이어', 162, 355); c.fillText('AI (보통)', 382, 355);
    if (d.espTouchNow || d.tapFlash > 0) {
      c.fillStyle = '#38bdf8'; c.font = 'bold 15px sans-serif';
      c.fillText('👆 터치 인식!', 148, 42);
    }
  } else if (mgState.type === 'homerun') {
    if (hud) hud.textContent = `⚾ 남은 기회: ${d.triesLeft}회  |  내 최고: ${d.bestPlayer}m  vs  AI 기록: ${d.aiBest}m`;
    c.fillStyle = '#14532d'; c.fillRect(0, 260, W, 160);
    // 파워 게이지
    c.fillStyle = '#1e293b'; c.fillRect(60, 310, 480, 32);
    c.fillStyle = d.gauge > 0.85 ? '#22c55e' : '#f59e0b';
    c.fillRect(60, 310, Math.round(480 * d.gauge), 32);
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(60, 310, 480, 32);
    if (d.lastHit > 0) {
      c.fillStyle = '#fde047'; c.font = 'bold 28px sans-serif';
      c.fillText(`최근 비거리: ${d.lastHit}m`, 185, 160);
    }
    c.fillStyle = d.holding ? '#4ade80' : '#94a3b8'; c.font = 'bold 14px sans-serif';
    c.fillText(d.holding ? '👆 터치 홀드 중 — 최대치에서 떼세요!' : '👆 터치 센서를 꾹 눌러 파워를 모으세요', 155, 292);
  } else if (mgState.type === 'cocktail') {
    if (hud) hud.textContent = `⏱️ 남은 시간: ${d.timeLeft.toFixed(1)}초  |  내 흔들기: ${d.playerShakes}회  vs  AI: ${Math.round(d.aiShakes)}회`;
    c.save(); c.translate(200, 220); c.rotate(d.tilt);
    c.fillStyle = '#38bdf8'; c.fillRect(-35, -60, 70, 120);
    c.fillStyle = '#e0f2fe'; c.fillRect(-25, -80, 50, 22);
    c.restore();
    c.fillStyle = '#f43f5e'; c.fillRect(380, 160, 70, 120);
    c.fillStyle = '#fff'; c.font = 'bold 14px sans-serif';
    c.fillText(`플레이어: ${d.playerShakes}`, 160, 330); c.fillText(`AI(어려움): ${Math.round(d.aiShakes)}`, 370, 330);
  } else if (mgState.type === 'maze') {
    if (hud) hud.textContent = `⏱️ 남은 시간: ${d.timeLeft.toFixed(1)}초  |  붉은 함정을 피해 우측 하단 EXIT까지 탈출하세요!`;
    c.fillStyle = '#0b1222';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#475569';
    d.walls.forEach(w => c.fillRect(w.x, w.y, w.w, w.h));
    if (Array.isArray(d.traps)) {
      d.traps.forEach(tr => {
        c.fillStyle = 'rgba(239, 68, 68, 0.35)';
        c.beginPath(); c.arc(tr.x, tr.y, tr.r + 3, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ef4444';
        c.beginPath(); c.arc(tr.x, tr.y, tr.r - 1, 0, Math.PI * 2); c.fill();
      });
    }
    c.fillStyle = '#22c55e';
    c.beginPath(); c.arc(d.exitX, d.exitY, d.exitR, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#052e16'; c.font = 'bold 9px sans-serif'; c.fillText('EXIT', d.exitX - 11, d.exitY + 3);
    c.fillStyle = d.trapFlash > 0 ? '#f43f5e' : '#38bdf8';
    c.beginPath(); c.arc(d.bx, d.by, d.br, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#e0f2fe'; c.lineWidth = 1.5; c.stroke();
  }

  if (mgState.phase === 'countdown') {
    c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#fde047'; c.font = 'bold 72px sans-serif';
    c.fillText(String(Math.ceil(mgState.countdown)), W / 2 - 22, H / 2 + 24);
  } else if (mgState.phase === 'done') {
    c.fillStyle = 'rgba(0,0,0,0.72)'; c.fillRect(0, 0, W, H);
    c.fillStyle = mgState.won ? '#4ade80' : '#fb7185'; c.font = 'bold 22px sans-serif';
    c.fillText(mgState.resultText, 70, H / 2);
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e) => {
    if (!mgState.active) return;
    if (mgState.phase === 'done' && !mgState.won && !e.repeat && (e.key === 'f' || e.key === 'F' || e.key === 'Enter')) {
      e.preventDefault();
      restartMinigameAfterDone();
      return;
    }
    const d = mgState.data;
    if (mgState.type === 'snake' && mgState.phase === 'playing') {
      if ((e.key === 'ArrowUp' || e.key === 'w') && d.dir.y !== 1) { d.nextDir = { x: 0, y: -1 }; e.preventDefault(); }
      else if ((e.key === 'ArrowDown' || e.key === 's') && d.dir.y !== -1) { d.nextDir = { x: 0, y: 1 }; e.preventDefault(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'a') && d.dir.x !== 1) { d.nextDir = { x: -1, y: 0 }; e.preventDefault(); }
      else if ((e.key === 'ArrowRight' || e.key === 'd') && d.dir.x !== -1) { d.nextDir = { x: 1, y: 0 }; e.preventDefault(); }
    } else if (mgState.type === 'pencil' && mgState.phase === 'playing' && e.key === ' ' && !e.repeat) {
      e.preventDefault(); d.playerScore += 1;
    } else if (mgState.type === 'homerun' && mgState.phase === 'playing' && e.key === ' ' && !e.repeat) {
      e.preventDefault(); d.holding = true;
    } else if (mgState.type === 'cocktail' && mgState.phase === 'playing') {
      if (e.key === 'ArrowLeft') { e.preventDefault(); registerCocktailKey('L'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); registerCocktailKey('R'); }
    } else if (mgState.type === 'maze') {
      d.keys[e.key] = true;
      if (e.key.startsWith('Arrow')) e.preventDefault();
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    if (!mgState.active) return;
    if (mgState.type === 'homerun' && e.key === ' ') {
      releaseHomerunSwing();
    } else if (mgState.type === 'maze' && mgState.data && mgState.data.keys) {
      mgState.data.keys[e.key] = false;
    }
  }, true);
}

function isMinigameActive() {
  return Boolean(mgState && mgState.active);
}

function isMinigameDone() {
  return Boolean(mgState && mgState.active && mgState.phase === 'done');
}

function restartMinigameAfterDone() {
  if (!mgState || !mgState.active || mgState.phase !== 'done' || mgState.won) return false;
  launchMinigame(mgState.type, mgState.onFinish);
  return true;
}

function extractEsp32AccelG(d) {
  if (!d || typeof d !== 'object') return null;
  const rawAccel = Number(d.accel !== undefined ? d.accel : d.accelG);
  if (Number.isFinite(rawAccel)) return rawAccel;
  if (d.ax !== undefined || d.ay !== undefined || d.az !== undefined) {
    const ax = Number(d.ax) || 0;
    const ay = Number(d.ay) || 0;
    const az = Number(d.az) || 0;
    return Math.hypot(ax, ay, az);
  }
  return null;
}

function handleMinigameEsp32Input(d, moveX, moveY, btnA, btnAEdge, btnBEdge, touchActive = false, touchEdge = false, btnXEdge = false) {
  if (!mgState.active) return;
  if (btnBEdge) {
    closeMinigame(false);
    return;
  }
  const data = mgState.data;
  if (mgState.phase === 'done') {
    if (btnXEdge && !mgState.won) {
      launchMinigame(mgState.type, mgState.onFinish);
      return;
    }
    if (btnAEdge || touchEdge) closeMinigame(mgState.won);
    return;
  }
  if (mgState.phase !== 'playing') return;

  if (mgState.type === 'snake') {
    if (Math.abs(moveX) > Math.abs(moveY) && Math.abs(moveX) > 0.45) {
      if (moveX < 0 && data.dir.x !== 1) data.nextDir = { x: -1, y: 0 };
      else if (moveX > 0 && data.dir.x !== -1) data.nextDir = { x: 1, y: 0 };
    } else if (Math.abs(moveY) > 0.45) {
      if (moveY < 0 && data.dir.y !== 1) data.nextDir = { x: 0, y: -1 };
      else if (moveY > 0 && data.dir.y !== -1) data.nextDir = { x: 0, y: 1 };
    }
  } else if (mgState.type === 'pencil') {
    // 터치 센서 연타 전용 (정전식 터치 센서 복귀 지연을 보정해 1회 터치당 +2mm 즉시 반영)
    data.espWebSerialActive = true;
    const tNow = Boolean(touchActive);
    data.espTouchNow = tNow;
    if (touchEdge || (tNow && !data.prevEspTouch)) {
      data.playerScore += 2;
      data.tapFlash = 0.16;
    }
    data.prevEspTouch = tNow;
  } else if (mgState.type === 'homerun') {
    // 터치 센서 홀드 & 릴리즈 전용 (즉시 반응 + 릴리즈 지연 보정)
    data.espWebSerialActive = true;
    const tNow = Boolean(touchActive);
    data.espTouchNow = tNow;
    if (tNow && !data.prevEspTouch) {
      data.holding = true;
      data.gaugeHist = [];
    }
    if (!tNow && data.prevEspTouch && data.holding) {
      releaseHomerunSwing(true);
    }
    data.prevEspTouch = tNow;
  } else if (mgState.type === 'cocktail') {
    // ESP32 가속도 센서(MPU-6050) 흔들림 감지 전용 (조이스틱 좌우 이동 미사용)
    const accelG = extractEsp32AccelG(d);
    if (accelG !== null) {
      if (typeof state !== 'undefined' && state.sensor) {
        state.sensor.accelG = accelG;
      }
      const prevG = Number.isFinite(data.lastAccelG) ? data.lastAccelG : 1.0;
      const deltaG = Math.abs(accelG - prevG);
      data.lastAccelG = accelG;
      if ((Math.abs(accelG - 1.0) >= 0.45 || deltaG >= 0.55) && data.shakeCool <= 0) {
        data.playerShakes += 1;
        data.shakeCool = 0.09;
        data.tilt = (data.playerShakes % 2 === 0 ? 0.35 : -0.35);
      }
    }
  } else if (mgState.type === 'maze') {
    // ESP32 자이로/기울기 센서 전용 (조이스틱 이동 미사용)
    let tx = 0;
    let ty = 0;
    if (d && (d.roll !== undefined || d.pitch !== undefined)) {
      const roll = Number(d.roll) || 0;
      const pitch = Number(d.pitch) || 0;
      tx = Math.max(-1, Math.min(1, roll / 30));
      ty = Math.max(-1, Math.min(1, pitch / 30));
      if (typeof state !== 'undefined' && state.sensor) {
        state.sensor.roll = roll;
        state.sensor.pitch = pitch;
      }
    } else if (d && (d.gx !== undefined || d.gy !== undefined)) {
      const rawGx = Number(d.gx) || 0;
      const rawGy = Number(d.gy) || 0;
      const scale = (Math.abs(rawGx) > 2 || Math.abs(rawGy) > 2) ? 35 : 1;
      tx = Math.max(-1, Math.min(1, rawGx / scale));
      ty = Math.max(-1, Math.min(1, rawGy / scale));
    } else if (d && (d.ax !== undefined || d.ay !== undefined)) {
      tx = Math.max(-1, Math.min(1, Number(d.ax) || 0));
      ty = Math.max(-1, Math.min(1, Number(d.ay) || 0));
    }
    data.espTiltActive = true;
    data.tiltX = Math.abs(tx) >= 0.12 ? tx : 0;
    data.tiltY = Math.abs(ty) >= 0.12 ? ty : 0;
  }
}
