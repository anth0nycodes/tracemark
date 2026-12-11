import { browser, defineBackground } from "#imports";
import type { Browser } from "wxt/browser";

const UNINSTALL_SURVEY_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLScaYTj3FI9dw6_eNNsnN2oJi1RaJaZ52YC3epnJVJWKeHbsaA/viewform";

export default defineBackground(() => {
  // Set on every startup, not just on install, so existing users get it after updating
  browser.runtime.setUninstallURL(UNINSTALL_SURVEY_URL);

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
