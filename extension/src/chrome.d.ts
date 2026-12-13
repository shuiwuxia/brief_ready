// Just the parts of the Chrome extension API this extension uses, so the project needs no extra type package.
interface ChromeEvent<F> { addListener(cb: F): void }
declare const chrome: {
  runtime: {
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: ChromeEvent<(message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void>;
    openOptionsPage(): Promise<void>;
  };
  storage: {
    local: { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> };
    sync: { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> };
  };
  action: { onClicked: ChromeEvent<(tab: { id?: number }) => void> };
  tabs: { sendMessage(tabId: number, message: unknown): Promise<unknown> };
  permissions: { request(p: { origins: string[] }): Promise<boolean>; contains(p: { origins: string[] }): Promise<boolean> };
};
