import { scrapeCurrentJobStreetPage } from '../src/scrapers/jobstreet_content_scraper';

export default defineContentScript({
    matches: ['https://*.jobstreet.com/*'],
    runAt: 'document_idle',
    main() {
        chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
            if (msg?.type !== 'CAREEROPS_SCRAPE_JOBSTREET') return false;
            try {
                const result = scrapeCurrentJobStreetPage(document, window.location.href);
                sendResponse({ ok: true, result });
            } catch (err) {
                sendResponse({
                    ok: false,
                    error: err instanceof Error ? err.message : String(err),
                });
            }
            return true;
        });
    },
});