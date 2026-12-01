// Lernmechanik nach Leitner (5 Stufen), Regeln 1 bis 9 mit Priorität 3 > 4 > 5

import { addDays, getTodayString, makeProgressKey } from './utils.js';

export const LEITNER_INTERVALS = [1, 3, 7, 16, 35]; // Tage für Stufe 1 bis 5
export const RETRY_OFFSET_CARDS = 5;
export const LINKED_MIN_OFFSET = 3;
export const LINKED_MAX_OFFSET = 8;
export const CHECKPOINT_EVERY_N_CARDS = 20;

/**
 * Berechnet den nächsten Leitner-Zustand nach einer Bewertung.
 * rating: 'nicht' | 'unsicher' | 'gewusst'
 */
export function computeNextLeitnerState(prevProgress, rating, todayStr, isSessionRetry = false) {
  const isFirstRating = !prevProgress || !prevProgress.box || prevProgress.box < 1;
  let nextBox;

  if (isFirstRating) {
    // Regel 3: Erste Bewertung setzt die Karte auf Stufe 1
    nextBox = 1;
  } else if (isSessionRetry) {
    // Wiederholung derselben Sitzung nach "Nicht gewusst": bleibt auf Stufe 1
    nextBox = 1;
  } else if (rating === 'gewusst') {
    nextBox = Math.min(5, prevProgress.box + 1);
  } else if (rating === 'unsicher') {
    nextBox = Math.max(1, Math.min(5, prevProgress.box));
  } else {
    // 'nicht' -> zurück auf Stufe 1
    nextBox = 1;
  }

  const intervalDays = LEITNER_INTERVALS[nextBox - 1];
  const dueDate = addDays(todayStr, intervalDays);

  return {
    box: nextBox,
    dueDate,
    needsSessionRetry: rating === 'nicht'
  };
}

export class FeedScheduler {
  constructor({ decks, progressMap, settings, stats, voluntaryMode = false }) {
    this.decks = decks || [];
    this.progressMap = progressMap || new Map();
    this.settings = settings;
    this.stats = stats;
    this.voluntaryMode = voluntaryMode;

    this.stepCounter = 0;
    this.lastThema = null;
    this.lastDeck = null;

    this.pickedDueCount = 0;
    this.pickedNewCount = 0;
    this.plannedNewInfoCount = 0; // bereits im Feed geplante neue Info-Karten dieser Sitzung

    // Karten, die schon im aktuellen Feed liegen (um Duplikate vor Bearbeitung zu vermeiden)
    this.emittedKeys = new Set();
    // Regel 3: fehlgeschlagene Karten zur Wiederholung nach ~5 Karten
    this.retryQueue = [];
    // Regel 3: nach einer retry-info Karte folgt unmittelbar die zugehörige Abfragekarte
    this.immediateNext = null;
    // Regel 4: Abfragekarten mit "bezug", die 3 bis 8 Karten nach ihrer Info-Karte erscheinen
    this.linkedQueue = [];
    // Zuletzt im Freiwillig-Modus gezeigte Karten (um Schleifen zu mischen)
    this.voluntaryRecentKeys = [];

    // Schneller Lookup für Karten nach deck::id
    this.cardLookup = new Map();
    for (const d of this.decks) {
      for (const c of d.karten) {
        this.cardLookup.set(makeProgressKey(d.deck, c.id), { deck: d.deck, fach: d.fach, card: c });
      }
    }

    // Verwaiste Abfragekarten aus früheren Sitzungen (Info-Karte schon gesehen, Abfragekarte noch nie bewertet)
    this._seedPreviouslyUnlockedLinkedCards();
  }

  _seedPreviouslyUnlockedLinkedCards() {
    for (const d of this.decks) {
      for (const c of d.karten) {
        if (c.typ === 'info' || !c.bezug) continue;
        const cardKey = makeProgressKey(d.deck, c.id);
        const cardProg = this.progressMap.get(cardKey);
        if (cardProg && cardProg.box >= 1) continue; // schon gelernt

        const infoKey = makeProgressKey(d.deck, c.bezug);
        const infoProg = this.progressMap.get(infoKey);
        if (infoProg && infoProg.seenAsNew) {
          this.linkedQueue.push({
            key: cardKey,
            deck: d.deck,
            fach: d.fach,
            card: c,
            minStep: 0,
            targetStep: 0,
            maxStep: 6,
            fromEarlierSession: true
          });
        }
      }
    }
  }

