Iteration 526 note: public ingress reset (ERR_CONNECTION_RESET) large browser downloads (entry.bundle, /api/sync).
Workaround used: open http://localhost:3000 and proxy API calls in Playwright:
  async def proxy(route):
      url = route.request.url.replace("https://<host>/api", "http://localhost:8001/api")
      resp = await route.fetch(url=url)
      await route.fulfill(response=resp)
  await page.route("https://<host>/api/**", proxy)
