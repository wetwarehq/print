import { BOARDS, MAX_UPLOAD_BYTES, PAPER, PICKUP_DATES, REPO } from "./config";

export const wantsHtml = (accept: string | undefined) =>
  !!accept && /text\/html/i.test(accept) && !/application\/json/i.test(accept.split(",")[0] ?? "");

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export function docsPage(env: Env): string {
  const base = `${env.ORIGIN}/print`;
  const [mw, mh] = BOARDS.main.cm;
  const [ww, wh] = BOARDS.workshop.cm;
  const mb = MAX_UPLOAD_BYTES / 1024 / 1024;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>wetware print – NeurIPS 2026 Sydney poster printing</title>
<meta name="description" content="Order an A0 NeurIPS poster over HTTP. ${env.PRICE_USDC} USDC via x402 or ${env.PRICE_AUD} AUD by PayID, collected at ICC Sydney.">
<link rel="alternate" type="text/plain" href="${env.ORIGIN}/bot.txt">
<link rel="alternate" type="application/json" href="${base}">
<meta property="og:image" content="${base}/static/hero.jpg">
<style>
:root{--link:#36c;--rule:#a2a9b1;--box:#f8f9fa;--text:#202122}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--text);font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
header.top{border-bottom:1px solid var(--rule);padding:.6rem 1.25rem;display:flex;align-items:center;gap:.6rem;font-size:.9rem;color:#54595d}
header.top b{white-space:nowrap;color:var(--text);font-family:"Linux Libertine","Georgia","Times",serif;font-size:1.25rem;font-weight:400}
main{max-width:62rem;margin:0 auto;padding:1rem 1.25rem 3rem}
h1,h2{font-family:"Linux Libertine","Georgia","Times",serif;font-weight:400;border-bottom:1px solid var(--rule);margin:1.2em 0 .4em;line-height:1.3}
h1{font-size:2rem;margin-top:.4em}h2{font-size:1.5rem}
.sub{color:#54595d;font-size:.9rem;margin:-.2rem 0 1rem}
.infobox{float:right;width:22rem;margin:0 0 1rem 1.5rem;border:1px solid var(--rule);background:var(--box);padding:.3rem;font-size:.875rem;line-height:1.45}
.infobox img{width:100%;display:block;border:1px solid #c8ccd1}
.infobox caption,.infobox .cap{font-size:.8rem;color:#54595d;text-align:center;padding:.3rem .2rem .5rem}
.infobox th{font-family:"Linux Libertine","Georgia",serif;font-size:1.15rem;font-weight:400;text-align:center;padding:.3rem}
.infobox table{width:100%;border-collapse:collapse}
.infobox td{vertical-align:top;padding:.2rem .35rem}.infobox td:first-child{font-weight:600;white-space:nowrap;width:35%}
table.wiki{border-collapse:collapse;background:var(--box);margin:.6rem 0;font-size:.9rem}
table.wiki th,table.wiki td{border:1px solid var(--rule);padding:.3rem .6rem;text-align:left}
table.wiki th{background:#eaecf0}
pre,code{font-family:Menlo,Consolas,monospace;font-size:.85rem}
code{background:var(--box);border:1px solid #eaecf0;padding:0 .25rem;border-radius:2px}
pre{background:var(--box);border:1px solid #eaecf0;padding:.7rem .9rem;overflow-x:auto;line-height:1.45}
pre code{border:0;padding:0;background:none}
ol li,ul li{margin:.2rem 0}
.note{border-left:4px solid #36c;background:#eaf3ff;padding:.4rem .8rem;font-size:.9rem;margin:.8rem 0}
footer{clear:both;border-top:1px solid var(--rule);margin-top:2.5rem;padding-top:.6rem;font-size:.8rem;color:#54595d}
@media (max-width:720px){.infobox{float:none;width:auto;margin:0 0 1rem}h1{font-size:1.6rem}}
</style>
</head>
<body>
<header class="top"><b>wetware print</b><span>· poster printing for NeurIPS 2026 Sydney</span></header>
<main>

<h1>wetware print</h1>
<p class="sub">From getwetware.xyz, the poster printer for NeurIPS 2026 Sydney</p>
<p><b>wetware print</b> prints conference posters for <a href="https://neurips-sydney-2026.netlify.app/">NeurIPS 2026 Sydney</a>. You or your agent send a PDF and pay over HTTP. The poster is printed in Sydney and collected at ICC Sydney. Each poster costs <b>${env.PRICE_USDC} USDC</b> by <a href="https://www.x402.org/">x402</a> or <b>${env.PRICE_AUD} AUD</b> by PayID.</p>
<aside class="infobox">
<table>
<tr><th colspan="2">wetware print</th></tr>
<tr><td colspan="2"><img src="/print/static/hero.jpg" alt="Monarch butterflies around the NeurIPS logo" width="704" height="704"><div class="cap">Printed in Sydney, collected at ICC Sydney</div></td></tr>
<tr><td>Product</td><td>A0 poster, ${PAPER}</td></tr>
<tr><td>Price</td><td>${env.PRICE_USDC} USDC (x402)<br>${env.PRICE_AUD} AUD (PayID)</td></tr>
<tr><td>Networks</td><td>Base, Solana</td></tr>
<tr><td>Pickup</td><td>${esc(env.PICKUP)}</td></tr>
<tr><td>Dates</td><td>${PICKUP_DATES[0]} – ${PICKUP_DATES[1]}</td></tr>
<tr><td>API</td><td><a href="${base}">${base.replace("https://", "")}</a></td></tr>
<tr><td>For agents</td><td><a href="${env.ORIGIN}/bot.txt">bot.txt</a></td></tr>
<tr><td>Source</td><td><a href="${REPO}">GitHub</a></td></tr>
</table>
</aside>

<h2>Sizes</h2>
<table class="wiki">
<tr><th>Track</th><th>Board</th><th>Default</th></tr>
<tr><td>Main conference</td><td>${mw} × ${mh} cm landscape</td><td>A0 landscape</td></tr>
<tr><td>Workshop</td><td>${ww} × ${wh} cm portrait</td><td>A1 portrait (A0 does not fit)</td></tr>
</table>
<p>Orders that don't fit the chosen board are refused before payment.</p>

<h2>Ordering</h2>
<ol>
<li><b>Upload</b> the PDF (max ${mb} MB), or link to one with an <code>https</code> URL.
<pre><code>curl -X PUT ${base}/upload -H 'Content-Type: application/pdf' --data-binary @poster.pdf</code></pre></li>
<li><b>Order</b> with your name, contact and the upload id.
<pre><code>curl -X POST ${base} -H 'Content-Type: application/json' \\
  -d '{"name":"Ada Lovelace","contact":"ada@example.com","upload":"&lt;id&gt;"}'</code></pre>
The reply is HTTP 402 with an x402 payment request. Repeat the request with a signed <code>PAYMENT-SIGNATURE</code> header to pay ${env.PRICE_USDC} USDC on Base or Solana.</li>
<li><b>Or pay by PayID:</b> send the same body to <code>POST /print/payid</code>, then pay ${env.PRICE_AUD} AUD to <b>${esc(env.PAYID)}</b> with the order id as the reference.</li>
<li><b>Track</b> it at <code>GET /print/&lt;id&gt;</code>. When it says <i>ready</i>, the pickup note says when and where to collect it.</li>
</ol>
<div class="note">x402 clients cap payments at 1 USD by default. Raise the cap to ${env.PRICE_USDC} USD.</div>

<h2>See also</h2>
<ul>
<li><a href="${env.ORIGIN}/bot.txt">bot.txt</a>: full instructions for agents</li>
<li><a href="${base}">Offer JSON</a>: machine-readable prices, wallets and schema</li>
<li><a href="${REPO}#readme">README</a> on GitHub</li>
</ul>
<footer>Printed by hand in Sydney on business days. Not affiliated with the NeurIPS Foundation.</footer>
</main>
</body>
</html>`;
}
