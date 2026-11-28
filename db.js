// Local-Only IndexedDB Storage (100% On-Device — Zero Data Sent Online)

const DB_NAME = 'ConvoyReportsDB';
const DB_VERSION = 1;

const ARABIC_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

// Clean public defaults: NO personal names or places pre-loaded.
// Anything the user chooses to save stays strictly in their own browser's IndexedDB.
const INITIAL_DEFAULTS = {
  coordinatorLabel: 'المسؤول الروحي والطبي:',
  coordinatorName: '',
  savedCoordinators: [],
  locations: [],
  spiritualPhrases: [
    'فرصة صلاة وتأمل مع الفريق',
    'كلمة روحية قصيرة قبل الكشف الطبي',
    'صلاة مع بعض المرضى',
    'توزيع بعض النبذ الروحية'
  ],
  specialties: ['باطني', 'أطفال', 'نساء', 'عظام', 'رمد', 'جلدية', 'أسنان', 'أنف وأذن'],
  doctors: [],
  uiScale: 'large'
};

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('reports')) {
        const store = db.createObjectStore('reports', { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllReports() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reports', 'readonly');
    const store = tx.objectStore('reports');
    const req = store.getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

async function getReportById(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reports', 'readonly');
    const req = tx.objectStore('reports').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function saveReport(report) {
  report.updatedAt = Date.now();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reports', 'readwrite');
    tx.objectStore('reports').put(report);
    tx.oncomplete = () => resolve(report);
    tx.onerror = () => reject(req.error);
  });
}

async function deleteReportById(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reports', 'readwrite');
    tx.objectStore('reports').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearAllLocalData() {
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['reports', 'settings'], 'readwrite');
    tx.objectStore('reports').clear();
    tx.objectStore('settings').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  localStorage.removeItem('hideInstallBanner');
}

async function getSavedDefaults() {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('settings', 'readonly');
    const req = tx.objectStore('settings').get('defaults');
    req.onsuccess = () => {
      const saved = req.result ? req.result.value : {};
      resolve({
        ...INITIAL_DEFAULTS,
        ...saved,
        savedCoordinators: Array.isArray(saved?.savedCoordinators) ? saved.savedCoordinators : [],
        locations: Array.isArray(saved?.locations) ? saved.locations : [],
        spiritualPhrases: Array.isArray(saved?.spiritualPhrases) ? saved.spiritualPhrases : [...INITIAL_DEFAULTS.spiritualPhrases],
        specialties: Array.isArray(saved?.specialties) ? saved.specialties : [...INITIAL_DEFAULTS.specialties],
        doctors: Array.isArray(saved?.doctors) ? saved.doctors : []
      });
    };
    req.onerror = () => resolve({ ...INITIAL_DEFAULTS });
  });
}

async function saveDefaults(defaults) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key: 'defaults', value: defaults });
    tx.oncomplete = () => resolve(defaults);
    tx.onerror = () => reject(tx.error);
  });
}

function addUniqueItem(arr, item, maxLen = 25) {
  const clean = (item || '').trim();
  if (!clean) return arr;
  const filtered = (arr || []).filter((x) => x.trim() !== clean);
  return [clean, ...filtered].slice(0, maxLen);
}

function createBlankReport(defaults) {
  const now = new Date();
  const monthName = ARABIC_MONTHS[now.getMonth()];
  const year = now.getFullYear();
  const day = now.getDate();

  return {
    id: 'rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    mainTitle: `تقرير قوافل ${monthName} ${year}`,
    convoySubtitle: `قافلة بتاريخ ${day} ${monthName}:`,
    location: '',
    includeSpiritual: true,
    spiritualPoints: [''],
    includeMedical: true,
    medicalMode: 'detailed', // 'detailed' | 'total_only'
    manualTotalCheckups: '',
    specialties: [
      { id: 'sp_1', specialty: 'باطني', doctor: '', count: '' },
      { id: 'sp_2', specialty: 'أطفال', doctor: '', count: '' }
    ],
    medicalExtraNotes: [],
    includeCustomSection: false,
    customSectionTitle: '',
    customSectionStyle: 'bullets', // 'bullets' | 'paragraph'
    customSectionContent: '',
    photos: [],
    includeCoordinator: true,
    coordinatorLabel: defaults?.coordinatorLabel || 'المسؤول الروحي والطبي:',
    coordinatorName: defaults?.coordinatorName || ''
  };
}

