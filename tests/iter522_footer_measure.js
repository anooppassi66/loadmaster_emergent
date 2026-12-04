() => {
  const out = [];
  document.querySelectorAll('[data-testid^="trip-created-"]').forEach((el) => {
    const id = el.getAttribute('data-testid').replace('trip-created-', '');
    const row = el.parentElement;
    const card = el.closest('[data-testid="trip-row"], [data-testid^="trip-row"]') || row.parentElement;
    const rr = row.getBoundingClientRect();
    const cardR = row.parentElement.getBoundingClientRect();
    const drv = el.children[0];
    const time = el.children.length > 2 ? el.children[2] : null;
    const pills = row.children[0];
    const docs = row.children[row.children.length - 1];
    const dR = drv.getBoundingClientRect();
    const tR = time ? time.getBoundingClientRect() : null;
    const docR = docs.getBoundingClientRect();
    const vehTxt = pills.querySelector('div > div[dir], div div:last-child');
    out.push({
      id,
      driver: drv.textContent,
      driverW: Math.round(dR.width),
      driverScroll: drv.scrollWidth,
      driverTrunc: drv.scrollWidth > drv.clientWidth + 1,
      time: time ? time.textContent : null,
      timeW: tR ? Math.round(tR.width) : null,
      timeTrunc: time ? time.scrollWidth > time.clientWidth + 1 : null,
      pillsW: Math.round(pills.getBoundingClientRect().width),
      pillsText: pills.textContent,
      docsCount: docs.children.length,
      docsRight: Math.round(docR.right),
      rowRight: Math.round(rr.right),
      contentRight: Math.round(cardR.right),
      overflow: docR.right > cardR.right + 0.5 || row.scrollWidth > row.clientWidth + 1,
    });
  });
  return out;
}
