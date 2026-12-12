// Preload: the only bridge between the page and the main process.
const { contextBridge, ipcRenderer } = require('electron');

// Messages the main process may push to the page.
const EVENTS = ['cursor', 'chat:delta', 'settings:changed', 'ui:toggleChat', 'ui:cleared', 'ui:testVoice', 'settings:focus', 'ui:gesture', 'ui:mood', 'ui:clip', 'update:status', 'voice:progress', 'voice:status', 'ui:pushToTalk',
  'speech:status', 'speech:progress', 'speech:release',
  'tools:confirm', 'tools:expired', 'tools:closed', 'tools:react', 'tools:due', 'tools:showChat', 'tools:changed'];

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  findModel: () => ipcRenderer.invoke('model:find'),
  listAvatars: () => ipcRenderer.invoke('avatars:list'),
  modelLoaded: (info) => ipcRenderer.send('model:loaded', info),
  findProp: () => ipcRenderer.invoke('prop:find'),
  findMeter: () => ipcRenderer.invoke('meter:find'),
  listClips: () => ipcRenderer.invoke('clips:list'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  openSettings: () => ipcRenderer.send('settings:open'),
  closeSettings: () => ipcRenderer.send('settings:close'),
  testVoice: (v) => ipcRenderer.send('voice:test', v),
  openModelsFolder: () => ipcRenderer.send('models:open'),
  send: (text) => ipcRenderer.invoke('chat:send', text),
  memoryList: () => ipcRenderer.invoke('memory:list'),
  memorySaveFact: (f) => ipcRenderer.invoke('memory:saveFact', f),
  memoryDeleteFact: (id) => ipcRenderer.invoke('memory:deleteFact', id),
  memorySession: (file) => ipcRenderer.invoke('memory:session', file),
  memoryDeleteSession: (file) => ipcRenderer.invoke('memory:deleteSession', file),
  memoryClear: () => ipcRenderer.invoke('memory:clear'),
  memoryOpen: () => ipcRenderer.send('memory:open'),
  toolsAnswer: (id, allow) => ipcRenderer.send('tools:answer', id, allow === true),
  toolsList: () => ipcRenderer.invoke('tools:list'),
  toolsCancel: (id) => ipcRenderer.invoke('tools:cancel', id),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceInstall: (engine) => ipcRenderer.invoke('voice:install', engine),
  voiceCancel: () => ipcRenderer.send('voice:cancel'),
  voiceRemove: () => ipcRenderer.invoke('voice:remove'),
  voiceChooseDir: () => ipcRenderer.invoke('voice:chooseDir'),
  voiceWarm: () => ipcRenderer.send('voice:warm'),
  voiceTranscribe: (wav) => ipcRenderer.invoke('voice:transcribe', wav),
  speechStatus: () => ipcRenderer.invoke('speech:status'),
  speechInstall: (engine) => ipcRenderer.invoke('speech:install', engine),
  speechCancel: () => ipcRenderer.send('speech:cancel'),
  speechRemove: () => ipcRenderer.invoke('speech:remove'),
  speechChooseDir: () => ipcRenderer.invoke('speech:chooseDir'),
  speechReleased: () => ipcRenderer.send('speech:released'),
  speechProblem: (message) => ipcRenderer.send('speech:problem', message),
  setExpanded: (v) => ipcRenderer.send('window:setExpanded', v),
  dragStart: () => ipcRenderer.send('window:dragStart'),
  dragMove: () => ipcRenderer.send('window:dragMove'),
  dragEnd: () => ipcRenderer.send('window:dragEnd'),
  showMenu: () => ipcRenderer.send('menu:show'),
  setClickThrough: (through) => ipcRenderer.send('window:setClickThrough', !!through),
  on: (channel, fn) => {
    if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  }
});
