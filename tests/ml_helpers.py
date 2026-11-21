async def dims(page, sel):
    return await page.locator(sel).first.evaluate("""e=>{let w=e;for(let i=0;i<6;i++){const c=getComputedStyle(w);if(parseFloat(c.borderTopWidth)>=1&&parseFloat(c.borderTopLeftRadius)>0)break;w=w.parentElement;}
      return {ta:Math.round(e.getBoundingClientRect().height), sh:e.scrollHeight, ch:e.clientHeight, st:e.scrollTop, wrap:Math.round(w.getBoundingClientRect().height)}}""")

async def grow_test(page, sel, name):
    ta = page.locator(sel).first
    await ta.click()
    await page.keyboard.press("Control+a"); await page.keyboard.press("Backspace")
    await page.wait_for_timeout(300)
    print(name, "empty", await dims(page, sel))
    for i in range(1, 6):
        await page.keyboard.type(f"TEST_ line {i} street")
        if i < 5: await page.keyboard.press("Shift+Enter")
        await page.wait_for_timeout(250)
    print(name, "5 lines", await dims(page, sel))
    for i in range(6, 16):
        await page.keyboard.press("Shift+Enter"); await page.keyboard.type(f"TEST_ line {i}")
    await page.wait_for_timeout(300)
    print(name, "15 lines", await dims(page, sel))
    await page.keyboard.press("Control+a"); await page.keyboard.press("Backspace")
    await page.wait_for_timeout(500)
    print(name, "cleared", await dims(page, sel))
    # long single wrapped text (no newline)
    await page.keyboard.type("TEST_ " + "long wrapped address text " * 6)
    await page.wait_for_timeout(400)
    print(name, "long wrap", await dims(page, sel))
