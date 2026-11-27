// البسّام PWA — منطق التطبيق الكامل وإدارة الحالة والتخزين المحلي

const STORAGE_KEY = 'al_bassam_state_v1';

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const defaultState = {
  darkMode: false,
  quran: {
    dailyGoalPages: 2,
    currentPage: 1,
    bookmarkedPage: 1
  },
  salawatGoal: 100,
  tasbihItems: JSON.parse(JSON.stringify(DEFAULT_TASBIH_LIST)),
  selectedTasbihId: 't1',
  reminders: {
    morningEnabled: true,
    morningTime: '06:30',
    eveningEnabled: true,
    eveningTime: '17:30',
    quranEnabled: true,
    quranTime: '20:30',
    periodicEnabled: true,
    soundEnabled: true,
    lastTriggered: {}
  },
  days: {}
};

let appState = loadState();
let activeAdhkarCat = 'morning';
let deferredInstallPrompt = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return ensureTodayRecord(JSON.parse(JSON.stringify(defaultState)));
    const parsed = JSON.parse(raw);
    const merged = {
      ...defaultState,
      ...parsed,
      quran: { ...defaultState.quran, ...(parsed.quran || {}) },
      reminders: { ...defaultState.reminders, ...(parsed.reminders || {}) },
      days: parsed.days || {}
    };
    if (!merged.tasbihItems || !merged.tasbihItems.length) {
      merged.tasbihItems = JSON.parse(JSON.stringify(DEFAULT_TASBIH_LIST));
    }
    return ensureTodayRecord(merged);
  } catch (e) {
    return ensureTodayRecord(JSON.parse(JSON.stringify(defaultState)));
  }
}

function ensureTodayRecord(state) {
  const today = getTodayKey();
  if (!state.days[today]) {
    state.days[today] = {
      morningDone: false,
      eveningDone: false,
      quranDone: false,
      pagesReadToday: 0,
      visitedPages: [],
      salawatCount: 0,
      tasbihCounts: {},
      adhkarProgress: {}
    };
  }
  return state;
}

function saveState() {
  appState = ensureTodayRecord(appState);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
}

function todayData() {
  appState = ensureTodayRecord(appState);
  return appState.days[getTodayKey()];
}

// ==================== التهيئة عند التشغيل ====================
document.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  renderDatesAndDailyMessage();
  initAdhkarCategories();
  renderTasbihDropdown();
  loadSettingsIntoUI();
  renderQuranPage(appState.quran.currentPage);
  refreshAllUI();
  registerServiceWorker();
  startReminderEngine();
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const banner = document.getElementById('installBanner');
  if (banner) banner.classList.add('visible');
});

document.getElementById('installBtn')?.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  document.getElementById('installBanner')?.classList.remove('visible');
});

// ==================== المظهر والتنقل ====================
function applyTheme() {
  document.body.classList.toggle('dark-mode', !!appState.darkMode);
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = appState.darkMode ? '☀️' : '🌙';
}

function toggleDarkMode() {
  appState.darkMode = !appState.darkMode;
  saveState();
  applyTheme();
}

document.getElementById('themeToggleBtn')?.addEventListener('click', toggleDarkMode);

