// Einstellungen: Lernlimits, Zeitguthaben-Regeln und Backup (Teilen-Menü / Datei)

import {
  getSettings,
  saveSettings,
  exportFullBackup,
  importFullBackup,
  restoreSampleDeck
} from './db.js';
import { parseJsonSafe, validateBackupObject } from './validator.js';
import { getTodayString, clamp } from './utils.js';

export class SettingsController {
  constructor({ viewEl, onSettingsOrDataChanged, showToast }) {
    this.viewEl = viewEl;
    this.onSettingsOrDataChanged = onSettingsOrDataChanged;
    this.showToast = showToast;
  }

  async _exportBackup() {
    try {
      const backup = await exportFullBackup();
      const jsonText = JSON.stringify(backup, null, 2);
      const filename = `lernfeed-backup-${getTodayString()}.json`;
      const file = new File([jsonText], filename, { type: 'application/json' });

      // Bevorzugt über das Teilen-Menü (navigator.share mit Datei)
      if (navigator.share && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'LernFeed Backup',
            text: 'Backup deiner Decks und Lernfortschritte'
          });
          if (this.showToast) this.showToast('Backup über Teilen-Menü exportiert');
          return;
        } catch (shareErr) {
          if (shareErr && shareErr.name === 'AbortError') {
            return; // Nutzer hat das Teilen-Menü abgebrochen
          }
        }
      }

      // Ersatzlösung: direkter Datei-Download
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (this.showToast) this.showToast('Backup als Datei heruntergeladen');
    } catch (err) {
      if (this.showToast) this.showToast(`Backup fehlgeschlagen: ${err.message}`);
    }
  }

  async _importBackupFile(file, errEl) {
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('is-hidden');
    }
    try {
      const text = await file.text();
      const parsed = parseJsonSafe(text);
      if (!parsed.ok) {
        if (errEl) {
          errEl.textContent = parsed.error;
          errEl.classList.remove('is-hidden');
        }
        return;
      }
      const check = validateBackupObject(parsed.data);
      if (!check.ok) {
        if (errEl) {
          errEl.textContent = check.error;
          errEl.classList.remove('is-hidden');
        }
        return;
      }

      await importFullBackup(check.backup);
      await this.render();
      if (this.onSettingsOrDataChanged) this.onSettingsOrDataChanged(true);
      if (this.showToast) {
        this.showToast(`Backup wiederhergestellt (${check.backup.decks.length} Decks)`);
      }
    } catch (err) {
      if (errEl) {
        errEl.textContent = `Fehler beim Einlesen des Backups: ${err.message}`;
        errEl.classList.remove('is-hidden');
      }
    }
  }

  async render() {
    const settings = await getSettings();

    let persistStatus = 'Lokal in IndexedDB gespeichert';
    try {
      if (navigator.storage && typeof navigator.storage.persisted === 'function') {
        const isPersisted = await navigator.storage.persisted();
        persistStatus = isPersisted
          ? 'Dauerhafter lokaler Speicher aktiv (IndexedDB)'
          : 'Lokal in IndexedDB gespeichert (regelmäßiges Backup empfohlen)';
      }
    } catch {
      // ignorieren
    }

    this.viewEl.innerHTML = `
      <div class="page-scroll">
        <header class="page-header">
          <h1>Einstellungen</h1>
        </header>

        <form class="settings-form" data-role="settings-form">
          <section class="settings-card">
            <h2 class="settings-title">Lernplan</h2>

            <label class="field-row">
              <div class="field-info">
                <span class="field-label">Neue Info-Karten pro Tag</span>
                <span class="field-hint">Standard: 8 Karten</span>
              </div>
              <input class="num-input" type="number" name="maxNewInfoPerDay" min="1" max="50" step="1" value="${settings.maxNewInfoPerDay}" inputmode="numeric">
            </label>

            <label class="field-row">
              <div class="field-info">
                <span class="field-label">Tagesziel (Karten)</span>
                <span class="field-hint">Anzeige auf der Startseite</span>
              </div>
              <input class="num-input" type="number" name="dailyGoalCards" min="5" max="200" step="1" value="${settings.dailyGoalCards}" inputmode="numeric">
            </label>
          </section>

          <section class="settings-card">
            <h2 class="settings-title">Zeitguthaben</h2>

            <label class="field-row">
              <div class="field-info">
                <span class="field-label">Karten pro Belohnung</span>
                <span class="field-hint">Standard: 10 Karten</span>
              </div>
              <input class="num-input" type="number" name="creditCardsPerUnit" min="1" max="100" step="1" value="${settings.creditCardsPerUnit}" inputmode="numeric">
            </label>

            <label class="field-row">
              <div class="field-info">
                <span class="field-label">Minuten pro Belohnung</span>
                <span class="field-hint">Standard: 5 Minuten</span>
              </div>
              <input class="num-input" type="number" name="creditMinutesPerUnit" min="1" max="60" step="1" value="${settings.creditMinutesPerUnit}" inputmode="numeric">
            </label>

            <label class="field-row">
              <div class="field-info">
                <span class="field-label">Maximales Guthaben (Min)</span>
                <span class="field-hint">Standard: 60 Minuten</span>
              </div>
              <input class="num-input" type="number" name="creditMaxMinutes" min="5" max="300" step="5" value="${settings.creditMaxMinutes}" inputmode="numeric">
            </label>

            <button type="submit" class="btn-primary btn-full settings-save-btn">Einstellungen speichern</button>
          </section>
        </form>

        <section class="settings-card">
          <h2 class="settings-title">Backup und Daten</h2>
          <p class="settings-desc">
            Deine Decks und Lernfortschritte liegen ausschließlich auf diesem Gerät. Exportiere regelmäßig ein Backup über das Teilen-Menü (z. B. in iCloud Drive oder Dateien).
          </p>
          <div class="storage-pill">${persistStatus}</div>

          <div class="backup-actions">
            <button type="button" class="btn-primary btn-full" data-action="export-backup">Backup exportieren (Teilen)</button>
            <label class="btn-secondary btn-full file-btn-label">
              Backup aus Datei importieren
              <input type="file" accept=".json,application/json" data-role="backup-file-input" class="sr-only">
            </label>
            <div class="form-error is-hidden" data-role="backup-error"></div>
          </div>
        </section>

        <section class="settings-card">
          <h2 class="settings-title">Beispiel-Deck</h2>
          <p class="settings-desc">
            Fügt das mitgelieferte Deck "Mikroökonomie Kapitel 1" erneut hinzu oder setzt dessen Kartentexte zurück (Fortschritt bleibt erhalten).
          </p>
          <button type="button" class="btn-ghost btn-full" data-action="restore-sample">Beispiel-Deck laden</button>
        </section>
      </div>
    `;

    const form = this.viewEl.querySelector('[data-role="settings-form"]');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const updated = {
          maxNewInfoPerDay: clamp(Math.round(Number(fd.get('maxNewInfoPerDay')) || 8), 1, 50),
          dailyGoalCards: clamp(Math.round(Number(fd.get('dailyGoalCards')) || 20), 5, 200),
          creditCardsPerUnit: clamp(Math.round(Number(fd.get('creditCardsPerUnit')) || 10), 1, 100),
          creditMinutesPerUnit: clamp(Math.round(Number(fd.get('creditMinutesPerUnit')) || 5), 1, 60),
          creditMaxMinutes: clamp(Math.round(Number(fd.get('creditMaxMinutes')) || 60), 5, 300)
        };
        await saveSettings(updated);
        if (this.onSettingsOrDataChanged) this.onSettingsOrDataChanged(true);
        if (this.showToast) this.showToast('Einstellungen gespeichert');
      });
    }

    const exportBtn = this.viewEl.querySelector('[data-action="export-backup"]');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => this._exportBackup());
    }

    const backupInput = this.viewEl.querySelector('[data-role="backup-file-input"]');
    const backupErr = this.viewEl.querySelector('[data-role="backup-error"]');
    if (backupInput) {
      backupInput.addEventListener('change', async () => {
        const file = backupInput.files && backupInput.files[0];
        if (!file) return;
        await this._importBackupFile(file, backupErr);
        backupInput.value = '';
      });
    }

    const sampleBtn = this.viewEl.querySelector('[data-action="restore-sample"]');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', async () => {
        await restoreSampleDeck();
        if (this.onSettingsOrDataChanged) this.onSettingsOrDataChanged(true);
        if (this.showToast) this.showToast('Beispiel-Deck geladen');
      });
    }
  }
}
