// Deck-Verwaltung: Import per Datei oder Zwischenablage, Umbenennen, Löschen

import {
  getAllDecks,
  getProgressMap,
  upsertDeck,
  renameDeck,
  deleteDeck
} from './db.js';
import { parseJsonSafe, validateDeckObject } from './validator.js';
import { computeDeckSummary } from './scheduler.js';
import { escapeHtml, getSubjectAccent, getTodayString } from './utils.js';

export class DecksController {
  constructor({ viewEl, importModalEl, renameModalEl, deleteModalEl, onDecksChanged, showToast }) {
    this.viewEl = viewEl;
    this.importModalEl = importModalEl;
    this.renameModalEl = renameModalEl;
    this.deleteModalEl = deleteModalEl;
    this.onDecksChanged = onDecksChanged;
    this.showToast = showToast;

    this.pendingDeckName = null;

    this._bindImportModal();
    this._bindRenameModal();
    this._bindDeleteModal();
  }

  _bindImportModal() {
    this.importModalEl.querySelectorAll('[data-action="close-import"]').forEach((btn) => {
      btn.addEventListener('click', () => this._closeImportModal());
    });
    this.importModalEl.addEventListener('click', (e) => {
      if (e.target === this.importModalEl) this._closeImportModal();
    });

    const fileInput = this.importModalEl.querySelector('[data-role="deck-file-input"]');
    const textArea = this.importModalEl.querySelector('[data-role="deck-json-text"]');
    const pasteBtn = this.importModalEl.querySelector('[data-action="paste-clipboard"]');
    const submitBtn = this.importModalEl.querySelector('[data-action="submit-import-text"]');

    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        this._setImportError('');
        try {
          const text = await file.text();
          await this._processDeckJson(text);
        } catch (err) {
          this._setImportError(`Die Datei konnte nicht gelesen werden: ${err.message}`);
        } finally {
          fileInput.value = '';
        }
      });
    }

    if (pasteBtn) {
      pasteBtn.addEventListener('click', async () => {
        this._setImportError('');
        try {
          if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            const clipText = await navigator.clipboard.readText();
            if (clipText && textArea) {
              textArea.value = clipText;
              textArea.focus();
              return;
            }
          }
          if (textArea) {
            textArea.focus();
            this._setImportError('Tippe in das Textfeld und wähle "Einsetzen", um den Text einzufügen.');
          }
        } catch {
          if (textArea) textArea.focus();
          this._setImportError('Kein direkter Zugriff auf die Zwischenablage. Tippe einfach ins Textfeld und wähle "Einsetzen".');
        }
      });
    }

    if (submitBtn) {
      submitBtn.addEventListener('click', async () => {
        this._setImportError('');
        const raw = textArea ? textArea.value : '';
        await this._processDeckJson(raw);
      });
    }
  }

  _bindRenameModal() {
    this.renameModalEl.querySelectorAll('[data-action="close-rename"]').forEach((btn) => {
      btn.addEventListener('click', () => this._closeRenameModal());
    });
    this.renameModalEl.addEventListener('click', (e) => {
      if (e.target === this.renameModalEl) this._closeRenameModal();
    });

    const form = this.renameModalEl.querySelector('[data-role="rename-form"]');
    const input = this.renameModalEl.querySelector('[data-role="rename-input"]');
    const errEl = this.renameModalEl.querySelector('[data-role="rename-error"]');

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (errEl) errEl.textContent = '';
        if (!this.pendingDeckName) return;
        try {
          const res = await renameDeck(this.pendingDeckName, input ? input.value : '');
          this._closeRenameModal();
          if (res.renamed) {
            await this.render();
            if (this.onDecksChanged) this.onDecksChanged();
            if (this.showToast) this.showToast('Deck umbenannt (Fortschritt erhalten)');
          }
        } catch (err) {
          if (errEl) errEl.textContent = err.message;
        }
      });
    }
  }

  _bindDeleteModal() {
    this.deleteModalEl.querySelectorAll('[data-action="close-delete"]').forEach((btn) => {
      btn.addEventListener('click', () => this._closeDeleteModal());
    });
    this.deleteModalEl.addEventListener('click', (e) => {
      if (e.target === this.deleteModalEl) this._closeDeleteModal();
    });

    const confirmBtn = this.deleteModalEl.querySelector('[data-action="confirm-delete"]');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        if (!this.pendingDeckName) return;
        const name = this.pendingDeckName;
        await deleteDeck(name);
        this._closeDeleteModal();
        await this.render();
        if (this.onDecksChanged) this.onDecksChanged();
        if (this.showToast) this.showToast(`Deck "${name}" gelöscht`);
      });
    }
  }

  _setImportError(msg) {
    const errEl = this.importModalEl.querySelector('[data-role="import-error"]');
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.toggle('is-hidden', !msg);
    }
  }

  _openImportModal() {
    this._setImportError('');
    const textArea = this.importModalEl.querySelector('[data-role="deck-json-text"]');
    if (textArea) textArea.value = '';
    this.importModalEl.classList.remove('is-hidden');
  }

  _closeImportModal() {
    this.importModalEl.classList.add('is-hidden');
  }

  _openRenameModal(deckName) {
    this.pendingDeckName = deckName;
    const input = this.renameModalEl.querySelector('[data-role="rename-input"]');
    const errEl = this.renameModalEl.querySelector('[data-role="rename-error"]');
    if (errEl) errEl.textContent = '';
    if (input) input.value = deckName;
    this.renameModalEl.classList.remove('is-hidden');
  }

  _closeRenameModal() {
    this.pendingDeckName = null;
    this.renameModalEl.classList.add('is-hidden');
  }

  _openDeleteModal(deckName) {
    this.pendingDeckName = deckName;
    const nameEl = this.deleteModalEl.querySelector('[data-role="delete-deck-name"]');
    if (nameEl) nameEl.textContent = deckName;
    this.deleteModalEl.classList.remove('is-hidden');
  }

  _closeDeleteModal() {
    this.pendingDeckName = null;
    this.deleteModalEl.classList.add('is-hidden');
  }

  async _processDeckJson(rawText) {
    const parsed = parseJsonSafe(rawText);
    if (!parsed.ok) {
      this._setImportError(parsed.error);
      return;
    }
    const check = validateDeckObject(parsed.data);
    if (!check.ok) {
      this._setImportError(check.error);
      return;
    }

    const result = await upsertDeck(check.deck);
    this._closeImportModal();
    await this.render();
    if (this.onDecksChanged) this.onDecksChanged();

    if (this.showToast) {
      const msg = result.updated
        ? `Deck "${check.deck.deck}" aktualisiert (Fortschritt bleibt erhalten)`
        : `Deck "${check.deck.deck}" importiert (${check.deck.karten.length} Karten)`;
      this.showToast(msg);
    }
  }

  async render() {
    const todayStr = getTodayString();
    const [decks, progressMap] = await Promise.all([
      getAllDecks(),
      getProgressMap()
    ]);

    const cardsHtml = decks.length
      ? decks
          .map((d) => {
            const summary = computeDeckSummary(d, progressMap, todayStr);
            const accent = getSubjectAccent(d.fach);
            const topicsCount = new Set(d.karten.map((c) => c.thema)).size;
            return `
              <article class="deck-card" style="--accent:${accent.hex}; --accent-soft:${accent.soft}; --accent-border:${accent.border}">
                <div class="deck-card-head">
                  <div>
                    <span class="chip chip-subject chip-sm">${escapeHtml(d.fach)}</span>
                    <h3 class="deck-card-title">${escapeHtml(d.deck)}</h3>
                  </div>
                  <span class="deck-card-pct">${summary.percent} %</span>
                </div>

                <div class="deck-card-meta">
                  <span>${summary.totalCards} Karten (${summary.infoCards} Info, ${summary.quizCards} Abfragen)</span>
                  <span>${topicsCount} ${topicsCount === 1 ? 'Thema' : 'Themen'}</span>
                </div>

                <div class="progress-track">
                  <div class="progress-fill" style="width:${summary.percent}%"></div>
                </div>

                <div class="deck-card-foot">
                  <span class="deck-card-due">${summary.dueCount > 0 ? `${summary.dueCount} heute fällig` : `${summary.learnedCount} gelernt`}</span>
                  <div class="deck-card-actions">
                    <button type="button" class="btn-ghost btn-sm" data-action="rename-deck" data-deck="${escapeHtml(d.deck)}">Umbenennen</button>
                    <button type="button" class="btn-danger-ghost btn-sm" data-action="delete-deck" data-deck="${escapeHtml(d.deck)}">Löschen</button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')
      : `<div class="empty-block">
           <p>Noch keine Decks vorhanden.</p>
           <p class="empty-sub">Importiere eine JSON-Datei oder füge ein Deck aus der Zwischenablage ein.</p>
         </div>`;

    this.viewEl.innerHTML = `
      <div class="page-scroll">
        <header class="page-header">
          <h1>Decks</h1>
          <button type="button" class="btn-primary btn-sm" data-action="open-import">+ Deck importieren</button>
        </header>

        <div class="info-banner">
          Importierst du ein Deck mit gleichem Namen erneut, werden die Karten aktualisiert und dein Lernfortschritt bleibt erhalten.
        </div>

        <div class="deck-list">
          ${cardsHtml}
        </div>
      </div>
    `;

    const importBtn = this.viewEl.querySelector('[data-action="open-import"]');
    if (importBtn) {
      importBtn.addEventListener('click', () => this._openImportModal());
    }

    this.viewEl.querySelectorAll('[data-action="rename-deck"]').forEach((btn) => {
      btn.addEventListener('click', () => this._openRenameModal(btn.dataset.deck));
    });

    this.viewEl.querySelectorAll('[data-action="delete-deck"]').forEach((btn) => {
      btn.addEventListener('click', () => this._openDeleteModal(btn.dataset.deck));
    });
  }
}
