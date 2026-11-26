importScripts("patch.js");

const FLOW_HOME = "https://flow.google.com/";
const FLOW_HOST = "flow.google.com";
const FLOW_URL_PATTERN = /^https:\/\/flow\.google\.com\//;
const TARGET_HOST = "www.gstatic.com";
const TARGET_BUNDLE_MARKER = "AiSandboxAngularFrontend";
const TARGET_BUNDLE_SUFFIX = "/m=_b";
const CDP_VERSION = "1.3";
const INTERCEPT_TIMEOUT_MS = 20000;
const SUCCESS_BADGE_MS = 2500;
const UNSUPPORTED_REDIRECT_COOLDOWN_MS = 15000;

const sessions = new Map();
const startingSessions = new Set();
const pendingRestoredTabs = new Set();
const lastUnsupportedRedirectAt = new Map();
let enabled = true;

const STATUS = {
  OFF: {
    text: "OFF",
    color: "#5f6368",
    title: "Flow Local Patcher: OFF. Click to enable."
  },
  ON: {
    text: "ON",
    color: "#1a73e8",
    title: "Flow Local Patcher: ON. New Flow tabs are handled automatically."
  },
  RUN: {
    text: "RUN",
    color: "#f9ab00",
    title: "Preparing Flow Local Patcher…"
  },
  OK: {
    text: "OK",
    color: "#188038",
    title: "Flow Local Patcher applied. Automatic mode remains ON."
  },
  ERR: {
    text: "ERR",
    color: "#d93025",
    title: "Flow Local Patcher stopped. Hover for details."
  }
};

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function setStatus(tabId, statusName, detail) {
  const status = STATUS[statusName] || STATUS.ON;
  const target = Number.isInteger(tabId) ? { tabId } : {};
  const title = detail ? `${status.title} ${detail}` : status.title;

  await Promise.all([
    chrome.action.setBadgeBackgroundColor({ ...target, color: status.color }),
    chrome.action.setBadgeText({ ...target, text: status.text }),
    chrome.action.setTitle({ ...target, title })
  ]);
}

async function setModeStatus() {
  await setStatus(undefined, enabled ? "ON" : "OFF");
}

function isFlowUrl(url) {
  return FLOW_URL_PATTERN.test(url || "");
}

function flowUrlFromTab(tab) {
  if (isFlowUrl(tab?.url)) {
    return tab.url;
  }
  if (isFlowUrl(tab?.pendingUrl)) {
    return tab.pendingUrl;
  }
  return null;
}

function isFlowTabReady(tab) {
  return (
    Number.isInteger(tab?.id) &&
    tab.discarded !== true &&
    isFlowUrl(tab.url)
  );
}

function isUnsupportedCountryUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === FLOW_HOST &&
      /\/(?:unsupported-country)\/?$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function redirectedRecently(tabId) {
  const lastRedirect = lastUnsupportedRedirectAt.get(tabId) || 0;
  return Date.now() - lastRedirect < UNSUPPORTED_REDIRECT_COOLDOWN_MS;
}

function isTargetBundle(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === TARGET_HOST &&
      parsed.pathname.includes(TARGET_BUNDLE_MARKER) &&
      parsed.pathname.endsWith(TARGET_BUNDLE_SUFFIX)
    );
  } catch {
    return false;
  }
}

