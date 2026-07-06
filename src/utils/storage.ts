// Safe LocalStorage wrapper to prevent uncaught SecurityError exceptions in sandboxed iframes or private browsing modes.

const isStorageAvailable = (): boolean => {
  try {
    const testKey = '__storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    return true;
  } catch (e) {
    return false;
  }
};

const memoryStorage: Record<string, string> = {};

export const safeLocalStorage = {
  getItem(key: string): string | null {
    try {
      if (isStorageAvailable()) {
        return window.localStorage.getItem(key);
      }
    } catch (e) {
      console.warn("localStorage.getItem blocked:", e);
    }
    return memoryStorage[key] !== undefined ? memoryStorage[key] : null;
  },
  
  setItem(key: string, value: string): void {
    try {
      if (isStorageAvailable()) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch (e) {
      console.warn("localStorage.setItem blocked:", e);
    }
    memoryStorage[key] = String(value);
  },
  
  removeItem(key: string): void {
    try {
      if (isStorageAvailable()) {
        window.localStorage.removeItem(key);
        return;
      }
    } catch (e) {
      console.warn("localStorage.removeItem blocked:", e);
    }
    delete memoryStorage[key];
  },

  clear(): void {
    try {
      if (isStorageAvailable()) {
        window.localStorage.clear();
        return;
      }
    } catch (e) {
      console.warn("localStorage.clear blocked:", e);
    }
    for (const key in memoryStorage) {
      delete memoryStorage[key];
    }
  }
};
