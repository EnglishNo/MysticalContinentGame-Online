document.getElementById('btnReturnToStart').addEventListener('click', () => {
  if (isGameViewVisible()) {
    savePlayerProgress('시작/상태창 이동');
    sendServerSave(true);
  }
  showMainView('start');
});
document.getElementById('btnOpenInventoryModal').addEventListener('click', () => toggleInventoryModal());
document.getElementById('btnOpenSkillModal').addEventListener('click', () => toggleSkillUpgradeModal());
document.getElementById('btnOpenQuestModal').addEventListener('click', () => toggleQuestModal());
document.getElementById('btnBackToGameFromInv').addEventListener('click', () => closeModals());
document.querySelectorAll('[data-inv-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.invCategoryFilter = btn.getAttribute('data-inv-tab') || 'all';
    renderInventorySection();
  });
});
document.querySelectorAll('[data-unequip-slot]').forEach(btn => {
  btn.addEventListener('click', () => {
    const slotKey = btn.getAttribute('data-unequip-slot');
    if (slotKey && typeof unequipEquipmentSlot === 'function') {
      unequipEquipmentSlot(slotKey);
    }
  });
});

document.getElementById('btnCloseSkillModal').addEventListener('click', () => closeModals());
document.getElementById('btnCloseQuestModal').addEventListener('click', () => closeModals());
document.getElementById('btnCloseShopModal').addEventListener('click', () => closeModals());
const btnCloseSailingEl = document.getElementById('btnCloseSailingModal');
if (btnCloseSailingEl) btnCloseSailingEl.addEventListener('click', () => closeModals());
const btnCloseCraftEl = document.getElementById('btnCloseCraftModal');
if (btnCloseCraftEl) btnCloseCraftEl.addEventListener('click', () => closeModals());

const btnDialogSailEl = document.getElementById('btnDialogOpenSailing');
if (btnDialogSailEl) {
  btnDialogSailEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const meta = state.dialogMeta || {};
    const sailNpcId = meta.npcId || null;
    const actionCb = typeof meta.onActionButton === 'function' ? meta.onActionButton : null;
    closeNpcDialog(true);
    if (actionCb) {
      actionCb();
    } else if (meta.canCraft && typeof openCraftModal === 'function') {
      openCraftModal();
    } else if (typeof openSailingModal === 'function') {
      openSailingModal(sailNpcId);
    }
  });
}
const btnDialogCloseSailEl = document.getElementById('btnDialogCloseSailing');
if (btnDialogCloseSailEl) {
  btnDialogCloseSailEl.addEventListener('click', (e) => {
    e.stopPropagation();
    closeNpcDialog();
  });
}
document.getElementById('btnUseWarpScrollHud').addEventListener('click', () => {
  const warpItem = state.player.inventory.find(i => i.type === 'warp' && i.count > 0);
  if (warpItem) {
    useOrEquipInventoryItem(warpItem.id);
  } else {
    addLog('❗ [워프 주문서 없음] 보유한 워프 주문서가 없습니다! 마을의 상점 NPC(루시/코랄)에게 대화(Enter/F)하여 골드(100G)로 [📜 인근 마을 워프 주문서]를 구매하세요.');
  }
});

document.getElementById('btnQuestGoZone').addEventListener('click', () => {
  const q = getActiveQuest();
  if (!q) return;
  const targetZone = state.quest.progress >= q.targetCount ? q.turnInZoneId : q.zoneId;
  switchZone(targetZone, 220, 300);
});
document.getElementById('btnQuestCompleteNow').addEventListener('click', () => {
  completeCurrentQuest();
});

