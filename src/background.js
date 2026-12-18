/* DOM Inspector — service worker: side-panel lifecycle and last-pick cache. */
const LAST_KEY = "di:lastPick";
const newPickSession = () => `${Date.now()}-${Math.random()}`;

const createMenu = (options) => new Promise((resolve) => {
  chrome.contextMenus.create(options, () => { void chrome.runtime.lastError; resolve(); });
});

const createMenus = async () => {
  await createMenu({
    id: "di-pick",
    title: "Pick element with DOM Inspector",
    contexts: ["all"]
  });
  await createMenu({
    id: "di-copy-best",
    title: "Copy best selector (DOM Inspector)",
    contexts: ["all"]
  });
};

// Serialize rebuilds and read the latest preference inside each rebuild. A
// change arriving during an asynchronous remove/create is applied afterwards.
let menuUpdate = Promise.resolve();
const refreshMenus = () => {
  menuUpdate = menuUpdate.catch(() => {}).then(async () => {
    const data = await chrome.storage.local.get('di:preferences');
    await new Promise((resolve) => chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      resolve();
    }));
    if (data['di:preferences']?.hideMenus !== true) await createMenus();
  });
  return menuUpdate.catch(() => {});
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.prototype.hasOwnProperty.call(changes, 'di:preferences')) refreshMenus();
});

chrome.runtime.onInstalled.addListener(() => {
  // The action has a popup; an earlier version enabled direct panel opening.
  // Reset that persisted preference on upgrade so the popup remains accessible.
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  chrome.storage.session.remove(LAST_KEY).catch(() => {});
  // Older panels persisted automatic history and popup requests, including
  // selectors and full URLs. Never migrate them into the new session cache.
  chrome.storage.local.remove(["di:panel:history", "di:panel:focus"]).catch(() => {});
  // Recreate menus so updates never leave duplicate ids behind.
  return refreshMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || tab.id == null) return;
  if (info.menuItemId === "di-pick") {
    if (tab.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    // Start the picker only in the clicked frame: broadcasting to every frame
    // would leave several overlays listening for the next click.
    if (info.frameId != null) {
      chrome.tabs.sendMessage(tab.id, { type: "DI_START", sessionId: newPickSession() }, { frameId: info.frameId }).catch(() => {});
    } else {
      chrome.tabs.sendMessage(tab.id, { type: "DI_START", sessionId: newPickSession() }).catch(() => {});
    }
  }
  if (info.menuItemId === "di-copy-best") {
    if (info.frameId != null) {
      chrome.tabs.sendMessage(tab.id, { type: "DI_COPY_BEST" }, { frameId: info.frameId }).catch(() => {});
    } else {
      chrome.tabs.sendMessage(tab.id, { type: "DI_COPY_BEST" }).catch(() => {});
    }
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (tab.windowId != null) await chrome.sidePanel.open({ windowId: tab.windowId });
  } catch (_) {
    /* Side panel API may be unavailable in some browsers. */
  }
});

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== "start-pick") return;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) return;
      if (tab.windowId != null) await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      await chrome.tabs.sendMessage(tab.id, { type: "DI_START", sessionId: newPickSession() }).catch(() => {});
    } catch (_) {
      /* No active tab or restricted page. */
    }
  });
}

const tabKey = (id) => `${LAST_KEY}:${id}`;
const forgetTab = (id) => {
  // Never delay invalidating the selection behind a panel lookup.
  chrome.storage.session.remove(tabKey(id)).catch(() => {});
  const key = `di:panel:focus:${id}`;
  navigator.locks.request(key, () => chrome.storage.session.remove(key)).catch(() => {});
};

// Keep selections scoped to their originating tab and document URL.
if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading" || change.url) {
    forgetTab(tabId);
  }
});
if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener((tabId) => {
  forgetTab(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "DI_PICK_STOP_REQUEST" && sender.tab && sender.tab.id != null) {
    chrome.tabs.sendMessage(sender.tab.id, { type: "DI_STOP_SESSION", sessionId: message.sessionId }).catch(() => {});
    return undefined;
  }
  if (message && message.type === "DI_ELEMENT" && sender.tab && sender.tab.id != null) {
    const record = { payload: message.payload, url: sender.tab.url || "" };
    chrome.storage.session.set({ [tabKey(sender.tab.id)]: record }).catch(() => {});
    return undefined;
  }
  if (message && message.type === "DI_GET_LAST") {
    if (message.tabId == null) {
      sendResponse({ ok: true, payload: null });
      return undefined;
    }
    const key = tabKey(message.tabId);
    Promise.all([chrome.storage.session.get(key), chrome.tabs.get(message.tabId)])
      .then(([data, tab]) => {
        const record = data[key];
        sendResponse({ ok: true, payload: record && record.url && tab.url === record.url ? record.payload : null, url: tab.url || "" });
      })
      .catch(() => sendResponse({ ok: false, payload: null }));
    return true;
  }
  return undefined;
});