  /**
   * Aktualisiert internen Zustand, nachdem eine Karte bewertet wurde.
   */
  onCardRated({ deck, fach, card, rating, progressRecord }) {
    const key = makeProgressKey(deck, card.id);
    this.progressMap.set(key, progressRecord);

    if (rating === 'nicht') {
      // Prüfen, ob bereits in retryQueue
      const alreadyQueued = this.retryQueue.some((r) => r.key === key);
      if (!alreadyQueued) {
        this.retryQueue.push({
          key,
          deck,
          fach,
          card,
          dueAtStep: this.stepCounter + RETRY_OFFSET_CARDS
        });
      }
    }
  }

  /**
   * Aktualisiert internen Zustand, nachdem eine Info-Karte als neuer Stoff angesehen wurde.
   */
  onInfoSeen({ deck, card, progressRecord }) {
    const key = makeProgressKey(deck, card.id);
    this.progressMap.set(key, progressRecord);
  }

  /**
   * Plant die zu einer neuen Info-Karte gehörenden Abfragekarten 3 bis 8 Karten später ein (Regel 4).
   */
  _scheduleLinkedQuizCards(deckName, fach, infoCardId, emittedAtStep) {
    const deckObj = this.decks.find((d) => d.deck === deckName);
    if (!deckObj) return;

    const linked = deckObj.karten.filter((c) => {
      if (c.typ === 'info' || c.bezug !== infoCardId) return false;
      const key = makeProgressKey(deckName, c.id);
      const prog = this.progressMap.get(key);
      if (prog && prog.box >= 1) return false;
      if (this.linkedQueue.some((item) => item.key === key)) return false;
      if (this.emittedKeys.has(key)) return false;
      return true;
    });

    linked.forEach((c, idx) => {
      // Gleichmäßig im Fenster 3 bis 8 verteilen
      const spread = linked.length <= 1 ? 0 : Math.floor((idx * (LINKED_MAX_OFFSET - LINKED_MIN_OFFSET)) / Math.max(linked.length - 1, 1));
      const minStep = emittedAtStep + LINKED_MIN_OFFSET + Math.min(idx, 2);
      const maxStep = emittedAtStep + Math.max(LINKED_MAX_OFFSET, LINKED_MIN_OFFSET + idx + 2);
      const targetStep = Math.min(maxStep, emittedAtStep + LINKED_MIN_OFFSET + spread);

      this.linkedQueue.push({
        key: makeProgressKey(deckName, c.id),
        deck: deckName,
        fach,
        card: c,
        minStep,
        targetStep,
        maxStep,
        fromEarlierSession: false
      });
    });
  }

  _canEmitNewInfo() {
    if (this.voluntaryMode) return true;
    const usedToday = (this.stats.todayNewInfoCount || 0) + this.plannedNewInfoCount;
    return usedToday < (this.settings.maxNewInfoPerDay ?? 8);
  }

  _getDueReviewCandidates(todayStr) {
    const list = [];
    for (const d of this.decks) {
      for (const c of d.karten) {
        if (c.typ === 'info') continue;
        const key = makeProgressKey(d.deck, c.id);
        if (this.emittedKeys.has(key)) continue;
        if (this.retryQueue.some((r) => r.key === key)) continue;
        const prog = this.progressMap.get(key);
        if (prog && prog.box >= 1 && prog.dueDate && prog.dueDate <= todayStr) {
          list.push({
            key,
            deck: d.deck,
            fach: d.fach,
            card: c,
            dueDate: prog.dueDate,
            box: prog.box
          });
        }
      }
    }
    return list;
  }

  _getNextNewInfoCandidates() {
    if (!this._canEmitNewInfo()) return [];
    const list = [];
    // Pro Deck streng die erste noch nicht gesehene Info-Karte (Regel 4: Deck-Reihenfolge)
    for (const d of this.decks) {
      for (const c of d.karten) {
        if (c.typ !== 'info') continue;
        const key = makeProgressKey(d.deck, c.id);
        if (this.emittedKeys.has(key)) continue;
        const prog = this.progressMap.get(key);
        if (!prog || !prog.seenAsNew) {
          list.push({
            key,
            deck: d.deck,
            fach: d.fach,
            card: c,
            reason: 'new-info'
          });
          break; // pro Deck nur die nächste Info-Karte in Reihenfolge
        }
      }
    }
    return list;
  }

