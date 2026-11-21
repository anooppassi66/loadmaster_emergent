G = {}
exec(open('/app/tests/ml_login.py').read(), G)
URL = G['URL']
results = {}
try:
    await G['login'](page)
    token = await page.evaluate("localStorage.getItem('gsm_session_token')")
    await page.goto(URL + "/add-vehicle")
    await page.wait_for_selector('[data-testid="add-vehicle-number"]', timeout=20000)
    await page.wait_for_timeout(2500)
    await page.screenshot(path="/tmp/veh_1.png", quality=40, full_page=False)
    body = await page.inner_text("body")
    import re
    m = re.search(r"SAVED VEHICLES · (\d+)", body)
    print("section title:", m.group(0) if m else "NOT FOUND")
    rows = await page.query_selector_all('[data-testid^="vehicle-row-"]')
    print("rows:", len(rows))
    results['title_count_match'] = bool(m) and int(m.group(1)) == len(rows)
    print("Done button present:", "Done" in body.split("\n"))
    results['no_done'] = not any(l.strip() == "Done" for l in body.split("\n"))
    # section style
    sec = await page.evaluate("""() => { const el=[...document.querySelectorAll('div')].find(d=>d.childElementCount===0 && d.textContent.startsWith('SAVED VEHICLES'));
      if(!el) return null; const s=getComputedStyle(el); return {fs:s.fontSize,fw:s.fontWeight,fam:s.fontFamily,color:s.color}; }""")
    print("section style:", sec)
    if rows:
        info = await rows[0].evaluate("""(r)=>{ const s=getComputedStyle(r); const kids=[...r.querySelectorAll('div')];
          const leaf=kids.filter(d=>d.childElementCount===0 && d.textContent.trim());
          const del=r.querySelector('[data-testid^="vehicle-delete-"]'); const db=del.getBoundingClientRect();
          return {bg:s.backgroundColor, border:s.borderColor, radius:s.borderRadius,
            texts:leaf.map(d=>{const c=getComputedStyle(d);return [d.textContent,c.fontSize,c.fontWeight,c.fontFamily,c.color]}),
            del:[db.width,db.height], h:r.getBoundingClientRect().height}}""")
        print("row0:", info)
        results['del_44'] = info['del'][0] >= 44 and info['del'][1] >= 44
    # Trip count cross-check via API
    vjs = await page.evaluate("""async (t)=>{const h={Authorization:'Bearer '+t};
      const v=await (await fetch('/api/vehicles',{headers:h})).json();
      const tr=await (await fetch('/api/trips',{headers:h})).json();
      return {v, tr: (Array.isArray(tr)?tr:(tr.items||tr.trips||[])).map(x=>({vid:x.vehicleId,date:x.date}))}}""", token)
    import datetime
    now = datetime.date.today()
    counts = {}
    for t in vjs['tr']:
        if not t['vid'] or not t['date']:
            continue
        ds = str(t['date'])[:10]
        if ds[:7] == now.strftime("%Y-%m"):
            counts[t['vid']] = counts.get(t['vid'], 0) + 1
    print("api trips:", len(vjs['tr']), "month counts:", counts)
    vehs = vjs['v'] if isinstance(vjs['v'], list) else vjs['v'].get('items', [])
    mismatch = []
    for v in vehs:
        el = await page.query_selector(f'[data-testid="vehicle-trips-{v["id"]}"]')
        txt = (await el.inner_text()) if el else None
        exp = counts.get(v['id'], 0)
        exp_txt = "1 trip this month" if exp == 1 else f"{exp} trips this month"
        if txt != exp_txt:
            mismatch.append((v['number'], txt, exp_txt))
        elif exp:
            print("nonzero ok:", v['number'], txt)
    print("trip count mismatches:", mismatch)
    results['trip_counts'] = not mismatch

    # Validation
    await page.click('[data-testid="add-vehicle-save"]', force=True)
    await page.wait_for_timeout(800)
    results['validation'] = await page.get_by_text("Vehicle number is required", exact=True).count() > 0
    print("validation shown:", results['validation'])
    await page.screenshot(path="/tmp/veh_2.png", quality=40, full_page=False)

    # Add TESTVEH01
    await page.fill('[data-testid="add-vehicle-number"]', "testveh01")
    await page.wait_for_timeout(300)
    print("typed value:", await page.input_value('[data-testid="add-vehicle-number"]'))
    await page.click('[data-testid="add-vehicle-save"]', force=True)
    await page.wait_for_timeout(2500)
    rows = await page.query_selector_all('[data-testid^="vehicle-row-"]')
    first_txt = await rows[0].inner_text()
    print("first row:", first_txt.replace("\n", " | "))
    results['added_top'] = "TESTVEH01" in first_txt and "0 trips this month" in first_txt
    print("input cleared:", await page.input_value('[data-testid="add-vehicle-number"]') == "")
    body = await page.inner_text("body")
    print("title now:", re.search(r"SAVED VEHICLES · (\d+)", body).group(0), "rows", len(rows))
    await page.screenshot(path="/tmp/veh_3.png", quality=40, full_page=False)
    rid = (await rows[0].get_attribute("data-testid")).replace("vehicle-row-", "")
    await page.click(f'[data-testid="vehicle-delete-{rid}"]', force=True)
    await page.wait_for_timeout(1000)
    await page.screenshot(path="/tmp/veh_4.png", quality=40, full_page=False)
    await page.get_by_text("Delete", exact=True).last.click(force=True)
    await page.wait_for_timeout(2500)
    results['deleted'] = await page.query_selector(f'[data-testid="vehicle-row-{rid}"]') is None
    print("deleted:", results['deleted'])
except Exception as e:
    print("ERROR:", e)
    await page.screenshot(path="/tmp/veh_err.png", quality=40, full_page=False)
print("RESULTS:", results)