function decodeResponseBody(response) {
  if (!response.base64Encoded) {
    return response.body;
  }

  const binary = atob(response.body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = "";

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return {
    body: btoa(binary),
    byteLength: bytes.byteLength
  };
}

function buildResponseHeaders(headers, byteLength) {
  const replacedHeaders = new Set([
    "age",
    "cache-control",
    "content-encoding",
    "content-length",
    "content-md5",
    "etag",
    "transfer-encoding"
  ]);

  const result = (headers || []).filter(
    (header) => !replacedHeaders.has(header.name.toLowerCase())
  );
  result.push({ name: "Cache-Control", value: "no-store" });
  result.push({ name: "Content-Length", value: String(byteLength) });
  return result;
}

async function send(tabId, method, params) {
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

async function detach(tabId, finalStatus, detail) {
  const session = sessions.get(tabId);
  if (session?.timeoutId) {
    clearTimeout(session.timeoutId);
  }
  sessions.delete(tabId);

  try {
    await send(tabId, "Fetch.disable");
  } catch {
    // The target may already be detached or closed.
  }

  try {
    await send(tabId, "Network.setCacheDisabled", { cacheDisabled: false });
  } catch {
    // The target may already be detached or closed.
  }

  try {
    await chrome.debugger.detach({ tabId });
  } catch {
    // Detach is best-effort after the response has already been handled.
  }

  try {
    await setStatus(tabId, finalStatus, detail);
  } catch {
    // The tab may have been closed after the response was handled.
  }

  if (finalStatus === "OK" && enabled) {
    setTimeout(() => {
      if (enabled && !sessions.has(tabId)) {
        void setStatus(tabId, "ON");
      }
    }, SUCCESS_BADGE_MS);
  }
}

async function failSession(tabId, detail) {
  try {
    await chrome.storage.local.set({
      lastError: detail,
      lastRunAt: new Date().toISOString()
    });
  } catch {
    // Status storage is best-effort; the original response is still restored.
  }
  await detach(tabId, "ERR", detail);
}

async function completeSession(tabId, url, strategy) {
  const session = sessions.get(tabId);
  const shouldReturnHome = session?.returnHome === true;
  const redirectWasSuppressed = session?.redirectSuppressed === true;

  try {
    await chrome.storage.local.set({
      lastError: redirectWasSuppressed
        ? "Repeated unsupported-country redirect was stopped."
        : null,
      lastPatchedUrl: url,
      lastPatchStrategy: strategy,
      lastRunAt: new Date().toISOString()
    });
  } catch {
    // Status storage is best-effort after the response was fulfilled.
  }
  await detach(
    tabId,
    redirectWasSuppressed ? "ERR" : "OK",
    redirectWasSuppressed
      ? "Repeated unsupported-country redirect was stopped."
      : undefined
  );

  if (shouldReturnHome && enabled) {
    lastUnsupportedRedirectAt.set(tabId, Date.now());
    try {
      await chrome.tabs.update(tabId, { url: FLOW_HOME });
    } catch {
      // The tab may have been closed after the response was fulfilled.
    }
  }
}

async function continueOriginal(tabId, requestId) {
  try {
    await send(tabId, "Fetch.continueRequest", { requestId });
  } catch {
    // If the target vanished, detach cleanup will handle the remaining state.
  }
}

async function handlePausedResponse(source, params) {
  const tabId = source.tabId;
  const session = sessions.get(tabId);
  if (!session) {
    return;
  }

  if (!isTargetBundle(params.request?.url || "")) {
    await continueOriginal(tabId, params.requestId);
    return;
  }

  if (session.handling) {
    await continueOriginal(tabId, params.requestId);
    return;
  }
  session.handling = true;

  let fulfilled = false;
  try {
    if (
      !params.responseStatusCode ||
      params.responseStatusCode < 200 ||
      params.responseStatusCode >= 300
    ) {
      throw new Error(
        `Unexpected bundle response status: ${params.responseStatusCode || "unknown"}.`
      );
    }

    const response = await send(tabId, "Fetch.getResponseBody", {
      requestId: params.requestId
    });
    const sourceText = decodeResponseBody(response);
    const patchResult = FlowPatch.patchSource(sourceText);

    if (!patchResult.ok) {
      throw new Error(patchResult.error);
    }

    const encoded = encodeBase64(patchResult.source);
    await send(tabId, "Fetch.fulfillRequest", {
      requestId: params.requestId,
      responseCode: params.responseStatusCode,
      responsePhrase: params.responseStatusText || "OK",
      responseHeaders: buildResponseHeaders(
        params.responseHeaders,
        encoded.byteLength
      ),
      body: encoded.body
    });
    fulfilled = true;
    await completeSession(tabId, params.request.url, patchResult.strategy);
  } catch (error) {
    if (!fulfilled) {
      await continueOriginal(tabId, params.requestId);
    }
    await failSession(tabId, errorMessage(error));
  }
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method === "Fetch.requestPaused" && Number.isInteger(source.tabId)) {
    void handlePausedResponse(source, params);
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  if (!Number.isInteger(source.tabId)) {
    return;
  }

  const session = sessions.get(source.tabId);
  if (!session) {
    return;
  }

  if (session.timeoutId) {
    clearTimeout(session.timeoutId);
  }
  sessions.delete(source.tabId);
  void setStatus(source.tabId, enabled ? "ERR" : "OFF", `Debugger detached: ${reason}.`);
});

async function startSession(tabId, navigationUrl) {
  if (
    !enabled ||
    !Number.isInteger(tabId) ||
    sessions.has(tabId) ||
    startingSessions.has(tabId)
  ) {
    return;
  }

  startingSessions.add(tabId);

  try {
    const targetUrl = isFlowUrl(navigationUrl) ? navigationUrl : FLOW_HOME;
    await setStatus(tabId, "RUN");

    try {
      await chrome.debugger.attach({ tabId }, CDP_VERSION);
      const timeoutId = setTimeout(() => {
        if (sessions.has(tabId)) {
          void failSession(
            tabId,
            "Target bundle was not intercepted within 20 seconds."
          );
        }
      }, INTERCEPT_TIMEOUT_MS);
      sessions.set(tabId, {
        handling: false,
        timeoutId,
        returnHome: false,
        redirectSuppressed: false
      });

      try {
        await send(tabId, "Page.stopLoading");
      } catch {
        // A newly created blank tab may have nothing to stop.
      }

      await send(tabId, "Page.enable");
      await send(tabId, "Network.enable");
      await send(tabId, "Network.setCacheDisabled", { cacheDisabled: true });
      await send(tabId, "Fetch.enable", {
        patterns: [
          {
            urlPattern: "*://www.gstatic.com/*AiSandboxAngularFrontend*/m=_b",
            resourceType: "Script",
            requestStage: "Response"
          }
        ]
      });
      await send(tabId, "Page.navigate", { url: targetUrl });
    } catch (error) {
      if (sessions.has(tabId)) {
        await failSession(tabId, errorMessage(error));
      } else {
        const detail = errorMessage(error);
        try {
          await chrome.debugger.detach({ tabId });
        } catch {
          // Attach may have failed because DevTools is already connected.
        }

        if (detail.includes("Cannot access a chrome:// URL")) {
          pendingRestoredTabs.add(tabId);
          await chrome.storage.local.set({
            lastError: null,
            lastRunAt: new Date().toISOString()
          });
          await setStatus(
            tabId,
            "ON",
            "Waiting for the restored Flow tab to finish loading."
          );
          return;
        }

        await chrome.storage.local.set({
          lastError: detail,
          lastRunAt: new Date().toISOString()
        });
        await setStatus(tabId, "ERR", detail);
      }
    }
  } finally {
    startingSessions.delete(tabId);
  }
}

async function chooseFlowTab(clickedTab) {
  if (Number.isInteger(clickedTab?.id) && isFlowUrl(clickedTab.url)) {
    return clickedTab;
  }

  const existingTabs = await chrome.tabs.query({ url: `${FLOW_HOME}*` });
  if (existingTabs.length > 0 && Number.isInteger(existingTabs[0].id)) {
    await chrome.tabs.update(existingTabs[0].id, { active: true });
    if (Number.isInteger(existingTabs[0].windowId)) {
      await chrome.windows.update(existingTabs[0].windowId, { focused: true });
    }
    return existingTabs[0];
  }

  return chrome.tabs.create({ active: true, url: "about:blank" });
}

async function stopAllSessions() {
  const tabIds = [...sessions.keys()];
  await Promise.all(
    tabIds.map((tabId) => detach(tabId, "OFF", "Automatic mode is disabled."))
  );
}

async function toggleAutomaticMode(clickedTab) {
  enabled = !enabled;
  await chrome.storage.local.set({ enabled });

  if (!enabled) {
    await stopAllSessions();
    await setModeStatus();
    return;
  }

  await setModeStatus();
  const targetTab = await chooseFlowTab(clickedTab);
  if (!Number.isInteger(targetTab.id)) {
    throw new Error("Chrome did not return a target tab ID.");
  }
  await startSession(
    targetTab.id,
    isFlowUrl(targetTab.url) ? targetTab.url : FLOW_HOME
  );
}

async function initializeEnabledState() {
  const stored = await chrome.storage.local.get("enabled");
  enabled = stored.enabled !== false;

  if (typeof stored.enabled !== "boolean") {
    await chrome.storage.local.set({ enabled: true });
  }

  await setModeStatus();
}

async function resumeExistingFlowTabs() {
  if (!enabled) {
    return;
  }

  const allTabs = await chrome.tabs.query({});
  await Promise.allSettled(
    allTabs.filter((tab) => flowUrlFromTab(tab)).map(resumeFlowTabWhenReady)
  );
}

async function resumeFlowTabWhenReady(tab) {
  const flowUrl = flowUrlFromTab(tab);
  if (!flowUrl || !Number.isInteger(tab?.id)) {
    return;
  }

  if (!isFlowTabReady(tab)) {
    pendingRestoredTabs.add(tab.id);
    return;
  }

  pendingRestoredTabs.delete(tab.id);
  await startSession(
    tab.id,
    isUnsupportedCountryUrl(flowUrl) ? FLOW_HOME : flowUrl
  );
}

async function initializeAndResume() {
  try {
    await initializeEnabledState();
    await resumeExistingFlowTabs();
  } catch (error) {
    const detail = errorMessage(error);
    await chrome.storage.local.set({
      lastError: detail,
      lastRunAt: new Date().toISOString()
    });
    await setStatus(undefined, "ERR", detail);
  }
}

const enabledReady = initializeEnabledState();

chrome.action.onClicked.addListener((tab) => {
  void enabledReady
    .then(() => toggleAutomaticMode(tab))
    .catch(async (error) => {
      const detail = errorMessage(error);
      await chrome.storage.local.set({
        lastError: detail,
        lastRunAt: new Date().toISOString()
      });
      await setStatus(tab?.id, "ERR", detail);
    });
});

chrome.webNavigation.onBeforeNavigate.addListener(
  (details) => {
    if (details.frameId !== 0) {
      return;
    }

    const session = sessions.get(details.tabId);
    if (session) {
      if (isUnsupportedCountryUrl(details.url)) {
        if (redirectedRecently(details.tabId)) {
          session.redirectSuppressed = true;
        } else {
          session.returnHome = true;
        }
      }
      return;
    }

    void enabledReady.then(() => {
      if (!enabled) {
        return undefined;
      }

      if (
        isUnsupportedCountryUrl(details.url) &&
        redirectedRecently(details.tabId)
      ) {
        return setStatus(
          details.tabId,
          "ERR",
          "Repeated unsupported-country redirect was stopped."
        );
      }

      return startSession(
        details.tabId,
        isUnsupportedCountryUrl(details.url) ? FLOW_HOME : details.url
      );
    });
  },
  { url: [{ schemes: ["https"], hostEquals: FLOW_HOST }] }
);

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (!pendingRestoredTabs.has(activeInfo.tabId)) {
    return;
  }

  void enabledReady.then(async () => {
    if (!enabled) {
      return;
    }
    const tab = await chrome.tabs.get(activeInfo.tabId);
    await resumeFlowTabWhenReady(tab);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!pendingRestoredTabs.has(tabId)) {
    return;
  }

  void enabledReady.then(() => {
    if (!enabled) {
      return undefined;
    }
    return resumeFlowTabWhenReady(tab);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingRestoredTabs.delete(tabId);
  startingSessions.delete(tabId);
  lastUnsupportedRedirectAt.delete(tabId);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.enabled) {
    return;
  }

  enabled = changes.enabled.newValue !== false;
  void setModeStatus();
});

chrome.runtime.onInstalled.addListener(() => {
  void initializeAndResume();
});

chrome.runtime.onStartup.addListener(() => {
  void initializeAndResume();
});
