// GSTR-1 JSON builder — the file format accepted by the GST portal's
// "Prepare Offline → Upload" (and the GST Offline Tool) for a single month.
//
// Tables produced:
//   b2b      — invoices to registered customers (with GSTIN)
//   b2cl     — inter-state invoices to unregistered customers > ₹1 lakh
//   b2cs     — all other unregistered sales, grouped by state + rate
//   cdnr     — credit notes to registered customers
//   cdnur    — credit notes against B2CL invoices
//   nil      — Bills of Supply (exempt sales)
//   hsn      — HSN summary, split hsn_b2b / hsn_b2c (Table 12)
//   doc_issue— invoice number series issued / cancelled (Table 13)
// Unregistered credit notes against small (B2CS) sales are netted off the
// b2cs rows, as the portal expects.

import { posStateCode } from "./gstStates";
import type { CreditNote, QuoteItemDTO, QuoteRecord } from "./types";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const dmy = (iso: string) => {
  const [y, m, d] = (iso || "").slice(0, 10).split("-");
  return `${d}-${m}-${y}`;
};
const B2CL_LIMIT = 100000;

type Tax = { txval: number; iamt: number; camt: number; samt: number };
type RateMap = Map<number, Tax>;

function itemRate(x: QuoteItemDTO): number {
  const igst = Number(x.igstPct) || 0;
  return r2(igst > 0 ? igst : (Number(x.cgstPct) || 0) + (Number(x.sgstPct) || 0));
}

/** Per-rate taxable + tax for a document. Item values are scaled so the
 *  taxable sum always equals the document's subTotal (discounts etc.), and
 *  the tax columns match the document's own CGST/SGST/IGST totals. */
function rateSplit(doc: {
  items: QuoteItemDTO[];
  subTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount?: number;
}): RateMap {
  const raw = new Map<number, number>();
  let rawSum = 0;
  for (const x of doc.items || []) {
    const v = (Number(x.qty) || 0) * (Number(x.rate) || 0);
    if (v <= 0) continue;
    const rt = itemRate(x);
    raw.set(rt, (raw.get(rt) || 0) + v);
    rawSum += v;
  }
  const out: RateMap = new Map();
  const sub = Number(doc.subTotal) || 0;
  const inter = (Number(doc.igstAmount) || 0) > 0;
  if (!rawSum) return out;
  for (const [rt, v] of raw) {
    const txval = r2((v / rawSum) * sub);
    const tax = (txval * rt) / 100;
    out.set(rt, {
      txval,
      iamt: inter ? r2(tax) : 0,
      camt: inter ? 0 : r2(tax / 2),
      samt: inter ? 0 : r2(tax / 2),
    });
  }
  return out;
}

const itms = (m: RateMap) =>
  [...m.entries()].map(([rt, t], i) => ({
    num: i + 1,
    itm_det: { rt, txval: t.txval, iamt: t.iamt, camt: t.camt, samt: t.samt, csamt: 0 },
  }));

const gstinOk = (g?: string) => /^[0-9]{2}[0-9A-Z]{13}$/.test((g || "").trim().toUpperCase());