// 이전 버전 호환용 숨김 버튼 리스너
const PLAYER_SLOT_IDS = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }];
document.getElementById('tabBtnStart').addEventListener('click', () => showMainView('start'));
document.getElementById('tabBtnGame').addEventListener('click', () => showMainView('game'));
document.getElementById('tabBtnInventory').addEventListener('click', () => toggleInventoryModal());
document.getElementById('tabBtnArch').addEventListener('click', () => closeModals());
document.getElementById('btnBackToGameFromArch').addEventListener('click', () => closeModals());
document.getElementById('btnAddConnectedUser').addEventListener('click', () => addLog('[1P 전용] 싱글플레이 모드입니다.'));
document.getElementById('btnRemoveConnectedUser').addEventListener('click', () => addLog('[1P 전용] 싱글플레이 모드입니다.'));
document.getElementById('btnToggleCoop').addEventListener('click', () => addLog('[1P 전용] 싱글플레이 모드입니다.'));

document.getElementById('btnManualSaveHeader').addEventListener('click', () => {
  savePlayerProgress('수동 저장');
  soundFX.play('levelup');
  if (wsWanted && isServerOnline()) {
    saveSync.manualPending = true;
    sendServerSave(true);
    addLog('💾 [서버 저장 요청] 브라우저 로컬 저장소 및 RPi 4 서버에 현재 진행도를 즉시 저장합니다.');
  } else {
    addLog('💾 [수동 저장 완료] 현재 진행도를 브라우저에 즉시 저장했습니다. 다른 기기로 옮기려면 [📥 세이브 데이터 저장 (.json)]을 누르세요!');
  }
});

// 기기 간 세이브 데이터(.json) 저장하기 / 불러오기 이벤트 리스너 (폴더 지정 없음)
['btnExportSaveStart', 'btnExportSaveHeader'].forEach(btnId => {
  const el = document.getElementById(btnId);
  if (el) el.addEventListener('click', () => exportSaveToJsonFile());
});

['btnImportSaveStart', 'btnImportSaveHeader'].forEach(btnId => {
  const el = document.getElementById(btnId);
  if (el) {
    el.addEventListener('click', () => {
      if (typeof openImportSaveDialog === 'function') openImportSaveDialog();
      else if (typeof openImportSaveDialog === 'function') openImportSaveDialog();
    });
  }
});

const btnLinkFileEl = document.getElementById('btnLinkLocalSaveFile');
if (btnLinkFileEl) {
  btnLinkFileEl.addEventListener('click', () => {
    if (typeof linkLocalSaveFileForAutoSave === 'function') linkLocalSaveFileForAutoSave();
  });
}

const inputImportEl = document.getElementById('inputImportSaveFile');
if (inputImportEl) {
  inputImportEl.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      importSaveFromJsonText(text, file.name);
    };
    reader.onerror = () => {
      addLog(`❗ [파일 읽기 실패] "${file.name}" 파일을 읽는 도중 오류가 발생했습니다.`);
    };
    reader.readAsText(file, 'utf-8');
  });
}



    document.getElementById('btnOpenCreateCharModal').addEventListener('click', () => openCreateCharModal());
document.getElementById('btnCloseCreateCharModal').addEventListener('click', () => closeModals());
document.getElementById('btnDeleteCharSlot').addEventListener('click', () => openDeleteCharConfirmModal());
document.getElementById('btnCancelDeleteChar')?.addEventListener('click', () => closeDeleteCharConfirmModal());
document.getElementById('btnConfirmDeleteChar')?.addEventListener('click', () => deleteCurrentCharacterSlot());
document.getElementById('deleteCharConfirmModal')?.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'deleteCharConfirmModal') closeDeleteCharConfirmModal();
});
document.getElementById('btnSelectGenderMale').addEventListener('click', () => {
  state.createForm.gender = 'male';
  renderCreateCharPreview();
});
document.getElementById('btnSelectGenderFemale').addEventListener('click', () => {
  state.createForm.gender = 'female';
  renderCreateCharPreview();
});
document.querySelectorAll('[data-create-class]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.createForm.charClass = btn.getAttribute('data-create-class');
    renderCreateCharPreview();
  });
});
document.getElementById('btnConfirmCreateChar').addEventListener('click', () => confirmCreateNewCharacter());

