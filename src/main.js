import './styles/app.css';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { createCapacitorSqliteDriver } from './platform/sqlite-driver.js';
import { runMigrations } from './data/migrations.js';
import { FoxClassRepository } from './data/repository.js';
import { mountFoxClassApp } from './presentation/app.js';
import { createSchoolSourceClient } from './platform/school-source.js';
import { SourceService } from './app/source-service.js';
import { createNativeBridge } from './platform/native-bridge.js';
import {
  createExportShareClient,
  createKeepAliveClient,
  createNotificationClient,
} from './platform/native-capabilities.js';

const root = document.querySelector('#app');

function renderFatal(message) {
  if (!root) return;
  root.innerHTML = `<section class="screen" aria-label="启动失败">
    <div class="boot-screen">
      <p class="ef-eyebrow slash">FoxClass 3.0 / Startup</p>
      <h1>FOXCLASS</h1>
      <p>${String(message)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')}</p>
    </div>
  </section>`;
}

async function openDatabase() {
  const sqliteConnection = new SQLiteConnection(CapacitorSQLite);
  const database = 'foxclass';
  const db = await sqliteConnection.createConnection(database, false, 'no-encryption', 1, false);
  await db.open();
  const driver = createCapacitorSqliteDriver(db);
  await runMigrations(driver);
  const repo = new FoxClassRepository({ driver });
  return { repo, sqliteConnection, db, database };
}

async function boot() {
  if (!Capacitor.isNativePlatform()) {
    if (root) {
      root.innerHTML = `<section class="screen" aria-label="浏览器模式">
        <div class="boot-screen">
          <p class="ef-eyebrow slash">FoxClass 3.0 / Browser</p>
          <h1>FOXCLASS</h1>
          <p>浏览器模式仅用于查看界面结构。请在 Android 应用中使用本地 SQLite 数据与原生能力。</p>
        </div>
      </section>`;
    }
    applyBrowserTheme();
    return;
  }

  const { repo } = await openDatabase();
  const SchoolSourcePlugin = registerPlugin('SchoolSourcePlugin');
  const sourceClient = createSchoolSourceClient(SchoolSourcePlugin);
  const NotificationPlanPlugin = registerPlugin('NotificationPlanPlugin');
  const notificationService = createNotificationClient(NotificationPlanPlugin);
  const KeepAlivePlugin = registerPlugin('KeepAlivePlugin');
  const keepAliveService = createKeepAliveClient(KeepAlivePlugin);
  const ExportSharePlugin = registerPlugin('ExportSharePlugin');
  const exportShareService = createExportShareClient(ExportSharePlugin);
  const FoxClassBridgePlugin = registerPlugin('FoxClassBridge');
  const bridge = createNativeBridge(FoxClassBridgePlugin);
  let mountedApp = null;
  const sourceService = new SourceService({
    client: sourceClient,
    hasLocalData: () =>
      Boolean(
        mountedApp &&
          (mountedApp.state.semesters.length > 0 || mountedApp.state.courses.length > 0),
      ),
  });
  const app = mountFoxClassApp({
    root,
    repo,
    sourceService,
    notificationService,
    keepAliveService,
    exportShareService,
    mode: 'android',
  });
  mountedApp = app;
  window.__FOXCLASS_DEBUG__ = {
    app,
    repo,
    sourceService,
    sourceClient,
    notificationService,
    keepAliveService,
    exportShareService,
    bridge,
  };
  await app.boot;
  console.log('[FOXCLASS_UI] ready');
}

function applyBrowserTheme() {
  try {
    const mode = localStorage.getItem('foxclass.themeMode') || 'auto';
    const hour = new Date().getHours();
    const dark = mode === 'dark' || (mode !== 'light' && (hour < 8 || hour >= 22));
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch {
    // Ignore storage failures in browser preview mode.
  }
}

boot().catch((error) => {
  console.error('[FOXCLASS_UI] fatal', error);
  renderFatal('本地数据打开失败，请重新启动应用。');
});
