import { app, BrowserWindow, ipcMain, screen, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { registerChatHandlers } from './chat-ipc';

// Portable mode: with a "data" folder beside the app, everything is kept there.
const portable = path.join(path.dirname(app.getPath('exe')), 'data');
if (app.isPackaged && fs.existsSync(portable))
  app.setPath('userData', portable);

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
// A second copy would open the same chats, so show the first one instead.
const first = !started && app.requestSingleInstanceLock();
if (!first) app.quit();
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows();
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

const defaultSize = { width: 1240, height: 800 };

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    ...defaultSize,
    show: false,
    // In development, load the icon from assets. Packaged builds use the .exe icon.
    icon: app.isPackaged
      ? undefined
      : path.join(app.getAppPath(), 'assets', 'icon.ico'),
    backgroundColor: '#161616',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#e7edf2', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // A native minWidth/minHeight would also block narrow Windows Snap layouts.
  mainWindow.on('will-resize', (event, bounds) => {
    if (process.platform === 'win32' && mainWindow.isSnapped()) return;

    const { workArea } = screen.getDisplayMatching(mainWindow.getBounds());
    if (
      bounds.width < Math.min(defaultSize.width, workArea.width) ||
      bounds.height < Math.min(defaultSize.height, workArea.height)
    ) {
      event.preventDefault();
    }
  });

  // Links open in the browser, so the window itself never leaves the app.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    if (event.url !== mainWindow.webContents.getURL()) event.preventDefault();
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
ipcMain.on('unison-ready', (event) =>
  BrowserWindow.fromWebContents(event.sender)?.show(),
);
ipcMain.on('unison-theme', (event, light: unknown) => {
  if (typeof light !== 'boolean' || process.platform !== 'win32') return;
  BrowserWindow.fromWebContents(event.sender)?.setTitleBarOverlay({
    symbolColor: light ? '#232323' : '#e7edf2',
  });
});

app.whenReady().then(() => {
  if (!first) return;
  // The app only needs the microphone, for dictation, and the copy buttons.
  session.defaultSession.setPermissionRequestHandler(
    (_contents, permission, allow, details) =>
      allow(
        permission === 'clipboard-sanitized-write' ||
          (permission === 'media' &&
            'mediaTypes' in details &&
            details.mediaTypes?.every((type) => type === 'audio') === true),
      ),
  );
  registerChatHandlers();
  createWindow();

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
