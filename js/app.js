// Einstiegspunkt: Initialisierung, Navigation, Toast und Service-Worker-Updates

import { initStorage } from './db.js';
import { FeedController } from './ui-feed.js';
import { HomeController } from './ui-home.js';
import { DecksController } from './ui-decks.js';
import { SettingsController } from './ui-settings.js';

let currentTab = 'home';
let feedNeedsRebuild = true;
let toastTimer = null;

function showToast(message) {
  const toastEl = document.getElementById('app-toast');
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2600);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const bannerEl = document.getElementById('update-banner');
  const reloadBtn = document.getElementById('update-reload-btn');
  let waitingWorker = null;
  let reloading = false;

  const showUpdateBanner = (worker) => {
    waitingWorker = worker;
    if (bannerEl) {
      bannerEl.classList.remove('is-hidden');
    }
  };

  if (reloadBtn) {
    reloadBtn.addEventListener('click', () => {
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });

      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(newWorker);
          }
        });
      });

      // Beim Zurückkehren in die App nach Updates suchen
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          reg.update().catch(() => {});
        }
      });
    } catch (err) {
      console.warn('Service Worker Registrierung fehlgeschlagen:', err);
    }
  });
}

async function bootstrap() {
  await initStorage();
  registerServiceWorker();

  const views = {
    home: document.getElementById('view-home'),
    feed: document.getElementById('view-feed'),
    decks: document.getElementById('view-decks'),
    settings: document.getElementById('view-settings')
  };

  const tabButtons = Array.from(document.querySelectorAll('[data-tab]'));

  let feedCtrl;
  let homeCtrl;
  let decksCtrl;
  let settingsCtrl;

  const switchTab = async (tabName, { forceRebuildFeed = false } = {}) => {
    if (!views[tabName]) return;
    currentTab = tabName;

    for (const [key, el] of Object.entries(views)) {
      el.classList.toggle('is-active', key === tabName);
    }
    tabButtons.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    document.body.classList.toggle('in-feed-mode', tabName === 'feed');

    if (feedCtrl) {
      feedCtrl.setVisible(tabName === 'feed');
    }

    if (tabName === 'home') {
      await homeCtrl.render();
    } else if (tabName === 'decks') {
      await decksCtrl.render();
    } else if (tabName === 'settings') {
      await settingsCtrl.render();
    } else if (tabName === 'feed') {
      if (feedNeedsRebuild || forceRebuildFeed) {
        feedNeedsRebuild = false;
        await feedCtrl.initFeed({ resetSession: false, voluntaryMode: false });
      } else {
        await feedCtrl.refreshHud();
      }
      feedCtrl.setVisible(true);
    }
  };

  homeCtrl = new HomeController({
    viewEl: views.home,
    spendModalEl: document.getElementById('modal-spend'),
    onStartFeed: () => switchTab('feed'),
    showToast
  });

  feedCtrl = new FeedController({
    containerEl: document.getElementById('feed-scroller'),
    hudCreditEl: document.getElementById('feed-hud-credit'),
    hudProgressEl: document.getElementById('feed-hud-progress'),
    checkpointModalEl: document.getElementById('modal-checkpoint'),
    onStateChanged: () => {
      // Startseite wird beim nächsten Wechsel frisch gerendert
    },
    onGoHome: () => switchTab('home'),
    showToast
  });

  decksCtrl = new DecksController({
    viewEl: views.decks,
    importModalEl: document.getElementById('modal-import'),
    renameModalEl: document.getElementById('modal-rename'),
    deleteModalEl: document.getElementById('modal-delete'),
    onDecksChanged: () => {
      feedNeedsRebuild = true;
    },
    showToast
  });

  settingsCtrl = new SettingsController({
    viewEl: views.settings,
    onSettingsOrDataChanged: (rebuildFeed) => {
      if (rebuildFeed) feedNeedsRebuild = true;
    },
    showToast
  });

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  await switchTab('home');
}

bootstrap().catch((err) => {
  console.error('Fehler beim Starten von LernFeed:', err);
  const root = document.getElementById('view-home');
  if (root) {
    root.innerHTML = `
      <div class="page-scroll">
        <div class="empty-block">
          <p>Die App konnte nicht geladen werden.</p>
          <p class="empty-sub">${err.message}</p>
        </div>
      </div>
    `;
  }
});
