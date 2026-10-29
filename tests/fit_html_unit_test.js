// Unit check for fitHtmlToScreen (extracted from /app/frontend/src/QuotesList.tsx)
const fs = require("fs");
const src = fs.readFileSync("/app/frontend/src/QuotesList.tsx", "utf8");
const start = src.indexOf("function fitHtmlToScreen");
const end = src.indexOf("\n}\n", start) + 2;
let fnSrc = src.slice(start, end).replace("(html: string, screenW: number): string", "(html, screenW)");
const fitHtmlToScreen = eval("(" + fnSrc + ")");
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra || ""); } }
const h1 = '<html><head><meta name="viewport" content="width=820, initial-scale=1"/></head><body>x</body></html>';
const o1 = fitHtmlToScreen(h1, 360);
check("820@360", o1.includes('<meta name="viewport" content="width=820, initial-scale=0.439, minimum-scale=0.439, maximum-scale=5, user-scalable=yes"/>'), o1);
const h2 = "<html><head></head><body>no meta</body></html>";
check("no meta unchanged", fitHtmlToScreen(h2, 360) === h2);
const h3 = '<meta name="viewport" content="width=760, initial-scale=1" />';
check("760 with space-slash", fitHtmlToScreen(h3, 390).includes("initial-scale=0.513"), fitHtmlToScreen(h3, 390));
const h4 = '<meta name="viewport" content="width=device-width, initial-scale=1"/>';
check("device-width unchanged", fitHtmlToScreen(h4, 390) === h4);
check("wide screen caps at 1", fitHtmlToScreen(h1, 1200).includes("initial-scale=1,"));
check("body untouched", o1.endsWith("<body>x</body></html>"));
console.log(`RESULT pass=${pass} fail=${fail}`);