  _getStandaloneNewQuizCandidates() {
    const list = [];
    for (const d of this.decks) {
      const infoIds = new Set(d.karten.filter((c) => c.typ === 'info').map((c) => c.id));
      for (const c of d.karten) {
        if (c.typ === 'info') continue;
        if (c.bezug && infoIds.has(c.bezug)) continue; // gehört zu einer Info-Karte
        const key = makeProgressKey(d.deck, c.id);
        if (this.emittedKeys.has(key)) continue;
        const prog = this.progressMap.get(key);
        if (!prog || !prog.box || prog.box < 1) {
          list.push({
            key,
            deck: d.deck,
            fach: d.fach,
            card: c,
            reason: 'new-quiz'
          });
          break; // pro Deck geordnet
        }
      }
    }
    return list;
  }

  _getVoluntaryPracticeCandidates() {
    const list = [];
    for (const d of this.decks) {
      for (const c of d.karten) {
        if (c.typ === 'info') continue;
        const key = makeProgressKey(d.deck, c.id);
        if (this.retryQueue.some((r) => r.key === key)) continue;
        if (this.voluntaryRecentKeys.includes(key)) continue;
        const prog = this.progressMap.get(key);
        if (prog && prog.box >= 1) {
          list.push({
            key,
            deck: d.deck,
            fach: d.fach,
            card: c,
            box: prog.box,
            dueDate: prog.dueDate || '9999-12-31'
          });
        }
      }
    }
    if (list.length === 0 && this.voluntaryRecentKeys.length > 0) {
      this.voluntaryRecentKeys = [];
      return this._getVoluntaryPracticeCandidates();
    }
    list.sort((a, b) => (a.box - b.box) || a.dueDate.localeCompare(b.dueDate));
    return list;
  }

