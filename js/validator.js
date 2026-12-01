// Prüfung von Deck-JSON und Backup-JSON mit verständlichen deutschen Fehlermeldungen

const VALID_TYPES = new Set(['info', 'frage', 'lueckentext', 'auswahl', 'rechnung']);

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

export function parseJsonSafe(rawText) {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, error: 'Der Text ist leer. Bitte wähle eine JSON-Datei oder füge gültiges JSON ein.' };
  }
  try {
    const data = JSON.parse(rawText);
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: `Ungültiges JSON-Format: ${err.message}. Prüfe Anführungszeichen, Kommas und geschweifte Klammern.`
    };
  }
}

export function validateDeckObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Ein Deck muss ein JSON-Objekt sein (mit "deck", "fach" und "karten").' };
  }

  if (raw.backupVersion && Array.isArray(raw.decks)) {
    return {
      ok: false,
      error: 'Diese Datei ist ein vollständiges Backup. Bitte importiere sie unter "Einstellungen" im Bereich Backup.'
    };
  }

  if (!isNonEmptyString(raw.deck)) {
    return { ok: false, error: 'Das Feld "deck" fehlt oder ist leer (Name des Decks).' };
  }
  if (!isNonEmptyString(raw.fach)) {
    return { ok: false, error: 'Das Feld "fach" fehlt oder ist leer (z. B. "VWL").' };
  }
  if (!Array.isArray(raw.karten) || raw.karten.length === 0) {
    return { ok: false, error: 'Das Feld "karten" fehlt oder enthält keine Karten.' };
  }

  const seenIds = new Set();
  const normalizedCards = [];

  for (let i = 0; i < raw.karten.length; i++) {
    const card = raw.karten[i];
    const pos = `Karte ${i + 1}`;

    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      return { ok: false, error: `${pos} ist kein gültiges Objekt.` };
    }
    if (!isNonEmptyString(card.id)) {
      return { ok: false, error: `${pos}: Das Feld "id" fehlt oder ist leer.` };
    }
    const id = card.id.trim();
    if (seenIds.has(id)) {
      return { ok: false, error: `${pos} ("${id}"): Die ID kommt doppelt im selben Deck vor.` };
    }
    seenIds.add(id);

    if (!VALID_TYPES.has(card.typ)) {
      return {
        ok: false,
        error: `${pos} ("${id}"): Ungültiger Typ "${card.typ}". Erlaubt sind: info, frage, lueckentext, auswahl, rechnung.`
      };
    }

    if (!isNonEmptyString(card.thema)) {
      return { ok: false, error: `${pos} ("${id}"): Das Feld "thema" fehlt oder ist leer.` };
    }

    const base = {
      id,
      typ: card.typ,
      thema: card.thema.trim()
    };

    if (card.bezug !== undefined && card.bezug !== null && String(card.bezug).trim() !== '') {
      if (typeof card.bezug !== 'string') {
        return { ok: false, error: `${pos} ("${id}"): "bezug" muss ein Text (Karten-ID) sein.` };
      }
      base.bezug = card.bezug.trim();
    }

    if (card.erklaerung !== undefined && card.erklaerung !== null && String(card.erklaerung).trim() !== '') {
      if (typeof card.erklaerung !== 'string') {
        return { ok: false, error: `${pos} ("${id}"): "erklaerung" muss ein Text sein.` };
      }
      base.erklaerung = card.erklaerung.trim();
    }

    if (card.typ === 'info') {
      if (!isNonEmptyString(card.titel)) {
        return { ok: false, error: `${pos} ("${id}", info): Das Feld "titel" fehlt.` };
      }
      if (!isNonEmptyString(card.text)) {
        return { ok: false, error: `${pos} ("${id}", info): Das Feld "text" fehlt.` };
      }
      base.titel = card.titel.trim();
      base.text = card.text.trim();
      if (card.beispiel !== undefined && card.beispiel !== null && String(card.beispiel).trim() !== '') {
        if (typeof card.beispiel !== 'string') {
          return { ok: false, error: `${pos} ("${id}", info): "beispiel" muss ein Text sein.` };
        }
        base.beispiel = card.beispiel.trim();
      }
    } else if (card.typ === 'frage') {
      if (!isNonEmptyString(card.frage)) {
        return { ok: false, error: `${pos} ("${id}", frage): Das Feld "frage" fehlt.` };
      }
      if (!isNonEmptyString(card.antwort)) {
        return { ok: false, error: `${pos} ("${id}", frage): Das Feld "antwort" fehlt.` };
      }
      base.frage = card.frage.trim();
      base.antwort = card.antwort.trim();
    } else if (card.typ === 'lueckentext') {
      if (!isNonEmptyString(card.text)) {
        return { ok: false, error: `${pos} ("${id}", lueckentext): Das Feld "text" fehlt.` };
      }
      if (!/\{\{[^}]+\}\}/.test(card.text)) {
        return {
          ok: false,
          error: `${pos} ("${id}", lueckentext): Der Text braucht mindestens eine Lücke im Format {{Antwort}}.`
        };
      }
      base.text = card.text.trim();
    } else if (card.typ === 'auswahl') {
      if (!isNonEmptyString(card.frage)) {
        return { ok: false, error: `${pos} ("${id}", auswahl): Das Feld "frage" fehlt.` };
      }
      if (!Array.isArray(card.optionen) || card.optionen.length < 2 || card.optionen.length > 5) {
        return {
          ok: false,
          error: `${pos} ("${id}", auswahl): "optionen" muss eine Liste mit 2 bis 5 Einträgen sein.`
        };
      }
      const cleanOpts = [];
      for (let j = 0; j < card.optionen.length; j++) {
        if (!isNonEmptyString(card.optionen[j])) {
          return { ok: false, error: `${pos} ("${id}", auswahl): Option ${j + 1} ist leer.` };
        }
        cleanOpts.push(card.optionen[j].trim());
      }
      if (!Number.isInteger(card.richtig) || card.richtig < 0 || card.richtig >= cleanOpts.length) {
        return {
          ok: false,
          error: `${pos} ("${id}", auswahl): "richtig" muss eine ganze Zahl von 0 bis ${cleanOpts.length - 1} sein.`
        };
      }
      base.frage = card.frage.trim();
      base.optionen = cleanOpts;
      base.richtig = card.richtig;
    } else if (card.typ === 'rechnung') {
      if (!isNonEmptyString(card.aufgabe)) {
        return { ok: false, error: `${pos} ("${id}", rechnung): Das Feld "aufgabe" fehlt.` };
      }
      if (!Array.isArray(card.schritte) || card.schritte.length === 0) {
        return { ok: false, error: `${pos} ("${id}", rechnung): "schritte" muss eine nicht leere Liste sein.` };
      }
      const cleanSteps = [];
      for (let j = 0; j < card.schritte.length; j++) {
        if (!isNonEmptyString(card.schritte[j])) {
          return { ok: false, error: `${pos} ("${id}", rechnung): Rechenschritt ${j + 1} ist leer.` };
        }
        cleanSteps.push(card.schritte[j].trim());
      }
      if (!isNonEmptyString(card.ergebnis)) {
        return { ok: false, error: `${pos} ("${id}", rechnung): Das Feld "ergebnis" fehlt.` };
      }
      base.aufgabe = card.aufgabe.trim();
      base.schritte = cleanSteps;
      base.ergebnis = card.ergebnis.trim();
    }

    normalizedCards.push(base);
  }

  return {
    ok: true,
    deck: {
      deck: raw.deck.trim(),
      fach: raw.fach.trim(),
      karten: normalizedCards
    }
  };
}

export function validateBackupObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Die Backup-Datei hat kein gültiges Format.' };
  }
  if (!raw.backupVersion || !Array.isArray(raw.decks) || !Array.isArray(raw.progress)) {
    return {
      ok: false,
      error: 'Dies ist keine gültige LernFeed-Backup-Datei. (Falls es ein einzelnes Deck ist, nutze bitte den Deck-Import unter "Decks".)'
    };
  }
  const validatedDecks = [];
  for (let i = 0; i < raw.decks.length; i++) {
    const check = validateDeckObject(raw.decks[i]);
    if (!check.ok) {
      return { ok: false, error: `Fehler in Deck ${i + 1} des Backups: ${check.error}` };
    }
    validatedDecks.push({
      ...check.deck,
      createdAt: raw.decks[i].createdAt || Date.now(),
      updatedAt: raw.decks[i].updatedAt || Date.now()
    });
  }
  return {
    ok: true,
    backup: {
      backupVersion: raw.backupVersion,
      exportedAt: raw.exportedAt || new Date().toISOString(),
      decks: validatedDecks,
      progress: raw.progress,
      meta: Array.isArray(raw.meta) ? raw.meta : []
    }
  };
}
