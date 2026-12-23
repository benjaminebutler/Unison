import { app, BrowserWindow, screen, ipcMain } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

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

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
