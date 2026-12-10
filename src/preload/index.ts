import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api, State } from '../shared/ipc'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_e: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const api: Api = {
  getState: () => ipcRenderer.invoke('get-state'),
  run: (command) => ipcRenderer.send('command', command),
  setBounds: (bounds) => ipcRenderer.send('bounds', bounds),
  onState: (listener) => subscribe<State>('state', listener),
  onFocusAddress: (listener) => subscribe<void>('focus-address', listener),
  getWorkspace: () => ipcRenderer.invoke('get-workspace'),
  saveWorkspace: (workspace) => ipcRenderer.send('workspace', workspace),
  attachDevice: (deviceId, webContentsId) => ipcRenderer.send('attach-device', deviceId, webContentsId),
  inspect: (request) => ipcRenderer.invoke('inspect', request),
  onInspect: (listener) => subscribe('inspect-event', listener),
  call: (method, ...args) => ipcRenderer.invoke('call', method, args),
  onMenu: (listener) => subscribe('menu', listener)
}

contextBridge.exposeInMainWorld('browser', api)
