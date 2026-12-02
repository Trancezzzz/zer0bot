import { app, BrowserWindow, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '@zer0bot/core';

/** Sends to the focused window, or the main window when zer0bot isn't focused (e.g. tray, automation). */
const command = (c: MenuCommand) =>
  (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#')))?.webContents.send('menu:command', { command: c });

export function buildMenu(actions: {
  newWindow: () => void;
  quickAsk: () => void;
  screenshot: () => void;
  clipboard: () => void;
  zoom: (dir: 1 | -1 | 0) => void;
  lock: () => void;
}): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: actions.newWindow },
        { type: 'separator' },
        { label: 'Open Data Folder', click: () => void shell.openPath(app.getPath('userData')) },
        { label: 'Lock zer0bot', accelerator: 'CmdOrCtrl+Shift+L', click: actions.lock },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions]),
        { type: 'separator' },
        // App scale lives in Appearance settings, so the menu drives that instead of Chromium zoom.
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => actions.zoom(0) },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => actions.zoom(1) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => actions.zoom(-1) },
        { label: 'Appearance…', click: () => command('appearance') },
        { label: 'Toggle Canvas', accelerator: 'CmdOrCtrl+.', click: () => command('canvas') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Chat',
      submenu: [
        { label: 'New Chat', accelerator: 'CmdOrCtrl+N', click: () => command('newChat') },
        { label: 'New Private Chat', accelerator: 'CmdOrCtrl+Shift+P', click: () => command('newPrivateChat') },
        { label: 'New Bot…', accelerator: 'CmdOrCtrl+Shift+B', click: () => command('newBot') },
        { label: 'Search and Commands…', accelerator: 'CmdOrCtrl+K', click: () => command('search') },
        { label: 'Choose Model', accelerator: 'CmdOrCtrl+/', click: () => command('modelPicker') },
        { label: 'Compare Models', accelerator: 'CmdOrCtrl+Shift+C', click: () => command('compare') },
        { label: 'Prompt Library', accelerator: 'CmdOrCtrl+Shift+P', click: () => command('prompts') },
        { type: 'separator' },
        { label: 'Quick Ask', click: actions.quickAsk },
        { label: 'Ask About Clipboard', click: actions.clipboard },
        { label: 'Screenshot to Ask…', click: actions.screenshot },
        { type: 'separator' },
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+B', click: () => command('toggleSidebar') },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => command('settings') },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Keyboard Shortcuts', accelerator: 'F1', click: () => command('shortcuts') },
        { label: 'Open Data Folder', click: () => void shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        { label: 'What’s New', click: () => command('whatsNew') },
        { label: 'Check for Updates…', click: () => command('checkUpdates') },
        { label: 'About zer0bot', click: () => command('about') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
