// Senior-Friendly Arabic Convoy Report Creator — Main Controller (100% On-Device Storage)

(function () {
  let savedDefaults = null;
  let currentReport = null;
  let activeStep = 1;
  let saveTimer = null;
  let deferredInstallPrompt = null;
  let pendingConfirmCallback = null;
  let latestRenderedCanvases = null;
  let lastFocusedDoctorIdx = 0;

  const SCALE_ORDER = ['normal', 'large', 'xlarge'];
  const SCALE_LABELS = {
    normal: '🔍 الخط: عادي',
    large: '🔍 الخط: كبير',
    xlarge: '🔍 الخط: كبير جداً'
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg, duration = 2800) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function askConfirm(title, msg, yesLabel, onYes) {
    $('modal-confirm-title').textContent = title;
    $('modal-confirm-msg').textContent = msg;
    $('btn-modal-yes').textContent = yesLabel || 'نعم، تأكيد';
    pendingConfirmCallback = onYes;
    $('modal-confirm').classList.remove('hidden');
  }

  function applyUiScale(scale) {
    const valid = SCALE_ORDER.includes(scale) ? scale : 'large';
    document.documentElement.setAttribute('data-scale', valid);
    $('btn-font-scale').textContent = SCALE_LABELS[valid];
  }

  // Register Service Worker for offline PWA support
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Capture Android/Chrome install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('install-card').classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    $('install-card').classList.add('hidden');
    showToast('✓ تم تثبيت التطبيق على الشاشة الرئيسية بنجاح');
  });

  function checkStandaloneMode() {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true ||
      localStorage.getItem('hideInstallBanner') === '1';
    if (isStandalone) {
      $('install-card').classList.add('hidden');
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Refresh <datalist> autocomplete options & user-saved quick-pick chips
  function renderSavedDataSuggestions() {
    if (!savedDefaults) return;

    const fillDatalist = (id, items) => {
      const dl = $(id);
      if (!dl) return;
      dl.innerHTML = '';
      (items || []).forEach((val) => {
        const opt = document.createElement('option');
        opt.value = val;
        dl.appendChild(opt);
      });
    };

    fillDatalist('dl-locations', savedDefaults.locations);
    fillDatalist('dl-specialties', savedDefaults.specialties);
    fillDatalist('dl-doctors', savedDefaults.doctors);
    fillDatalist('dl-coordinators', savedDefaults.savedCoordinators);

    // 1. Saved Locations Chips
    const locWrap = $('saved-locations-wrap');
    locWrap.innerHTML = '';
    (savedDefaults.locations || []).forEach((loc) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.innerHTML = `<span>📍 ${escapeHtml(loc)}</span><span class="chip-remove" data-remove="1" title="حذف من جهازي">✕</span>`;
      chip.addEventListener('click', async (ev) => {
        if (ev.target.dataset.remove) {
          ev.stopPropagation();
          savedDefaults.locations = savedDefaults.locations.filter((x) => x !== loc);
          await window.ReportDB.saveDefaults(savedDefaults);
          renderSavedDataSuggestions();
          showToast('تم إزالة المكان من المحفوظات');
          return;
        }
        $('inp-location').value = loc;
        if (currentReport) {
          currentReport.location = loc;
          scheduleAutoSave();
        }
      });
      locWrap.appendChild(chip);
    });

    // 2. Saved Spiritual Phrase Chips
    const spWrap = $('saved-spiritual-chips');
    spWrap.innerHTML = '';
    (savedDefaults.spiritualPhrases || []).forEach((phrase) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.innerHTML = `<span>＋ ${escapeHtml(phrase)}</span><span class="chip-remove" data-remove="1" title="حذف من الجمل المحفوظة">✕</span>`;
      chip.addEventListener('click', async (ev) => {
        if (ev.target.dataset.remove) {
          ev.stopPropagation();
          savedDefaults.spiritualPhrases = savedDefaults.spiritualPhrases.filter((x) => x !== phrase);
          await window.ReportDB.saveDefaults(savedDefaults);
          renderSavedDataSuggestions();
          showToast('تم حذف الجملة من المحفوظات');
          return;
        }
        if (!currentReport) return;
        const emptyIdx = currentReport.spiritualPoints.findIndex((p) => !p.trim());
        if (emptyIdx !== -1) {
          currentReport.spiritualPoints[emptyIdx] = phrase;
        } else {
          currentReport.spiritualPoints.push(phrase);
        }
        renderSpiritualRows();
        scheduleAutoSave();
        showToast('✓ تمت إضافة النقطة');
      });
      spWrap.appendChild(chip);
    });

    // 3. Saved Doctor Names Chips
    const docSection = $('saved-doctors-section');
    const docWrap = $('saved-doctors-chips');
    docWrap.innerHTML = '';
    const doctors = savedDefaults.doctors || [];
    docSection.classList.toggle('hidden', doctors.length === 0);

    doctors.forEach((docName) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.innerHTML = `<span>👨‍⚕️ ${escapeHtml(docName)}</span><span class="chip-remove" data-remove="1" title="حذف الاسم من جهازي">✕</span>`;
      chip.addEventListener('click', async (ev) => {
        if (ev.target.dataset.remove) {
          ev.stopPropagation();
          savedDefaults.doctors = savedDefaults.doctors.filter((x) => x !== docName);
          await window.ReportDB.saveDefaults(savedDefaults);
          renderSavedDataSuggestions();
          showToast('تم حذف اسم الطبيب من جهازك');
          return;
        }
        if (!currentReport || !Array.isArray(currentReport.specialties)) return;
        // Fill into an empty doctor field first, or into the last focused doctor row
        let targetIdx = currentReport.specialties.findIndex((s) => !(s.doctor || '').trim());
        if (targetIdx === -1) {
          targetIdx = Math.min(lastFocusedDoctorIdx, currentReport.specialties.length - 1);
        }
        if (targetIdx >= 0 && currentReport.specialties[targetIdx]) {
          currentReport.specialties[targetIdx].doctor = docName;
          renderSpecialtyRows();
          scheduleAutoSave();
          showToast(`✓ تم اختيار «${docName}» للتخصص رقم ${targetIdx + 1}`);
        }
      });
      docWrap.appendChild(chip);
    });

    // 4. Saved Coordinator Names Chips
    const coordWrap = $('saved-coordinators-wrap');
    coordWrap.innerHTML = '';
    (savedDefaults.savedCoordinators || []).forEach((coord) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.innerHTML = `<span>👤 ${escapeHtml(coord)}</span><span class="chip-remove" data-remove="1" title="حذف الاسم من جهازي">✕</span>`;
      chip.addEventListener('click', async (ev) => {
        if (ev.target.dataset.remove) {
          ev.stopPropagation();
          savedDefaults.savedCoordinators = savedDefaults.savedCoordinators.filter((x) => x !== coord);
          if (savedDefaults.coordinatorName === coord) {
            savedDefaults.coordinatorName = savedDefaults.savedCoordinators[0] || '';
          }
          await window.ReportDB.saveDefaults(savedDefaults);
          renderSavedDataSuggestions();
          showToast('تم حذف اسم المسؤول من جهازك');
          return;
        }
        $('inp-coord-name').value = coord;
        if (currentReport) {
          currentReport.coordinatorName = coord;
          scheduleAutoSave();
        }
      });
      coordWrap.appendChild(chip);
    });
  }

  // ==================== HOME SCREEN ====================
  async function showHomeScreen() {
    if (currentReport) {
      await window.ReportDB.saveReport(currentReport);
    }
    currentReport = null;
    latestRenderedCanvases = null;

    $('view-editor').classList.add('hidden');
    $('view-home').classList.remove('hidden');
    $('btn-back-home').classList.add('hidden');
    $('autosave-status').classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    await renderSavedReportsList();
  }

  async function renderSavedReportsList() {
    const reports = await window.ReportDB.getAllReports();
    const container = $('reports-list-container');
    container.innerHTML = '';

    if (reports.length === 0) {
      container.innerHTML = `
        <div class="card" style="text-align: center; color: var(--text-muted);">
          لا توجد تقارير محفوظة على جهازك حالياً.<br/>اضغط على <strong>«إنشاء تقرير قافلة جديد»</strong> بالأعلى للبدء.
        </div>`;
      return;
    }

    reports.forEach((rep) => {
      const med = window.ReportRenderer.computeMedicalSummary(rep);
      const photoCount = (rep.photos || []).length;
      const dateStr = new Date(rep.updatedAt || Date.now()).toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });

      const title = (rep.convoySubtitle || rep.mainTitle || 'تقرير بدون عنوان').replace(/:$/, '');
      const locText = rep.location ? `📍 ${rep.location} • ` : '';
      const checkupText = med.total !== null ? `${window.ReportRenderer.formatCheckupPhrase(med.total)} • ` : '';

      const card = document.createElement('div');
      card.className = 'report-item-card';
      card.innerHTML = `
        <h3 class="report-item-title">${escapeHtml(title)}</h3>
        <p class="report-item-sub">${escapeHtml(locText)}${escapeHtml(checkupText)}${photoCount} صور • آخر تعديل: ${escapeHtml(dateStr)}</p>
        <div class="report-item-actions">
          <button type="button" class="btn btn-primary btn-sm" data-open="${rep.id}" style="flex: 2;">
            ✏️ فتح وتعديل
          </button>
          <button type="button" class="btn btn-outline btn-sm" data-preview="${rep.id}" style="flex: 1.5;">
            👁️ معاينة / تصدير
          </button>
          <button type="button" class="btn btn-subtle btn-sm" data-dup="${rep.id}">
            📋 نسخ
          </button>
          <button type="button" class="btn btn-danger-soft btn-sm" data-del="${rep.id}">
            🗑️ حذف
          </button>
        </div>
      `;

      card.querySelector(`[data-open="${rep.id}"]`).addEventListener('click', () => openReportEditor(rep, 1));
      card.querySelector(`[data-preview="${rep.id}"]`).addEventListener('click', () => openReportEditor(rep, 3));
      card.querySelector(`[data-dup="${rep.id}"]`).addEventListener('click', async () => {
        const copy = JSON.parse(JSON.stringify(rep));
        copy.id = 'rep_' + Date.now();
        copy.createdAt = Date.now();
        copy.updatedAt = Date.now();
        copy.convoySubtitle = (copy.convoySubtitle || '') + ' (نسخة)';
        await window.ReportDB.saveReport(copy);
        showToast('✓ تم نسخ التقرير على جهازك');
        await renderSavedReportsList();
      });
      card.querySelector(`[data-del="${rep.id}"]`).addEventListener('click', () => {
        askConfirm(
          'حذف التقرير',
          `هل أنت متأكد من حذف «${title}» من جهازك؟`,
          'نعم، حذف التقرير',
          async () => {
            await window.ReportDB.deleteReportById(rep.id);
            showToast('تم حذف التقرير');
            await renderSavedReportsList();
          }
        );
      });

      container.appendChild(card);
    });
  }

  // ==================== REPORT EDITOR ====================
  async function openReportEditor(report, initialStep = 1) {
    currentReport = report;
    await window.ReportDB.saveReport(currentReport);

    $('view-home').classList.add('hidden');
    $('view-editor').classList.remove('hidden');
    $('btn-back-home').classList.remove('hidden');
    $('autosave-status').classList.remove('hidden');

    populateEditorFields();
    renderSavedDataSuggestions();
    switchStep(initialStep);
  }

  function scheduleAutoSave() {
    if (!currentReport) return;
    $('autosave-status').textContent = '⏳ جاري الحفظ...';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (!currentReport) return;
      await window.ReportDB.saveReport(currentReport);
      $('autosave-status').textContent = '✓ محفوظ على جهازك';
    }, 350);
  }

  function switchStep(step) {
    activeStep = step;
    [1, 2, 3].forEach((s) => {
      $(`step-${s}`).classList.toggle('hidden', s !== step);
      $(`tab-step-${s}`).classList.toggle('active', s === step);
    });
    updatePhotoCountBadge();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (step === 2) {
      renderPhotosList();
    } else if (step === 3) {
      refreshLivePreview();
    }
  }

  function updatePhotoCountBadge() {
    const n = currentReport ? (currentReport.photos || []).length : 0;
    $('photo-count-tab').textContent = String(n);
  }

  function populateEditorFields() {
    if (!currentReport) return;

    $('inp-main-title').value = currentReport.mainTitle || '';
    $('inp-subtitle').value = currentReport.convoySubtitle || '';
    $('inp-location').value = currentReport.location || '';

    // Spiritual
    $('chk-include-spiritual').checked = currentReport.includeSpiritual !== false;
    $('spiritual-body').classList.toggle('hidden', currentReport.includeSpiritual === false);
    renderSpiritualRows();

    // Medical
    $('chk-include-medical').checked = currentReport.includeMedical !== false;
    $('medical-body').classList.toggle('hidden', currentReport.includeMedical === false);
    $('inp-manual-total').value = currentReport.manualTotalCheckups || '';
    $('inp-fallback-total').value = currentReport.manualTotalCheckups || '';
    updateMedicalModeUI();
    renderSpecialtyRows();
    renderMedicalExtraNotes();
    refreshMedicalTotalBanner();

    // Custom Optional Section
    updateCustomSectionUI();
    $('inp-custom-title').value = currentReport.customSectionTitle || '';
    $('inp-custom-content').value = currentReport.customSectionContent || '';

    // Coordinator
    $('chk-include-coord').checked = currentReport.includeCoordinator !== false;
    $('coord-body').classList.toggle('hidden', currentReport.includeCoordinator === false);
    $('inp-coord-label').value = currentReport.coordinatorLabel || '';
    $('inp-coord-name').value = currentReport.coordinatorName || '';

    updatePhotoCountBadge();
  }

  // ----- Spiritual Rows -----
  function renderSpiritualRows() {
    const container = $('spiritual-rows-container');
    container.innerHTML = '';

    if (!Array.isArray(currentReport.spiritualPoints) || currentReport.spiritualPoints.length === 0) {
      currentReport.spiritualPoints = [''];
    }

    currentReport.spiritualPoints.forEach((point, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div class="row-top-bar">
          <span class="row-badge">نقطة رقم ${idx + 1}</span>
          <div style="display: flex; gap: 6px;">
            <button type="button" class="btn btn-subtle btn-sm" data-save-phrase="${idx}" style="min-height: 36px; padding: 4px 10px; font-size: 0.78rem;">
              ⭐ حفظ كجملة متكررة
            </button>
            <button type="button" class="btn btn-danger-soft btn-sm" data-del-sp="${idx}" style="min-height: 36px; padding: 4px 10px; font-size: 0.8rem;">
              🗑️ حذف
            </button>
          </div>
        </div>
        <input type="text" class="input-lg" value="${escapeHtml(point)}" placeholder="اكتب النقطة هنا..." />
      `;

      const inp = row.querySelector('input');
      inp.addEventListener('input', () => {
        currentReport.spiritualPoints[idx] = inp.value;
        scheduleAutoSave();
      });

      row.querySelector(`[data-save-phrase="${idx}"]`).addEventListener('click', async () => {
        const val = (currentReport.spiritualPoints[idx] || '').trim();
        if (!val) {
          showToast('اكتب الجملة أولاً قبل حفظها');
          return;
        }
        savedDefaults.spiritualPhrases = window.ReportDB.addUniqueItem(
          savedDefaults.spiritualPhrases,
          val,
          25
        );
        await window.ReportDB.saveDefaults(savedDefaults);
        renderSavedDataSuggestions();
        showToast('✓ تم حفظ الجملة على جهازك للاستخدام السريع');
      });

      row.querySelector(`[data-del-sp="${idx}"]`).addEventListener('click', () => {
        currentReport.spiritualPoints.splice(idx, 1);
        renderSpiritualRows();
        scheduleAutoSave();
      });

      container.appendChild(row);
    });
  }

  // ----- Medical Specialties & Auto-Total -----
  function updateMedicalModeUI() {
    const isDetailed = currentReport.medicalMode !== 'total_only';
    $('btn-med-detailed').classList.toggle('active', isDetailed);
    $('btn-med-total-only').classList.toggle('active', !isDetailed);
    $('med-detailed-panel').classList.toggle('hidden', !isDetailed);
    $('med-total-only-panel').classList.toggle('hidden', isDetailed);
  }

  function refreshMedicalTotalBanner() {
    if (!currentReport) return;
    const { parseArabicInt, formatCheckupPhrase } = window.ReportRenderer;

    let sum = 0;
    let hasAnySpecialtyNumber = false;
    (currentReport.specialties || []).forEach((sp) => {
      const n = parseArabicInt(sp.count);
      if (n !== null) {
        sum += n;
        hasAnySpecialtyNumber = true;
      }
    });

    const hasAnySpecialtyText = (currentReport.specialties || []).some(
      (sp) => (sp.specialty || '').trim() || (sp.doctor || '').trim()
    );

    $('fallback-total-box').classList.toggle('hidden', hasAnySpecialtyNumber || !hasAnySpecialtyText);

    if (hasAnySpecialtyNumber) {
      $('auto-total-display').textContent = formatCheckupPhrase(sum);
    } else {
      const manual = parseArabicInt(currentReport.manualTotalCheckups);
      $('auto-total-display').textContent =
        manual !== null ? `${formatCheckupPhrase(manual)} (إدخال يدوي)` : '0 كشف';
    }
  }

  function renderSpecialtyRows() {
    const container = $('specialties-rows-container');
    container.innerHTML = '';

    if (!Array.isArray(currentReport.specialties) || currentReport.specialties.length === 0) {
      currentReport.specialties = [{ id: 'sp_' + Date.now(), specialty: '', doctor: '', count: '' }];
    }

    currentReport.specialties.forEach((sp, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div class="row-top-bar">
          <span class="row-badge">التخصص رقم ${idx + 1}</span>
          <button type="button" class="btn btn-danger-soft btn-sm" data-del-spec="${idx}" style="min-height: 36px; padding: 4px 10px; font-size: 0.8rem;">
            🗑️ حذف التخصص
          </button>
        </div>
        <div class="specialty-grid">
          <div>
            <label class="field-label" style="font-size: 0.86rem;">التخصص:</label>
            <input type="text" list="dl-specialties" class="input-lg inp-spec-name" value="${escapeHtml(sp.specialty)}" placeholder="مثال: باطني" />
          </div>
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px; margin-bottom: 6px;">
              <label class="field-label" style="font-size: 0.86rem; margin-bottom: 0;">اسم الطبيب (اختياري):</label>
              <button type="button" class="btn btn-subtle btn-sm" data-save-doc="${idx}" style="min-height: 32px; padding: 2px 8px; font-size: 0.76rem;">
                ⭐ حفظ الاسم
              </button>
            </div>
            <input type="text" list="dl-doctors" class="input-lg inp-spec-doc" value="${escapeHtml(sp.doctor)}" placeholder="اكتب اسم الطبيب..." />
          </div>
        </div>
        <div class="specialty-count-row">
          <label class="field-label" style="margin: 0; white-space: nowrap; font-size: 0.9rem;">عدد الكشوفات:</label>
          <input type="text" inputmode="numeric" class="input-lg inp-spec-count" value="${escapeHtml(sp.count)}" placeholder="مثال: 25" style="max-width: 160px; font-weight: 800;" />
        </div>
      `;

      const inpName = row.querySelector('.inp-spec-name');
      const inpDoc = row.querySelector('.inp-spec-doc');
      const inpCount = row.querySelector('.inp-spec-count');

      inpName.addEventListener('input', () => {
        currentReport.specialties[idx].specialty = inpName.value;
        scheduleAutoSave();
      });
      inpDoc.addEventListener('focus', () => {
        lastFocusedDoctorIdx = idx;
      });
      inpDoc.addEventListener('input', () => {
        currentReport.specialties[idx].doctor = inpDoc.value;
        scheduleAutoSave();
      });
      inpCount.addEventListener('input', () => {
        currentReport.specialties[idx].count = inpCount.value;
        refreshMedicalTotalBanner();
        scheduleAutoSave();
      });

      row.querySelector(`[data-save-doc="${idx}"]`).addEventListener('click', async () => {
        const docVal = (currentReport.specialties[idx].doctor || '').trim();
        if (!docVal) {
          showToast('اكتب اسم الطبيب أولاً لحفظه على جهازك');
          return;
        }
        savedDefaults.doctors = window.ReportDB.addUniqueItem(savedDefaults.doctors, docVal, 30);
        const specVal = (currentReport.specialties[idx].specialty || '').trim();
        if (specVal) {
          savedDefaults.specialties = window.ReportDB.addUniqueItem(savedDefaults.specialties, specVal, 25);
        }
        await window.ReportDB.saveDefaults(savedDefaults);
        renderSavedDataSuggestions();
        showToast(`✓ تم حفظ «${docVal}» على جهازك فقط`);
      });

      row.querySelector(`[data-del-spec="${idx}"]`).addEventListener('click', () => {
        currentReport.specialties.splice(idx, 1);
        renderSpecialtyRows();
        refreshMedicalTotalBanner();
        scheduleAutoSave();
      });

      container.appendChild(row);
    });
  }

  function renderMedicalExtraNotes() {
    const container = $('medical-extra-notes-container');
    container.innerHTML = '';
    (currentReport.medicalExtraNotes || []).forEach((note, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div class="row-top-bar">
          <span class="row-badge">ملاحظة طبية إضافية ${idx + 1}</span>
          <button type="button" class="btn btn-danger-soft btn-sm" style="min-height: 34px; padding: 4px 10px; font-size: 0.8rem;">🗑️ حذف</button>
        </div>
        <input type="text" class="input-lg" value="${escapeHtml(note)}" placeholder="اكتب الملاحظة الإضافية هنا..." />
      `;
      const inp = row.querySelector('input');
      inp.addEventListener('input', () => {
        currentReport.medicalExtraNotes[idx] = inp.value;
        scheduleAutoSave();
      });
      row.querySelector('button').addEventListener('click', () => {
        currentReport.medicalExtraNotes.splice(idx, 1);
        renderMedicalExtraNotes();
        scheduleAutoSave();
      });
      container.appendChild(row);
    });
  }

  // ----- Optional Custom Section -----
  function updateCustomSectionUI() {
    const enabled = Boolean(currentReport.includeCustomSection);
    $('custom-section-collapsed').classList.toggle('hidden', enabled);
    $('custom-section-expanded').classList.toggle('hidden', !enabled);

    const isBullets = currentReport.customSectionStyle !== 'paragraph';
    $('btn-custom-bullets').classList.toggle('active', isBullets);
    $('btn-custom-para').classList.toggle('active', !isBullets);
  }

  // ==================== STEP 2: PHOTOS MANAGER ====================
  function renderPhotosList() {
    const container = $('photos-list-container');
    container.innerHTML = '';
    const photos = currentReport.photos || [];
    $('btn-pick-more').classList.toggle('hidden', photos.length === 0);

    if (photos.length === 0) {
      container.innerHTML = `
        <div class="card" style="text-align: center; color: var(--text-muted);">
          لم يتم إضافة صور بعد.<br/>اضغط على الزر الأخضر بالأعلى لاختيار صور القافلة من هاتفك (أو يمكنك المتابعة بدون صور).
        </div>`;
      return;
    }

    photos.forEach((ph, idx) => {
      const mode = ph.sizeMode || 'small';
      const card = document.createElement('div');
      card.className = 'photo-card';
      card.innerHTML = `
        <div class="photo-card-top">
          <img src="${ph.dataUrl}" alt="صورة ${idx + 1}" class="photo-thumb" />
          <div class="photo-meta">
            <div class="photo-title">صورة رقم ${idx + 1} من ${photos.length}</div>
            <div style="font-size: 0.84rem; color: var(--text-muted);">
              اختر حجم الصورة داخل التقرير:
            </div>
          </div>
        </div>

        <div class="size-toggle-group">
          <button type="button" class="size-btn ${mode === 'small' ? 'active' : ''}" data-size="small">
            صغيرة (٣ بالصف)
          </button>
          <button type="button" class="size-btn ${mode === 'medium' ? 'active' : ''}" data-size="medium">
            متوسطة (٢ بالصف)
          </button>
          <button type="button" class="size-btn ${mode === 'full' ? 'active' : ''}" data-size="full">
            كبيرة (عرض كامل)
          </button>
        </div>

        <div class="photo-actions-row">
          <button type="button" class="btn btn-subtle btn-sm" data-move="up" ${idx === 0 ? 'disabled style="opacity:0.45;"' : ''}>
            ⬆️ تقديم
          </button>
          <button type="button" class="btn btn-subtle btn-sm" data-move="down" ${idx === photos.length - 1 ? 'disabled style="opacity:0.45;"' : ''}>
            ⬇️ تأخير
          </button>
          <button type="button" class="btn btn-danger-soft btn-sm" data-remove="1">
            🗑️ حذف
          </button>
        </div>
      `;

      card.querySelectorAll('[data-size]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ph.sizeMode = btn.dataset.size;
          renderPhotosList();
          scheduleAutoSave();
        });
      });

      card.querySelector('[data-move="up"]').addEventListener('click', () => {
        if (idx === 0) return;
        const tmp = photos[idx - 1];
        photos[idx - 1] = photos[idx];
        photos[idx] = tmp;
        renderPhotosList();
        scheduleAutoSave();
      });

      card.querySelector('[data-move="down"]').addEventListener('click', () => {
        if (idx >= photos.length - 1) return;
        const tmp = photos[idx + 1];
        photos[idx + 1] = photos[idx];
        photos[idx] = tmp;
        renderPhotosList();
        scheduleAutoSave();
      });

      card.querySelector('[data-remove]').addEventListener('click', () => {
        askConfirm(
          'حذف الصورة',
          `هل تريد إزالة الصورة رقم ${idx + 1} من التقرير؟`,
          'نعم، حذف الصورة',
          () => {
            photos.splice(idx, 1);
            updatePhotoCountBadge();
            renderPhotosList();
            scheduleAutoSave();
            showToast('تم حذف الصورة');
          }
        );
      });

      container.appendChild(card);
    });
  }

  async function handlePickedFiles(fileList) {
    if (!fileList || fileList.length === 0 || !currentReport) return;
    showToast(`⏳ جاري تجهيز ${fileList.length} صور...`, 4000);

    let added = 0;
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const processed = await window.ReportRenderer.processUploadedPhoto(file);
        currentReport.photos.push(processed);
        added += 1;
      } catch (_) {
        // Ignore unreadable image
      }
    }

    updatePhotoCountBadge();
    renderPhotosList();
    scheduleAutoSave();
    if (added > 0) {
      showToast(`✓ تمت إضافة ${added} صور وترتيبها تلقائياً`);
    }
  }

  // ==================== STEP 3: LIVE PREVIEW & EXPORT ====================
  async function refreshLivePreview() {
    if (!currentReport) return;
    const container = $('preview-pages-container');
    const loading = $('preview-loading');
    container.innerHTML = '';
    loading.classList.remove('hidden');

    try {
      const canvases = await window.ReportRenderer.renderReportToCanvases(currentReport);
      latestRenderedCanvases = canvases;
      loading.classList.add('hidden');

      canvases.forEach((canvas, idx) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'preview-page-box';
        const label = document.createElement('div');
        label.className = 'preview-page-label';
        label.textContent = `صفحة ${idx + 1} من ${canvases.length}`;
        canvas.className = 'preview-canvas';
        wrapper.appendChild(label);
        wrapper.appendChild(canvas);
        container.appendChild(wrapper);
      });
    } catch (err) {
      loading.textContent = 'حدث خطأ أثناء تجهيز المعاينة.';
      console.error(err);
    }
  }

  function buildExportFilename(ext) {
    const rawBase =
      (currentReport?.convoySubtitle || '').replace(/:$/, '').trim() ||
      (currentReport?.mainTitle || '').trim() ||
      'تقرير_قافلة';
    const loc = (currentReport?.location || '').trim();
    const combined = loc ? `${rawBase}_${loc}` : rawBase;
    const safe = combined
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 70);
    return `${safe || 'تقرير_قافلة'}.${ext}`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function shareOrDownloadBlob(blob, filename, mimeType, preferShare = false) {
    if (preferShare && navigator.share && navigator.canShare) {
      try {
        const file = new File([blob], filename, { type: mimeType });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: filename,
            text: (currentReport?.mainTitle || 'تقرير القافلة').trim(),
            files: [file]
          });
          showToast('✓ تمت المشاركة بنجاح');
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownload(blob, filename);
    showToast(
      preferShare
        ? 'تم حفظ الملف على جهازك — يمكنك إرساله الآن عبر واتساب'
        : `✓ تم حفظ الملف: ${filename}`,
      3600
    );
  }

  async function exportDocx(preferShare) {
    if (!currentReport) return;
    showToast('⏳ جاري تجهيز ملف Word (.docx)...', 4000);
    try {
      await window.ReportDB.saveReport(currentReport);
      const blob = await window.DocxBuilder.buildDocxBlobFromReport(currentReport);
      const filename = buildExportFilename('docx');
      await shareOrDownloadBlob(
        blob,
        filename,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        preferShare
      );
    } catch (err) {
      console.error(err);
      showToast('تعذر إنشاء ملف Word، حاول مرة أخرى');
    }
  }

  async function exportPdf(preferShare) {
    if (!currentReport) return;
    showToast('⏳ جاري تجهيز ملف PDF...', 4000);
    try {
      await window.ReportDB.saveReport(currentReport);
      const canvases =
        latestRenderedCanvases ||
        (await window.ReportRenderer.renderReportToCanvases(currentReport));
      const blob = window.PdfBuilder.buildPdfFromCanvases(canvases);
      const filename = buildExportFilename('pdf');
      await shareOrDownloadBlob(blob, filename, 'application/pdf', preferShare);
    } catch (err) {
      console.error(err);
      showToast('تعذر إنشاء ملف PDF، حاول مرة أخرى');
    }
  }

  // ==================== WIRE UP EVENT LISTENERS ====================
  function bindEvents() {
    // Font size scaler
    $('btn-font-scale').addEventListener('click', async () => {
      const cur = document.documentElement.getAttribute('data-scale') || 'large';
      const next = SCALE_ORDER[(SCALE_ORDER.indexOf(cur) + 1) % SCALE_ORDER.length];
      applyUiScale(next);
      if (savedDefaults) {
        savedDefaults.uiScale = next;
        await window.ReportDB.saveDefaults(savedDefaults);
      }
    });

    // Back to Home
    $('btn-back-home').addEventListener('click', showHomeScreen);

    // Install PWA buttons
    $('btn-install-pwa').addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
      } else {
        $('modal-install-help').classList.remove('hidden');
      }
    });
    $('btn-hide-install').addEventListener('click', () => {
      localStorage.setItem('hideInstallBanner', '1');
      $('install-card').classList.add('hidden');
    });
    $('btn-close-install-help').addEventListener('click', () => {
      $('modal-install-help').classList.add('hidden');
    });

    // Modal confirm buttons
    $('btn-modal-cancel').addEventListener('click', () => {
      pendingConfirmCallback = null;
      $('modal-confirm').classList.add('hidden');
    });
    $('btn-modal-yes').addEventListener('click', async () => {
      const cb = pendingConfirmCallback;
      pendingConfirmCallback = null;
      $('modal-confirm').classList.add('hidden');
      if (cb) await cb();
    });

    // Home screen buttons
    $('btn-new-report').addEventListener('click', async () => {
      savedDefaults = await window.ReportDB.getSavedDefaults();
      const blank = window.ReportDB.createBlankReport(savedDefaults);
      await openReportEditor(blank, 1);
    });

    $('btn-load-sample').addEventListener('click', async () => {
      savedDefaults = await window.ReportDB.getSavedDefaults();
      const sample = window.ReportDB.createGenericSampleReport(savedDefaults);
      await openReportEditor(sample, 3);
      showToast('✓ تم فتح نموذج توضيحي — يمكنك معاينته أو تعديله أو حفظه');
    });

    $('btn-clear-device-data').addEventListener('click', () => {
      askConfirm(
        'مسح البيانات من هذا الجهاز',
        'هل أنت متأكد من مسح جميع التقارير والأسماء والأماكن المحفوظة محلياً على هذا الجهاز؟',
        'نعم، مسح الكل',
        async () => {
          await window.ReportDB.clearAllLocalData();
          savedDefaults = await window.ReportDB.getSavedDefaults();
          await renderSavedReportsList();
          showToast('✓ تم مسح جميع البيانات المحفوظة من هذا الجهاز');
        }
      );
    });

    // Step Tabs
    [1, 2, 3].forEach((s) => {
      $(`tab-step-${s}`).addEventListener('click', () => switchStep(s));
    });
    $('btn-goto-step-2').addEventListener('click', () => switchStep(2));
    $('btn-back-step-1').addEventListener('click', () => switchStep(1));
    $('btn-goto-step-3').addEventListener('click', () => switchStep(3));
    $('btn-edit-text-jump').addEventListener('click', () => switchStep(1));
    $('btn-edit-photos-jump').addEventListener('click', () => switchStep(2));

    // Step 1 Text Inputs
    $('inp-main-title').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.mainTitle = e.target.value;
      scheduleAutoSave();
    });
    $('inp-subtitle').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.convoySubtitle = e.target.value;
      scheduleAutoSave();
    });
    $('inp-location').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.location = e.target.value;
      scheduleAutoSave();
    });

    // Explicit Save Location Button (local device only)
    $('btn-save-location').addEventListener('click', async () => {
      const val = ($('inp-location').value || '').trim();
      if (!val) {
        showToast('اكتب اسم المكان أولاً لحفظه على جهازك');
        return;
      }
      savedDefaults.locations = window.ReportDB.addUniqueItem(savedDefaults.locations, val, 20);
      await window.ReportDB.saveDefaults(savedDefaults);
      renderSavedDataSuggestions();
      showToast(`✓ تم حفظ «${val}» على جهازك فقط`);
    });

    // Spiritual controls
    $('chk-include-spiritual').addEventListener('change', (e) => {
      if (!currentReport) return;
      currentReport.includeSpiritual = e.target.checked;
      $('spiritual-body').classList.toggle('hidden', !e.target.checked);
      scheduleAutoSave();
    });
    $('btn-add-spiritual').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.spiritualPoints.push('');
      renderSpiritualRows();
      scheduleAutoSave();
    });

    // Medical controls
    $('chk-include-medical').addEventListener('change', (e) => {
      if (!currentReport) return;
      currentReport.includeMedical = e.target.checked;
      $('medical-body').classList.toggle('hidden', !e.target.checked);
      scheduleAutoSave();
    });
    $('btn-med-detailed').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.medicalMode = 'detailed';
      updateMedicalModeUI();
      refreshMedicalTotalBanner();
      scheduleAutoSave();
    });
    $('btn-med-total-only').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.medicalMode = 'total_only';
      updateMedicalModeUI();
      scheduleAutoSave();
    });
    $('btn-add-specialty').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.specialties.push({
        id: 'sp_' + Date.now(),
        specialty: '',
        doctor: '',
        count: ''
      });
      renderSpecialtyRows();
      refreshMedicalTotalBanner();
      scheduleAutoSave();
    });
    $('inp-manual-total').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.manualTotalCheckups = e.target.value;
      $('inp-fallback-total').value = e.target.value;
      scheduleAutoSave();
    });
    $('inp-fallback-total').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.manualTotalCheckups = e.target.value;
      $('inp-manual-total').value = e.target.value;
      refreshMedicalTotalBanner();
      scheduleAutoSave();
    });
    $('btn-add-med-note').addEventListener('click', () => {
      if (!currentReport) return;
      if (!Array.isArray(currentReport.medicalExtraNotes)) {
        currentReport.medicalExtraNotes = [];
      }
      currentReport.medicalExtraNotes.push('');
      renderMedicalExtraNotes();
      scheduleAutoSave();
    });

    // Optional Custom Section controls
    $('btn-enable-custom').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.includeCustomSection = true;
      updateCustomSectionUI();
      scheduleAutoSave();
    });
    $('btn-disable-custom').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.includeCustomSection = false;
      updateCustomSectionUI();
      scheduleAutoSave();
    });
    $('btn-custom-bullets').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.customSectionStyle = 'bullets';
      updateCustomSectionUI();
      scheduleAutoSave();
    });
    $('btn-custom-para').addEventListener('click', () => {
      if (!currentReport) return;
      currentReport.customSectionStyle = 'paragraph';
      updateCustomSectionUI();
      scheduleAutoSave();
    });
    $('inp-custom-title').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.customSectionTitle = e.target.value;
      scheduleAutoSave();
    });
    $('inp-custom-content').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.customSectionContent = e.target.value;
      scheduleAutoSave();
    });

    // Coordinator controls + Explicit Save Name Button (local device only)
    $('chk-include-coord').addEventListener('change', (e) => {
      if (!currentReport) return;
      currentReport.includeCoordinator = e.target.checked;
      $('coord-body').classList.toggle('hidden', !e.target.checked);
      scheduleAutoSave();
    });
    $('inp-coord-label').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.coordinatorLabel = e.target.value;
      scheduleAutoSave();
    });
    $('inp-coord-name').addEventListener('input', (e) => {
      if (!currentReport) return;
      currentReport.coordinatorName = e.target.value;
      scheduleAutoSave();
    });
    $('btn-save-coordinator').addEventListener('click', async () => {
      const nameVal = ($('inp-coord-name').value || '').trim();
      const labelVal = ($('inp-coord-label').value || '').trim();
      if (!nameVal) {
        showToast('اكتب اسم المسؤول أولاً لحفظه على جهازك');
        return;
      }
      savedDefaults.coordinatorName = nameVal;
      if (labelVal) savedDefaults.coordinatorLabel = labelVal;
      savedDefaults.savedCoordinators = window.ReportDB.addUniqueItem(
        savedDefaults.savedCoordinators,
        nameVal,
        15
      );
      await window.ReportDB.saveDefaults(savedDefaults);
      renderSavedDataSuggestions();
      showToast(`✓ تم حفظ «${nameVal}» على جهازك فقط للمرات القادمة`);
    });

    // Step 2 Photo Pickers
    $('btn-pick-gallery').addEventListener('click', () => $('file-photos-gallery').click());
    $('btn-pick-more').addEventListener('click', () => $('file-photos-gallery').click());
    $('btn-pick-camera').addEventListener('click', () => $('file-photos-camera').click());

    $('file-photos-gallery').addEventListener('change', async (e) => {
      await handlePickedFiles(e.target.files);
      e.target.value = '';
    });
    $('file-photos-camera').addEventListener('change', async (e) => {
      await handlePickedFiles(e.target.files);
      e.target.value = '';
    });

    // Step 3 Export Buttons
    $('btn-download-docx').addEventListener('click', () => exportDocx(false));
    $('btn-share-docx').addEventListener('click', () => exportDocx(true));
    $('btn-download-pdf').addEventListener('click', () => exportPdf(false));
    $('btn-share-pdf').addEventListener('click', () => exportPdf(true));
  }

  // Initialize App
  async function init() {
    checkStandaloneMode();
    savedDefaults = await window.ReportDB.getSavedDefaults();
    applyUiScale(savedDefaults.uiScale || 'large');
    bindEvents();
    await renderSavedReportsList();
  }

  init();
})();