document.getElementById('btnResetProgress').addEventListener('click', () => {
  resetAllProgressToNewGame(state.selectedClass);
  soundFX.play('slash3');
});

// 게임 시작 버튼: 죽은 상태(게임 종료 후 재시작 또는 웹 서버 재접속)라면 인근 마을에서 부활된 상태로 시작!
document.getElementById('btnStartAdventure').addEventListener('click', () => {
  const derived = getDerivedStats();
  if (state.playerDead || state.player.hp <= 0) {
    const targetTown = state.respawnTownId || getNearestTownZone(state.zoneId);
    state.playerDead = false;
    state.gameOver = false;
    state.player.hp = derived.maxHp;
    state.player.mp = derived.maxMp;
    switchZone(targetTown, 310, 300);
    showMainView('game');
    addLog(`✨ [인근 마을 부활 시작] 안전지대 [${state.zones[targetTown].name}]에서 부활된 상태로 게임을 시작합니다!`);
    return;
  }
  state.gameOver = false;
  state.player.adventureStarted = true;
  savePlayerProgress('게임 시작');
  if (typeof IS_HTTP !== 'undefined' && IS_HTTP && state.wsConnected) {
    sendBackendPacket({ type: 'backend_action', cmd: 'sync_slot', slotData: exportSavePayload(false), isGameView: true });
  }
  sendServerSave(true);
  showMainView('game');
  addLog(`▶ [이어하기 시작] Lv.${state.player.level} ${CLASSES[state.selectedClass].name} 캐릭터로 게임을 진행합니다!`);
});

document.getElementById('npcDialogBox').addEventListener('click', () => {
  advanceOrCloseNpcDialog(false);
});

document.getElementById('quickClassKnight').addEventListener('click', () => changePlayerClassPreservingProgress('knight'));
document.getElementById('quickClassMage').addEventListener('click', () => changePlayerClassPreservingProgress('mage'));
document.getElementById('quickClassRanger').addEventListener('click', () => changePlayerClassPreservingProgress('ranger'));

document.querySelectorAll('.class-card').forEach(card => {
  card.addEventListener('click', () => {
    const cls = card.getAttribute('data-class');
    changePlayerClassPreservingProgress(cls);
  });
});

canvas.addEventListener('pointerdown', (e) => {
  if (state.isTalkingToNpc) {
    advanceOrCloseNpcDialog(false);
    return;
  }
  if (state.isModalOpen) return;
  const rect = canvas.getBoundingClientRect();
  const mx = ((e.clientX - rect.left) / rect.width) * LOGICAL_W + ((state.camera && state.camera.x) || 0);
  const my = ((e.clientY - rect.top) / rect.height) * LOGICAL_H + ((state.camera && state.camera.y) || 0);
  const dx = mx - state.player.x;
  const dy = my - state.player.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 4) {
    state.player.fx = dx / dist;
    state.player.fy = dy / dist;
  }
  triggerSensorAction('basic_attack', 'CANVAS_CLICK');
});

