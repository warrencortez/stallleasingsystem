const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mr99Desktop', Object.freeze({
    prepareGoogleSignIn: () => ipcRenderer.invoke('mr99:google-prepare'),
    openGoogleSignIn: url => ipcRenderer.invoke('mr99:google-open', url),
    retryConnection: () => ipcRenderer.invoke('mr99:retry')
}));
