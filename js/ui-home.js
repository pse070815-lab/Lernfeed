// Startseite: Zeitguthaben, Tagesziel, Streak und Fortschritt pro Deck

import { getAllDecks, getProgressMap } from './db.js';
import { getFreshCreditAndStats, spendSocialMediaMinutes } from './credit.js';
import { computeDeckSummary } from './scheduler.js';
import { escapeHtml, getSubjectAccent, getTodayString } from './utils.js';

export class HomeController {
  constructor({ viewEl, spendModalEl, onStartFeed, showToast }) {
    this.viewEl = viewEl;
    this.spendModalEl = spendModalEl;
    this.onStartFeed = onStartFeed;
    this.showToast = showToast;

    this._bindSpendModal();
  }

  _bindSpendModal() {
    const closeBtns = this.spendModalEl.querySelectorAll('[data-action="close-spend"]');
    closeBtns.forEach((btn) => {
      btn.addEventListener('click', () => this._closeSpendModal());
    });

    this.spendModalEl.addEventListener('click', (e) => {
      if (e.target === this.spendModalEl) {
        this._closeSpendModal();
      }
    });

    const inputEl = this.spendModalEl.querySelector('[data-role="spend-input"]');
    const quickBtns = this.spendModalEl.querySelectorAll('[data-quick-min]');
    quickBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (inputEl) inputEl.value = btn.dataset.quickMin;
      });
    });

    const form = this.spendModalEl.querySelector('[data-role="spend-form"]');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = this.spendModalEl.querySelector('[data-role="spend-error"]');
        if (errEl) errEl.textContent = '';
        const val = Number(inputEl ? inputEl.value : 0);
        try {
          const { deducted } = await spendSocialMediaMinutes(val);
          this._closeSpendModal();
          await this.render();
          if (this.showToast) {
            this.showToast(
              deducted > 0
                ? `${deducted} Min vom Guthaben abgezogen`
                : 'Dein Guthaben war bereits bei 0 Min'
            );
          }
        } catch (err) {
          if (errEl) errEl.textContent = err.message;
        }
      });
    }
  }

  _openSpendModal(currentBalance) {
    const balEl = this.spendModalEl.querySelector('[data-role="spend-current-balance"]');
    const inputEl = this.spendModalEl.querySelector('[data-role="spend-input"]');
    const errEl = this.spendModalEl.querySelector('[data-role="spend-error"]');
    if (balEl) balEl.textContent = `${currentBalance} Min`;
    if (errEl) errEl.textContent = '';
    if (inputEl) {
      inputEl.value = currentBalance > 0 ? String(Math.min(10, currentBalance)) : '5';
    }
    this.spendModalEl.classList.remove('is-hidden');
  }

  _closeSpendModal() {
    this.spendModalEl.classList.add('is-hidden');
  }

  async render() {
    const todayStr = getTodayString();
    const [decks, progressMap, fresh] = await Promise.all([
      getAllDecks(),
      getProgressMap(),
      getFreshCreditAndStats()
    ]);

    const { credit, stats, settings } = fresh;
    const balance = credit.balanceMinutes || 0;
    const maxMin = settings.creditMaxMinutes || 60;
    const balancePct = Math.min(100, Math.round((balance / Math.max(1, maxMin)) * 100));

    const goal = settings.dailyGoalCards || 20;
    const todayCards = stats.todayCardsCount || 0;
    const goalPct = Math.min(100, Math.round((todayCards / Math.max(1, goal)) * 100));

    const streak = stats.streakDays || 0;
    const streakText = streak === 1 ? '1 Tag' : `${streak} Tage`;

    let totalDue = 0;
    const deckSummaries = decks.map((d) => {
      const summary = computeDeckSummary(d, progressMap, todayStr);
      totalDue += summary.dueCount;
      return { deck: d, summary };
    });

    const decksHtml = deckSummaries.length
      ? deckSummaries
          .map(({ deck, summary }) => {
            const accent = getSubjectAccent(deck.fach);
            return `
              <div class="deck-progress-item" style="--accent:${accent.hex}; --accent-soft:${accent.soft}; --accent-border:${accent.border}">
                <div class="deck-progress-top">
                  <div class="deck-progress-titles">
                    <span class="chip chip-subject chip-sm">${escapeHtml(deck.fach)}</span>
                    <span class="deck-progress-name">${escapeHtml(deck.deck)}</span>
                  </div>
                  <span class="deck-progress-pct">${summary.percent} %</span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width:${summary.percent}%"></div>
                </div>
                <div class="deck-progress-sub">
                  <span>${summary.learnedCount} von ${summary.totalCards} Karten gelernt</span>
                  <span>${summary.dueCount > 0 ? `${summary.dueCount} heute fällig` : 'Alles aktuell'}</span>
                </div>
              </div>
            `;
          })
          .join('')
      : `<div class="empty-inline">Noch keine Decks angelegt. Importiere ein Deck im Reiter "Decks".</div>`;

    this.viewEl.innerHTML = `
      <div class="page-scroll">
        <header class="page-header">
          <h1 class="app-brand">LernFeed</h1>
          <span class="pill-due">${totalDue > 0 ? `${totalDue} fällig` : 'Bereit zum Lernen'}</span>
        </header>

        <section class="hero-credit-card">
          <div class="hero-label">Dein Guthaben: ${balance} Min</div>
          <div class="hero-sub">
            <span>Heute verdient: <strong>+${credit.earnedTodayMinutes || 0} Min</strong></span>
            <span>Max. ${maxMin} Min</span>
          </div>
          <div class="progress-track hero-track">
            <div class="progress-fill hero-fill" style="width:${balancePct}%"></div>
          </div>
          <div class="hero-rule-note">
            ${settings.creditCardsPerUnit} Karten = ${settings.creditMinutesPerUnit} Min · Guthaben bleibt über Mitternacht erhalten
          </div>
          <div class="hero-actions">
            <button type="button" class="btn-primary btn-full" data-action="start-feed">Jetzt lernen</button>
            <button type="button" class="btn-secondary btn-full" data-action="open-spend">Social-Media-Zeit genutzt</button>
          </div>
        </section>

        <section class="stats-row">
          <div class="stat-card">
            <div class="stat-card-top">
              <span class="stat-card-label">Tagesziel</span>
              <span class="stat-card-value">${todayCards} / ${goal}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill stat-fill-goal" style="width:${goalPct}%"></div>
            </div>
            <div class="stat-card-foot">
              ${stats.todayNewInfoCount || 0} / ${settings.maxNewInfoPerDay} neue Info-Karten
            </div>
          </div>

          <div class="stat-card stat-card-streak">
            <div class="stat-card-top">
              <span class="stat-card-label">Streak</span>
            </div>
            <div class="streak-big">${streakText}</div>
            <div class="stat-card-foot">Lerntage in Folge</div>
          </div>
        </section>

        <section class="section-block">
          <div class="section-heading">
            <h2>Fortschritt pro Deck</h2>
            <span class="section-count">${decks.length} ${decks.length === 1 ? 'Deck' : 'Decks'}</span>
          </div>
          <div class="deck-progress-list">
            ${decksHtml}
          </div>
        </section>
      </div>
    `;

    const startBtn = this.viewEl.querySelector('[data-action="start-feed"]');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (this.onStartFeed) this.onStartFeed();
      });
    }

    const spendBtn = this.viewEl.querySelector('[data-action="open-spend"]');
    if (spendBtn) {
      spendBtn.addEventListener('click', () => {
        this._openSpendModal(balance);
      });
    }
  }
}