function switchView(viewName) {
  document.querySelectorAll('.view-section').forEach((sec) => sec.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.remove('active'));

  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');

  const navBtn = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (navBtn) navBtn.classList.add('active');

  if (viewName === 'progress') renderProgressDashboard();
  if (viewName === 'adhkar') renderAdhkarList();
  refreshAllUI();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

function playGentleChime() {
  if (!appState.reminders.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch (e) {}
}

function triggerHaptic() {
  if (navigator.vibrate) navigator.vibrate(18);
}

// ==================== التاريخ والرسالة اليومية ====================
function renderDatesAndDailyMessage() {
  const now = new Date();
  try {
    const hijriFormatter = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    document.getElementById('hijriDate').textContent = hijriFormatter.format(now);
  } catch (e) {
    document.getElementById('hijriDate').textContent = 'التقويم الهجري';
  }

  const gregFormatter = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  document.getElementById('gregorianDate').textContent = gregFormatter.format(now);

  const dayIndex = Math.floor(now.getTime() / (1000 * 60 * 60 * 24)) % DAILY_MESSAGES.length;
  document.getElementById('dailyMessageBox').textContent = DAILY_MESSAGES[dayIndex];
}

// ==================== ورد القرآن الكريم ====================
function updateWirdGoal() {
  const val = parseInt(document.getElementById('wirdGoalSelect').value, 10) || 2;
  appState.quran.dailyGoalPages = val;
  saveState();
  refreshAllUI();
  showToast('تم تحديث مقدار الورد اليومي');
}

function getGoalLabel(pages) {
  if (pages === 1) return 'صفحة واحدة';
  if (pages === 2) return 'صفحتان';
  if (pages === 10) return '10 صفحات (نصف جزء)';
  if (pages === 20) return '20 صفحة (جزء كامل)';
  return `${pages} صفحات`;
}

async function renderQuranPage(pageNum) {
  const safePage = Math.max(1, Math.min(604, parseInt(pageNum, 10) || 1));
  appState.quran.currentPage = safePage;

  const td = todayData();
  if (!td.visitedPages.includes(safePage)) {
    td.visitedPages.push(safePage);
    td.pagesReadToday = td.visitedPages.length;
    if (td.pagesReadToday >= appState.quran.dailyGoalPages) {
      td.quranDone = true;
    }
  }
  saveState();

  document.getElementById('mushafPageNumber').textContent = `صفحة ${safePage}`;
  document.getElementById('pageJumpInput').value = safePage;
  const contentEl = document.getElementById('mushafContent');
  const surahEl = document.getElementById('mushafSurahName');
  const bismillahEl = document.getElementById('mushafBismillah');

  // Check built-in offline verified pages first
  if (OFFLINE_QURAN_PAGES[safePage]) {
    const pData = OFFLINE_QURAN_PAGES[safePage];
    surahEl.textContent = pData.surah;
    bismillahEl.style.display = pData.bismillah ? 'block' : 'none';
    contentEl.innerHTML = pData.ayahs
      .map((a) => `${a.text} <span class="ayah-num">${a.num}</span>`)
      .join(' ');
    refreshAllUI();
    return;
  }

  contentEl.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:24px 0;">جارٍ جلب نص الصفحة الموثق من المصحف...</div>';
  bismillahEl.style.display = 'none';

  try {
    const res = await fetch(`https://api.alquran.cloud/v1/page/${safePage}/quran-uthmani`);
    const json = await res.json();
    if (json && json.code === 200 && json.data && Array.isArray(json.data.ayahs)) {
      const ayahs = json.data.ayahs;
      const firstSurah = ayahs[0]?.surah?.name || 'القرآن الكريم';
      surahEl.textContent = firstSurah;
      contentEl.innerHTML = ayahs
        .map((a) => `${a.text} <span class="ayah-num">${a.numberInSurah}</span>`)
        .join(' ');
    } else {
      throw new Error('Offline');
    }
  } catch (err) {
    surahEl.textContent = `صفحة ${safePage}`;
    contentEl.innerHTML = `
      <div style="text-align:center;font-family:'Tajawal',sans-serif;font-size:0.95rem;line-height:1.8;padding:12px;">
        أنت الآن في وضع عدم الاتصال بالإنترنت، وهذه الصفحة لم تُحفظ محليًا بعد.<br/>
        الصفحات المتوفرة دون إنترنت حاليًا: <strong>1، 2، 602، 603، 604</strong>، وأي صفحة تفتحها أثناء الاتصال تُحفظ تلقائيًا.<br/>
        يمكنك متابعة القراءة من مصحفك الورقي ثم الضغط على «تسجيل إتمام الورد اليومي».
      </div>
    `;
  }
  refreshAllUI();
}

function changeQuranPage(delta) {
  renderQuranPage(appState.quran.currentPage + delta);
}

function jumpToQuranPage() {
  const val = parseInt(document.getElementById('pageJumpInput').value, 10);
  if (val >= 1 && val <= 604) {
    renderQuranPage(val);
  } else {
    showToast('أدخل رقم صفحة صحيح بين 1 و 604');
  }
}

function saveBookmark() {
  appState.quran.bookmarkedPage = appState.quran.currentPage;
  saveState();
  refreshAllUI();
  showToast(`تم حفظ موضع القراءة عند صفحة ${appState.quran.bookmarkedPage}`);
}

function markWirdCompleted() {
  const td = todayData();
  td.quranDone = true;
  if (td.pagesReadToday < appState.quran.dailyGoalPages) {
    td.pagesReadToday = appState.quran.dailyGoalPages;
  }
  saveState();
  playGentleChime();
  triggerHaptic();
  refreshAllUI();
  showToast('تقبّل الله طاعتك! تم تسجيل إتمام ورد القرآن اليوم.');
}

// ==================== قسم الأذكار ====================
function initAdhkarCategories() {
  const wrap = document.getElementById('adhkarCategoryPills');
  if (!wrap) return;
  wrap.innerHTML = ADHKAR_CATEGORIES.map(
    (cat) => `
      <button class="cat-pill ${cat.id === activeAdhkarCat ? 'active' : ''}" onclick="selectAdhkarCat('${cat.id}')">
        ${cat.icon} ${cat.title}
      </button>
    `
  ).join('');
  renderAdhkarList();
}

function openAdhkarCategory(catId) {
  activeAdhkarCat = catId;
  switchView('adhkar');
  initAdhkarCategories();
}

function selectAdhkarCat(catId) {
  activeAdhkarCat = catId;
  initAdhkarCategories();
}

function renderAdhkarList() {
  const container = document.getElementById('adhkarListContainer');
  if (!container) return;
  const category = ADHKAR_CATEGORIES.find((c) => c.id === activeAdhkarCat) || ADHKAR_CATEGORIES[0];
  const td = todayData();

  container.innerHTML = category.items
    .map((item) => {
      const doneCount = td.adhkarProgress[item.id] || 0;
      const remaining = Math.max(0, item.count - doneCount);
      const isDone = remaining === 0;
      return `
        <div class="dhikr-card ${isDone ? 'completed' : ''}">
          <div class="dhikr-text">${item.text}</div>
          <div class="dhikr-source">📚 ${item.source}</div>
          <div class="dhikr-footer">
            <button class="count-tap-btn" onclick="tapDhikr('${category.id}', '${item.id}', ${item.count})">
              <span>${isDone ? 'تم بحمد الله ✓' : 'اضغط للتكرار'}</span>
              <span style="background:rgba(255,255,255,0.2);padding:2px 10px;border-radius:99px;">
                ${isDone ? `${item.count}/${item.count}` : `المتبقي: ${remaining}`}
              </span>
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function tapDhikr(catId, itemId, targetCount) {
  const td = todayData();
  const current = td.adhkarProgress[itemId] || 0;
  if (current < targetCount) {
    td.adhkarProgress[itemId] = current + 1;
    triggerHaptic();
    if (td.adhkarProgress[itemId] === targetCount) {
      playGentleChime();
    }
  }

  // Check if morning or evening category is fully completed
  const cat = ADHKAR_CATEGORIES.find((c) => c.id === catId);
  if (cat && (catId === 'morning' || catId === 'evening')) {
    const allDone = cat.items.every((it) => (td.adhkarProgress[it.id] || 0) >= it.count);
    if (allDone) {
      if (catId === 'morning' && !td.morningDone) {
        td.morningDone = true;
        showToast('أتممت أذكار الصباح، حفظك الله بحفظه.');
      }
      if (catId === 'evening' && !td.eveningDone) {
        td.eveningDone = true;
        showToast('أتممت أذكار المساء، أمسيت في حفظ الله.');
      }
    }
  }

  saveState();
  renderAdhkarList();
  refreshAllUI();
}

function resetCurrentCategory() {
  const td = todayData();
  const cat = ADHKAR_CATEGORIES.find((c) => c.id === activeAdhkarCat);
  if (!cat) return;
  cat.items.forEach((it) => {
    delete td.adhkarProgress[it.id];
  });
  if (activeAdhkarCat === 'morning') td.morningDone = false;
  if (activeAdhkarCat === 'evening') td.eveningDone = false;
  saveState();
  renderAdhkarList();
  refreshAllUI();
  showToast(`تمت إعادة ضبط ${cat.title}`);
}

// ==================== قسم الصلاة على النبي ﷺ ====================
function incrementSalawat() {
  const td = todayData();
  td.salawatCount += 1;
  triggerHaptic();
  if (td.salawatCount === appState.salawatGoal) {
    playGentleChime();
    showToast(`ما شاء الله! بلغت هدفك الاختياري (${appState.salawatGoal}) في الصلاة على النبي ﷺ.`);
  }
  saveState();
  refreshAllUI();
}

function quickSalawat() {
  incrementSalawat();
  showToast(`اللهم صلِّ وسلم على نبينا محمد ﷺ (${todayData().salawatCount})`);
}

function resetSalawatToday() {
  todayData().salawatCount = 0;
  saveState();
  refreshAllUI();
  showToast('تم تصفير عداد الصلاة على النبي ﷺ لليوم');
}

function changeSalawatGoal() {
  const input = prompt('أدخل الهدف الاختياري اليومي للصلاة على النبي ﷺ:', String(appState.salawatGoal));
  const num = parseInt(input, 10);
  if (num && num > 0) {
    appState.salawatGoal = num;
    saveState();
    refreshAllUI();
    showToast(`تم تحديث الهدف الاختياري إلى ${num}`);
  }
}

// ==================== قسم الاستغفار والتسبيح ====================
function renderTasbihDropdown() {
  const sel = document.getElementById('tasbihSelect');
  if (!sel) return;
  sel.innerHTML = appState.tasbihItems
    .map((item) => `<option value="${item.id}" ${item.id === appState.selectedTasbihId ? 'selected' : ''}>${item.text} (الهدف: ${item.target})</option>`)
    .join('');
}

function selectTasbihItem() {
  appState.selectedTasbihId = document.getElementById('tasbihSelect').value;
  saveState();
  refreshAllUI();
}

function incrementTasbih() {
  const td = todayData();
  const id = appState.selectedTasbihId;
  td.tasbihCounts[id] = (td.tasbihCounts[id] || 0) + 1;
  triggerHaptic();

  const item = appState.tasbihItems.find((x) => x.id === id);
  if (item && td.tasbihCounts[id] === item.target) {
    playGentleChime();
    showToast(`أتممت ${item.target} مرة من «${item.text}»`);
  }
  saveState();
  refreshAllUI();
}

function resetSelectedTasbih() {
  const td = todayData();
  td.tasbihCounts[appState.selectedTasbihId] = 0;
  saveState();
  refreshAllUI();
  showToast('تم تصفير العداد الحالي');
}

function addCustomTasbih() {
  const textInput = document.getElementById('customDhikrInput');
  const targetInput = document.getElementById('customDhikrTarget');
  const text = textInput.value.trim();
  const target = parseInt(targetInput.value, 10) || 33;
  if (!text) {
    showToast('اكتب الذكر أولًا لإضافته');
    return;
  }
  const newId = 'custom_' + Date.now();
  appState.tasbihItems.push({ id: newId, text, target });
  appState.selectedTasbihId = newId;
  textInput.value = '';
  saveState();
  renderTasbihDropdown();
  refreshAllUI();
  showToast('تمت إضافة الذكر المفضل بنجاح');
}

function getTotalTasbihToday() {
  const counts = todayData().tasbihCounts || {};
  return Object.values(counts).reduce((acc, v) => acc + (Number(v) || 0), 0);
}

// ==================== تحديث الواجهة ولوحة الإنجاز ====================
function computeCommitmentRate(daysBack) {
  let completed = 0;
  const now = new Date();
  for (let i = 0; i < daysBack; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (appState.days[key]?.quranDone) completed++;
  }
  return Math.round((completed / daysBack) * 100);
}

function refreshAllUI() {
  const td = todayData();
  const goalPages = appState.quran.dailyGoalPages;
  const pct = Math.min(100, Math.round((td.pagesReadToday / goalPages) * 100));

  // Home
  document.getElementById('heroSalawatBadge').textContent = td.salawatCount;
  document.getElementById('homeWirdGoalText').textContent = getGoalLabel(goalPages);
  document.getElementById('homeLastPageText').textContent = `صفحة ${appState.quran.bookmarkedPage}`;
  document.getElementById('homeWirdProgressBar').style.width = `${td.quranDone ? 100 : pct}%`;

  const badge = document.getElementById('homeWirdStatusBadge');
  if (td.quranDone) {
    badge.textContent = 'تم الإتمام ✓';
    badge.className = 'badge-done';
  } else {
    badge.textContent = `${td.pagesReadToday}/${goalPages} صفحات`;
    badge.className = 'badge-pending';
  }

  document.getElementById('shortMorningStatus').textContent = td.morningDone ? 'تمت بحمد الله ✓' : 'ابدأ يومك بذكر الله';
  document.getElementById('shortEveningStatus').textContent = td.eveningDone ? 'تمت بحمد الله ✓' : 'حصن المساء الهادئ';
  document.getElementById('shortSalawatCount').textContent = `اليوم: ${td.salawatCount} مرة`;

  const totalTasbih = getTotalTasbihToday();
  document.getElementById('shortTasbihCount').textContent = `اليوم: ${totalTasbih} تسبيحة`;

  const adhkarDoneCount = (td.morningDone ? 1 : 0) + (td.eveningDone ? 1 : 0);
  document.getElementById('sumAdhkar').textContent = `${adhkarDoneCount}/2`;
  document.getElementById('sumSalawat').textContent = td.salawatCount;
  document.getElementById('sumTasbih').textContent = totalTasbih;

  // Quran section
  document.getElementById('wirdGoalSelect').value = String(goalPages);
  document.getElementById('pagesReadTodayText').textContent = td.pagesReadToday;
  document.getElementById('wirdTargetPagesText').textContent = goalPages;
  document.getElementById('quranCommitmentRate').textContent = `التزام الشهر: ${computeCommitmentRate(30)}%`;

  // Salawat section
  document.getElementById('salawatBigCount').textContent = td.salawatCount;
  document.getElementById('salawatGoalDisplay').textContent = appState.salawatGoal;
  const salPct = Math.min(100, Math.round((td.salawatCount / appState.salawatGoal) * 100));
  document.getElementById('salawatProgressBar').style.width = `${salPct}%`;

  // Tasbih section
  const activeItem = appState.tasbihItems.find((x) => x.id === appState.selectedTasbihId) || appState.tasbihItems[0];
  if (activeItem) {
    document.getElementById('activeTasbihPhrase').textContent = activeItem.text;
    document.getElementById('tasbihBigCount').textContent = td.tasbihCounts[activeItem.id] || 0;
    document.getElementById('tasbihTargetSub').textContent = `الهدف الاختياري: ${activeItem.target}`;
  }
}

function renderProgressDashboard() {
  const td = todayData();
  const totalTasbih = getTotalTasbihToday();

  const checklistHTML = `
    <div class="history-item">
      <span>🌅 أذكار الصباح</span>
      <span class="${td.morningDone ? 'badge-done' : 'badge-pending'}">${td.morningDone ? 'تمت بحمد الله ✓' : 'لم تُتم بعد'}</span>
    </div>
    <div class="history-item">
      <span>🌙 أذكار المساء</span>
      <span class="${td.eveningDone ? 'badge-done' : 'badge-pending'}">${td.eveningDone ? 'تمت بحمد الله ✓' : 'لم تُتم بعد'}</span>
    </div>
    <div class="history-item">
      <span>📖 ورد القرآن الكريم</span>
      <span class="${td.quranDone ? 'badge-done' : 'badge-pending'}">${td.quranDone ? 'تم إتمام الورد ✓' : `${td.pagesReadToday}/${appState.quran.dailyGoalPages} صفحات`}</span>
    </div>
    <div class="history-item">
      <span>🤍 الصلاة على النبي ﷺ</span>
      <strong>${td.salawatCount} مرة</strong>
    </div>
    <div class="history-item">
      <span>🌿 الاستغفار والتسبيح</span>
      <strong>${totalTasbih} مرة</strong>
    </div>
  `;
  document.getElementById('todayChecklist').innerHTML = checklistHTML;

  document.getElementById('weekCommitmentStat').textContent = `${computeCommitmentRate(7)}%`;
  document.getElementById('monthCommitmentStat').textContent = `${computeCommitmentRate(30)}%`;

  // Previous 7 days history
  const histContainer = document.getElementById('historyListContainer');
  const keys = Object.keys(appState.days).sort().reverse().slice(0, 7);
  if (!keys.length) {
    histContainer.innerHTML = '<div style="color:var(--text-muted);font-size:0.86rem;">لا يوجد سجل سابق بعد.</div>';
    return;
  }

  histContainer.innerHTML = keys
    .map((k) => {
      const d = appState.days[k];
      const tasbihSum = Object.values(d.tasbihCounts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      return `
        <div class="history-item">
          <div>
            <strong>${k === getTodayKey() ? 'اليوم' : k}</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);">
              القرآن: ${d.quranDone ? '✓' : '—'} | الصباح: ${d.morningDone ? '✓' : '—'} | المساء: ${d.eveningDone ? '✓' : '—'}
            </div>
          </div>
          <div style="text-align:left;font-size:0.8rem;">
            <div>ﷺ ${d.salawatCount || 0}</div>
            <div style="color:var(--text-muted);">📿 ${tasbihSum}</div>
          </div>
        </div>
      `;
    })
    .join('');
}

// ==================== نظام التذكيرات والإشعارات ====================
function loadSettingsIntoUI() {
  const r = appState.reminders;
  document.getElementById('toggleMorning').checked = r.morningEnabled;
  document.getElementById('timeMorning').value = r.morningTime;
  document.getElementById('toggleEvening').checked = r.eveningEnabled;
  document.getElementById('timeEvening').value = r.eveningTime;
  document.getElementById('toggleQuran').checked = r.quranEnabled;
  document.getElementById('timeQuran').value = r.quranTime;
  document.getElementById('togglePeriodic').checked = r.periodicEnabled;
  document.getElementById('toggleSound').checked = r.soundEnabled;
  updatePermissionLabel();
}

function saveReminderSettings() {
  const r = appState.reminders;
  r.morningEnabled = document.getElementById('toggleMorning').checked;
  r.morningTime = document.getElementById('timeMorning').value || '06:30';
  r.eveningEnabled = document.getElementById('toggleEvening').checked;
  r.eveningTime = document.getElementById('timeEvening').value || '17:30';
  r.quranEnabled = document.getElementById('toggleQuran').checked;
  r.quranTime = document.getElementById('timeQuran').value || '20:30';
  r.periodicEnabled = document.getElementById('togglePeriodic').checked;
  r.soundEnabled = document.getElementById('toggleSound').checked;
  saveState();
  showToast('تم حفظ إعدادات التذكير');
}

function updatePermissionLabel() {
  const el = document.getElementById('notifPermissionStatus');
  if (!el) return;
  if (!('Notification' in window)) {
    el.textContent = 'المتصفح الحالي لا يدعم إشعارات النظام، ستعمل التنبيهات اللطيفة داخل التطبيق.';
  } else if (Notification.permission === 'granted') {
    el.textContent = 'حالة الإذن: مفعّل بنجاح ✓';
  } else if (Notification.permission === 'denied') {
    el.textContent = 'حالة الإذن: مرفوض من إعدادات المتصفح.';
  } else {
    el.textContent = 'حالة الإذن: بانتظار التفعيل.';
  }
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    showToast('هذا المتصفح لا يدعم إشعارات النظام');
    return;
  }
  const perm = await Notification.requestPermission();
  updatePermissionLabel();
  if (perm === 'granted') {
    dispatchGentleNotification('البسّام', 'تم تفعيل التذكيرات الإيمانية اللطيفة بنجاح.');
  }
}

function dispatchGentleNotification(title, body) {
  playGentleChime();
  showToast(body);
  if ('Notification' in window && Notification.permission === 'granted') {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.showNotification(title, {
          body,
          icon: './icons/icon-192.png',
          badge: './icons/icon-192.png',
          dir: 'rtl',
          lang: 'ar'
        });
      });
    } else {
      new Notification(title, { body, icon: './icons/icon-192.png' });
    }
  }
}

function sendTestNotification() {
  dispatchGentleNotification('البسّام — تذكير لطيف', 'صلِّ على النبي ﷺ — ألا بذكر الله تطمئن القلوب.');
}

function startReminderEngine() {
  setInterval(() => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const currentHM = `${hh}:${mm}`;
    const today = getTodayKey();
    const r = appState.reminders;
    if (!r.lastTriggered) r.lastTriggered = {};

    if (r.morningEnabled && r.morningTime === currentHM && r.lastTriggered.morning !== today) {
      r.lastTriggered.morning = today;
      saveState();
      dispatchGentleNotification('البسّام — أذكار الصباح', 'لا تنسَ أذكار الصباح، ابدأ يومك بذكر الله.');
    }

    if (r.eveningEnabled && r.eveningTime === currentHM && r.lastTriggered.evening !== today) {
      r.lastTriggered.evening = today;
      saveState();
      dispatchGentleNotification('البسّام — أذكار المساء', 'ألا بذكر الله تطمئن القلوب — حان وقت أذكار المساء.');
    }

    if (r.quranEnabled && r.quranTime === currentHM && r.lastTriggered.quran !== today) {
      r.lastTriggered.quran = today;
      saveState();
      dispatchGentleNotification('البسّام — ورد القرآن', 'صفحات قليلة تفصلك عن إتمام وردك اليوم.');
    }

    // Gentle reminder every 2 hours at minute 00
    if (r.periodicEnabled && mm === '00' && now.getHours() % 2 === 0 && now.getHours() >= 8 && now.getHours() <= 22) {
      const slotKey = `${today}_${hh}`;
      if (r.lastTriggered.periodic !== slotKey) {
        r.lastTriggered.periodic = slotKey;
        saveState();
        dispatchGentleNotification('البسّام', 'صلِّ على النبي ﷺ — واستغفر الله العظيم.');
      }
    }
  }, 20000);
}