// Generic anonymous sample report (zero real names or real places)
function makeSamplePhotoDataUrl(w, h, bg1, bg2, labelAr, subAr) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, bg1);
  grad.addColorStop(1, bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.38, Math.min(w, h) * 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = bg1;
  ctx.font = `bold ${Math.round(Math.min(w, h) * 0.12)}px Calibri, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📷', w / 2, h * 0.38);

  ctx.direction = 'rtl';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold ${Math.round(Math.min(w, h) * 0.075)}px Calibri, Arial, sans-serif`;
  ctx.fillText(labelAr, w / 2, h * 0.64);

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `${Math.round(Math.min(w, h) * 0.055)}px Calibri, Arial, sans-serif`;
  ctx.fillText(subAr, w / 2, h * 0.75);

  return canvas.toDataURL('image/jpeg', 0.88);
}

function createGenericSampleReport(defaults) {
  const now = new Date();
  const monthName = ARABIC_MONTHS[now.getMonth()];
  const year = now.getFullYear();

  const portraitSpecs = [
    ['#2B5876', '#4E4376', 'عيادة الأطفال', 'صورة توضيحية ١'],
    ['#134E5E', '#71B280', 'تسجيل الحالات', 'صورة توضيحية ٢'],
    ['#3A6073', '#16222A', 'الكلمة الروحية', 'صورة توضيحية ٣'],
    ['#4B6CB7', '#182848', 'قياس الضغط', 'صورة توضيحية ٤'],
    ['#2C3E50', '#4CA1AF', 'استقبال المرضى', 'صورة توضيحية ٥'],
    ['#1F4037', '#99F2C8', 'الكشف الطبي', 'صورة توضيحية ٦']
  ];

  const photos = portraitSpecs.map(([c1, c2, title, sub], i) => ({
    id: 'sample_p_' + (i + 1),
    dataUrl: makeSamplePhotoDataUrl(720, 960, c1, c2, title, sub),
    width: 720,
    height: 960,
    sizeMode: 'small'
  }));

  photos.push({
    id: 'sample_p_7',
    dataUrl: makeSamplePhotoDataUrl(1280, 860, '#0F4C81', '#1E7E34', 'صورة الفريق الجماعية', 'عرض كامل الصف'),
    width: 1280,
    height: 860,
    sizeMode: 'full'
  });

  photos.push({
    id: 'sample_p_8',
    dataUrl: makeSamplePhotoDataUrl(960, 720, '#614385', '#516395', 'عيادة الباطنة', 'صورة متوسطة (٢ بالصف)'),
    width: 960,
    height: 720,
    sizeMode: 'medium'
  });
  photos.push({
    id: 'sample_p_9',
    dataUrl: makeSamplePhotoDataUrl(960, 720, '#1D4350', '#A43931', 'متابعة المرضى', 'صورة متوسطة (٢ بالصف)'),
    width: 960,
    height: 720,
    sizeMode: 'medium'
  });

  return {
    id: 'rep_sample_' + Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    mainTitle: `تقرير قوافل ${monthName} ${year} (نموذج توضيحي)`,
    convoySubtitle: `قافلة طبية بتاريخ ١٥ ${monthName}:`,
    location: 'اسم المنطقة (مثال توضيحي)',
    includeSpiritual: true,
    spiritualPoints: [
      'فرصة صلاة وتأمل مع الفريق',
      'كلمة روحية قصيرة قبل الكشف الطبي',
      'صلاة مع بعض المرضى',
      'توزيع بعض النبذ الروحية'
    ],
    includeMedical: true,
    medicalMode: 'detailed',
    manualTotalCheckups: '50',
    specialties: [
      { id: 'sp_1', specialty: 'باطني', doctor: 'طبيب ١', count: '25' },
      { id: 'sp_2', specialty: 'أطفال', doctor: 'طبيب ٢', count: '15' },
      { id: 'sp_3', specialty: 'نساء', doctor: 'طبيب ٣', count: '10' }
    ],
    medicalExtraNotes: [],
    includeCustomSection: false,
    customSectionTitle: '',
    customSectionStyle: 'bullets',
    customSectionContent: '',
    photos,
    includeCoordinator: true,
    coordinatorLabel: defaults?.coordinatorLabel || 'المسؤول الروحي والطبي:',
    coordinatorName: defaults?.coordinatorName || 'اسم المسؤول (مثال)'
  };
}

window.ReportDB = {
  ARABIC_MONTHS,
  getAllReports,
  getReportById,
  saveReport,
  deleteReportById,
  clearAllLocalData,
  getSavedDefaults,
  saveDefaults,
  addUniqueItem,
  createBlankReport,
  createGenericSampleReport
};