const _btnCanvasOpenQuest = document.getElementById('btnCanvasOpenQuest'); if (_btnCanvasOpenQuest) _btnCanvasOpenQuest.addEventListener('click', () => toggleQuestModal());
document.getElementById('questCatMain').addEventListener('click', () => { state.questCategoryFilter = 'main'; renderQuestUI(); });
const _qCatMystic = document.getElementById('questCatMystic'); if (_qCatMystic) _qCatMystic.addEventListener('click', () => { state.questCategoryFilter = 'mystic'; renderQuestUI(); });
document.getElementById('questCatSub').addEventListener('click', () => { state.questCategoryFilter = 'sub'; renderQuestUI(); });
const _qCatDaily = document.getElementById('questCatDaily'); if (_qCatDaily) _qCatDaily.addEventListener('click', () => { state.questCategoryFilter = 'daily'; renderQuestUI(); });
document.getElementById('questCatAll').addEventListener('click', () => { state.questCategoryFilter = 'all'; renderQuestUI(); });
document.getElementById('questFilterAll').addEventListener('click', () => { state.questFilter = 'all'; renderQuestUI(); });
const _qFiltAvail = document.getElementById('questFilterAvailable'); if (_qFiltAvail) _qFiltAvail.addEventListener('click', () => { state.questFilter = 'available'; renderQuestUI(); });
document.getElementById('questFilterActive').addEventListener('click', () => { state.questFilter = 'active'; renderQuestUI(); });
document.getElementById('questFilterCompleted').addEventListener('click', () => { state.questFilter = 'completed'; renderQuestUI(); });
document.getElementById('compatBtnQAll').addEventListener('click', () => { state.questFilter = 'all'; renderQuestUI(); });
document.getElementById('compatBtnQComp').addEventListener('click', () => { state.questFilter = 'completed'; renderQuestUI(); });
document.getElementById('compatBtnQAct').addEventListener('click', () => { state.questFilter = 'active'; renderQuestUI(); });

document.getElementById('btnZoneHome').addEventListener('click', () => switchZone('home_interior', 220, 300));
document.getElementById('btnZoneForest').addEventListener('click', () => switchZone('emerald_forest', 200, 300));
document.getElementById('btnZoneForestTown').addEventListener('click', () => switchZone('forest_town', 280, 300));
document.getElementById('btnZoneRuins').addEventListener('click', () => switchZone('ancient_ruins', 140, 300));
document.getElementById('btnZoneOrcCanyon').addEventListener('click', () => switchZone('orc_canyon_1', 140, 300));
document.getElementById('btnZoneBoss').addEventListener('click', () => switchZone('abyssal_altar', 140, 300));
document.getElementById('btnZoneCoastal1').addEventListener('click', () => switchZone('coastal_road_1', 140, 300));
document.getElementById('btnZoneOceanTown').addEventListener('click', () => switchZone('oceanblue_town', 260, 300));
document.getElementById('compatBtnHome').addEventListener('click', () => switchZone('home_interior', 220, 300));
document.getElementById('compatBtnRuins2').addEventListener('click', () => switchZone('ancient_ruins', 140, 300));
document.getElementById('compatBtnBoss2').addEventListener('click', () => switchZone('abyssal_altar', 140, 300));
document.getElementById('compatBtnCloseQ').addEventListener('click', () => closeModals());
document.getElementById('compatBtnForest').addEventListener('click', () => switchZone('emerald_forest', 200, 300));
document.getElementById('compatBtnRuins').addEventListener('click', () => switchZone('ancient_ruins', 140, 300));
document.getElementById('compatBtnBoss').addEventListener('click', () => switchZone('abyssal_altar', 140, 300));
document.getElementById('compatBtnSave').addEventListener('click', () => savePlayerProgress('수동 저장'));

