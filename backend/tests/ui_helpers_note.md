Playwright note (iteration 491): Ravi's /api/sync returns ~6MB of quotes (test164-* quotes carry ~1.4MB `attachments` each),
which overflows web localStorage, so gsm:quotes stays "[]" on web preview. In UI tests, use
page.route('**/api/sync**') and strip `attachments` from each quote in the response (browser-only, no data change).
