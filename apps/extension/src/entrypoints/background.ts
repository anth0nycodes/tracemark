import { browser, defineBackground } from "#imports";
import type { Browser } from "wxt/browser";

export default defineBackground(() => {
  async function handleActionClick(tab: Browser.tabs.Tab) {
    const tabId = tab.id;
    if (!tabId) return;
    await browser.scripting.executeScript({
      target: { tabId },
      files: ["/overlay.js"],
    });
  }

  // Firefox builds are MV2, where the toolbar API is `browserAction`, not `action`
  const actionApi = browser.action ?? browser.browserAction;
  actionApi.onClicked.addListener(handleActionClick);

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== "install") return;
    browser.tabs.create({ url: browser.runtime.getURL("/welcome.html") });
  });

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "CAPTURE_VISIBLE_TAB") {
      return browser.tabs.captureVisibleTab({ format: "png" });
    }
  });
});