// 액션 버튼 통합 바인딩 (PC 마우스 클릭 + 모바일 멀티터치 즉시 발동 + 기본 공격 꾹 누르기 연타 지원)
const _lastInteractFireMs = { t: 0 };
function bindActionButton(btnId, actKey, clickSource, touchSource) {
  const el = document.getElementById(btnId);
  if (!el) return;
  let holdTimer = null;
  let holdPointerId = null;

  const stopHold = (e) => {
    if (e && holdPointerId !== null && e.pointerId !== holdPointerId) return;
    holdPointerId = null;
    if (holdTimer) {
      clearInterval(holdTimer);
      holdTimer = null;
    }
  };

  const fireOnce = (src) => {
    if (actKey === 'interact') {
      const now = performance.now();
      if (now - _lastInteractFireMs.t < 260) return;
      _lastInteractFireMs.t = now;
    }
    triggerSensorAction(actKey, src);
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      e.preventDefault();
      e.stopPropagation();
      el.dataset.lastTouchMs = String(performance.now());
      fireOnce(touchSource);
      // 기본 공격 버튼은 이동하면서 꾹 누르고 있어도 연속 공격이 나가도록 지원
      if (actKey === 'basic_attack' && !holdTimer) {
        holdPointerId = e.pointerId;
        holdTimer = setInterval(() => {
          if (state.isModalOpen || state.isTalkingToNpc || state.gameOver) {
            stopHold();
            return;
          }
          fireOnce(touchSource);
        }, 160);
      }
    }
  });
  el.addEventListener('pointerup', stopHold);
  el.addEventListener('pointercancel', stopHold);
  el.addEventListener('pointerleave', stopHold);
  window.addEventListener('blur', () => stopHold());

  el.addEventListener('click', (e) => {
    const lastTouch = Number(el.dataset.lastTouchMs || 0);
    if (lastTouch > 0 && (performance.now() - lastTouch) < 600) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    fireOnce(clickSource);
  });
}

bindActionButton('skillBtn_basic_attack', 'basic_attack', 'BTN_GPIO33', 'TOUCH_ATK');
bindActionButton('skillBtn_dodge', 'dodge', 'GYRO_MPU6050', 'TOUCH_DODGE');
bindActionButton('skillBtn_heavy_attack', 'heavy_attack', 'ACCEL_MPU6050', 'TOUCH_HEAVY');
bindActionButton('skillBtn_magic_skill', 'magic_skill', 'TOUCH_T0', 'TOUCH_MAGIC');
bindActionButton('skillBtn_special_skill', 'special_skill', 'TOUCH_T3', 'TOUCH_SPECIAL');
bindActionButton('skillBtn_interact', 'interact', 'JOY_SW', 'TOUCH_INTERACT');

bindActionButton('btnSimGyroDodge', 'dodge', 'VIRTUAL_GYRO', 'TOUCH_BTN_DODGE');
bindActionButton('btnSimAccelHeavy', 'heavy_attack', 'VIRTUAL_ACCEL', 'TOUCH_BTN_HEAVY');
bindActionButton('btnSimTouchMagic', 'magic_skill', 'VIRTUAL_T0', 'TOUCH_BTN_MAGIC');
bindActionButton('btnSimTouchSpecial', 'special_skill', 'VIRTUAL_T3', 'TOUCH_BTN_SPECIAL');
bindActionButton('btnSimAttack', 'basic_attack', 'VIRTUAL_BTN', 'TOUCH_BTN_ATK');
bindActionButton('btnSimInteract', 'interact', 'VIRTUAL_SW', 'TOUCH_BTN_INTERACT');

(() => {
  const potBtn = document.getElementById('btnQuickPotion');
  if (!potBtn) return;
  const useQuickPotion = () => {
    const pot = state.player.inventory.find(i => i.type === 'consumable');
    if (pot) useOrEquipInventoryItem(pot.id);
    else addLog('[인벤토리] 사용 가능한 회복 물약이 없습니다.');
  };
  potBtn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      e.preventDefault();
      e.stopPropagation();
      potBtn.dataset.lastTouchMs = String(performance.now());
      useQuickPotion();
    }
  });
  potBtn.addEventListener('click', (e) => {
    const lastTouch = Number(potBtn.dataset.lastTouchMs || 0);
    if (lastTouch > 0 && (performance.now() - lastTouch) < 600) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    useQuickPotion();
  });
})();

