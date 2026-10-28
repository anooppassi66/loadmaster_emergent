// Iteration 110: render buildQuoteHTML (src/pdf.ts) in node with RN modules stubbed — BOS vs Tax Invoice checks
const ts = require("/app/frontend/node_modules/typescript");
const fs = require("fs");
const Module = require("module");
const src = fs.readFileSync("/app/frontend/src/pdf.ts", "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const stubs = {
  "./globalLoading": { startLoading: () => () => {} },
  "./pdfBrand": { pdfBrandParts: (h) => ({ showLogo: h, showName: true }) },
  "expo-print": {}, "expo-sharing": {}, "expo-file-system/legacy": {},
  "react-native": { Linking: {}, Platform: { OS: "web" } },
  "./store": { formatCurrency: (n) => String(n), formatDate: (d) => d, formatInvNo: (n) => n, formatDcNo: (n) => n },
};
const m = new Module("pdf");
m.require = (id) => { if (id in stubs) return stubs[id]; throw new Error("unstubbed " + id); };
m._compile(js, "/tmp/pdf.js");
const base = {
  documentType: "invoice", quoteNumber: "BOS-002", quoteDate: "2026-01-15",
  business: { name: "Prasara", address: "Addr", gstin: "36ABCDE1234F1Z5", phone: "9", email: "e" },
  billTo: { name: "Twins" }, placeOfSupply: "Telangana (36)",
  items: [{ name: "Sand", hsn: "2505", qty: 3, rate: 1000, cgstPct: 0, sgstPct: 0 }], notes: "",
};
const strip = (h) => h.replace(/<style[\s\S]*?<\/style>/g, "");
for (const [tag, inp] of [["BOS", { ...base, billOfSupply: true }], ["TAX", { ...base, quoteNumber: "INV-066", items: [{ ...base.items[0], cgstPct: 2.5, sgstPct: 2.5 }] }]]) {
  const h = strip(m.exports.buildQuoteHTML(inp));
  console.log(tag, JSON.stringify({
    billOfSupply: h.includes("BILL OF SUPPLY"), taxInvoice: h.includes("TAX INVOICE"),
    cgst: /CGST/.test(h), sgst: /SGST/.test(h), sellerGstin: h.includes("36ABCDE1234F1Z5"),
    decl: h.includes("Supplier not registered under GST"), total3000: h.includes("3,000.00"), total3150: h.includes("3,150.00"),
  }));
}
