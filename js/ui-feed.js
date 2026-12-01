// Vollbild-Lernfeed mit CSS Scroll Snap, Abrufüben, 5-Sekunden-Regel und Zwischenstand

import {
  getSubjectAccent,
  escapeHtml,
  formatMultiline,
  renderClozeHtml,
  cardTypeLabel,
  getTodayString,
  makeProgressKey
} from './utils.js';
import { getAllDecks, getProgressMap, putProgress } from './db.js';
import {
  FeedScheduler,
  computeNextLeitnerState,
  CHECKPOINT_EVERY_N_CARDS
} from './scheduler.js';
import {
  INFO_MIN_VIEW_SECONDS,
  getFreshCreditAndStats,
  recordQualifiedCard
} from './credit.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

export class FeedController {
  constructor({ containerEl, hudCreditEl, hudProgressEl, checkpointModalEl, onStateChanged, onGoHome, showToast }) {
    this.containerEl = containerEl;
    this.hudCreditEl = hudCreditEl;
    this.hudProgressEl = hudProgressEl;
    this.checkpointModalEl = checkpointModalEl;
    this.onStateChanged = onStateChanged;
    this.onGoHome = onGoHome;
    this.showToast = showToast;

    this.scheduler = null;
    this.renderedItems = [];
    this.slideMap = new Map(); // feedId -> { item, el, state }
    this.activeFeedId = null;
    this.isFeedVisible = false;
    this.voluntaryMode = false;
    this.reachedEnd = false;

    // Sitzungs-Zwischenstand (alle 20 Karten)
    this.sessionCompletedCards = 0;
    this.blockCards = 0;
    this.blockRated = 0;
    this.blockCorrect = 0;
    this.blockMinutes = 0;

    // 5-Sekunden-Timer für aktive Info-Karte
    this.infoTimerInterval = null;
    this.observer = null;

    this._bindEvents();
  }