['basic_attack', 'dodge', 'heavy_attack', 'magic_skill', 'special_skill'].forEach(sk => {
  document.getElementById(`upBtn_${sk}`).addEventListener('click', () => {
    if (typeof isRpiBackendDriving === 'function' && isRpiBackendDriving()) {
      sendBackendPacket({ type: 'backend_action', cmd: 'upgrade_skill', skillKey: sk });
      return;
    }
    const curLv = getClampedSkillLevel(state.player.skills[sk]);
    state.player.skills[sk] = curLv;
    const korName = SKILL_LABELS[sk] || sk;
    if (curLv >= MAX_SKILL_LEVEL) {
      addLog(`✨ [최대 레벨 도달] "${korName}" 스킬은 이미 최고 레벨(Lv.${MAX_SKILL_LEVEL} MAX)입니다! 다른 스킬을 강화해 보세요.`);
      updateAllUI();
      return;
    }
    if (state.player.sp > 0) {
      state.player.sp -= 1;
      state.player.skills[sk] = Math.min(MAX_SKILL_LEVEL, curLv + 1);
      soundFX.play('levelup');
      spawnParticles(state.player.x, state.player.y, 24, ['#fde047', '#34d399', '#ffffff'], 190, 5, 0.5);
      const nextLv = state.player.skills[sk];
      addLog(`⬆️ [스킬 강화] "${korName}" 스킬이 Lv.${nextLv}/${MAX_SKILL_LEVEL}${nextLv >= MAX_SKILL_LEVEL ? ' (MAX!)' : ''}(으)로 강화되었습니다!`);
      savePlayerProgress('스킬 강화');
    } else {
      addLog('[스킬 포인트 부족] 몬스터를 처치하고 레벨을 올려 SP를 획득하세요.');
    }
  });
});

document.getElementById('btnToggleAudio').addEventListener('click', (e) => {
  soundFX.enabled = !soundFX.enabled;
  e.currentTarget.textContent = soundFX.enabled ? '🔊 효과음 ON' : '🔇 효과음 OFF';
});

// [다시하기] 버튼: 즉시 인근 마을에서 부활!
document.getElementById('btnRestartGame').addEventListener('click', () => {
  revivePlayerAtNearestTown();
});
// [게임 종료] 버튼: 시작창으로 돌아가며, 다시 게임 시작 버튼을 누르면 인근 마을에서 부활하여 시작!
document.getElementById('btnQuitOnDeath').addEventListener('click', () => {
  document.getElementById('resultModal').classList.add('hidden');
  state.playerDead = true;
  state.respawnTownId = state.respawnTownId || getNearestTownZone(state.zoneId);
  savePlayerProgress('사망 후 시작창 이동 (재시작 시 인근 마을 부활)');
  showMainView('start');
  addLog('🚪 [시작 화면으로 이동] 다시 [게임 시작]을 누르면 인근 안전지대 마을에서 부활하여 시작됩니다.');
});
document.getElementById('compatBtnRestartOld').addEventListener('click', () => {
  revivePlayerAtNearestTown();
});
document.getElementById('btnCloseResultModal').addEventListener('click', () => {
  document.getElementById('resultModal').classList.add('hidden');
});


const joyPad = document.getElementById('virtualJoystickPad');
const joyKnob = document.getElementById('virtualJoystickKnob');
let activeJoyPointerId = null;

function updateVirtualJoystick(clientX, clientY) {
  if (state.isTalkingToNpc || state.isModalOpen) return;
  const rect = joyPad.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width / 2 - 12;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  state.sensor.joyX = dx / maxR;
  state.sensor.joyY = dy / maxR;
  state.sensor.source = 'VIRTUAL_JOY';
}

function resetVirtualJoystick(e) {
  if (e && e.pointerId != null && activeJoyPointerId !== null && e.pointerId !== activeJoyPointerId) {
    return;
  }
  activeJoyPointerId = null;
  joyKnob.style.transform = 'translate(0px, 0px)';
  state.sensor.joyX = 0;
  state.sensor.joyY = 0;
}

