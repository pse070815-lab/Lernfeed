// Hilfsfunktionen für Datum, Farben, Formatierung und Lückentexte

const SUBJECT_PALETTE = [
  { name: 'Teal', hex: '#2dd4bf', soft: 'rgba(45, 212, 191, 0.14)', border: 'rgba(45, 212, 191, 0.34)' },
  { name: 'Indigo', hex: '#818cf8', soft: 'rgba(129, 140, 248, 0.14)', border: 'rgba(129, 140, 248, 0.34)' },
  { name: 'Amber', hex: '#fbbf24', soft: 'rgba(251, 191, 36, 0.14)', border: 'rgba(251, 191, 36, 0.34)' },
  { name: 'Sky', hex: '#38bdf8', soft: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.34)' },
  { name: 'Rose', hex: '#fb7185', soft: 'rgba(251, 113, 133, 0.14)', border: 'rgba(251, 113, 133, 0.34)' },
  { name: 'Emerald', hex: '#34d399', soft: 'rgba(52, 211, 153, 0.14)', border: 'rgba(52, 211, 153, 0.34)' },
  { name: 'Violet', hex: '#a78bfa', soft: 'rgba(167, 139, 250, 0.14)', border: 'rgba(167, 139, 250, 0.34)' },
  { name: 'Orange', hex: '#fb923c', soft: 'rgba(251, 146, 60, 0.14)', border: 'rgba(251, 146, 60, 0.34)' }
];

const KNOWN_SUBJECTS = {
  vwl: 0,
  bwl: 1,
  mathe: 2,
  mathematik: 2,
  informatik: 3,
  recht: 4,
  jura: 4,
  statistik: 6,
  biologie: 5,
  physik: 3,
  chemie: 7,
  psychologie: 6,
  medizin: 4
};

export function getSubjectAccent(fach = '') {
  const key = String(fach).trim().toLowerCase();
  if (!key) return SUBJECT_PALETTE[0];
  if (key in KNOWN_SUBJECTS) {
    return SUBJECT_PALETTE[KNOWN_SUBJECTS[key]];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % SUBJECT_PALETTE.length;
  return SUBJECT_PALETTE[index];
}

export function getTodayString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return getTodayString(dt);
}

export function daysBetween(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr) return 0;
  const [y1, m1, d1] = startDateStr.split('-').map(Number);
  const [y2, m2, d2] = endDateStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function makeProgressKey(deckName, cardId) {
  return `${deckName}::${cardId}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMultiline(str) {
  return escapeHtml(str).replace(/\n/g, '<br>');
}

/**
 * Formatiert einen Lückentext mit {{...}}-Platzhaltern.
 * revealed = false -> verdeckte Lücke
 * revealed = true  -> aufgedeckte, hervorgehobene Lösung
 */
export function renderClozeHtml(text, revealed) {
  const safe = escapeHtml(text).replace(/\n/g, '<br>');
  return safe.replace(/\{\{([^}]+)\}\}/g, (_, answer) => {
    if (revealed) {
      return `<span class="cloze-gap is-revealed">${answer}</span>`;
    }
    const widthCh = Math.min(Math.max(answer.length + 2, 6), 18);
    return `<span class="cloze-gap is-masked" style="min-width:${widthCh}ch" aria-label="Verdeckte Lücke">••••</span>`;
  });
}

export function cardTypeLabel(typ) {
  switch (typ) {
    case 'info': return 'Wissen';
    case 'frage': return 'Frage';
    case 'lueckentext': return 'Lückentext';
    case 'auswahl': return 'Auswahl';
    case 'rechnung': return 'Rechnung';
    default: return 'Karte';
  }
}

export function formatMinutes(value) {
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}`;
  }
  return rounded.toFixed(1).replace('.', ',');
}

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}
