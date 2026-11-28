// Smart Arabic Formatter, Photo Layout Engine & Multi-Page A4 Canvas Renderer

const DIGIT_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
};

function normalizeDigits(str) {
  return String(str ?? '').replace(/[٠-٩۰-۹]/g, (d) => DIGIT_MAP[d] || d);
}

function parseArabicInt(val) {
  const norm = normalizeDigits(val).replace(/[^\d]/g, '');
  if (!norm) return null;
  const n = parseInt(norm, 10);
  return Number.isFinite(n) ? n : null;
}

function formatCheckupPhrase(num) {
  if (num === null || num === undefined || Number.isNaN(num)) return '';
  if (num >= 3 && num <= 10) {
    return `${num} كشوفات`;
  }
  return `${num} كشف`;
}

function computeMedicalSummary(report) {
  if (!report.includeMedical) {
    return { total: null, specialtyLines: [], extraLines: [] };
  }

  const extraLines = (report.medicalExtraNotes || [])
    .map((s) => (s || '').trim())
    .filter(Boolean);

  if (report.medicalMode === 'total_only') {
    const manual = parseArabicInt(report.manualTotalCheckups);
    return {
      total: manual,
      specialtyLines: [],
      extraLines
    };
  }

  // Detailed mode: sum specialty counts automatically
  let sum = 0;
  let hasAnyCount = false;
  const specialtyLines = [];

  (report.specialties || []).forEach((row) => {
    const spec = (row.specialty || '').trim();
    const doc = (row.doctor || '').trim();
    const count = parseArabicInt(row.count);

    if (!spec && !doc && count === null) return;

    if (count !== null) {
      sum += count;
      hasAnyCount = true;
    }

    let line = '';
    if (spec && doc) {
      line = `${spec} – ${doc}`;
    } else {
      line = spec || doc;
    }

    if (count !== null) {
      line = line ? `${line} ${formatCheckupPhrase(count)}` : formatCheckupPhrase(count);
    }

    if (line) specialtyLines.push(line);
  });

  // Fallback to manual total if user didn't enter per-specialty numbers
  const fallbackManual = parseArabicInt(report.manualTotalCheckups);
  const finalTotal = hasAnyCount ? sum : fallbackManual;

  return {
    total: finalTotal,
    specialtyLines,
    extraLines
  };
}

// Auto-pick best photo size mode when a photo is uploaded
function detectBestPhotoSizeMode(width, height) {
  const aspect = width / (height || 1);
  if (aspect >= 1.58) return 'full';
  if (aspect >= 1.05) return 'medium';
  return 'small';
}