export function buildGstr1(opts: {
  gstin: string;
  /** YYYY-MM */
  month: string;
  /** Tax invoices of the month (bills of supply excluded). */
  invoices: QuoteRecord[];
  /** Bills of supply of the month (exempt sales). */
  billsOfSupply: QuoteRecord[];
  creditNotes: CreditNote[];
}) {
  const gstin = opts.gstin.trim().toUpperCase();
  const myState = gstin.slice(0, 2);
  const [yy, mm] = opts.month.split("-");
  const posOf = (d: { placeOfSupply?: string; billToGstin?: string }) =>
    posStateCode(d.placeOfSupply) ||
    (gstinOk(d.billToGstin) ? d.billToGstin!.trim().slice(0, 2) : "") ||
    myState;

  const b2b = new Map<string, any[]>();
  const b2cl = new Map<string, any[]>();
  const b2cs = new Map<string, any>();
  const hsnB2b = new Map<string, any>();
  const hsnB2c = new Map<string, any>();
  const b2clNums = new Set<string>();

  const addHsn = (bucket: Map<string, any>, doc: { items: QuoteItemDTO[] } & Parameters<typeof rateSplit>[0], sign: 1 | -1) => {
    const split = rateSplit(doc);
    const rawSum = (doc.items || []).reduce((s, x) => s + (Number(x.qty) || 0) * (Number(x.rate) || 0), 0) || 1;
    for (const x of doc.items || []) {
      const v = (Number(x.qty) || 0) * (Number(x.rate) || 0);
      if (v <= 0) continue;
      const rt = itemRate(x);
      const share = v / rawSum;
      const t = split.get(rt);
      if (!t) continue;
      const rateShare = v / ((doc.items || []).filter((y) => itemRate(y) === rt).reduce((s, y) => s + (Number(y.qty) || 0) * (Number(y.rate) || 0), 0) || 1);
      const hsn = (x.hsn || "").trim() || "00";
      const key = `${hsn}|${rt}`;
      const row = bucket.get(key) || {
        hsn_sc: hsn,
        desc: (x.name || "").slice(0, 30),
        uqc: hsn.startsWith("99") ? "NA" : "OTH",
        qty: 0,
        rt,
        txval: 0,
        iamt: 0,
        camt: 0,
        samt: 0,
        csamt: 0,
      };
      if (!hsn.startsWith("99")) row.qty = r2(row.qty + sign * (Number(x.qty) || 0));
      row.txval = r2(row.txval + sign * (Number(doc.subTotal) || 0) * share);
      row.iamt = r2(row.iamt + sign * t.iamt * rateShare);
      row.camt = r2(row.camt + sign * t.camt * rateShare);
      row.samt = r2(row.samt + sign * t.samt * rateShare);
      bucket.set(key, row);
    }
  };
  const addB2cs = (pos: string, m: RateMap, sign: 1 | -1) => {
    for (const [rt, t] of m) {
      const key = `${pos}|${rt}`;
      const row = b2cs.get(key) || {
        sply_ty: pos === myState ? "INTRA" : "INTER",
        pos,
        typ: "OE",
        rt,
        txval: 0,
        iamt: 0,
        camt: 0,
        samt: 0,
        csamt: 0,
      };
      row.txval = r2(row.txval + sign * t.txval);
      row.iamt = r2(row.iamt + sign * t.iamt);
      row.camt = r2(row.camt + sign * t.camt);
      row.samt = r2(row.samt + sign * t.samt);
      b2cs.set(key, row);
    }
  };

  const live = opts.invoices.filter((it) => !it.voided);
  for (const it of live) {
    const pos = posOf(it);
    const split = rateSplit(it);
    const base = { inum: it.number, idt: dmy(it.date), val: r2(Number(it.total) || 0), pos };
    if (gstinOk(it.billToGstin)) {
      const ctin = it.billToGstin!.trim().toUpperCase();
      const list = b2b.get(ctin) || [];
      list.push({ ...base, rchrg: "N", inv_typ: "R", itms: itms(split) });
      b2b.set(ctin, list);
      addHsn(hsnB2b, it, 1);
    } else if (pos !== myState && (Number(it.total) || 0) > B2CL_LIMIT) {
      const list = b2cl.get(pos) || [];
      list.push({ inum: base.inum, idt: base.idt, val: base.val, itms: itms(split) });
      b2cl.set(pos, list);
      b2clNums.add(it.number);
      addHsn(hsnB2c, it, 1);
    } else {
      addB2cs(pos, split, 1);
      addHsn(hsnB2c, it, 1);
    }
  }

  const cdnr = new Map<string, any[]>();
  const cdnur: any[] = [];
  for (const c of opts.creditNotes) {
    const pos = posOf(c);
    const split = rateSplit(c);
    const note = { ntty: "C", nt_num: c.number, nt_dt: dmy(c.date), val: r2(Number(c.total) || 0), pos };
    if (gstinOk(c.billToGstin)) {
      const ctin = c.billToGstin!.trim().toUpperCase();
      const list = cdnr.get(ctin) || [];
      list.push({ ...note, rchrg: "N", inv_typ: "R", itms: itms(split) });
      cdnr.set(ctin, list);
      addHsn(hsnB2b, c, -1);
    } else if (b2clNums.has(c.invoiceNumber)) {
      cdnur.push({ ...note, typ: "B2CL", itms: itms(split) });
      addHsn(hsnB2c, c, -1);
    } else {
      addB2cs(pos, split, -1);
      addHsn(hsnB2c, c, -1);
    }
  }

  // Bills of supply → exempt supplies (Table 8).
  const nilMap = new Map<string, number>();
  for (const b of opts.billsOfSupply.filter((x) => !x.voided)) {
    const inter = posOf(b) !== myState;
    const reg = gstinOk(b.billToGstin);
    const ty = `${inter ? "INTR" : "INTRA"}${reg ? "B2B" : "B2C"}`;
    nilMap.set(ty, r2((nilMap.get(ty) || 0) + (Number(b.total) || 0)));
  }

  // Document series (Table 13): one row for invoices, counting voids.
  const allInv = opts.invoices;
  const docIssue = allInv.length
    ? (() => {
        const sorted = [...allInv].sort((a, b) =>
          a.number.localeCompare(b.number, undefined, { numeric: true }),
        );
        const cancel = allInv.filter((x) => x.voided).length;
        return {
          doc_det: [
            {
              doc_num: 1,
              docs: [
                {
                  num: 1,
                  from: sorted[0].number,
                  to: sorted[sorted.length - 1].number,
                  totnum: allInv.length,
                  cancel,
                  net_issue: allInv.length - cancel,
                },
              ],
            },
          ],
        };
      })()
    : null;

  // Portal validation wants hsn_sc as the first key of each HSN row.
  const numbered = (m: Map<string, any>) => [...m.values()].map((r, i) => ({ hsn_sc: r.hsn_sc, num: i + 1, ...r }));
  const out: Record<string, any> = { gstin, fp: `${mm}${yy}`, version: "GST3.2.2", hash: "hash" };
  if (b2b.size) out.b2b = [...b2b.entries()].map(([ctin, inv]) => ({ ctin, inv }));
  if (b2cl.size) out.b2cl = [...b2cl.entries()].map(([pos, inv]) => ({ pos, inv }));
  if (b2cs.size) out.b2cs = [...b2cs.values()];
  if (cdnr.size) out.cdnr = [...cdnr.entries()].map(([ctin, nt]) => ({ ctin, nt }));
  if (cdnur.length) out.cdnur = cdnur;
  if (nilMap.size)
    out.nil = {
      inv: [...nilMap.entries()].map(([sply_ty, expt_amt]) => ({ sply_ty, expt_amt, nil_amt: 0, ngsup_amt: 0 })),
    };
  if (hsnB2b.size || hsnB2c.size) {
    out.hsn = {} as any;
    if (hsnB2b.size) out.hsn.hsn_b2b = numbered(hsnB2b);
    if (hsnB2c.size) out.hsn.hsn_b2c = numbered(hsnB2c);
  }
  if (docIssue) out.doc_issue = docIssue;
  return out;
}

/** Items missing an HSN code — the portal rejects those rows. */
export function missingHsnCount(docs: QuoteRecord[]): number {
  return docs.filter((d) => !d.voided && (d.items || []).some((x) => !(x.hsn || "").trim())).length;
}
