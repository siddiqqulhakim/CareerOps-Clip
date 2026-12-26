import { handleGoogleContentMessage } from '../src/core/google-content-handler';

export default defineContentScript({
  matches: ['https://www.google.com/search*'],
  runAt: 'document_idle',
  main() {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const res = handleGoogleContentMessage(msg, document, window.location.href);
      if (res === null) return false;
      sendResponse(res);
      return true;
    });
  },
});