  _bindEvents() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._pauseInfoTimer();
      } else if (this.isFeedVisible) {
        this._resumeInfoTimerIfNeeded();
      }
    });

    // Zwischenstand-Buttons
    const btnContinue = this.checkpointModalEl.querySelector('[data-action="checkpoint-continue"]');
    const btnPause = this.checkpointModalEl.querySelector('[data-action="checkpoint-pause"]');
    if (btnContinue) {
      btnContinue.addEventListener('click', () => {
        this._hideCheckpoint();
        this._scrollToNextSlide();
      });
    }
    if (btnPause) {
      btnPause.addEventListener('click', () => {
        this._hideCheckpoint();
        if (this.onGoHome) this.onGoHome();
      });
    }
  }

  setVisible(visible) {
    this.isFeedVisible = visible;
    if (visible) {
      this._resumeInfoTimerIfNeeded();
    } else {
      this._pauseInfoTimer();
    }
  }

  async initFeed({ resetSession = false, voluntaryMode = false } = {}) {
    this._pauseInfoTimer();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    if (resetSession) {
      this.sessionCompletedCards = 0;
      this.blockCards = 0;
      this.blockRated = 0;
      this.blockCorrect = 0;
      this.blockMinutes = 0;
    }

    this.voluntaryMode = voluntaryMode;
    this.reachedEnd = false;
    this.renderedItems = [];
    this.slideMap.clear();
    this.activeFeedId = null;
    this.containerEl.innerHTML = '';
    this.containerEl.scrollTop = 0;

    const [decks, progressMap, fresh] = await Promise.all([
      getAllDecks(),
      getProgressMap(),
      getFreshCreditAndStats()
    ]);

    this._updateHud(fresh.credit, fresh.stats, fresh.settings);

    if (!decks.length) {
      this._renderEmptyDecksSlide();
      return;
    }

    this.scheduler = new FeedScheduler({
      decks,
      progressMap,
      settings: fresh.settings,
      stats: fresh.stats,
      voluntaryMode: this.voluntaryMode
    });

    this._setupObserver();

    // Erste 2 Slides vorbereiten, damit CSS Scroll Snap sofort flüssig greift
    this._appendNextFromScheduler();
    this._appendNextFromScheduler();
  }

  async refreshHud() {
    const fresh = await getFreshCreditAndStats();
    this._updateHud(fresh.credit, fresh.stats, fresh.settings);
    this._refreshDoneSlideStats(fresh);
  }

  _updateHud(credit, stats, settings) {
    if (this.hudCreditEl) {
      this.hudCreditEl.textContent = `${credit.balanceMinutes} Min`;
    }
    if (this.hudProgressEl) {
      const goal = settings.dailyGoalCards || 20;
      this.hudProgressEl.textContent = `${stats.todayCardsCount} / ${goal} Karten`;
    }
  }

  _setupObserver() {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const feedId = entry.target.dataset.feedId;
            if (feedId && feedId !== this.activeFeedId) {
              this._onSlideBecameActive(feedId);
            }
          }
        }
      },
      {
        root: this.containerEl,
        threshold: [0.6, 0.85]
      }
    );
  }

  _onSlideBecameActive(feedId) {
    this._pauseInfoTimer();
    this.activeFeedId = feedId;

    const idx = this.renderedItems.findIndex((i) => i.feedId === feedId);
    // Wenn wir bei der vorletzten oder letzten Karte sind, rechtzeitig die nächste anhängen
    if (idx !== -1 && idx >= this.renderedItems.length - 2 && !this.reachedEnd) {
      this._appendNextFromScheduler();
    }

    this._resumeInfoTimerIfNeeded();
  }

  _appendNextFromScheduler() {
    if (!this.scheduler || this.reachedEnd) return;
    const next = this.scheduler.nextCard();
    if (!next || next.done) {
      this.reachedEnd = true;
      this._renderDoneSlide();
      return;
    }

    this.renderedItems.push(next);
    const slideEl = this._createCardSlide(next);
    this.containerEl.appendChild(slideEl);
    this.slideMap.set(next.feedId, {
      item: next,
      el: slideEl,
      state: {
        revealed: false,
        completed: false,
        selectedOption: null,
        rating: null,
        elapsedMs: 0
      }
    });

    if (this.observer) {
      this.observer.observe(slideEl);
    }

    if (!this.activeFeedId) {
      this._onSlideBecameActive(next.feedId);
    }
  }

  _createCardSlide(item) {
    const { card, deck, fach, badgeText } = item;
    const accent = getSubjectAccent(fach);
    const slide = document.createElement('section');
    slide.className = 'feed-slide';
    slide.dataset.feedId = item.feedId;
    slide.style.setProperty('--accent', accent.hex);
    slide.style.setProperty('--accent-soft', accent.soft);
    slide.style.setProperty('--accent-border', accent.border);

    let bodyHtml = '';
    if (card.typ === 'info') {
      bodyHtml = this._buildInfoBody(card);
    } else if (card.typ === 'frage') {
      bodyHtml = this._buildFrageBody(card);
    } else if (card.typ === 'lueckentext') {
      bodyHtml = this._buildLueckentextBody(card);
    } else if (card.typ === 'auswahl') {
      bodyHtml = this._buildAuswahlBody(card);
    } else if (card.typ === 'rechnung') {
      bodyHtml = this._buildRechnungBody(card);
    }

    slide.innerHTML = `
      <article class="study-card type-${escapeHtml(card.typ)}">
        <header class="card-header">
          <div class="card-meta-row">
            <span class="chip chip-subject">${escapeHtml(fach)}</span>
            <span class="chip chip-type">${escapeHtml(cardTypeLabel(card.typ))}</span>
            ${badgeText ? `<span class="chip chip-reason">${escapeHtml(badgeText)}</span>` : ''}
          </div>
          <div class="card-deck-topic">
            <span class="card-topic">${escapeHtml(card.thema)}</span>
            <span class="card-deck-name">${escapeHtml(deck)}</span>
          </div>
        </header>

        <div class="card-scroll-body">
          ${bodyHtml}
        </div>

        <footer class="card-footer" data-role="card-footer">
          ${card.typ === 'info' ? this._buildInfoFooter() : this._buildQuizFooter(card.typ)}
        </footer>
      </article>
    `;

    this._wireCardInteractions(slide, item);
    return slide;
  }

  _buildInfoBody(card) {
    return `
      <h2 class="card-title">${escapeHtml(card.titel)}</h2>
      <div class="card-prose">${formatMultiline(card.text)}</div>
      ${
        card.beispiel
          ? `<div class="callout-box callout-example">
               <div class="callout-label">Beispiel</div>
               <div class="callout-text">${formatMultiline(card.beispiel)}</div>
             </div>`
          : ''
      }
    `;
  }

  _buildInfoFooter() {
    return `
      <div class="info-progress-row" data-role="info-status">
        <div class="info-timer-bar">
          <div class="info-timer-fill" data-role="info-timer-fill" style="width:0%"></div>
        </div>
        <div class="info-status-meta">
          <span class="info-status-text" data-role="info-status-text">Noch ${INFO_MIN_VIEW_SECONDS} s ruhig lesen</span>
          <button type="button" class="btn-next-subtle" data-action="next-slide" aria-label="Zur nächsten Karte">Weiter ↓</button>
        </div>
      </div>
    `;
  }

  _buildFrageBody(card) {
    return `
      <div class="card-prompt">${formatMultiline(card.frage)}</div>
      <button type="button" class="reveal-trigger" data-action="reveal">
        <span class="reveal-hint">Erst im Kopf beantworten, dann tippen</span>
        <span class="reveal-pill">Antwort zeigen</span>
      </button>
      <div class="answer-panel is-hidden" data-role="answer-panel">
        <div class="answer-block">
          <div class="answer-label">Lösung</div>
          <div class="answer-text">${formatMultiline(card.antwort)}</div>
        </div>
        ${this._buildExplanationHtml(card.erklaerung)}
      </div>
    `;
  }

  _buildLueckentextBody(card) {
    return `
      <div class="card-prompt cloze-text" data-role="cloze-text">
        ${renderClozeHtml(card.text, false)}
      </div>
      <button type="button" class="reveal-trigger" data-action="reveal">
        <span class="reveal-hint">Erst im Kopf beantworten, dann tippen</span>
        <span class="reveal-pill">Lücke aufdecken</span>
      </button>
      <div class="answer-panel is-hidden" data-role="answer-panel">
        ${this._buildExplanationHtml(card.erklaerung)}
      </div>
    `;
  }

  _buildAuswahlBody(card) {
    const optionsHtml = card.optionen
      .map(
        (opt, idx) => `
          <button type="button" class="choice-btn" data-action="choose-option" data-option-index="${idx}">
            <span class="choice-letter">${OPTION_LETTERS[idx] || idx + 1}</span>
            <span class="choice-text">${escapeHtml(opt)}</span>
          </button>
        `
      )
      .join('');

    return `
      <div class="card-prompt">${formatMultiline(card.frage)}</div>
      <div class="choice-list" data-role="choice-list">
        ${optionsHtml}
      </div>
      <div class="answer-panel is-hidden" data-role="answer-panel">
        <div class="choice-feedback" data-role="choice-feedback"></div>
        ${this._buildExplanationHtml(card.erklaerung)}
      </div>
    `;
  }

  _buildRechnungBody(card) {
    const stepsHtml = card.schritte
      .map(
        (step, idx) => `
          <li class="calc-step">
            <span class="calc-step-num">${idx + 1}</span>
            <span class="calc-step-text">${formatMultiline(step)}</span>
          </li>
        `
      )
      .join('');

    return `
      <div class="card-prompt">${formatMultiline(card.aufgabe)}</div>
      <button type="button" class="reveal-trigger" data-action="reveal">
        <span class="reveal-hint">Erst im Kopf beantworten, dann tippen</span>
        <span class="reveal-pill">Rechenweg zeigen</span>
      </button>
      <div class="answer-panel is-hidden" data-role="answer-panel">
        <div class="answer-block">
          <div class="answer-label">Rechenweg</div>
          <ol class="calc-steps-list">${stepsHtml}</ol>
          <div class="calc-result">
            <span class="calc-result-label">Ergebnis</span>
            <span class="calc-result-val">${formatMultiline(card.ergebnis)}</span>
          </div>
        </div>
        ${this._buildExplanationHtml(card.erklaerung)}
      </div>
    `;
  }

  _buildExplanationHtml(erklaerung) {
    if (!erklaerung) return '';
    return `
      <div class="callout-box callout-explanation">
        <div class="callout-label">Erklärung</div>
        <div class="callout-text">${formatMultiline(erklaerung)}</div>
      </div>
    `;
  }

  _buildQuizFooter(typ) {
    if (typ === 'auswahl') {
      return `
        <div class="footer-hint" data-role="footer-hint">Wähle die passende Antwort</div>
        <div class="rated-summary is-hidden" data-role="rated-summary">
          <span class="rated-badge" data-role="rated-badge"></span>
          <button type="button" class="btn-next-primary" data-action="next-slide">Nächste Karte ↓</button>
        </div>
      `;
    }
    return `
      <div class="footer-hint" data-role="footer-hint">Tippe oben zum Aufdecken</div>
      <div class="rating-group is-hidden" data-role="rating-group">
        <button type="button" class="rate-btn rate-miss" data-action="rate" data-rating="nicht">Nicht gewusst</button>
        <button type="button" class="rate-btn rate-unsure" data-action="rate" data-rating="unsicher">Unsicher</button>
        <button type="button" class="rate-btn rate-known" data-action="rate" data-rating="gewusst">Gewusst</button>
      </div>
      <div class="rated-summary is-hidden" data-role="rated-summary">
        <span class="rated-badge" data-role="rated-badge"></span>
        <button type="button" class="btn-next-primary" data-action="next-slide">Nächste Karte ↓</button>
      </div>
    `;
  }

  _wireCardInteractions(slideEl, item) {
    const { card } = item;

    const revealBtn = slideEl.querySelector('[data-action="reveal"]');
    if (revealBtn) {
      revealBtn.addEventListener('click', () => {
        this._handleReveal(item.feedId);
      });
    }

    slideEl.querySelectorAll('[data-action="rate"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rating = btn.dataset.rating;
        this._handleQuizRating(item.feedId, rating);
      });
    });

    if (card.typ === 'auswahl') {
      slideEl.querySelectorAll('[data-action="choose-option"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.optionIndex);
          this._handleChoiceSelection(item.feedId, idx);
        });
      });
    }

    slideEl.querySelectorAll('[data-action="next-slide"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._scrollToNextSlide();
      });
    });
  }

  _handleReveal(feedId) {
    const entry = this.slideMap.get(feedId);
    if (!entry || entry.state.revealed) return;
    entry.state.revealed = true;

    const { el, item } = entry;
    const revealBtn = el.querySelector('[data-action="reveal"]');
    const answerPanel = el.querySelector('[data-role="answer-panel"]');
    const footerHint = el.querySelector('[data-role="footer-hint"]');
    const ratingGroup = el.querySelector('[data-role="rating-group"]');

    if (item.card.typ === 'lueckentext') {
      const clozeEl = el.querySelector('[data-role="cloze-text"]');
      if (clozeEl) {
        clozeEl.innerHTML = renderClozeHtml(item.card.text, true);
      }
    }

    if (revealBtn) revealBtn.classList.add('is-hidden');
    if (answerPanel) {
      answerPanel.classList.remove('is-hidden');
      answerPanel.classList.add('is-revealing');
    }
    if (footerHint) footerHint.classList.add('is-hidden');
    if (ratingGroup) ratingGroup.classList.remove('is-hidden');
  }

  async _handleChoiceSelection(feedId, selectedIdx) {
    const entry = this.slideMap.get(feedId);
    if (!entry || entry.state.completed) return;

    const { el, item } = entry;
    const isCorrect = selectedIdx === item.card.richtig;
    entry.state.revealed = true;
    entry.state.selectedOption = selectedIdx;

    el.querySelectorAll('[data-action="choose-option"]').forEach((btn) => {
      const idx = Number(btn.dataset.optionIndex);
      btn.disabled = true;
      if (idx === item.card.richtig) {
        btn.classList.add('is-correct');
      } else if (idx === selectedIdx && !isCorrect) {
        btn.classList.add('is-wrong');
      } else {
        btn.classList.add('is-dimmed');
      }
    });

    const feedbackEl = el.querySelector('[data-role="choice-feedback"]');
    if (feedbackEl) {
      feedbackEl.textContent = isCorrect ? 'Richtig beantwortet' : 'Leider nicht richtig';
      feedbackEl.className = `choice-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}`;
    }

    const answerPanel = el.querySelector('[data-role="answer-panel"]');
    if (answerPanel) {
      answerPanel.classList.remove('is-hidden');
      answerPanel.classList.add('is-revealing');
    }

    // Regel 2: Auswahlkarten automatisch bewerten (richtig = Gewusst, falsch = Nicht gewusst)
    await this._handleQuizRating(feedId, isCorrect ? 'gewusst' : 'nicht');
  }

  async _handleQuizRating(feedId, rating) {
    const entry = this.slideMap.get(feedId);
    if (!entry || entry.state.completed) return;
    entry.state.completed = true;
    entry.state.rating = rating;

    const { el, item } = entry;
    const todayStr = getTodayString();
    const cardKey = makeProgressKey(item.deck, item.card.id);
    const prevProg = this.scheduler.progressMap.get(cardKey);

    const nextLeitner = computeNextLeitnerState(prevProg, rating, todayStr, Boolean(item.isRetry));
    const progressRecord = {
      key: cardKey,
      deck: item.deck,
      cardId: item.card.id,
      typ: item.card.typ,
      box: nextLeitner.box,
      dueDate: nextLeitner.dueDate,
      lastReviewed: todayStr,
      seenAsNew: true,
      reviewCount: ((prevProg && prevProg.reviewCount) || 0) + 1,
      correctCount: ((prevProg && prevProg.correctCount) || 0) + (rating === 'gewusst' ? 1 : 0)
    };

    await putProgress(progressRecord);
    this.scheduler.onCardRated({
      deck: item.deck,
      fach: item.fach,
      card: item.card,
      rating,
      progressRecord
    });

    // Zeitguthaben, Tagesstatistik und Streak verbuchen
    const creditResult = await recordQualifiedCard({
      cardKey,
      isNewInfo: false,
      isQuiz: true,
      wasCorrect: rating === 'gewusst'
    });

    // Footer-Status aktualisieren
    const footerHint = el.querySelector('[data-role="footer-hint"]');
    const ratingGroup = el.querySelector('[data-role="rating-group"]');
    const ratedSummary = el.querySelector('[data-role="rated-summary"]');
    const ratedBadge = el.querySelector('[data-role="rated-badge"]');

    if (footerHint) footerHint.classList.add('is-hidden');
    if (ratingGroup) ratingGroup.classList.add('is-hidden');
    if (ratedSummary) ratedSummary.classList.remove('is-hidden');

    if (ratedBadge) {
      if (rating === 'gewusst') {
        ratedBadge.textContent = `Gewusst · Stufe ${nextLeitner.box}`;
        ratedBadge.className = 'rated-badge is-known';
      } else if (rating === 'unsicher') {
        ratedBadge.textContent = `Unsicher · Stufe ${nextLeitner.box}`;
        ratedBadge.className = 'rated-badge is-unsure';
      } else {
        ratedBadge.textContent = 'Kommt in ca. 5 Karten noch mal';
        ratedBadge.className = 'rated-badge is-miss';
      }
    }

    // Falls am Ende des Feeds durch "Nicht gewusst" noch Wiederholungen anstehen, Done-Slide entfernen und weiterplanen
    if (rating === 'nicht' && this.reachedEnd) {
      this._removeDoneSlideAndResume();
    }

    await this._afterCardCompleted({
      isQuiz: true,
      wasCorrect: rating === 'gewusst',
      creditResult
    });
  }

  _pauseInfoTimer() {
    if (this.infoTimerInterval) {
      clearInterval(this.infoTimerInterval);
      this.infoTimerInterval = null;
    }
  }

  _resumeInfoTimerIfNeeded() {
    if (!this.isFeedVisible || document.hidden || !this.activeFeedId) return;
    const entry = this.slideMap.get(this.activeFeedId);
    if (!entry || entry.item.card.typ !== 'info' || entry.state.completed) return;

    this._pauseInfoTimer();
    const targetMs = INFO_MIN_VIEW_SECONDS * 1000;
    let lastTick = performance.now();

    this.infoTimerInterval = setInterval(() => {
      if (!this.isFeedVisible || document.hidden || this.activeFeedId !== entry.item.feedId) {
        this._pauseInfoTimer();
        return;
      }
      const now = performance.now();
      entry.state.elapsedMs += now - lastTick;
      lastTick = now;

      const ratio = Math.min(1, entry.state.elapsedMs / targetMs);
      const fillEl = entry.el.querySelector('[data-role="info-timer-fill"]');
      const textEl = entry.el.querySelector('[data-role="info-status-text"]');
      if (fillEl) fillEl.style.width = `${Math.round(ratio * 100)}%`;

      const remainingSec = Math.max(0, Math.ceil((targetMs - entry.state.elapsedMs) / 1000));
      if (ratio < 1) {
        if (textEl) textEl.textContent = `Noch ${remainingSec} s ruhig lesen`;
      } else {
        this._pauseInfoTimer();
        this._completeInfoCard(entry.item.feedId);
      }
    }, 120);
  }

  async _completeInfoCard(feedId) {
    const entry = this.slideMap.get(feedId);
    if (!entry || entry.state.completed) return;
    entry.state.completed = true;

    const { el, item } = entry;
    const todayStr = getTodayString();
    const cardKey = makeProgressKey(item.deck, item.card.id);
    const prevProg = this.scheduler.progressMap.get(cardKey);
    const isFirstTimeNewInfo = !item.isRetryHelper && (!prevProg || !prevProg.seenAsNew);

    const progressRecord = {
      key: cardKey,
      deck: item.deck,
      cardId: item.card.id,
      typ: 'info',
      seenAsNew: true,
      firstSeenDate: (prevProg && prevProg.firstSeenDate) || todayStr,
      lastReviewed: todayStr,
      reviewCount: ((prevProg && prevProg.reviewCount) || 0) + 1
    };

    await putProgress(progressRecord);
    this.scheduler.onInfoSeen({
      deck: item.deck,
      card: item.card,
      progressRecord
    });

    const creditResult = await recordQualifiedCard({
      cardKey,
      isNewInfo: isFirstTimeNewInfo,
      isQuiz: false,
      wasCorrect: false
    });

    const fillEl = el.querySelector('[data-role="info-timer-fill"]');
    const textEl = el.querySelector('[data-role="info-status-text"]');
    const statusRow = el.querySelector('[data-role="info-status"]');
    if (fillEl) fillEl.style.width = '100%';
    if (statusRow) statusRow.classList.add('is-done');
    if (textEl) {
      textEl.textContent = creditResult.alreadyCreditedToday
        ? 'Aufgefrischt · Weiter wischen'
        : 'Gelernt · Weiter wischen';
    }

    await this._afterCardCompleted({
      isQuiz: false,
      wasCorrect: false,
      creditResult
    });
  }

  async _afterCardCompleted({ isQuiz, wasCorrect, creditResult }) {
    const fresh = await getFreshCreditAndStats();
    this._updateHud(fresh.credit, fresh.stats, fresh.settings);
    this._refreshDoneSlideStats(fresh);

    if (creditResult.minutesAdded > 0 && this.showToast) {
      this.showToast(`+${creditResult.minutesAdded} Min Zeitguthaben verdient`);
    }

    if (this.onStateChanged) {
      this.onStateChanged();
    }

    this.sessionCompletedCards += 1;
    this.blockCards += 1;
    if (isQuiz) {
      this.blockRated += 1;
      if (wasCorrect) this.blockCorrect += 1;
    }
    this.blockMinutes += creditResult.minutesAdded || 0;

    // Regel 8: Nach 20 Karten kurzer Zwischenstand
    if (this.blockCards >= CHECKPOINT_EVERY_N_CARDS) {
      this._showCheckpoint();
    }
  }

  _showCheckpoint() {
    this._pauseInfoTimer();
    const cardsEl = this.checkpointModalEl.querySelector('[data-role="cp-cards"]');
    const accEl = this.checkpointModalEl.querySelector('[data-role="cp-accuracy"]');
    const minEl = this.checkpointModalEl.querySelector('[data-role="cp-minutes"]');

    const accuracy = this.blockRated > 0 ? Math.round((this.blockCorrect / this.blockRated) * 100) : 100;
    if (cardsEl) cardsEl.textContent = `${this.blockCards}`;
    if (accEl) accEl.textContent = this.blockRated > 0 ? `${accuracy} %` : 'Info-Block';
    if (minEl) minEl.textContent = `+${this.blockMinutes} Min`;

    // Blockzähler für nächste 20 Karten zurücksetzen
    this.blockCards = 0;
    this.blockRated = 0;
    this.blockCorrect = 0;
    this.blockMinutes = 0;

    this.checkpointModalEl.classList.remove('is-hidden');
  }

  _hideCheckpoint() {
    this.checkpointModalEl.classList.add('is-hidden');
    this._resumeInfoTimerIfNeeded();
  }

  _scrollToNextSlide() {
    const slides = Array.from(this.containerEl.querySelectorAll('.feed-slide'));
    if (!slides.length) return;
    const currentIdx = slides.findIndex((s) => s.dataset.feedId === this.activeFeedId);
    const nextSlide = slides[currentIdx + 1];
    if (nextSlide) {
      nextSlide.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  _removeDoneSlideAndResume() {
    const doneSlide = this.containerEl.querySelector('[data-role="done-slide"]');
    if (doneSlide) doneSlide.remove();
    this.reachedEnd = false;
    this._appendNextFromScheduler();
  }

  _refreshDoneSlideStats(fresh) {
    const doneSlide = this.containerEl.querySelector('[data-role="done-slide"]');
    if (!doneSlide) return;
    const acc = fresh.stats.todayRatedCount > 0
      ? `${Math.round((fresh.stats.todayCorrectCount / fresh.stats.todayRatedCount) * 100)} %`
      : '100 %';
    const cEl = doneSlide.querySelector('[data-role="done-cards"]');
    const aEl = doneSlide.querySelector('[data-role="done-acc"]');
    const mEl = doneSlide.querySelector('[data-role="done-min"]');
    if (cEl) cEl.textContent = `${fresh.stats.todayCardsCount}`;
    if (aEl) aEl.textContent = acc;
    if (mEl) mEl.textContent = `+${fresh.credit.earnedTodayMinutes} Min`;
  }

  async _renderDoneSlide() {
    const fresh = await getFreshCreditAndStats();
    const slide = document.createElement('section');
    slide.className = 'feed-slide feed-slide-special';
    slide.dataset.role = 'done-slide';
    slide.dataset.feedId = 'done-slide';

    const acc = fresh.stats.todayRatedCount > 0
      ? `${Math.round((fresh.stats.todayCorrectCount / fresh.stats.todayRatedCount) * 100)} %`
      : '100 %';

    slide.innerHTML = `
      <div class="special-card">
        <div class="special-icon" aria-hidden="true">✓</div>
        <h2 class="special-title">Für heute fertig</h2>
        <p class="special-text">
          Alle fälligen Wiederholungen sind erledigt und dein Tageslimit an neuem Stoff ist erreicht.
        </p>
        <div class="special-stats-grid">
          <div class="mini-stat">
            <span class="mini-stat-val" data-role="done-cards">${fresh.stats.todayCardsCount}</span>
            <span class="mini-stat-label">Karten heute</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val" data-role="done-acc">${acc}</span>
            <span class="mini-stat-label">Trefferquote</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val" data-role="done-min">+${fresh.credit.earnedTodayMinutes} Min</span>
            <span class="mini-stat-label">Heute verdient</span>
          </div>
        </div>
        <div class="special-actions">
          <button type="button" class="btn-primary btn-full" data-action="voluntary-more">Freiwillig weiterlernen</button>
          <button type="button" class="btn-secondary btn-full" data-action="go-home">Zur Startseite</button>
        </div>
      </div>
    `;

    slide.querySelector('[data-action="voluntary-more"]').addEventListener('click', () => {
      this.voluntaryMode = true;
      if (this.scheduler) {
        this.scheduler.voluntaryMode = true;
      }
      slide.remove();
      this.reachedEnd = false;
      this._appendNextFromScheduler();
      this._appendNextFromScheduler();
      const slides = this.containerEl.querySelectorAll('.feed-slide');
      const target = slides[slides.length - 2] || slides[slides.length - 1];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    slide.querySelector('[data-action="go-home"]').addEventListener('click', () => {
      if (this.onGoHome) this.onGoHome();
    });

    this.containerEl.appendChild(slide);
    if (this.observer) this.observer.observe(slide);
  }

  _renderEmptyDecksSlide() {
    const slide = document.createElement('section');
    slide.className = 'feed-slide feed-slide-special';
    slide.innerHTML = `
      <div class="special-card">
        <div class="special-icon" aria-hidden="true">+</div>
        <h2 class="special-title">Noch keine Decks vorhanden</h2>
        <p class="special-text">
          Importiere ein eigenes JSON-Deck im Reiter "Decks" oder stelle das Beispiel-Deck in den Einstellungen wieder her.
        </p>
        <div class="special-actions">
          <button type="button" class="btn-primary btn-full" data-action="go-home">Zur Startseite</button>
        </div>
      </div>
    `;
    slide.querySelector('[data-action="go-home"]').addEventListener('click', () => {
      if (this.onGoHome) this.onGoHome();
    });
    this.containerEl.appendChild(slide);
  }
}