  /**
   * Wählt aus Kandidaten den besten Treffer nach Regel 5 (Themen und Decks mischen).
   */
  _pickBestInterleaved(candidates) {
    if (!candidates.length) return null;
    let best = candidates[0];
    let bestScore = -Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      let score = 0;
      if (this.lastThema && c.card.thema !== this.lastThema) {
        score += 100;
      }
      if (this.lastDeck && c.deck !== this.lastDeck) {
        score += 25;
      }
      // Leichte Bevorzugung früherer Fälligkeit / Reihenfolge
      score -= i * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  _emitRetryItem(retryIndex) {
    const [retryItem] = this.retryQueue.splice(retryIndex, 1);

    // Regel 3: Zugehörige Info-Karte (über "bezug") direkt davor erneut zeigen
    if (retryItem.card.bezug) {
      const infoKey = makeProgressKey(retryItem.deck, retryItem.card.bezug);
      const infoEntry = this.cardLookup.get(infoKey);
      if (infoEntry && infoEntry.card.typ === 'info') {
        this.immediateNext = {
          feedId: `retry-${this.stepCounter + 1}-${retryItem.key}`,
          key: retryItem.key,
          deck: retryItem.deck,
          fach: retryItem.fach,
          card: retryItem.card,
          reason: 'retry',
          isRetry: true,
          badgeText: 'Noch einmal üben'
        };
        return this._finalizeEmission({
          feedId: `retryinfo-${this.stepCounter}-${infoKey}`,
          key: infoKey,
          deck: infoEntry.deck,
          fach: infoEntry.fach,
          card: infoEntry.card,
          reason: 'retry-info',
          isRetryHelper: true,
          badgeText: 'Kurz auffrischen'
        }, false);
      }
    }

    return this._finalizeEmission({
      feedId: `retry-${this.stepCounter}-${retryItem.key}`,
      key: retryItem.key,
      deck: retryItem.deck,
      fach: retryItem.fach,
      card: retryItem.card,
      reason: 'retry',
      isRetry: true,
      badgeText: 'Noch einmal üben'
    }, false);
  }

  _finalizeEmission(item, markEmitted = true) {
    this.stepCounter += 1;
    this.lastThema = item.card.thema;
    this.lastDeck = item.deck;
    if (markEmitted) {
      this.emittedKeys.add(item.key);
    }
    return item;
  }

  /**
   * Liefert die nächste Karte für den Feed oder { done: true }.
   * Prioritätsreihenfolge bei Konflikten: Regel 3 > Regel 4 > Regel 5.
   */
  nextCard() {
    const todayStr = getTodayString();

    // 1. REGEL 3 (höchste Priorität): Unmittelbare Folge-Abfragekarte nach einer retry-info Karte
    if (this.immediateNext) {
      const next = this.immediateNext;
      this.immediateNext = null;
      return this._finalizeEmission(next, false);
    }

    // 2. REGEL 3: Fällige Wiederholungen fehlgeschlagener Karten (~5 Karten später)
    const dueRetryIdx = this.retryQueue.findIndex((r) => r.dueAtStep <= this.stepCounter);
    if (dueRetryIdx !== -1) {
      return this._emitRetryItem(dueRetryIdx);
    }

    // 3. REGEL 4: Dringende Abfragekarten (spätestens 8 Karten nach ihrer Info-Karte)
    const urgentLinked = this.linkedQueue.filter((item) => this.stepCounter >= item.maxStep);
    if (urgentLinked.length > 0) {
      const chosen = this._pickBestInterleaved(urgentLinked);
      this.linkedQueue = this.linkedQueue.filter((item) => item.key !== chosen.key);
      this.pickedNewCount += 1;
      return this._finalizeEmission({
        feedId: `linked-${this.stepCounter}-${chosen.key}`,
        key: chosen.key,
        deck: chosen.deck,
        fach: chosen.fach,
        card: chosen.card,
        reason: 'new-linked',
        badgeText: 'Neu abfragen'
      });
    }

    // Prüfen, welche regulären Pools verfügbar sind
    const dueReviews = this._getDueReviewCandidates(todayStr);
    const newInfoCandidates = this._getNextNewInfoCandidates();
    const standaloneNewQuiz = this._getStandaloneNewQuizCandidates();
    const newPool = [...newInfoCandidates, ...standaloneNewQuiz];

    // 4. REGEL 4 (im Fenster 3 bis 8 Karten): Abfragekarten einstreuen, wenn 70:30-Mix eine neue Karte wünscht oder nichts fällig ist
    const readyLinked = this.linkedQueue.filter((item) => this.stepCounter >= item.minStep);
    const totalPicked = this.pickedDueCount + this.pickedNewCount;
    const ratioWantsNew = dueReviews.length === 0 || (totalPicked > 0 && (this.pickedDueCount / totalPicked) >= 0.7);
    if (readyLinked.length > 0 && ratioWantsNew) {
      const diffThemaLinked = readyLinked.filter((item) => !this.lastThema || item.card.thema !== this.lastThema);
      if (diffThemaLinked.length > 0) {
        const chosen = this._pickBestInterleaved(diffThemaLinked);
        this.linkedQueue = this.linkedQueue.filter((item) => item.key !== chosen.key);
        this.pickedNewCount += 1;
        return this._finalizeEmission({
          feedId: `linked-${this.stepCounter}-${chosen.key}`,
          key: chosen.key,
          deck: chosen.deck,
          fach: chosen.fach,
          card: chosen.card,
          reason: 'new-linked',
          badgeText: 'Neu abfragen'
        });
      }
      // Falls alle bereiten Abfragekarten dasselbe Thema haben, schauen wir ob Pool 5 ein anderes Thema hat
      const hasOtherTopicInPool =
        dueReviews.some((c) => c.card.thema !== this.lastThema) ||
        newPool.some((c) => c.card.thema !== this.lastThema);
      if (!hasOtherTopicInPool) {
        const chosen = this._pickBestInterleaved(readyLinked);
        this.linkedQueue = this.linkedQueue.filter((item) => item.key !== chosen.key);
        this.pickedNewCount += 1;
        return this._finalizeEmission({
          feedId: `linked-${this.stepCounter}-${chosen.key}`,
          key: chosen.key,
          deck: chosen.deck,
          fach: chosen.fach,
          card: chosen.card,
          reason: 'new-linked',
          badgeText: 'Neu abfragen'
        });
      }
    }

    // 5. REGEL 5: Wiederholungen und neue Karten etwa 70 zu 30 mischen
    if (dueReviews.length > 0 || newPool.length > 0) {
      let chooseDue = false;
      if (dueReviews.length > 0 && newPool.length > 0) {
        const total = this.pickedDueCount + this.pickedNewCount;
        const currentDueRatio = total === 0 ? 0 : this.pickedDueCount / total;
        chooseDue = currentDueRatio < 0.7;

        // Sanftes Themen-Mischen: wenn der gewählte Pool nur das letzte Thema hat, der andere aber ein neues Thema
        const dueHasFreshTopic = dueReviews.some((c) => c.card.thema !== this.lastThema);
        const newHasFreshTopic = newPool.some((c) => c.card.thema !== this.lastThema);
        if (chooseDue && !dueHasFreshTopic && newHasFreshTopic) {
          chooseDue = false;
        } else if (!chooseDue && !newHasFreshTopic && dueHasFreshTopic) {
          chooseDue = true;
        }
      } else {
        chooseDue = dueReviews.length > 0;
      }

      if (chooseDue) {
        const chosen = this._pickBestInterleaved(dueReviews);
        this.pickedDueCount += 1;
        return this._finalizeEmission({
          feedId: `due-${this.stepCounter}-${chosen.key}`,
          key: chosen.key,
          deck: chosen.deck,
          fach: chosen.fach,
          card: chosen.card,
          reason: 'due-review',
          box: chosen.box,
          badgeText: `Wiederholung · Stufe ${chosen.box}`
        });
      } else {
        const chosen = this._pickBestInterleaved(newPool);
        this.pickedNewCount += 1;
        if (chosen.card.typ === 'info') {
          this.plannedNewInfoCount += 1;
          const emittedStep = this.stepCounter + 1;
          this._scheduleLinkedQuizCards(chosen.deck, chosen.fach, chosen.card.id, emittedStep);
          return this._finalizeEmission({
            feedId: `newinfo-${this.stepCounter}-${chosen.key}`,
            key: chosen.key,
            deck: chosen.deck,
            fach: chosen.fach,
            card: chosen.card,
            reason: 'new-info',
            badgeText: 'Neuer Stoff'
          });
        }
        return this._finalizeEmission({
          feedId: `newquiz-${this.stepCounter}-${chosen.key}`,
          key: chosen.key,
          deck: chosen.deck,
          fach: chosen.fach,
          card: chosen.card,
          reason: 'new-quiz',
          badgeText: 'Neue Karte'
        });
      }
    }

    // 6. Restliche geplante Abfragekarten (falls keine Füllkarten mehr übrig sind)
    if (this.linkedQueue.length > 0) {
      const chosen = this._pickBestInterleaved(this.linkedQueue);
      this.linkedQueue = this.linkedQueue.filter((item) => item.key !== chosen.key);
      return this._finalizeEmission({
        feedId: `linked-${this.stepCounter}-${chosen.key}`,
        key: chosen.key,
        deck: chosen.deck,
        fach: chosen.fach,
        card: chosen.card,
        reason: 'new-linked',
        badgeText: 'Neu abfragen'
      });
    }

    // 7. Restliche Wiederholungen fehlgeschlagener Karten vor Sitzungsende
    if (this.retryQueue.length > 0) {
      return this._emitRetryItem(0);
    }

    // 8. Freiwillig weiterlernen: wenn auch alle neuen Karten durch sind, vorgezogene Übungskarten liefern
    if (this.voluntaryMode) {
      const extra = this._getVoluntaryPracticeCandidates();
      if (extra.length > 0) {
        const chosen = this._pickBestInterleaved(extra);
        this.voluntaryRecentKeys.push(chosen.key);
        return this._finalizeEmission({
          feedId: `vol-${this.stepCounter}-${chosen.key}`,
          key: chosen.key,
          deck: chosen.deck,
          fach: chosen.fach,
          card: chosen.card,
          reason: 'voluntary-review',
          box: chosen.box,
          badgeText: `Freiwillig · Stufe ${chosen.box}`
        }, false);
      }
    }

    // 9. Regel 9: Für heute fertig!
    return { done: true };
  }
}

/**
 * Hilfsfunktion für Fortschrittsanzeige pro Deck und Startseiten-Übersicht.
 */
export function computeDeckSummary(deckObj, progressMap, todayStr = getTodayString()) {
  let totalCards = deckObj.karten.length;
  let quizCards = 0;
  let infoCards = 0;
  let learnedCount = 0;
  let dueCount = 0;
  let masteredCount = 0;

  for (const c of deckObj.karten) {
    const key = makeProgressKey(deckObj.deck, c.id);
    const prog = progressMap.get(key);
    if (c.typ === 'info') {
      infoCards += 1;
      if (prog && prog.seenAsNew) {
        learnedCount += 1;
      }
    } else {
      quizCards += 1;
      if (prog && prog.box >= 1) {
        learnedCount += 1;
        if (prog.box >= 4) masteredCount += 1;
        if (prog.dueDate && prog.dueDate <= todayStr) {
          dueCount += 1;
        }
      }
    }
  }

  const percent = totalCards > 0 ? Math.round((learnedCount / totalCards) * 100) : 0;

  return {
    totalCards,
    infoCards,
    quizCards,
    learnedCount,
    dueCount,
    masteredCount,
    percent
  };
}