// [멀티 터치 조이스틱] 조이스틱을 잡은 손가락(activeJoyPointerId)만 독립 추적하여
// 다른 손가락으로 공격/회피/스킬 버튼을 동시에 눌러도 이동이 끊기지 않습니다.
joyPad.addEventListener('pointerdown', (e) => {
  if (activeJoyPointerId !== null) return;
  e.preventDefault();
  activeJoyPointerId = e.pointerId;
  try { joyPad.setPointerCapture(e.pointerId); } catch (err) {}
  updateVirtualJoystick(e.clientX, e.clientY);
});
joyPad.addEventListener('pointermove', (e) => {
  if (activeJoyPointerId !== null && e.pointerId === activeJoyPointerId) {
    e.preventDefault();
    updateVirtualJoystick(e.clientX, e.clientY);
  }
});
joyPad.addEventListener('pointerup', resetVirtualJoystick);
joyPad.addEventListener('pointercancel', resetVirtualJoystick);

// (멀티 터치 동시 공격/스킬 바인딩은 상단 bindActionButton에서 중복 클릭 방지와 함께 통합 처리)

// 모바일 기기 세로 모드 고정 시도
try {
  const isTouchMobile = /Mobile|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (isTouchMobile && screen.orientation && typeof screen.orientation.lock === 'function') {
    screen.orientation.lock('portrait').catch(() => {});
  }
} catch (e) {}

// 키보드 단축키: I (인벤토리/장비창), P (스킬 강화창), ESC (모달/대화 닫기)
const keysDown = new Set();
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (!isGameViewVisible()) {
    if (k === 'escape' && state.isModalOpen) closeModals();
    keysDown.clear();
    state.sensor.joyX = 0;
    state.sensor.joyY = 0;
    return;
  }
  keysDown.add(k);

  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'enter'].includes(k)) {
    e.preventDefault();
  }

  if ((typeof isCutsceneActive === 'function' && isCutsceneActive()) ||
      (typeof isMinigameActive === 'function' && isMinigameActive())) {
    return;
  }

  if (k === 'escape') {
    if (state.isModalOpen) closeModals();
    if (state.isTalkingToNpc) closeNpcDialog();
    return;
  }
  if (k === 'i') {
    toggleInventoryModal();
    return;
  }
  if (k === 'p') {
    toggleSkillUpgradeModal();
    return;
  }
  if (k === 'j') {
    toggleQuestModal();
    return;
  }

  if (state.isTalkingToNpc) {
    if (k === 'enter' || k === 'f' || k === ' ') {
      advanceOrCloseNpcDialog(true);
    }
    return;
  }

  // 세이렌 섬 항해 모달이 열려 있을 때 숫자키(1~4) 또는 Enter/F로 즉시 항해 지원
  const sailingModalEl = document.getElementById('sailingModal');
  if (sailingModalEl && !sailingModalEl.classList.contains('hidden')) {
    const dests = (typeof getActiveSailingDestinations === 'function')
      ? getActiveSailingDestinations()
      : ((typeof SAILING_DESTINATIONS !== 'undefined' && Array.isArray(SAILING_DESTINATIONS)) ? SAILING_DESTINATIONS : []);
    if (['1', '2', '3', '4', '5'].includes(k)) {
      const targetDest = dests[Number(k) - 1];
      if (targetDest && typeof sailToDestination === 'function') {
        sailToDestination(targetDest.id);
      }
      return;
    }
    if (k === 'enter' || k === 'f') {
      const unlockedDests = dests.filter(d => typeof isSailingDestinationUnlocked === 'function' && isSailingDestinationUnlocked(d));
      const preferred = unlockedDests.find(d => d.targetZoneId !== state.zoneId) || unlockedDests[0];
      if (preferred && typeof sailToDestination === 'function') {
        sailToDestination(preferred.id);
      }
      return;
    }
  }

  if (state.isModalOpen) return;

  if (k === 'enter' || k === 'f') {
    triggerSensorAction('interact', 'KEY_INTERACT');
  } else if (k === ' ' || k === 'j') {
    triggerSensorAction('basic_attack', '1P_KEY_ATK');
  } else if (k === 'shift' || k === 'k') {
    triggerSensorAction('dodge', '1P_KEY_DODGE');
  } else if (k === 'q' || k === 'l') {
    triggerSensorAction('heavy_attack', '1P_KEY_HEAVY');
  } else if (k === 'e' || k === 'u') {
    triggerSensorAction('magic_skill', '1P_KEY_T0');
  } else if (k === 'r') {
    triggerSensorAction('special_skill', '1P_KEY_T3');
  }
  syncKeyboardJoystick();
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.key.toLowerCase());
  syncKeyboardJoystick();
});

