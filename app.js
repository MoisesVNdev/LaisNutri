(() => {
  'use strict';

  const PROFILE_KEY = 'nutricheck_profile';
  const LOGS_KEY = 'nutricheck_logs';

  const MEAL_ORDER = ['cafe', 'almoco', 'lanche', 'jantar', 'ceia'];
  const TAB_ORDER = ['hoje', 'dieta', 'relatorio'];
  const MEAL_LABELS = {
    cafe: 'Café da Manhã',
    almoco: 'Almoço',
    lanche: 'Lanche da Tarde',
    jantar: 'Jantar',
    ceia: 'Ceia'
  };
  const MEAL_SHORT_LABELS = {
    cafe: 'Café',
    almoco: 'Almoço',
    lanche: 'Lanche',
    jantar: 'Jantar',
    ceia: 'Ceia'
  };
  const DEFAULT_MEAL_TIMES = {
    cafe: '06:00',
    almoco: '11:00',
    lanche: '14:30',
    jantar: '18:00',
    ceia: '21:00'
  };

  const STATUS_LABELS = {
    A: 'Acertou (Segui 100%)',
    PM: 'Pode Melhorar (Parcial)',
    E: 'Errou (Fugi da dieta)',
    NI: 'Não Informou'
  };

  const MONTH_NAMES = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  // ========================
  // ESTADO DA APLICAÇÃO
  // ========================
  let profile = null;
  let logs = {};
  let selectedDate = '';
  let selectedMeal = 'cafe';
  let reportYear = 0;
  let reportMonth = 0; // 0-11
  let reportPeriod = 'month'; // 'today' | '7days' | 'month'
  let confirmCallback = null;
  let toastTimer = null;
  let dietSaveTimer = null;
  let deferredInstallPrompt = null;

  // ========================
  // UTILITÁRIOS DE DATA LOCAL (SEM UTC)
  // ========================
  function formatLocalDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseLocalDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(dateStr, delta) {
    const dt = parseLocalDate(dateStr);
    dt.setDate(dt.getDate() + delta);
    return formatLocalDate(dt);
  }

  function getTodayStr() {
    return formatLocalDate(new Date());
  }

  function formatDisplayDate(dateStr) {
    const [, m, d] = dateStr.split('-');
    return `${d}/${m}`;
  }

  function formatFullDisplayDate(dateStr) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }

  function getRelativeDayLabel(dateStr) {
    const today = getTodayStr();
    const yesterday = addDays(today, -1);
    if (dateStr === today) return 'Hoje';
    if (dateStr === yesterday) return 'Ontem';
    const dt = parseLocalDate(dateStr);
    const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    return `${weekdays[dt.getDay()]}, ${formatDisplayDate(dateStr)}`;
  }

  // ========================
  // UTILITÁRIOS DE FORMATAÇÃO E HORÁRIOS
  // ========================
  function formatMl(ml) {
    return Number(ml || 0).toLocaleString('pt-BR');
  }

  function maskPhone(raw) {
    const digits = (raw || '').replace(/\D/g, '').slice(0, 11);
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }

  function sanitizePhoneForWhatsApp(raw) {
    const digits = (raw || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10 || digits.length === 11) {
      return `55${digits}`;
    }
    return digits;
  }

  function timeToMinutes(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return h * 60 + m;
  }

  function minutesToTime(totalMinutes) {
    const norm = ((totalMinutes % 1440) + 1440) % 1440;
    const h = String(Math.floor(norm / 60)).padStart(2, '0');
    const m = String(norm % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function getMealEndTime(mealKey, mealTimes) {
    const idx = MEAL_ORDER.indexOf(mealKey);
    const nextKey = MEAL_ORDER[(idx + 1) % MEAL_ORDER.length];
    const nextStartMin = timeToMinutes(mealTimes[nextKey]);
    return minutesToTime(nextStartMin - 1);
  }

  function detectCurrentMeal(mealTimes) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    for (let i = 0; i < MEAL_ORDER.length; i++) {
      const key = MEAL_ORDER[i];
      const nextKey = MEAL_ORDER[(i + 1) % MEAL_ORDER.length];
      const start = timeToMinutes(mealTimes[key]);
      const end = timeToMinutes(mealTimes[nextKey]);

      if (start < end) {
        if (nowMin >= start && nowMin < end) return key;
      } else {
        // Faixa cruza a meia-noite (ex: Ceia 21:00 até Café 06:00)
        if (nowMin >= start || nowMin < end) return key;
      }
    }
    return 'cafe';
  }

  // ========================
  // PERSISTÊNCIA (LOCALSTORAGE)
  // ========================
  function loadStorage() {
    try {
      const rawProfile = localStorage.getItem(PROFILE_KEY);
      profile = rawProfile ? JSON.parse(rawProfile) : null;
      if (profile && !profile.mealTimes) {
        profile.mealTimes = { ...DEFAULT_MEAL_TIMES };
      }
    } catch {
      profile = null;
    }

    try {
      const rawLogs = localStorage.getItem(LOGS_KEY);
      logs = rawLogs ? JSON.parse(rawLogs) : {};
    } catch {
      logs = {};
    }
  }

  function saveProfile() {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      return true;
    } catch {
      showToast('Espaço insuficiente no aparelho. Tente remover a foto da dieta.');
      return false;
    }
  }

  function saveLogs() {
    try {
      localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
      return true;
    } catch {
      showToast('Erro ao salvar registros no armazenamento local.');
      return false;
    }
  }

  function createEmptyDayLog() {
    const meals = {};
    MEAL_ORDER.forEach((key) => {
      meals[key] = { status: 'NI', note: '', isPlannedFreeMeal: false };
    });
    return {
      meals,
      waterMl: 0,
      exercise: 'NI',
      exerciseNote: ''
    };
  }

  function getDayLog(dateStr) {
    if (!logs[dateStr]) {
      return createEmptyDayLog();
    }
    const base = createEmptyDayLog();
    const existing = logs[dateStr];
    MEAL_ORDER.forEach((k) => {
      if (existing.meals && existing.meals[k]) {
        base.meals[k] = {
          status: existing.meals[k].status || 'NI',
          note: existing.meals[k].note || '',
          isPlannedFreeMeal: Boolean(existing.meals[k].isPlannedFreeMeal)
        };
      }
    });
    base.waterMl = Number(existing.waterMl || 0);
    base.exercise = existing.exercise || 'NI';
    base.exerciseNote = existing.exerciseNote || '';
    return base;
  }

  function ensureDayLog(dateStr) {
    if (!logs[dateStr]) {
      logs[dateStr] = createEmptyDayLog();
    }
    return logs[dateStr];
  }

  // ========================
  // REGRAS DE NEGÓCIO
  // ========================
  function getWaterStatus(waterMl, goalMl) {
    const ml = Number(waterMl || 0);
    const goal = Number(goalMl || 2000);
    if (ml <= 0) return 'NI';
    if (ml >= goal) return 'A';
    if (ml / goal >= 0.5) return 'PM';
    return 'E';
  }

  function countLoggedHabits(dayLog) {
    if (!dayLog) return 0;
    let count = 0;
    MEAL_ORDER.forEach((k) => {
      if (dayLog.meals[k] && dayLog.meals[k].status !== 'NI') count++;
    });
    if (Number(dayLog.waterMl || 0) > 0) count++;
    if (dayLog.exercise && dayLog.exercise !== 'NI') count++;
    return count;
  }

  function calculateStreak() {
    if (!profile) return 0;
    const today = getTodayStr();
    const start = profile.startDate;
    let cursor = today;

    // Se hoje ainda tem < 3 hábitos, começa a contar de ontem para não zerar a sequência durante o dia
    const todayCount = countLoggedHabits(logs[today] ? getDayLog(today) : null);
    if (todayCount < 3) {
      cursor = addDays(today, -1);
    }

    let streak = 0;
    while (cursor >= start) {
      const dayLog = logs[cursor] ? getDayLog(cursor) : null;
      if (countLoggedHabits(dayLog) >= 3) {
        streak++;
        cursor = addDays(cursor, -1);
      } else {
        break;
      }
    }
    return streak;
  }

  function getFirstPendingMeal(dayLog) {
    for (const k of MEAL_ORDER) {
      if (dayLog.meals[k].status === 'NI') return k;
    }
    return 'cafe';
  }

  // ========================
  // UI HELPERS (TOAST & MODAIS)
  // ========================
  function showToast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3000);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function showConfirm(message, onConfirm) {
    document.getElementById('confirm-message').textContent = message;
    confirmCallback = onConfirm;
    openModal('confirm-modal');
  }

  // ========================
  // ONBOARDING & PARÂMETROS DE URL
  // ========================
  function setupWaterChips(containerId, customWrapId, customInputId, initialMl) {
    const container = document.getElementById(containerId);
    const customWrap = document.getElementById(customWrapId);
    const customInput = document.getElementById(customInputId);
    const buttons = Array.from(container.querySelectorAll('.chip-btn'));

    const presets = ['1500', '2000', '2500', '3000'];
    const mlStr = String(initialMl || 2000);

    buttons.forEach((btn) => btn.classList.remove('active'));
    if (presets.includes(mlStr)) {
      const match = buttons.find((b) => b.dataset.ml === mlStr);
      if (match) match.classList.add('active');
      customWrap.classList.add('hidden');
      customInput.value = '';
    } else {
      const customBtn = buttons.find((b) => b.dataset.ml === 'custom');
      if (customBtn) customBtn.classList.add('active');
      customWrap.classList.remove('hidden');
      customInput.value = mlStr;
    }

    buttons.forEach((btn) => {
      btn.onclick = () => {
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (btn.dataset.ml === 'custom') {
          customWrap.classList.remove('hidden');
          customInput.focus();
        } else {
          customWrap.classList.add('hidden');
        }
      };
    });
  }

  function getSelectedWaterGoal(containerId, customInputId) {
    const active = document.querySelector(`#${containerId} .chip-btn.active`);
    if (!active) return 2000;
    if (active.dataset.ml === 'custom') {
      const val = parseInt(document.getElementById(customInputId).value, 10);
      return val >= 500 ? val : 2000;
    }
    return parseInt(active.dataset.ml, 10);
  }

  function initOnboarding() {
    const params = new URLSearchParams(window.location.search);
    const pName = params.get('paciente') || '';
    const pGoal = params.get('objetivo') || '';
    const pMeta = parseInt(params.get('meta') || '', 10);
    const pNutri = params.get('nutri') || '';

    document.getElementById('ob-name').value = pName;
    document.getElementById('ob-goal').value = pGoal;
    document.getElementById('ob-nutri').value = maskPhone(pNutri);
    setupWaterChips('ob-water-chips', 'ob-water-custom-wrap', 'ob-water-custom', pMeta > 0 ? pMeta : 2000);

    document.getElementById('ob-nutri').addEventListener('input', (e) => {
      e.target.value = maskPhone(e.target.value);
    });

    document.getElementById('onboarding-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('ob-name');
      const name = nameInput.value.trim();
      if (!name) {
        showToast('Por favor, informe seu nome para começar.');
        nameInput.focus();
        return;
      }

      profile = {
        name,
        goal: document.getElementById('ob-goal').value.trim(),
        waterGoalMl: getSelectedWaterGoal('ob-water-chips', 'ob-water-custom'),
        startDate: getTodayStr(),
        nutritionistPhone: document.getElementById('ob-nutri').value.trim(),
        mealTimes: { ...DEFAULT_MEAL_TIMES },
        dietText: '',
        dietImageBase64: ''
      };

      saveProfile();

      // Limpa query string sem quebrar o start_url relativo
      if (window.location.search) {
        const cleanUrl = window.location.pathname + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }

      document.getElementById('onboarding-screen').classList.add('hidden');
      startApp();
    });

    document.getElementById('onboarding-screen').classList.remove('hidden');
  }

  // ========================
  // INICIALIZAÇÃO DO APP PRINCIPAL
  // ========================
  function startApp() {
    document.getElementById('app-shell').classList.remove('hidden');

    const today = getTodayStr();
    selectedDate = today;
    selectedMeal = detectCurrentMeal(profile.mealTimes);

    const now = new Date();
    reportYear = now.getFullYear();
    reportMonth = now.getMonth();

    renderHeader();
    checkYesterdayAlert();
    renderDiaryTab();
    renderDietTab();
    renderReportTab();
  }

  function renderHeader() {
    const firstName = profile.name.split(' ')[0];
    document.getElementById('header-greeting').textContent = `Olá, ${firstName}!`;
    const goalEl = document.getElementById('header-goal');
    if (profile.goal) {
      goalEl.textContent = `Objetivo: ${profile.goal}`;
      goalEl.classList.remove('hidden');
    } else {
      goalEl.classList.add('hidden');
    }

    const streak = calculateStreak();
    document.getElementById('streak-count').textContent =
      streak === 1 ? '1 dia seguido' : `${streak} dias seguidos`;
  }

  function checkYesterdayAlert() {
    const today = getTodayStr();
    const yesterday = addDays(today, -1);
    const alertEl = document.getElementById('yesterday-alert');

    if (selectedDate === today && yesterday >= profile.startDate) {
      const yLog = logs[yesterday] ? getDayLog(yesterday) : null;
      if (countLoggedHabits(yLog) === 0) {
        document.getElementById('yesterday-alert-msg').textContent =
          `Você não registrou ontem (${formatDisplayDate(yesterday)}). Preencher agora?`;
        alertEl.classList.remove('hidden');
        return;
      }
    }
    alertEl.classList.add('hidden');
  }

  // ========================
  // ABA 1: HOJE (DIÁRIO)
  // ========================
  function setActiveDate(newDate) {
    const today = getTodayStr();
    if (newDate < profile.startDate) newDate = profile.startDate;
    if (newDate > today) newDate = today;

    selectedDate = newDate;
    if (selectedDate === today) {
      selectedMeal = detectCurrentMeal(profile.mealTimes);
    } else {
      selectedMeal = getFirstPendingMeal(getDayLog(selectedDate));
    }
    checkYesterdayAlert();
    renderDiaryTab();
  }

  function renderDiaryTab() {
    const today = getTodayStr();
    const dayLog = getDayLog(selectedDate);

    // Seletor de Data
    document.getElementById('active-date-label').textContent = getRelativeDayLabel(selectedDate);
    document.getElementById('active-date-sub').textContent = formatFullDisplayDate(selectedDate);

    const nativeDate = document.getElementById('native-date-input');
    nativeDate.min = profile.startDate;
    nativeDate.max = today;
    nativeDate.value = selectedDate;

    document.getElementById('btn-prev-day').disabled = selectedDate <= profile.startDate;
    document.getElementById('btn-next-day').disabled = selectedDate >= today;

    // Progresso diário (X/7 hábitos)
    const loggedCount = countLoggedHabits(dayLog);
    const progressPill = document.getElementById('daily-habits-progress');
    if (progressPill) {
      progressPill.textContent = `${loggedCount}/7 hábitos`;
      progressPill.classList.toggle('complete', loggedCount === 7);
    }

    // Banner modo retroativo
    const retroBanner = document.getElementById('retro-banner');
    if (selectedDate !== today) {
      document.getElementById('retro-banner-text').textContent =
        `Preenchendo dia anterior: ${getRelativeDayLabel(selectedDate)} (${formatDisplayDate(selectedDate)})`;
      retroBanner.classList.remove('hidden');
    } else {
      retroBanner.classList.add('hidden');
    }

    // Atalho de madrugada (00:00 - 04:59) para Ceia de ontem
    const lateHint = document.getElementById('late-night-hint');
    const hour = new Date().getHours();
    const yesterday = addDays(today, -1);
    if (selectedDate === today && hour >= 0 && hour < 5 && yesterday >= profile.startDate) {
      lateHint.classList.remove('hidden');
    } else {
      lateHint.classList.add('hidden');
    }

    // Pílulas das 5 Refeições
    const pillsWrap = document.getElementById('meal-pills');
    pillsWrap.innerHTML = '';
    MEAL_ORDER.forEach((key) => {
      const status = dayLog.meals[key].status;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `meal-pill ${selectedMeal === key ? 'active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', selectedMeal === key ? 'true' : 'false');
      btn.innerHTML = `
        <span class="meal-pill-dot dot-${status}" aria-hidden="true"></span>
        <span>${MEAL_SHORT_LABELS[key]}</span>
      `;
      btn.onclick = () => {
        selectedMeal = key;
        renderDiaryTab();
      };
      pillsWrap.appendChild(btn);
    });

    // Card da Refeição Selecionada
    const mealData = dayLog.meals[selectedMeal];
    const startTime = profile.mealTimes[selectedMeal];
    const endTime = getMealEndTime(selectedMeal, profile.mealTimes);

    document.getElementById('meal-title').textContent = MEAL_LABELS[selectedMeal];
    document.getElementById('meal-time-range').textContent = `${startTime} – ${endTime}`;

    const mealPill = document.getElementById('meal-status-pill');
    mealPill.className = `status-badge status-${mealData.status}`;
    mealPill.textContent =
      mealData.status === 'NI'
        ? 'Não Informou'
        : `${mealData.status}${mealData.isPlannedFreeMeal ? '*' : ''}`;

    document.querySelectorAll('#meal-status-buttons .status-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.status === mealData.status);
    });

    // Toggle Refeição Livre Planejada
    const freeWrap = document.getElementById('free-meal-wrap');
    const freeBtn = document.getElementById('btn-free-meal');
    if (mealData.status === 'PM' || mealData.status === 'E') {
      freeWrap.classList.remove('hidden');
      freeBtn.classList.toggle('active', Boolean(mealData.isPlannedFreeMeal));
      freeBtn.setAttribute('aria-pressed', mealData.isPlannedFreeMeal ? 'true' : 'false');
    } else {
      freeWrap.classList.add('hidden');
    }

    // Observação
    const noteWrap = document.getElementById('meal-note-wrap');
    noteWrap.classList.toggle('highlight', mealData.status === 'PM' || mealData.status === 'E');
    const noteEl = document.getElementById('meal-note');
    if (document.activeElement !== noteEl) {
      noteEl.value = mealData.note || '';
    }

    // Módulo de Água
    const waterMl = dayLog.waterMl;
    const goalMl = profile.waterGoalMl || 2000;
    const pct = Math.min(100, Math.round((waterMl / goalMl) * 100));
    const waterStatus = getWaterStatus(waterMl, goalMl);

    document.getElementById('water-progress-text').textContent =
      `${formatMl(waterMl)} ml / ${formatMl(goalMl)} ml — ${pct}%`;
    document.getElementById('water-bar-fill').style.width = `${pct}%`;

    // Garrafa SVG: y=92 (vazia) até y=14 (cheia)
    const fillRect = document.getElementById('water-fill-rect');
    const yPos = 92 - (78 * pct) / 100;
    fillRect.setAttribute('y', yPos.toFixed(1));

    const waterPill = document.getElementById('water-status-pill');
    waterPill.className = `status-badge status-${waterStatus}`;
    waterPill.textContent = waterStatus;

    const remainingEl = document.getElementById('water-remaining-text');
    const completeBtn = document.getElementById('btn-water-complete');
    if (waterMl >= goalMl) {
      const extra = waterMl - goalMl;
      remainingEl.textContent =
        extra > 0 ? `🎉 Meta batida! (+${formatMl(extra)} ml extra)` : '🎉 Meta diária atingida!';
      remainingEl.classList.add('done');
      completeBtn.textContent = '✓ Meta concluída';
      completeBtn.classList.add('is-done');
      completeBtn.disabled = true;
    } else {
      remainingEl.textContent = `Faltam ${formatMl(goalMl - waterMl)} ml para a meta`;
      remainingEl.classList.remove('done');
      completeBtn.textContent = '✓ Completar meta';
      completeBtn.classList.remove('is-done');
      completeBtn.disabled = false;
    }

    // Módulo de Exercício
    const exStatus = dayLog.exercise;
    const exPill = document.getElementById('exercise-status-pill');
    exPill.className = `status-badge status-${exStatus}`;
    exPill.textContent = exStatus;

    document.querySelectorAll('#exercise-status-buttons .status-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.exercise === exStatus);
    });

    const exNoteWrap = document.getElementById('exercise-note-wrap');
    const exNoteInput = document.getElementById('exercise-note');
    if (exStatus === 'A' || exStatus === 'PM') {
      exNoteWrap.classList.remove('hidden');
      if (document.activeElement !== exNoteInput) {
        exNoteInput.value = dayLog.exerciseNote || '';
      }
      const tokens = parseExerciseTokens(dayLog.exerciseNote);
      document.querySelectorAll('#exercise-quick-chips .mini-chip').forEach((chip) => {
        const isActive = tokens.some(
          (t) => t.toLowerCase() === chip.dataset.exLabel.toLowerCase()
        );
        chip.classList.toggle('active', isActive);
      });
    } else {
      exNoteWrap.classList.add('hidden');
    }

    renderHeader();
  }

  // ========================
  // ABA 2: MINHA DIETA
  // ========================
  function renderDietTab() {
    document.getElementById('diet-text-input').value = profile.dietText || '';

    const previewWrap = document.getElementById('diet-photo-preview-wrap');
    const previewImg = document.getElementById('diet-photo-preview');
    const removeBtn = document.getElementById('btn-remove-diet-photo');
    const btnText = document.getElementById('diet-photo-btn-text');

    if (profile.dietImageBase64) {
      previewImg.src = profile.dietImageBase64;
      previewWrap.classList.remove('hidden');
      removeBtn.classList.remove('hidden');
      btnText.textContent = 'Trocar foto do cardápio';
    } else {
      previewImg.src = '';
      previewWrap.classList.add('hidden');
      removeBtn.classList.add('hidden');
      btnText.textContent = 'Anexar foto do cardápio';
    }
  }

  function compressImageToBase64(file, maxWidth = 1000, quality = 0.75) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Imagem inválida'));
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ========================
  // ABA 3: RELATÓRIO E TABELA
  // ========================
  function getHabitCellInfo(dateStr, habitKey) {
    const dayLog = getDayLog(dateStr);
    if (habitKey === 'water') {
      const status = getWaterStatus(dayLog.waterMl, profile.waterGoalMl);
      return {
        status,
        isFree: false,
        note: `${formatMl(dayLog.waterMl)} ml de ${formatMl(profile.waterGoalMl)} ml`,
        label: `Ingestão de Água`
      };
    }
    if (habitKey === 'exercise') {
      const baseNote =
        dayLog.exercise === 'A'
          ? 'Exercício físico concluído (>= 30 min).'
          : dayLog.exercise === 'PM'
          ? 'Exercício parcial (< 30 min).'
          : dayLog.exercise === 'E'
          ? 'Não realizou exercício físico neste dia.'
          : 'Não informado.';
      return {
        status: dayLog.exercise,
        isFree: false,
        note: dayLog.exerciseNote ? `${baseNote} Treino: ${dayLog.exerciseNote}` : baseNote,
        label: 'Exercícios (>= 30 min)'
      };
    }
    const meal = dayLog.meals[habitKey];
    return {
      status: meal.status,
      isFree: Boolean(meal.isPlannedFreeMeal),
      note: meal.note || '',
      label: MEAL_LABELS[habitKey]
    };
  }

  function renderReportTab() {
    const today = getTodayStr();
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();

    document.getElementById('report-month-label').textContent =
      `${MONTH_NAMES[reportMonth]} ${reportYear}`;

    const [startY, startM] = profile.startDate.split('-').map(Number);
    const isAtStartMonth = reportYear === startY && reportMonth === startM - 1;
    const isAtCurrentMonth = reportYear === curYear && reportMonth === curMonth;

    document.getElementById('btn-prev-month').disabled = isAtStartMonth;
    document.getElementById('btn-next-month').disabled = isAtCurrentMonth;

    const daysInMonth = new Date(reportYear, reportMonth + 1, 0).getDate();
    const table = document.getElementById('monthly-report-table');

    let thead = '<thead><tr><th class="col-habit">Hábitos / Dias</th>';
    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${reportYear}-${String(reportMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isToday = dStr === today;
      thead += `<th class="${isToday ? 'today-col' : ''}">${d}</th>`;
    }
    thead += '</tr></thead>';

    const rows = [
      ...MEAL_ORDER.map((k) => ({ key: k, label: MEAL_LABELS[k] })),
      { key: 'water', label: `Água (${formatMl(profile.waterGoalMl)}ml)` },
      { key: 'exercise', label: 'Exercícios (≥30m)' }
    ];

    let totalActiveCells = 0;
    let totalACells = 0;
    const registeredDaysSet = new Set();

    let tbody = '<tbody>';
    rows.forEach((row) => {
      tbody += `<tr><td class="col-habit">${row.label}</td>`;
      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${reportYear}-${String(reportMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const isToday = dStr === today;
        const isBeforeStart = dStr < profile.startDate;
        const isFuture = dStr > today;

        if (isBeforeStart || isFuture) {
          tbody += `<td class="cell-off">-</td>`;
          continue;
        }

        const info = getHabitCellInfo(dStr, row.key);
        totalActiveCells++;
        if (info.status === 'A') totalACells++;
        if (info.status !== 'NI') registeredDaysSet.add(dStr);

        const display = `${info.status}${info.isFree ? '*' : ''}`;
        tbody += `<td class="cell-${info.status} ${isToday ? 'cell-today' : ''}">
          <button type="button" class="cell-btn" data-date="${dStr}" data-habit="${row.key}">${display}</button>
        </td>`;
      }
      tbody += '</tr>';
    });
    tbody += '</tbody>';

    table.innerHTML = thead + tbody;

    // Estatísticas do topo
    const adherencePct = totalActiveCells > 0 ? Math.round((totalACells / totalActiveCells) * 100) : 0;
    document.getElementById('stat-adherence').textContent = `${adherencePct}%`;
    document.getElementById('stat-days').textContent = String(registeredDaysSet.size);
    document.getElementById('stat-streak').textContent = `${calculateStreak()}d`;

    // Mostrar botão "Ir para Hoje" se o mês atual estiver visível
    const jumpTodayBtn = document.getElementById('btn-scroll-today');
    const todayHeader = table.querySelector('th.today-col');
    if (jumpTodayBtn) {
      jumpTodayBtn.classList.toggle('hidden', !todayHeader);
    }

    // Centralizar tabela automaticamente no dia atual
    if (todayHeader) {
      requestAnimationFrame(() => scrollTableToToday(false));
    }
  }

  function scrollTableToToday(smooth = true) {
    const wrap = document.getElementById('table-scroll-wrap');
    const todayHeader = document.querySelector('#monthly-report-table th.today-col');
    if (!wrap || !todayHeader) return;

    const stickyCol = document.querySelector('#monthly-report-table th.col-habit');
    const stickyWidth = stickyCol ? stickyCol.offsetWidth : 120;
    const availableWidth = wrap.clientWidth - stickyWidth;
    const targetLeft =
      todayHeader.offsetLeft - stickyWidth - Math.max(0, (availableWidth - todayHeader.offsetWidth) / 2);

    wrap.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: smooth ? 'smooth' : 'auto'
    });
  }

  function setupReportTableInteractions() {
    const wrap = document.getElementById('table-scroll-wrap');
    const table = document.getElementById('monthly-report-table');
    if (!wrap || !table) return;

    let isPointerDown = false;
    let startX = 0;
    let startScrollLeft = 0;
    let didDrag = false;

    wrap.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return; // Touch usa rolagem nativa fluida
      if (e.button !== 0) return;
      isPointerDown = true;
      didDrag = false;
      startX = e.clientX;
      startScrollLeft = wrap.scrollLeft;
      wrap.classList.add('is-dragging');
    });

    window.addEventListener('pointermove', (e) => {
      if (!isPointerDown) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 5) didDrag = true;
      wrap.scrollLeft = startScrollLeft - dx;
    });

    window.addEventListener('pointerup', () => {
      if (!isPointerDown) return;
      isPointerDown = false;
      wrap.classList.remove('is-dragging');
    });

    // Delegação de evento única para todas as células (mais leve e rápida)
    table.addEventListener('click', (e) => {
      if (didDrag) {
        didDrag = false;
        return;
      }
      const btn = e.target.closest('.cell-btn');
      if (!btn) return;
      openCellDetail(btn.dataset.date, btn.dataset.habit);
    });
  }

  function openCellDetail(dateStr, habitKey) {
    const info = getHabitCellInfo(dateStr, habitKey);
    document.getElementById('cell-detail-title').textContent = info.label;
    document.getElementById('cell-detail-date').textContent =
      `${getRelativeDayLabel(dateStr)} — ${formatFullDisplayDate(dateStr)}`;

    document.getElementById('cell-detail-status-row').innerHTML =
      `<span class="status-badge status-${info.status}">${STATUS_LABELS[info.status]}</span>`;

    const freeBadge = document.getElementById('cell-detail-free-badge');
    freeBadge.classList.toggle('hidden', !info.isFree);

    document.getElementById('cell-detail-note').textContent =
      info.note ? info.note : 'Nenhuma observação registrada.';

    document.getElementById('btn-edit-cell-day').onclick = () => {
      closeModal('cell-detail-modal');
      switchTab('hoje');
      setActiveDate(dateStr);
      if (MEAL_ORDER.includes(habitKey)) {
        selectedMeal = habitKey;
        renderDiaryTab();
      }
    };

    openModal('cell-detail-modal');
  }

  // ========================
  // EXPORTAÇÃO WHATSAPP, PRINT PNG E CSV
  // ========================
  function getDatesForSelectedPeriod() {
    const today = getTodayStr();
    if (reportPeriod === 'today') {
      return {
        dates: [today],
        title: `Hoje (${formatFullDisplayDate(today)})`
      };
    }
    if (reportPeriod === '7days') {
      const dates = [];
      for (let i = 6; i >= 0; i--) {
        const dStr = addDays(today, -i);
        if (dStr >= profile.startDate) dates.push(dStr);
      }
      if (dates.length === 0) dates.push(today);
      return {
        dates,
        title: `Últimos 7 dias (${formatDisplayDate(dates[0])} a ${formatDisplayDate(dates[dates.length - 1])})`
      };
    }
    // Mês selecionado completo
    const daysInMonth = new Date(reportYear, reportMonth + 1, 0).getDate();
    const dates = [];
    for (let d = 1; d <= daysInMonth; d++) {
      dates.push(`${reportYear}-${String(reportMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return {
      dates,
      title: `${MONTH_NAMES[reportMonth]} / ${reportYear}`
    };
  }

  function buildExportTableHtml(datesSubset, showDayHeaderWithMonth) {
    const rows = [
      ...MEAL_ORDER.map((k) => ({ key: k, label: MEAL_LABELS[k] })),
      { key: 'water', label: `Água (${formatMl(profile.waterGoalMl)}ml)` },
      { key: 'exercise', label: 'Exercícios (≥30m)' }
    ];
    const today = getTodayStr();

    let html = '<table class="export-table"><thead><tr><th>HÁBITOS / DIAS</th>';
    datesSubset.forEach((dStr) => {
      const [, m, d] = dStr.split('-');
      html += `<th>${showDayHeaderWithMonth ? `${d}/${m}` : Number(d)}</th>`;
    });
    html += '</tr></thead><tbody>';

    rows.forEach((row) => {
      html += `<tr><td class="export-habit">${row.label}</td>`;
      datesSubset.forEach((dStr) => {
        if (dStr < profile.startDate || dStr > today) {
          html += `<td class="cell-off">-</td>`;
        } else {
          const info = getHabitCellInfo(dStr, row.key);
          html += `<td class="cell-${info.status}">${info.status}${info.isFree ? '*' : ''}</td>`;
        }
      });
      html += '</tr>';
    });

    html += '</tbody></table>';
    return html;
  }

  function renderExportCard(periodInfo) {
    const container = document.getElementById('export-card-container');
    const isFullMonth = reportPeriod === 'month';

    let tablesHtml = '';
    if (isFullMonth) {
      const firstHalf = periodInfo.dates.slice(0, 15);
      const secondHalf = periodInfo.dates.slice(15);
      tablesHtml += `
        <div class="export-table-block">
          <div class="export-block-label">1ª Quinzena (Dias 1 a 15)</div>
          ${buildExportTableHtml(firstHalf, false)}
        </div>
        <div class="export-table-block">
          <div class="export-block-label">2ª Quinzena (Dias 16 a ${periodInfo.dates.length})</div>
          ${buildExportTableHtml(secondHalf, false)}
        </div>
      `;
    } else {
      tablesHtml = `
        <div class="export-table-block">
          ${buildExportTableHtml(periodInfo.dates, true)}
        </div>
      `;
    }

    container.innerHTML = `
      <div class="export-header">
        <div>
          <h2 class="export-title">NutriCheck — Acompanhamento Clínico</h2>
          <div class="export-meta">
            <strong>Paciente:</strong> ${escapeHtml(profile.name)}
            ${profile.goal ? ` &bull; <strong>Objetivo:</strong> ${escapeHtml(profile.goal)}` : ''}
          </div>
          <div class="export-meta">
            <strong>Período:</strong> ${escapeHtml(periodInfo.title)} &bull;
            <strong>Meta de Água:</strong> ${formatMl(profile.waterGoalMl)} ml/dia
          </div>
        </div>
      </div>
      ${tablesHtml}
      <div class="export-footer">
        <span>Legenda: A = Acertou | PM = Pode Melhorar | E = Errou | NI = Não Informou | * = Refeição Livre Planejada</span>
        <span>Gerado em ${formatFullDisplayDate(getTodayStr())}</span>
      </div>
    `;
    return container;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildWhatsAppSummaryText(periodInfo) {
    const today = getTodayStr();
    let totalActive = 0;
    let totalA = 0;
    let waterSum = 0;
    let activeDaysCount = 0;
    let exerciseA = 0;
    const notesList = [];

    periodInfo.dates.forEach((dStr) => {
      if (dStr < profile.startDate || dStr > today) return;
      activeDaysCount++;
      const dayLog = getDayLog(dStr);
      waterSum += dayLog.waterMl;

      MEAL_ORDER.forEach((k) => {
        const m = dayLog.meals[k];
        totalActive++;
        if (m.status === 'A') totalA++;

        if (m.note || m.isPlannedFreeMeal || m.status === 'PM' || m.status === 'E') {
          if (m.note || m.isPlannedFreeMeal) {
            const tag = m.isPlannedFreeMeal ? ' [Refeição Livre Planejada]' : '';
            const noteTxt = m.note ? `: ${m.note}` : '';
            notesList.push(`• ${formatDisplayDate(dStr)} (${MEAL_SHORT_LABELS[k]} - ${m.status}${tag})${noteTxt}`);
          }
        }
      });

      const wStatus = getWaterStatus(dayLog.waterMl, profile.waterGoalMl);
      totalActive++;
      if (wStatus === 'A') totalA++;

      totalActive++;
      if (dayLog.exercise === 'A') {
        totalA++;
        exerciseA++;
      }
    });

    const adherence = totalActive > 0 ? Math.round((totalA / totalActive) * 100) : 0;
    const avgWater = activeDaysCount > 0 ? Math.round(waterSum / activeDaysCount) : 0;
    const streak = calculateStreak();

    const lines = [
      `*NutriCheck — Resumo de Acompanhamento*`,
      `Paciente: *${profile.name}*`,
      profile.goal ? `Objetivo: ${profile.goal}` : null,
      `Período: ${periodInfo.title}`,
      `Adesão (Acertos): *${adherence}%*`,
      `Sequência atual: *${streak} dia(s)*`,
      `Água (média): ${formatMl(avgWater)} ml / ${formatMl(profile.waterGoalMl)} ml`,
      `Exercícios (≥ 30 min): ${exerciseA} de ${activeDaysCount} dia(s)`
    ].filter(Boolean);

    if (notesList.length > 0) {
      lines.push('', '*Observações e Escapes:*', ...notesList);
    }

    return lines.join('\n');
  }

  async function handleShareWhatsApp() {
    const periodInfo = getDatesForSelectedPeriod();
    const summaryText = buildWhatsAppSummaryText(periodInfo);
    const sanitizedPhone = sanitizePhoneForWhatsApp(profile.nutritionistPhone);

    // Tenta gerar PNG com html2canvas
    let pngBlob = null;
    if (typeof window.html2canvas === 'function') {
      try {
        showToast('Gerando imagem do relatório...');
        const cardEl = renderExportCard(periodInfo);
        const canvas = await window.html2canvas(cardEl, {
          scale: 2,
          backgroundColor: '#FFFFFF',
          logging: false
        });
        pngBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      } catch {
        pngBlob = null;
      }
    }

    // 1. Tenta Web Share API com arquivo
    if (pngBlob && navigator.share && navigator.canShare) {
      const fileName = `nutricheck-${reportPeriod}-${getTodayStr()}.png`;
      const file = new File([pngBlob], fileName, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(summaryText).catch(() => {});
          }
          await navigator.share({
            files: [file],
            title: 'Relatório NutriCheck',
            text: summaryText
          });
          showToast('Resumo copiado para colar na legenda, se necessário.');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          // Continua para o fallback
        }
      }
    }

    // 2. Fallback: baixa PNG (se disponível) e abre WhatsApp
    if (pngBlob) {
      const url = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nutricheck-${reportPeriod}-${getTodayStr()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    const encoded = encodeURIComponent(summaryText);
    const waUrl = sanitizedPhone
      ? `https://wa.me/${sanitizedPhone}?text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;

    window.open(waUrl, '_blank', 'noopener,noreferrer');
    showToast(pngBlob ? 'Print baixado! Abrindo WhatsApp...' : 'Abrindo WhatsApp com resumo...');
  }

  function csvEscape(val) {
    const str = String(val ?? '');
    if (/[",;\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function handleDownloadCsv() {
    const daysInMonth = new Date(reportYear, reportMonth + 1, 0).getDate();
    const today = getTodayStr();
    const lines = [];

    lines.push(['Paciente', profile.name].map(csvEscape).join(','));
    lines.push(['Objetivo', profile.goal || '-'].map(csvEscape).join(','));
    lines.push(['Data', `${MONTH_NAMES[reportMonth]}/${reportYear}`].map(csvEscape).join(','));
    lines.push(['Legenda', 'A=Acertou | E=Errou | PM=Pode Melhorar | NI=Não Informou'].map(csvEscape).join(','));
    lines.push('');

    const header = ['HÁBITOS / DIAS'];
    for (let d = 1; d <= daysInMonth; d++) header.push(String(d));
    lines.push(header.map(csvEscape).join(','));

    const rows = [
      ...MEAL_ORDER.map((k) => ({ key: k, label: MEAL_LABELS[k] })),
      { key: 'water', label: `Ingestão de Água (${formatMl(profile.waterGoalMl)} ml)` },
      { key: 'exercise', label: 'Exercícios (>= 30 min)' }
    ];

    rows.forEach((row) => {
      const cols = [row.label];
      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${reportYear}-${String(reportMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (dStr < profile.startDate || dStr > today) {
          cols.push('-');
        } else {
          const info = getHabitCellInfo(dStr, row.key);
          cols.push(info.status);
        }
      }
      lines.push(cols.map(csvEscape).join(','));
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutricheck-${reportYear}-${String(reportMonth + 1).padStart(2, '0')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Planilha (.csv) baixada!');
  }

  // ========================
  // CONFIGURAÇÕES E BACKUP JSON
  // ========================
  function updateMealTimesPreview() {
    const tempTimes = {};
    MEAL_ORDER.forEach((k) => {
      tempTimes[k] = document.getElementById(`time-${k}`).value || DEFAULT_MEAL_TIMES[k];
    });
    MEAL_ORDER.forEach((k) => {
      const end = getMealEndTime(k, tempTimes);
      document.getElementById(`end-${k}`).textContent = `até ${end}`;
    });
  }

  function openSettingsModal() {
    document.getElementById('cfg-name').value = profile.name || '';
    document.getElementById('cfg-goal').value = profile.goal || '';
    document.getElementById('cfg-nutri').value = maskPhone(profile.nutritionistPhone || '');
    setupWaterChips('cfg-water-chips', 'cfg-water-custom-wrap', 'cfg-water-custom', profile.waterGoalMl || 2000);

    MEAL_ORDER.forEach((k) => {
      document.getElementById(`time-${k}`).value = profile.mealTimes[k] || DEFAULT_MEAL_TIMES[k];
    });
    updateMealTimesPreview();
    openModal('settings-modal');
  }

  function exportJsonBackup() {
    const payload = {
      version: 1,
      exportedAt: formatFullDisplayDate(getTodayStr()),
      profile,
      logs
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutricheck-backup-${getTodayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Backup (.json) exportado!');
  }

  function importJsonBackup(file) {
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data || !data.profile || !data.profile.name || typeof data.logs !== 'object') {
          showToast('Arquivo de backup inválido.');
          return;
        }
        showConfirm('Substituir os dados atuais pelos dados deste arquivo de backup?', () => {
          profile = data.profile;
          if (!profile.mealTimes) profile.mealTimes = { ...DEFAULT_MEAL_TIMES };
          logs = data.logs || {};
          saveProfile();
          saveLogs();
          closeModal('settings-modal');
          startApp();
          showToast('Dados restaurados com sucesso!');
        });
      } catch {
        showToast('Não foi possível ler o arquivo JSON.');
      }
    };
    reader.readAsText(file);
  }

  // ========================
  // NAVEGAÇÃO DE ABAS E SWIPE
  // ========================
  function getActiveTabName() {
    const active = document.querySelector('.bottom-nav-btn.active');
    return active ? active.dataset.tab : 'hoje';
  }

  function switchTab(tabName, direction = null) {
    const prevIdx = TAB_ORDER.indexOf(getActiveTabName());
    const nextIdx = TAB_ORDER.indexOf(tabName);
    const inferredDir =
      direction || (nextIdx > prevIdx ? 'right' : nextIdx < prevIdx ? 'left' : null);

    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const isTarget = panel.id === `tab-${tabName}`;
      panel.classList.remove('slide-from-right', 'slide-from-left');
      panel.classList.toggle('active', isTarget);
      if (isTarget && inferredDir) {
        panel.classList.add(inferredDir === 'right' ? 'slide-from-right' : 'slide-from-left');
      }
    });
    document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (tabName === 'relatorio') {
      renderReportTab();
    }
  }

  function setupSwipeTabNavigation() {
    const main = document.querySelector('.app-main');
    if (!main) return;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let ignoreSwipe = false;

    main.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) {
          ignoreSwipe = true;
          return;
        }
        const target = e.target;
        const modalOpen = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
        ignoreSwipe =
          modalOpen ||
          Boolean(target.closest('#table-scroll-wrap, input, textarea, select'));
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startTime = Date.now();
      },
      { passive: true }
    );

    main.addEventListener(
      'touchend',
      (e) => {
        if (ignoreSwipe || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        const dt = Date.now() - startTime;

        if (dt > 500 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) {
          return;
        }

        const currentIdx = TAB_ORDER.indexOf(getActiveTabName());
        if (dx < 0 && currentIdx < TAB_ORDER.length - 1) {
          switchTab(TAB_ORDER[currentIdx + 1], 'right');
        } else if (dx > 0 && currentIdx > 0) {
          switchTab(TAB_ORDER[currentIdx - 1], 'left');
        }
      },
      { passive: true }
    );
  }

  function parseExerciseTokens(note) {
    return (note || '')
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  // ========================
  // EVENTOS GLOBAIS
  // ========================
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Navegação de datas
    document.getElementById('btn-prev-day').addEventListener('click', () => {
      setActiveDate(addDays(selectedDate, -1));
    });
    document.getElementById('btn-next-day').addEventListener('click', () => {
      setActiveDate(addDays(selectedDate, 1));
    });
    document.getElementById('native-date-input').addEventListener('change', (e) => {
      if (e.target.value) setActiveDate(e.target.value);
    });
    document.getElementById('btn-back-today').addEventListener('click', () => {
      setActiveDate(getTodayStr());
    });
    document.getElementById('btn-fill-yesterday').addEventListener('click', () => {
      setActiveDate(addDays(getTodayStr(), -1));
    });
    document.getElementById('btn-late-night-ceia').addEventListener('click', () => {
      setActiveDate(addDays(getTodayStr(), -1));
      selectedMeal = 'ceia';
      renderDiaryTab();
    });

    // Marcar dia todo como Segui 100%
    document.getElementById('btn-mark-all-perfect').addEventListener('click', () => {
      showConfirm(
        `Marcar todas as 5 refeições, água (${formatMl(profile.waterGoalMl)} ml) e exercício como Segui 100% em ${formatDisplayDate(selectedDate)}?`,
        () => {
          const day = ensureDayLog(selectedDate);
          MEAL_ORDER.forEach((k) => {
            day.meals[k].status = 'A';
            day.meals[k].isPlannedFreeMeal = false;
          });
          day.waterMl = profile.waterGoalMl;
          day.exercise = 'A';
          saveLogs();
          renderDiaryTab();
          showToast('Dia marcado como 100%!');
        }
      );
    });

    // Botões de status da refeição (tocar no ativo volta para NI)
    document.querySelectorAll('#meal-status-buttons .status-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clicked = btn.dataset.status;
        const day = ensureDayLog(selectedDate);
        const meal = day.meals[selectedMeal];
        meal.status = meal.status === clicked ? 'NI' : clicked;
        if (meal.status === 'A' || meal.status === 'NI') {
          meal.isPlannedFreeMeal = false;
        }
        saveLogs();
        checkYesterdayAlert();
        renderDiaryTab();
      });
    });

    // Toggle Refeição Livre Planejada
    document.getElementById('btn-free-meal').addEventListener('click', () => {
      const day = ensureDayLog(selectedDate);
      const meal = day.meals[selectedMeal];
      meal.isPlannedFreeMeal = !meal.isPlannedFreeMeal;
      saveLogs();
      renderDiaryTab();
    });

    // Observação da refeição
    document.getElementById('meal-note').addEventListener('input', (e) => {
      const day = ensureDayLog(selectedDate);
      day.meals[selectedMeal].note = e.target.value;
      saveLogs();
    });

    // Controles de Água
    document.querySelectorAll('.water-btn, .water-btn-ghost').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.dataset.delta, 10);
        const day = ensureDayLog(selectedDate);
        day.waterMl = Math.max(0, Number(day.waterMl || 0) + delta);
        saveLogs();
        checkYesterdayAlert();
        renderDiaryTab();
      });
    });

    document.getElementById('btn-water-complete').addEventListener('click', () => {
      const day = ensureDayLog(selectedDate);
      day.waterMl = Math.max(Number(day.waterMl || 0), profile.waterGoalMl || 2000);
      saveLogs();
      checkYesterdayAlert();
      renderDiaryTab();
      showToast('Meta de água completada!');
    });

    // Botões de Exercício
    document.querySelectorAll('#exercise-status-buttons .status-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clicked = btn.dataset.exercise;
        const day = ensureDayLog(selectedDate);
        day.exercise = day.exercise === clicked ? 'NI' : clicked;
        if (day.exercise === 'E' || day.exercise === 'NI') {
          day.exerciseNote = '';
        }
        saveLogs();
        checkYesterdayAlert();
        renderDiaryTab();
      });
    });

    document.getElementById('exercise-note').addEventListener('input', (e) => {
      const day = ensureDayLog(selectedDate);
      day.exerciseNote = e.target.value;
      saveLogs();
      const tokens = parseExerciseTokens(day.exerciseNote);
      document.querySelectorAll('#exercise-quick-chips .mini-chip').forEach((chip) => {
        const isActive = tokens.some(
          (t) => t.toLowerCase() === chip.dataset.exLabel.toLowerCase()
        );
        chip.classList.toggle('active', isActive);
      });
    });

    document.querySelectorAll('#exercise-quick-chips .mini-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const day = ensureDayLog(selectedDate);
        const label = chip.dataset.exLabel;
        const tokens = parseExerciseTokens(day.exerciseNote);
        const existingIdx = tokens.findIndex(
          (t) => t.toLowerCase() === label.toLowerCase()
        );
        if (existingIdx >= 0) {
          tokens.splice(existingIdx, 1);
        } else {
          tokens.push(label);
        }
        day.exerciseNote = tokens.join(' + ');
        saveLogs();
        renderDiaryTab();
      });
    });

    setupSwipeTabNavigation();

    // Minha Dieta (Texto)
    document.getElementById('diet-text-input').addEventListener('input', (e) => {
      const indicator = document.getElementById('diet-save-indicator');
      indicator.textContent = 'Salvando...';
      clearTimeout(dietSaveTimer);
      dietSaveTimer = setTimeout(() => {
        profile.dietText = e.target.value;
        saveProfile();
        indicator.textContent = 'Salvo';
      }, 300);
    });

    // Minha Dieta (Foto com compressão Canvas)
    document.getElementById('diet-photo-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        showToast('Comprimindo imagem...');
        const base64 = await compressImageToBase64(file, 1000, 0.75);
        profile.dietImageBase64 = base64;
        if (saveProfile()) {
          renderDietTab();
          showToast('Foto do cardápio salva!');
        }
      } catch {
        showToast('Não foi possível processar esta imagem.');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('btn-remove-diet-photo').addEventListener('click', () => {
      profile.dietImageBase64 = '';
      saveProfile();
      renderDietTab();
      showToast('Foto removida.');
    });

    document.getElementById('diet-photo-preview').addEventListener('click', () => {
      if (!profile.dietImageBase64) return;
      document.getElementById('image-zoom-target').src = profile.dietImageBase64;
      openModal('image-zoom-modal');
    });

    // Relatório: navegação de mês
    document.getElementById('btn-prev-month').addEventListener('click', () => {
      reportMonth--;
      if (reportMonth < 0) {
        reportMonth = 11;
        reportYear--;
      }
      renderReportTab();
    });

    document.getElementById('btn-next-month').addEventListener('click', () => {
      reportMonth++;
      if (reportMonth > 11) {
        reportMonth = 0;
        reportYear++;
      }
      renderReportTab();
    });

    // Relatório: seletor de período
    document.querySelectorAll('#report-period-selector .period-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#report-period-selector .period-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        reportPeriod = btn.dataset.period;
      });
    });

    document.getElementById('btn-share-whatsapp').addEventListener('click', handleShareWhatsApp);
    document.getElementById('btn-download-csv').addEventListener('click', handleDownloadCsv);
    document.getElementById('btn-scroll-today').addEventListener('click', () => scrollTableToToday(true));
    setupReportTableInteractions();

    // Configurações
    document.getElementById('btn-open-settings').addEventListener('click', openSettingsModal);
    document.getElementById('cfg-nutri').addEventListener('input', (e) => {
      e.target.value = maskPhone(e.target.value);
    });
    MEAL_ORDER.forEach((k) => {
      document.getElementById(`time-${k}`).addEventListener('input', updateMealTimesPreview);
    });

    document.getElementById('settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('cfg-name').value.trim();
      if (!name) {
        showToast('O nome não pode ficar vazio.');
        return;
      }
      profile.name = name;
      profile.goal = document.getElementById('cfg-goal').value.trim();
      profile.waterGoalMl = getSelectedWaterGoal('cfg-water-chips', 'cfg-water-custom');
      profile.nutritionistPhone = document.getElementById('cfg-nutri').value.trim();
      MEAL_ORDER.forEach((k) => {
        profile.mealTimes[k] = document.getElementById(`time-${k}`).value || DEFAULT_MEAL_TIMES[k];
      });
      saveProfile();
      closeModal('settings-modal');
      renderHeader();
      renderDiaryTab();
      renderReportTab();
      showToast('Configurações salvas!');
    });

    // Backup JSON
    document.getElementById('btn-export-json').addEventListener('click', exportJsonBackup);
    document.getElementById('import-json-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importJsonBackup(file);
      e.target.value = '';
    });

    // Fechar modais
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Modal de confirmação
    document.getElementById('btn-confirm-cancel').addEventListener('click', () => {
      confirmCallback = null;
      closeModal('confirm-modal');
    });
    document.getElementById('btn-confirm-ok').addEventListener('click', () => {
      const cb = confirmCallback;
      confirmCallback = null;
      closeModal('confirm-modal');
      if (typeof cb === 'function') cb();
    });
  }

  // ========================
  // INSTALAÇÃO PWA & SERVICE WORKER
  // ========================
  function isStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function isIosDevice() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  function updateInstallUi() {
    const banner = document.getElementById('pwa-install-banner');
    const settingsBtn = document.getElementById('btn-install-pwa-settings');
    const iosHint = document.getElementById('ios-install-hint');
    const installedMsg = document.getElementById('pwa-already-installed');
    if (!banner || !settingsBtn) return;

    if (isStandaloneMode()) {
      banner.classList.add('hidden');
      settingsBtn.classList.add('hidden');
      if (iosHint) iosHint.classList.add('hidden');
      if (installedMsg) installedMsg.classList.remove('hidden');
      return;
    }

    if (deferredInstallPrompt) {
      const dismissed = sessionStorage.getItem('nutricheck_install_dismissed') === '1';
      banner.classList.toggle('hidden', dismissed);
      settingsBtn.classList.remove('hidden');
      if (iosHint) iosHint.classList.add('hidden');
      if (installedMsg) installedMsg.classList.add('hidden');
    } else if (isIosDevice()) {
      banner.classList.add('hidden');
      settingsBtn.classList.add('hidden');
      if (iosHint) iosHint.classList.remove('hidden');
      if (installedMsg) installedMsg.classList.add('hidden');
    } else {
      banner.classList.add('hidden');
      settingsBtn.classList.add('hidden');
      if (iosHint) iosHint.classList.add('hidden');
      if (installedMsg) installedMsg.classList.remove('hidden');
    }
  }

  async function triggerPwaInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    updateInstallUi();
    if (outcome === 'accepted') {
      showToast('NutriCheck instalado na tela inicial!');
    }
  }

  function setupPwaInstallEvents() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateInstallUi();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      updateInstallUi();
      showToast('NutriCheck instalado!');
    });

    const btnBanner = document.getElementById('btn-install-pwa');
    const btnSettings = document.getElementById('btn-install-pwa-settings');
    const btnDismiss = document.getElementById('btn-dismiss-install');

    if (btnBanner) btnBanner.addEventListener('click', triggerPwaInstall);
    if (btnSettings) btnSettings.addEventListener('click', triggerPwaInstall);
    if (btnDismiss) {
      btnDismiss.addEventListener('click', () => {
        sessionStorage.setItem('nutricheck_install_dismissed', '1');
        document.getElementById('pwa-install-banner').classList.add('hidden');
      });
    }

    updateInstallUi();
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('./sw.js', { updateViaCache: 'none' })
          .then((reg) => {
            reg.update().catch(() => {});
          })
          .catch(() => {
            // Registro silencioso caso esteja em ambiente sem suporte
          });
      });
    }
  }

  // ========================
  // BOOTSTRAP
  // ========================
  document.addEventListener('DOMContentLoaded', () => {
    registerServiceWorker();
    setupPwaInstallEvents();
    loadStorage();
    bindEvents();

    if (!profile) {
      initOnboarding();
    } else {
      startApp();
    }
  });
})();