// Load & compress an uploaded image file for fast offline storage & crisp printing
async function processUploadedPhoto(file) {
  const dataUrlRaw = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const img = await loadImageElement(dataUrlRaw);
  const maxDim = 1400;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;

  if (w > maxDim || h > maxDim) {
    if (w >= h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.86);
  return {
    id: 'ph_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    dataUrl: compressedDataUrl,
    width: w,
    height: h,
    sizeMode: detectBestPhotoSizeMode(w, h)
  };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

// Group photos into balanced rows according to each photo's sizeMode ('small'=3, 'medium'=2, 'full'=1)
function packPhotoRows(photos) {
  const rows = [];
  let currentRow = null;

  (photos || []).forEach((photo) => {
    const mode = photo.sizeMode || detectBestPhotoSizeMode(photo.width, photo.height);
    if (mode === 'full') {
      if (currentRow) {
        rows.push(currentRow);
        currentRow = null;
      }
      rows.push({ mode: 'full', items: [photo] });
    } else if (mode === 'medium') {
      if (currentRow && currentRow.mode === 'medium' && currentRow.items.length < 2) {
        currentRow.items.push(photo);
      } else {
        if (currentRow) rows.push(currentRow);
        currentRow = { mode: 'medium', items: [photo] };
      }
    } else {
      // 'small' (up to 3 per row)
      if (currentRow && currentRow.mode === 'small' && currentRow.items.length < 3) {
        currentRow.items.push(photo);
      } else {
        if (currentRow) rows.push(currentRow);
        currentRow = { mode: 'small', items: [photo] };
      }
    }
  });

  if (currentRow) rows.push(currentRow);
  return rows;
}

// Smart crop/frame helper onto a canvas or sub-rect (bias slightly upward 0.35 to preserve heads/faces)
function drawSmartCroppedImage(ctx, img, dx, dy, dw, dh, containMode = false) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  if (containMode) {
    const scale = Math.min(dw / iw, dh / ih);
    const rw = iw * scale;
    const rh = ih * scale;
    const rx = dx + (dw - rw) / 2;
    const ry = dy + (dh - rh) / 2;
    ctx.drawImage(img, rx, ry, rw, rh);
    return;
  }

  const targetRatio = dw / dh;
  const imgRatio = iw / ih;
  let sx = 0, sy = 0, sw = iw, sh = ih;

  if (imgRatio > targetRatio) {
    // Image is wider than slot -> crop sides centered
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    // Image is taller than slot -> crop top/bottom with 30% top bias so faces stay in frame
    sh = iw / targetRatio;
    sy = (ih - sh) * 0.30;
  }

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

// Create a pre-cropped JPEG Uint8Array + pixel dimensions for DOCX embedding
async function renderCroppedCellJpeg(img, targetW, targetH) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(targetW);
  canvas.height = Math.round(targetH);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawSmartCroppedImage(ctx, img, 0, 0, canvas.width, canvas.height, false);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return dataUrlToBytes(dataUrl);
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

// Word-wrap RTL text within maxWidth
function wrapRtlText(ctx, text, maxWidth) {
  const raw = (text || '').trim();
  if (!raw) return [];
  const words = raw.split(/\s+/);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !current) {
      current = test;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Render the entire report into an array of crisp 200-DPI A4 <canvas> elements
async function renderReportToCanvases(report) {
  const PAGE_W = 1654; // 210mm @ 200 DPI
  const PAGE_H = 2339; // 297mm @ 200 DPI
  const BORDER_INSET = 56;
  const MARGIN_X = 132;
  const CONTENT_LEFT = MARGIN_X;
  const CONTENT_RIGHT = PAGE_W - MARGIN_X;
  const CONTENT_W = CONTENT_RIGHT - CONTENT_LEFT;
  const TOP_Y = 135;
  const BOTTOM_LIMIT_Y = 2168;
  const PAGE_NUM_Y = 2242;
  const FONT_FAMILY = '"Calibri", "Segoe UI", Tahoma, Arial, sans-serif';

  // Preload all photo images
  const loadedImages = new Map();
  for (const ph of report.photos || []) {
    try {
      const img = await loadImageElement(ph.dataUrl);
      loadedImages.set(ph.id, img);
    } catch (_) {
      // Skip broken image gracefully
    }
  }

  const pages = [];
  let ctx = null;
  let y = TOP_Y;

  function startNewPage() {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    canvas.setAttribute('dir', 'rtl');
    const c = canvas.getContext('2d');
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, PAGE_W, PAGE_H);

    // Draw crisp black outer frame on each page
    c.strokeStyle = '#000000';
    c.lineWidth = 5;
    c.strokeRect(
      BORDER_INSET,
      BORDER_INSET,
      PAGE_W - BORDER_INSET * 2,
      PAGE_H - BORDER_INSET * 2
    );

    c.direction = 'rtl';
    c.textBaseline = 'alphabetic';
    pages.push(canvas);
    ctx = c;
    y = TOP_Y;
  }

  function ensureSpace(neededHeight) {
    if (y + neededHeight > BOTTOM_LIMIT_Y && y > TOP_Y + 20) {
      startNewPage();
    }
  }

  startNewPage();

  // 1. Main Title (Centered, Dark Red, Bold, Underlined)
  const mainTitle = (report.mainTitle || '').trim();
  if (mainTitle) {
    ctx.font = `bold 44px ${FONT_FAMILY}`;
    const lines = wrapRtlText(ctx, mainTitle, CONTENT_W - 60);
    ensureSpace(lines.length * 58 + 20);
    ctx.fillStyle = '#980000';
    ctx.textAlign = 'center';
    lines.forEach((line) => {
      y += 46;
      const cx = PAGE_W / 2;
      ctx.fillText(line, cx, y);
      const tw = ctx.measureText(line).width;
      ctx.fillRect(cx - tw / 2, y + 6, tw, 3);
      y += 12;
    });
    y += 22;
  }

  // 2. Convoy Subtitle / Date (Right-aligned, Black, Bold, Underlined)
  const subtitle = (report.convoySubtitle || '').trim();
  if (subtitle) {
    ctx.font = `bold 36px ${FONT_FAMILY}`;
    const lines = wrapRtlText(ctx, subtitle, CONTENT_W);
    ensureSpace(lines.length * 50 + 14);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'right';
    lines.forEach((line) => {
      y += 40;
      ctx.fillText(line, CONTENT_RIGHT, y);
      const tw = ctx.measureText(line).width;
      ctx.fillRect(CONTENT_RIGHT - tw, y + 5, tw, 2.6);
      y += 10;
    });
    y += 18;
  }

  // 3. Location Line ("المكان:" in Bold Dark Green + value in Black)
  const locationVal = (report.location || '').trim();
  if (locationVal) {
    ensureSpace(54);
    y += 38;
    const label = 'المكان: ';
    ctx.font = `bold 35px ${FONT_FAMILY}`;
    ctx.fillStyle = '#2E7D32';
    ctx.textAlign = 'right';
    ctx.fillText('المكان:', CONTENT_RIGHT, y);
    const labelW = ctx.measureText(label).width;

    ctx.font = `35px ${FONT_FAMILY}`;
    ctx.fillStyle = '#000000';
    const firstLineMaxW = CONTENT_W - labelW;
    const locLines = wrapRtlText(ctx, locationVal, firstLineMaxW);
    if (locLines.length > 0) {
      ctx.fillText(locLines[0], CONTENT_RIGHT - labelW, y);
      for (let i = 1; i < locLines.length; i++) {
        ensureSpace(48);
        y += 46;
        ctx.fillText(locLines[i], CONTENT_RIGHT, y);
      }
    }
    y += 26;
  }

  // Helper to draw a dashed bullet item ("-   ...")
  function drawDashBullet(text, indentRight = 42) {
    ctx.font = `33px ${FONT_FAMILY}`;
    const bulletX = CONTENT_RIGHT - indentRight;
    const textX = bulletX - 38;
    const availW = textX - CONTENT_LEFT;
    const lines = wrapRtlText(ctx, text, availW);
    if (!lines.length) return;

    ensureSpace(lines.length * 46 + 4);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'right';
    y += 42;
    ctx.fillText('-', bulletX, y);
    ctx.fillText(lines[0], textX, y);

    for (let i = 1; i < lines.length; i++) {
      ensureSpace(46);
      y += 44;
      ctx.fillText(lines[i], textX, y);
    }
    y += 4;
  }

  // Helper to draw a hollow circle sub-bullet ("o   ...")
  function drawCircleSubBullet(text, indentRight = 98) {
    ctx.font = `33px ${FONT_FAMILY}`;
    const circleCenterX = CONTENT_RIGHT - indentRight - 8;
    const textX = circleCenterX - 34;
    const availW = textX - CONTENT_LEFT;
    const lines = wrapRtlText(ctx, text, availW);
    if (!lines.length) return;

    ensureSpace(lines.length * 46 + 4);
    y += 42;

    // Crisp hollow circle matching Word 'o' sub-bullet
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(circleCenterX, y - 10, 6.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.textAlign = 'right';
    ctx.fillText(lines[0], textX, y);

    for (let i = 1; i < lines.length; i++) {
      ensureSpace(46);
      y += 44;
      ctx.fillText(lines[i], textX, y);
    }
    y += 4;
  }

  // 4. Spiritual Report Section ("التقرير الروحي:")
  const spiritualClean = (report.spiritualPoints || [])
    .map((p) => (p || '').trim())
    .filter(Boolean);

  if (report.includeSpiritual && spiritualClean.length > 0) {
    ensureSpace(110); // Keep section header with at least first bullet
    y += 38;
    ctx.font = `bold 35px ${FONT_FAMILY}`;
    ctx.fillStyle = '#1F4E79';
    ctx.textAlign = 'right';
    ctx.fillText('التقرير الروحي:', CONTENT_RIGHT, y);
    y += 12;

    spiritualClean.forEach((pt) => drawDashBullet(pt, 42));
    y += 22;
  }

  // 5. Medical Report Section ("التقرير الطبي:")
  const medSummary = computeMedicalSummary(report);
  const hasMedicalContent =
    report.includeMedical &&
    (medSummary.total !== null ||
      medSummary.specialtyLines.length > 0 ||
      medSummary.extraLines.length > 0);

  if (hasMedicalContent) {
    ensureSpace(110);
    y += 38;
    ctx.font = `bold 35px ${FONT_FAMILY}`;
    ctx.fillStyle = '#C55A11';
    ctx.textAlign = 'right';
    ctx.fillText('التقرير الطبي:', CONTENT_RIGHT, y);
    y += 12;

    if (medSummary.total !== null) {
      drawDashBullet(`عدد الكشوفات: ${formatCheckupPhrase(medSummary.total)}`, 42);
    }

    if (report.medicalMode === 'detailed') {
      medSummary.specialtyLines.forEach((line) => drawCircleSubBullet(line, 100));
    }

    medSummary.extraLines.forEach((note) => drawDashBullet(note, 42));
    y += 22;
  }

  // 6. Optional Custom Free-Form Section
  const customTitle = (report.customSectionTitle || '').trim();
  const customLines = (report.customSectionContent || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (report.includeCustomSection && (customTitle || customLines.length > 0)) {
    ensureSpace(105);
    if (customTitle) {
      y += 38;
      ctx.font = `bold 35px ${FONT_FAMILY}`;
      ctx.fillStyle = '#1F4E79';
      ctx.textAlign = 'right';
      const formattedHeader = customTitle.endsWith(':') ? customTitle : `${customTitle}:`;
      ctx.fillText(formattedHeader, CONTENT_RIGHT, y);
      y += 12;
    }

    if (report.customSectionStyle === 'paragraph') {
      ctx.font = `33px ${FONT_FAMILY}`;
      ctx.fillStyle = '#000000';
      ctx.textAlign = 'right';
      customLines.forEach((para) => {
        const wrapped = wrapRtlText(ctx, para, CONTENT_W - 20);
        wrapped.forEach((wLine) => {
          ensureSpace(46);
          y += 44;
          ctx.fillText(wLine, CONTENT_RIGHT, y);
        });
        y += 8;
      });
    } else {
      customLines.forEach((line) => drawDashBullet(line, 42));
    }
    y += 22;
  }

  // 7. Photo Grid Rows
  const photoRows = packPhotoRows(report.photos || []);
  const GAP = 14;

  if (photoRows.length > 0) {
    y += 14;
    for (const row of photoRows) {
      if (row.mode === 'small') {
        // 3-column portrait grid
        const slotW = (CONTENT_W - GAP * 2) / 3;
        const slotH = Math.round(slotW * 1.31);
        ensureSpace(slotH + GAP);

        const count = row.items.length;
        const rowTotalW = count * slotW + (count - 1) * GAP;
        const startRightX = CONTENT_RIGHT - (CONTENT_W - rowTotalW) / 2;

        row.items.forEach((ph, idx) => {
          const img = loadedImages.get(ph.id);
          if (!img) return;
          // Place RTL (first photo on the right, moving left)
          const dx = startRightX - (idx + 1) * slotW - idx * GAP;
          drawSmartCroppedImage(ctx, img, dx, y, slotW, slotH, false);
        });
        y += slotH + GAP;
      } else if (row.mode === 'medium') {
        // 2-column landscape grid
        const slotW = (CONTENT_W - GAP) / 2;
        const slotH = Math.round(slotW * 0.76);
        ensureSpace(slotH + GAP);

        const count = row.items.length;
        const rowTotalW = count === 1 ? Math.round(CONTENT_W * 0.66) : CONTENT_W;
        const actualSlotW = count === 1 ? rowTotalW : slotW;
        const actualSlotH = count === 1 ? Math.round(actualSlotW * 0.75) : slotH;
        ensureSpace(actualSlotH + GAP);

        const startRightX = CONTENT_RIGHT - (CONTENT_W - rowTotalW) / 2;
        row.items.forEach((ph, idx) => {
          const img = loadedImages.get(ph.id);
          if (!img) return;
          const dx = startRightX - (idx + 1) * actualSlotW - idx * GAP;
          drawSmartCroppedImage(ctx, img, dx, y, actualSlotW, actualSlotH, false);
        });
        y += actualSlotH + GAP;
      } else {
        // 'full' width photo (natural aspect ratio, capped cleanly so it fits on a page)
        const ph = row.items[0];
        const img = loadedImages.get(ph.id);
        if (img) {
          const iw = img.naturalWidth || img.width || 1280;
          const ih = img.naturalHeight || img.height || 860;
          const aspect = iw / ih;
          let targetW = Math.round(CONTENT_W * 0.94);
          let targetH = Math.round(targetW / aspect);
          const maxFullH = 1040;
          if (targetH > maxFullH) {
            targetH = maxFullH;
            targetW = Math.round(targetH * aspect);
          }
          ensureSpace(targetH + GAP);
          const dx = PAGE_W / 2 - targetW / 2;
          drawSmartCroppedImage(ctx, img, dx, y, targetW, targetH, false);
          y += targetH + GAP;
        }
      }
    }
    y += 18;
  }

  // 8. Coordinator Signature Line
  const coordLabel = (report.coordinatorLabel || '').trim();
  const coordName = (report.coordinatorName || '').trim();
  if (report.includeCoordinator && (coordLabel || coordName)) {
    const fullCoord = [coordLabel, coordName].filter(Boolean).join(' ');
    ctx.font = `bold 34px ${FONT_FAMILY}`;
    const lines = wrapRtlText(ctx, fullCoord, CONTENT_W);
    ensureSpace(lines.length * 48 + 20);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'right';
    y += 14;
    lines.forEach((line) => {
      y += 44;
      ctx.fillText(line, CONTENT_RIGHT, y);
    });
  }

  // 9. Draw Centered Page Numbers inside bottom frame of each page
  pages.forEach((canvas, idx) => {
    const c = canvas.getContext('2d');
    c.direction = 'ltr';
    c.font = `30px ${FONT_FAMILY}`;
    c.fillStyle = '#000000';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillText(String(idx + 1), PAGE_W / 2, PAGE_NUM_Y);
  });

  return pages;
}

window.ReportRenderer = {
  normalizeDigits,
  parseArabicInt,
  formatCheckupPhrase,
  computeMedicalSummary,
  detectBestPhotoSizeMode,
  processUploadedPhoto,
  loadImageElement,
  packPhotoRows,
  renderCroppedCellJpeg,
  dataUrlToBytes,
  renderReportToCanvases
};