function syncKeyboardJoystick() {
  if (window.ESP32_USB_CONNECTED === true) return;
  if (activeJoyPointerId !== null) return;
  if (!isGameViewVisible() || state.isTalkingToNpc || state.isModalOpen) {
    state.sensor.joyX = 0;
    state.sensor.joyY = 0;
    joyKnob.style.transform = 'translate(0px, 0px)';
    return;
  }
  let kx = 0, ky = 0;
  if (keysDown.has('a') || keysDown.has('arrowleft')) kx -= 1;
  if (keysDown.has('d') || keysDown.has('arrowright')) kx += 1;
  if (keysDown.has('w') || keysDown.has('arrowup')) ky -= 1;
  if (keysDown.has('s') || keysDown.has('arrowdown')) ky += 1;
  const mag = Math.hypot(kx, ky);
  state.sensor.joyX = mag > 0 ? kx / mag : 0;
  state.sensor.joyY = mag > 0 ? ky / mag : 0;
  joyKnob.style.transform = `translate(${state.sensor.joyX * 22}px, ${state.sensor.joyY * 22}px)`;
}


window.onload = () => {
  try { saveSync.bootHadLocal = Boolean(localStorage.getItem(SLOTS_STORAGE_KEY) || localStorage.getItem(STORAGE_KEY)); } catch (e) {}
  const loaded = loadSavedProgressOnBoot();
  if (!loaded) {
    state.charSlots = [exportSavePayload(true)];
    state.activeSlotIdx = 0;
  }
  if (typeof USER_ID_PERSISTED !== 'undefined' && !USER_ID_PERSISTED) {
    addLog('⚠️ 이 브라우저가 사용자 ID를 저장하지 못합니다(쿠키/저장소 차단). 새로고침하면 다른 사용자로 인식되어 세이브를 못 찾을 수 있습니다.');
  }
  if (typeof IS_HTTP !== 'undefined' && IS_HTTP) {
    saveSync.initialSyncDone = false;
    connectWs();
  } else {
    saveSync.initialSyncDone = true;
    if (typeof setWsUi === 'function') setWsUi(false, '오프라인 1P');
  }
  renderSaveStatus();
  renderLogs();
  updateAllUI();
  requestAnimationFrame(mainLoop);
};


const inputNewCharNameEl = document.getElementById('inputNewCharName');
if (inputNewCharNameEl) {
  inputNewCharNameEl.addEventListener('input', () => {
    const chars = Array.from(inputNewCharNameEl.value);
    if (chars.length > 6) {
      inputNewCharNameEl.value = chars.slice(0, 6).join('');
    }
  });
}


const btnToggleMobileSensorEl = document.getElementById('btnToggleMobileSensorDeck');
if (btnToggleMobileSensorEl) {
  btnToggleMobileSensorEl.addEventListener('click', () => {
    const gCard = document.getElementById('mobileSensorGaugeCard');
    const lCard = document.getElementById('mobileCombatLogCard');
    if (gCard) gCard.classList.toggle('hidden');
    if (lCard) lCard.classList.toggle('hidden');
  });
}


const btnDismissRotateGuardEl = document.getElementById('btnDismissRotateGuard');
if (btnDismissRotateGuardEl) {
  btnDismissRotateGuardEl.addEventListener('click', () => {
    const g = document.getElementById('mobileRotateGuard');
    if (g) g.dataset.dismissed = '1';
  });
}
