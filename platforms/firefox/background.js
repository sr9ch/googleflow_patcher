const FLOW_HOME = "https://flow.google.com/";
const FLOW_URL_PATTERN = /^https:\/\/flow\.google\.com\//;
const TARGET_BUNDLE_MARKER = "AiSandboxAngularFrontend";
const TARGET_BUNDLE_SUFFIX = "/m=_b";
const UNSUPPORTED_COUNTRY_PATTERN = /\/(?:unsupported-country)\/?$/;
const UNSUPPORTED_REDIRECT_COOLDOWN_MS = 15000;
const lastUnsupportedRedirectAt = new Map();

async function readEnabled() {
  const state = await browser.storage.local.get({ enabled: true });
  return state.enabled === true;
}

async function setBadge(status, detail) {
  const styles = {
    OFF: { color: "#5f6368", title: "Enable Flow Local Patcher" },
    ON: { color: "#188038", title: "Disable Flow Local Patcher" },
    ERR: { color: "#d93025", title: "Flow test stopped: frontend build changed" }
  };
  const style = styles[status] || styles.OFF;
  const title = detail ? `${style.title} ${detail}` : style.title;

  await browser.action.setBadgeBackgroundColor({ color: style.color });
  await browser.action.setBadgeText({ text: status });
  await browser.action.setTitle({ title: title.slice(0, 250) });
}

function isTargetBundle(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "www.gstatic.com" &&
      parsed.pathname.includes(TARGET_BUNDLE_MARKER) &&
      parsed.pathname.endsWith(TARGET_BUNDLE_SUFFIX)
    );
  } catch {
    return false;
  }
}

function isUnsupportedCountryUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "flow.google.com" &&
      UNSUPPORTED_COUNTRY_PATTERN.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

async function redirectUnsupportedCountry(tabId, url) {
  if (!isUnsupportedCountryUrl(url) || !(await readEnabled())) {
    return;
  }

  const now = Date.now();
  const lastRedirect = lastUnsupportedRedirectAt.get(tabId) || 0;
  if (now - lastRedirect < UNSUPPORTED_REDIRECT_COOLDOWN_MS) {
    const message = "Repeated unsupported-country redirect was stopped.";
    await browser.storage.local.set({ lastError: message });
    await setBadge("ERR", message);
    return;
  }

  lastUnsupportedRedirectAt.set(tabId, now);
  await browser.tabs.update(tabId, { url: FLOW_HOME });
}

async function redirectExistingUnsupportedTabs() {
  if (!(await readEnabled())) {
    return;
  }

  const flowTabs = await browser.tabs.query({ url: "https://flow.google.com/*" });
  await Promise.all(
    flowTabs
      .filter((tab) => tab.id != null && isUnsupportedCountryUrl(tab.url))
      .map((tab) => redirectUnsupportedCountry(tab.id, tab.url))
  );
}

function concatenateChunks(chunks, totalLength) {
  const combined = new Uint8Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined;
}

async function writeOriginalAndClose(filter, originalBytes, errorMessage) {
  filter.write(originalBytes);
  filter.close();
  try {
    await browser.storage.local.set({ lastError: errorMessage });
    await setBadge("ERR", errorMessage);
  } catch {
    // The original response is already restored. UI status is best-effort only.
  }
}

async function recordPatchSuccess(url, strategy) {
  try {
    await browser.storage.local.set({
      lastError: null,
      lastPatchedUrl: url,
      lastPatchStrategy: strategy,
      lastPatchedAt: new Date().toISOString()
    });
    await setBadge("ON");
  } catch {
    // The patched response is already delivered. UI status is best-effort only.
  }
}

function interceptBundle(details) {
  if (!isTargetBundle(details.url)) {
    return {};
  }

  const filter = browser.webRequest.filterResponseData(details.requestId);
  const chunks = [];
  let totalLength = 0;

  filter.ondata = (event) => {
    const chunk = new Uint8Array(event.data);
    chunks.push(chunk);
    totalLength += chunk.byteLength;
  };

  filter.onstop = async () => {
    const originalBytes = concatenateChunks(chunks, totalLength);

    try {
      if (!(await readEnabled())) {
        filter.write(originalBytes);
        filter.close();
        return;
      }

      const decoder = new TextDecoder("utf-8", { fatal: true });
      const source = decoder.decode(originalBytes);
      const patchResult = globalThis.FlowPatch.patchSource(source);

      if (!patchResult.ok) {
        await writeOriginalAndClose(filter, originalBytes, patchResult.error);
        return;
      }

      const patchedBytes = new TextEncoder().encode(patchResult.source);
      filter.write(patchedBytes);
      filter.close();
      await recordPatchSuccess(details.url, patchResult.strategy);
    } catch (error) {
      await writeOriginalAndClose(
        filter,
        originalBytes,
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  return {};
}

browser.webRequest.onBeforeRequest.addListener(
  interceptBundle,
  { urls: ["https://www.gstatic.com/*"], types: ["script"] },
  ["blocking"]
);

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url && isUnsupportedCountryUrl(changeInfo.url)) {
    void redirectUnsupportedCountry(tabId, changeInfo.url);
  }
});

async function openOrReloadFlow(clickedTab) {
  if (clickedTab?.id != null && FLOW_URL_PATTERN.test(clickedTab.url || "")) {
    await browser.tabs.update(clickedTab.id, { active: true, url: FLOW_HOME });
    return;
  }

  const flowTabs = await browser.tabs.query({ url: "https://flow.google.com/*" });
  if (flowTabs.length > 0) {
    await browser.tabs.update(flowTabs[0].id, { active: true, url: FLOW_HOME });
    return;
  }

  await browser.tabs.create({ url: FLOW_HOME });
}

browser.action.onClicked.addListener(async (tab) => {
  const enabled = !(await readEnabled());
  await browser.storage.local.set({ enabled, lastError: null });
  await setBadge(enabled ? "ON" : "OFF");
  if (enabled) {
    await openOrReloadFlow(tab);
  }
});

browser.runtime.onInstalled.addListener(async () => {
  const state = await browser.storage.local.get("enabled");
  if (typeof state.enabled !== "boolean") {
    await browser.storage.local.set({ enabled: true, lastError: null });
  }
  await setBadge((await readEnabled()) ? "ON" : "OFF");
});

browser.runtime.onStartup.addListener(async () => {
  await setBadge((await readEnabled()) ? "ON" : "OFF");
});

readEnabled().then(async (enabled) => {
  await setBadge(enabled ? "ON" : "OFF");
  await redirectExistingUnsupportedTabs();
});
