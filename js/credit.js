// Zeitguthaben (nur Anzeige), Tagesstatistik und Lern-Streak

import { daysBetween, getTodayString, clamp } from './utils.js';
import { getCredit, saveCredit, getStats, saveStats, getSettings } from './db.js';

export const INFO_MIN_VIEW_SECONDS = 5;

export function normalizeCreditForToday(credit, todayStr = getTodayString()) {
  if (credit.earnedTodayDate === todayStr) {
    return credit;
  }
  // Guthaben (balanceMinutes) bleibt über Mitternacht bestehen!
  return {
    ...credit,
    earnedTodayMinutes: 0,
    spentTodayMinutes: 0,
    earnedTodayDate: todayStr,
    creditedCardsToday: []
  };
}

export function normalizeStatsForToday(stats, todayStr = getTodayString()) {
  const updated = { ...stats };
  if (updated.todayDate !== todayStr) {
    updated.todayDate = todayStr;
    updated.todayCardsCount = 0;
    updated.todayNewInfoCount = 0;
    updated.todayRatedCount = 0;
    updated.todayCorrectCount = 0;
  }
  if (updated.lastStudyDate) {
    const gap = daysBetween(updated.lastStudyDate, todayStr);
    if (gap > 1) {
      updated.streakDays = 0;
    }
  }
  return updated;
}

export async function getFreshCreditAndStats() {
  const todayStr = getTodayString();
  const [rawCredit, rawStats, settings] = await Promise.all([
    getCredit(),
    getStats(),
    getSettings()
  ]);

  const credit = normalizeCreditForToday(rawCredit, todayStr);
  const stats = normalizeStatsForToday(rawStats, todayStr);

  if (credit.earnedTodayDate !== rawCredit.earnedTodayDate) {
    await saveCredit(credit);
  }
  if (stats.todayDate !== rawStats.todayDate || stats.streakDays !== rawStats.streakDays) {
    await saveStats(stats);
  }

  return { credit, stats, settings };
}

/**
 * Verbucht eine echt gelernte Karte für Zeitguthaben, Tagesstatistik und Streak.
 * Jede Karte (cardKey = deck::id) zählt höchstens einmal pro Tag fürs Guthaben.
 */
export async function recordQualifiedCard({ cardKey, isNewInfo = false, isQuiz = false, wasCorrect = false }) {
  const todayStr = getTodayString();
  const { credit, stats, settings } = await getFreshCreditAndStats();

  // Streak & Tagesstatistik aktualisieren
  if (stats.lastStudyDate !== todayStr) {
    if (stats.lastStudyDate && daysBetween(stats.lastStudyDate, todayStr) === 1) {
      stats.streakDays = (stats.streakDays || 0) + 1;
    } else {
      stats.streakDays = 1;
    }
    stats.lastStudyDate = todayStr;
  }

  stats.todayCardsCount = (stats.todayCardsCount || 0) + 1;
  if (isNewInfo) {
    stats.todayNewInfoCount = (stats.todayNewInfoCount || 0) + 1;
  }
  if (isQuiz) {
    stats.todayRatedCount = (stats.todayRatedCount || 0) + 1;
    if (wasCorrect) {
      stats.todayCorrectCount = (stats.todayCorrectCount || 0) + 1;
    }
  }

  // Guthaben berechnen (jede Karte höchstens einmal pro Tag)
  let minutesAdded = 0;
  let alreadyCreditedToday = false;
  let hitCap = false;

  const creditedSet = new Set(Array.isArray(credit.creditedCardsToday) ? credit.creditedCardsToday : []);
  if (creditedSet.has(cardKey)) {
    alreadyCreditedToday = true;
  } else {
    creditedSet.add(cardKey);
    credit.creditedCardsToday = Array.from(creditedSet);

    const cardsPerUnit = Math.max(1, Number(settings.creditCardsPerUnit) || 10);
    const minutesPerUnit = Math.max(1, Number(settings.creditMinutesPerUnit) || 5);
    const maxMinutes = Math.max(5, Number(settings.creditMaxMinutes) || 60);

    const minutesPerCard = minutesPerUnit / cardsPerUnit;
    const totalPending = (Number(credit.cardFractionCarry) || 0) + minutesPerCard;
    const wholeMinutes = Math.floor(totalPending + 1e-9);
    credit.cardFractionCarry = Math.max(0, totalPending - wholeMinutes);

    if (wholeMinutes > 0) {
      const currentBal = Number(credit.balanceMinutes) || 0;
      const spaceLeft = Math.max(0, maxMinutes - currentBal);
      const actualAdd = Math.min(wholeMinutes, spaceLeft);
      if (actualAdd > 0) {
        credit.balanceMinutes = currentBal + actualAdd;
        credit.earnedTodayMinutes = (Number(credit.earnedTodayMinutes) || 0) + actualAdd;
        minutesAdded = actualAdd;
      }
      if (currentBal + actualAdd >= maxMinutes) {
        hitCap = true;
      }
    }
  }

  await Promise.all([saveCredit(credit), saveStats(stats)]);

  return {
    credit,
    stats,
    minutesAdded,
    alreadyCreditedToday,
    hitCap
  };
}

/**
 * Zieht genutzte Social-Media-Minuten vom Guthaben ab.
 */
export async function spendSocialMediaMinutes(minutes) {
  const amount = Math.floor(Number(minutes));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Bitte gib eine positive Minutenzahl ein.');
  }
  const { credit } = await getFreshCreditAndStats();
  const prev = Number(credit.balanceMinutes) || 0;
  const deducted = Math.min(prev, amount);
  credit.balanceMinutes = clamp(prev - amount, 0, 9999);
  credit.spentTodayMinutes = (Number(credit.spentTodayMinutes) || 0) + deducted;
  await saveCredit(credit);
  return { credit, deducted };
}
