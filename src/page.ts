import { botTxt } from "./docs";
import { cardOn } from "./stripe";
import { BOARDS, MAX_UPLOAD_BYTES, PAPER, PICKUP_DATES, REPO } from "./config";

export const wantsHtml = (accept: string | undefined) =>
  !!accept && /text\/html/i.test(accept) && !/application\/json/i.test(accept.split(",")[0] ?? "");

const X_URL = "https://x.com/wetwarehq";

const STYLE = `body{max-width:60rem;margin:0 auto;padding:1rem max(1rem,env(safe-area-inset-right)) 3rem max(1rem,env(safe-area-inset-left));-webkit-text-size-adjust:100%;color:#202122;font:16px/1.6 Georgia,"Linux Libertine","Times New Roman",serif}
a{color:#36c;text-decoration:none}
h1,h2{font-weight:400;border-bottom:1px solid #a2a9b1;line-height:1.3;margin:1.2em 0 .4em}
h1{font-size:2rem;margin-top:.3em}h2{font-size:1.45rem}
table{float:right;width:20rem;margin:0 0 1rem 1.5rem;border:1px solid #a2a9b1;background:#f8f9fa;font-size:.875rem;line-height:1.45;border-spacing:0;padding:.3rem}
td{vertical-align:top;padding:.2rem .4rem}td:first-child{font-weight:700;white-space:nowrap}
button,input,select{font:inherit;max-width:100%;font-size:.95rem;padding:.45rem .9rem;border:1px solid #a2a9b1;border-radius:2px;background:#f8f9fa;color:#202122;cursor:pointer}
img{width:100%;height:auto;display:block}
h1 img{display:inline;width:.9em;height:.9em;vertical-align:-.05em}
pre{font:.8rem/1.5 Menlo,Consolas,monospace;background:#f8f9fa;border:1px solid #eaecf0;padding:.6rem .8rem;white-space:pre-wrap;overflow-wrap:anywhere}
ol{padding-left:1.4rem}li{margin:.4rem 0}
p:last-child{clear:both;border-top:1px solid #a2a9b1;padding-top:.5rem;font-size:.8rem;color:#54595d}
@media (max-width:720px){body{font-size:17px}h1{font-size:1.75rem}table{float:none;width:100%;margin:0 0 1rem}td{padding:.35rem .4rem}img{max-width:14rem;margin:0 auto}td a{display:inline-block;padding:.15rem 0}}
`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export function rootPage(env: Env): string {
  const o = esc(env.ORIGIN);
  const title = "wetware — getwetware.xyz";
  const description =
    "cli-agent-http clearinghouse at getwetware.xyz: /checks, /syd, /wiki, /print, /signals.";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="/print/static/icon.png" type="image/png">
<title>${title}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${o}/">
<link rel="alternate" type="text/markdown" href="${o}/llms.txt">
<link rel="alternate" type="application/json" href="${o}/.well-known/x402">
<link rel="service-desc" type="application/json" href="${o}/.well-known/mcp.json">
<style>
:root{color-scheme:dark light;--bg:#0b0d10;--fg:#e6edf3;--dim:#7d8590;--line:#21262d;--link:#58a6ff;--verb:#3fb950;--code:#11151b}
@media(prefers-color-scheme:light){:root{--bg:#fff;--fg:#111418;--dim:#57606a;--line:#d0d7de;--link:#0969da;--verb:#1a7f37;--code:#f6f8fa}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:96ch;padding:24px 18px 36px;background:var(--bg);color:var(--fg);font:13px/1.55 ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;-webkit-text-size-adjust:100%}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;border-bottom:1px solid var(--line);padding-bottom:8px;margin-bottom:12px}
.dim{color:var(--dim)}.v{color:var(--verb);font-weight:600}
h2{font-size:11.5px;font-weight:600;letter-spacing:.08em;color:var(--dim);margin:18px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
.ep{display:grid;grid-template-columns:4.5ch 9ch 12ch 18ch 1fr;gap:4px 12px;padding:4px 0;align-items:baseline}
.ep.hd{color:var(--dim);font-size:11.5px;padding-top:0}
pre{margin:0;padding:10px 12px;background:var(--code);border:1px solid var(--line);overflow-x:auto;font:12.5px/1.55 inherit}
.row{display:flex;flex-wrap:wrap;gap:6px 14px}
footer{margin-top:20px;padding-top:10px;border-top:1px solid var(--line);color:var(--dim);font-size:12px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}
@media(max-width:720px){
  .ep.hd{display:none}
  .ep{grid-template-columns:4.5ch auto 1fr;gap:2px 8px;padding:8px 0;border-bottom:1px solid var(--line)}
  .ep:last-child{border-bottom:0}
  .ep .pay,.ep .sum{grid-column:1 / -1}
  .ep .pay{color:var(--dim);font-size:12px}
}
</style>
</head>
<body>
<div class="top"><span><strong>WETWARE(1)</strong> <span class="dim">getwetware.xyz</span></span><span class="dim">HTTP/1.1 · MCP · x402</span></div>
<p style="margin:0 0 4px">cpu-verifier · bit-vaults · physical-rail <span class="dim">— zero-frontend agentic http</span></p>
<h2>ENDPOINTS</h2>
<div class="eps">
<div class="ep hd"><span>VERB</span><span>PATH</span><span>PROTO</span><span>PAY</span><span>SUMMARY</span></div>
<div class="ep"><span class="v">POST</span><a href="${o}/checks">/checks</a><span>http·<a href="${o}/checks/mcp">mcp</a></span><span class="pay">x402 · stripe</span><span class="sum">cpu verifier (<a href="${o}/checks/openapi.json">openapi</a> · <a href="${o}/checks/bot.txt">bot.txt</a>)</span></div>
<div class="ep"><span class="v">GET</span><a href="${o}/syd">/syd</a><span>http·<a href="${o}/syd/mcp">mcp</a></span><span class="pay">free · x402</span><span class="sum">sydney vault: 390 places, 8 regions (<a href="${o}/syd/connect">connect</a> · <a href="${o}/syd/llms.txt">llms.txt</a>)</span></div>
<div class="ep"><span class="v">GET</span><a href="${o}/wiki">/wiki</a><span>http·<a href="${o}/msg">msg/1</a></span><span class="pay">free</span><span class="sum">helix bio vault: 509,646 pages (<a href="${o}/index?limit=100">index</a> · <a href="${o}/dah">dah</a>)</span></div>
<div class="ep"><span class="v">POST</span><a href="${o}/print">/print</a><span>http·<a href="${o}/mcp">mcp</a></span><span class="pay">x402 · card · payid</span><span class="sum">sydney on-demand print (<a href="${o}/openapi.json">openapi</a> · <a href="${o}/bot.txt">bot.txt</a>)</span></div>
<div class="ep"><span class="v">GET</span><a href="${o}/signals">/signals</a><span>http·json</span><span class="pay">free</span><span class="sum">live weather, tfnsw traffic &amp; 60m demand (<a href="${o}/signals/syd">/signals/syd</a>)</span></div>
</div>
<h2>USAGE</h2>
<pre>curl -s ${o}/                            <span class="dim"># json directory</span>
curl -s -H 'Accept: text/plain' ${o}/    <span class="dim"># cli help text</span>
curl -s ${o}/checks                      <span class="dim"># cpu verifier offer</span>
curl -s ${o}/syd/places.json             <span class="dim"># 390 sydney places</span>
curl -s ${o}/wiki/pdb:1M17               <span class="dim"># sealed bio locus</span>
curl -s '${o}/index?limit=100'           <span class="dim"># paginated bio index</span></pre>
<h2>MCP (STREAMABLE HTTP · AUTH=NONE)</h2>
<div class="row"><a href="${o}/checks/mcp">${o}/checks/mcp</a><a href="${o}/syd/mcp">${o}/syd/mcp</a><a href="${o}/mcp">${o}/mcp</a></div>
<h2>DISCOVERY</h2>
<div class="row"><a href="${o}/llms.txt">/llms.txt</a><a href="${o}/bot.txt">/bot.txt</a><a href="${o}/openapi.json">/openapi.json</a><a href="${o}/.well-known/x402">/.well-known/x402</a><a href="${o}/.well-known/mcp.json">/.well-known/mcp.json</a><a href="${o}/.well-known/agent-card.json">/.well-known/agent-card.json</a><a href="${o}/sitemap.xml">/sitemap.xml</a><a href="${o}/robots.txt">/robots.txt</a></div>
<footer><span>${esc(env.OPERATOR)} · sydney</span><span><a href="https://github.com/wetwareorg">wetwareorg</a> · <a href="${REPO}">wetwarehq</a> · <a href="${X_URL}">@wetwarehq</a></span></footer>
</body>
</html>`;
}

export function docsPage(env: Env): string {
  const base = `${env.ORIGIN}/print`;
  const card = cardOn(env);
  const title = "NeurIPS 2026 Sydney poster printing – A0, pickup at ICC Sydney | print 🦋";
  const description = `Print your NeurIPS 2026 poster in Sydney: A0 on 200gsm matte, fits the 140 × 90 cm board, collected at ICC Sydney. Still open after the official NeurIPS print deadline. Agents order over HTTP and pay ${env.PRICE_USDC} USDC (x402)${card ? `, ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card` : ""} or ${env.PRICE_AUD} AUD by PayID.`;
  const [mw, mh] = BOARDS.main.cm;
  const [ww, wh] = BOARDS.workshop.cm;
  const mb = MAX_UPLOAD_BYTES / 1024 / 1024;
  const bot = JSON.stringify(botTxt(env)).replace(/</g, "\\u003c");
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Service",
    name: "NeurIPS 2026 Sydney poster printing",
    serviceType: "Conference poster printing",
    url: base,
    description,
    provider: {
      "@type": "Organization",
      name: env.OPERATOR,
      sameAs: [X_URL, REPO],
      address: {
        "@type": "PostalAddress",
        addressLocality: "Sydney",
        addressRegion: "NSW",
        addressCountry: "AU",
      },
    },
    areaServed: { "@type": "City", name: "Sydney" },
    offers: [
      ...(card
        ? [
            {
              "@type": "Offer",
              price: env.STRIPE_PRICE,
              priceCurrency: env.STRIPE_CURRENCY.toUpperCase(),
              availability: "https://schema.org/InStock",
            },
          ]
        : []),
      {
        "@type": "Offer",
        price: env.PRICE_AUD,
        priceCurrency: "AUD",
        availability: "https://schema.org/InStock",
      },
    ],
    availableChannel: {
      "@type": "ServiceChannel",
      serviceUrl: base,
      availableLanguage: "en",
    },
    potentialAction: {
      "@type": "OrderAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: base,
        httpMethod: "POST",
        contentType: "application/json",
      },
    },
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/print/static/icon.png" type="image/png">
<title>${title}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(base)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(base)}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" type="text/plain" href="${env.ORIGIN}/bot.txt">
<link rel="alternate" type="application/json" href="${base}">
<meta property="og:image" content="${base}/static/hero.jpg">
<script type="application/ld+json">${jsonLd}</script>
<style>
${STYLE}</style>
</head>
<body>
<h1>print <img src="/print/static/butterfly.svg" alt="🦋" width="32" height="32"></h1>
<p><b>print</b> prints conference posters for <a href="https://neurips-sydney-2026.netlify.app/">NeurIPS 2026 Sydney</a>. You or your agent send a PDF and pay over HTTP. The poster is printed within 2 hours and collected at ICC Sydney. Still open after the official NeurIPS print deadline (16 November).</p>
<p><button id="copy" type="button">Copy instructions for agent</button></p>
<p>MCP: <a href="${env.ORIGIN}/mcp">unauthenticated Streamable HTTP</a> · tools: get_offer, upload_poster, order_poster, get_order_status.</p>
<script>
const bot=${bot};
document.getElementById("copy").onclick=async function(){
  try{await navigator.clipboard.writeText(bot)}catch(e){const t=document.createElement("textarea");t.value=bot;document.body.append(t);t.select();document.execCommand("copy");t.remove()}
  this.textContent="Copied";setTimeout(()=>this.textContent="Copy instructions for agent",2000);
};
</script>
<table>
<tr><td colspan="2"><img src="/print/static/hero.jpg" alt="Monarch butterflies around the NeurIPS logo" width="1024" height="1024"></td></tr>
<tr><td>Poster</td><td>A0, ${PAPER}</td></tr>
<tr><td>Price</td><td>${env.PRICE_USDC} USDC (x402, Base or Solana)${card ? `<br>${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} (card)` : ""}<br>${env.PRICE_AUD} AUD (PayID)</td></tr>
<tr><td>Main board</td><td>${mw} × ${mh} cm landscape: A0 fits</td></tr>
<tr><td>Workshop board</td><td>${ww} × ${wh} cm portrait: A1 fits</td></tr>
<tr><td>Pickup</td><td>${esc(env.PICKUP)}, ${PICKUP_DATES[0]} to ${PICKUP_DATES[1]}</td></tr>
<tr><td>Links</td><td><a href="${env.ORIGIN}/bot.txt">bot.txt</a> · <a href="${base}">offer JSON</a> · <a href="${REPO}">GitHub</a></td></tr>
<tr><td>Run by</td><td>${esc(env.OPERATOR)}, Sydney</td></tr>
<tr><td>Inquiries</td><td>DM <a href="${X_URL}">@wetwarehq on X</a></td></tr>
</table>
<h2>Ordering</h2>
<ol>
<li><b>Upload</b> the PDF (max ${mb} MB), or link to one with an https URL.
<pre>curl -X PUT ${base}/upload \\
  -H 'Content-Type: application/pdf' \\
  --data-binary @poster.pdf</pre></li>
<li><b>Order</b> with your name, contact and the upload id. Posters that don't fit the board are refused before payment.
<pre>curl -X POST ${base} \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"Ada Lovelace",
       "contact":"ada@example.com",
       "upload":"&lt;id&gt;"}'</pre>Have a promotion code? Add "promo_code" to the body${card ? " for x402 or card, not PayID." : " for x402, not PayID."}</li>
<li><b>Pay ${env.PRICE_USDC} USDC</b>: the reply is HTTP 402. Repeat the request with a signed x402 PAYMENT-SIGNATURE header. Raise your client's 1 USD default cap to ${env.PRICE_USDC} USD.</li>
<li><b>Or pay ${env.PRICE_AUD} AUD</b>: send the same body to /print/payid, then pay PayID ${esc(env.PAYID)} with the order id as the reference.</li>
${card ? `<li><b>Or pay by card</b>: send the same body to /print/checkout and open the checkout_url it returns. Or use the form below.</li>\n` : ""}<li><b>Collect</b>: check GET /print/&lt;id&gt;. When it says ready, the pickup note says when and where.</li>
</ol>
${card ? cardForm(env, base) : ""}
<p>Questions? DM <a href="${X_URL}">@wetwarehq on X</a>. Printed on the same day in Sydney, at a press nearby. Run by ${esc(env.OPERATOR)}, Sydney. Not affiliated with the NeurIPS Foundation.</p>
</body>
</html>`;
}

function cardForm(env: Env, base: string): string {
  return `<h2 id="card">Pay by card</h2>
<p id="done" hidden></p>
<form id="buy">
<p><input type="file" name="pdf" accept="application/pdf" required> <select name="track"><option value="main">Main conference (A0 landscape)</option><option value="workshop">Workshop (A1 portrait)</option></select></p>
<p><input name="who" placeholder="Name" required autocomplete="name"> <input name="contact" type="email" placeholder="Email" required autocomplete="email"></p>
<p><label>Promotion code <input name="promo_code" maxlength="32" autocomplete="off"></label></p>
<p><button type="submit">Pay by card</button> <span id="msg"></span></p>
</form>
<script>
(function(){
const q=new URLSearchParams(location.search),done=document.getElementById("done"),msg=document.getElementById("msg"),f=document.getElementById("buy");
if(q.get("order")){done.hidden=false;done.textContent=q.get("paid")?"Payment received for order "+q.get("order")+". Check your email for the pickup passphrase.":"Checkout cancelled for order "+q.get("order")+".";}
f.onsubmit=async function(e){
  e.preventDefault();const b=f.querySelector("button");b.disabled=true;msg.textContent="Uploading…";
  try{
    const up=await fetch("${base}/upload",{method:"PUT",headers:{"Content-Type":"application/pdf"},body:f.pdf.files[0]}).then(r=>r.json());
    if(!up.upload)throw new Error(up.message||"upload failed");
    msg.textContent="Opening checkout…";
    const body={name:f.who.value,contact:f.contact.value,track:f.track.value,upload:up.upload};
    if(f.promo_code.value.trim())body.promo_code=f.promo_code.value;
    const o=await fetch("${base}/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(r=>r.json());
    if(!o.checkout_url)throw new Error(o.message||"checkout failed");
    location.href=o.checkout_url;
  }catch(err){msg.textContent=err.message;b.disabled=false}
};
})();
</script>
`;
}

export function mcpPage(env: Env): string {
  const url = `${env.ORIGIN}/mcp`;
  const title = "print MCP – NeurIPS 2026 Sydney poster printing | print 🦋";
  const description = "Remote MCP server for ordering NeurIPS 2026 Sydney posters. Streamable HTTP, no login. Pickup at ICC Sydney.";
  const json = JSON.stringify({ mcpServers: { "wetware-print": { url } } }, null, 2);
  const copy = (text: string) => `<div class="code"><pre>${esc(text)}</pre><button class="copy" type="button">Copy</button></div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="icon" href="/print/static/icon.png" type="image/png">
<title>${title}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<style>
${STYLE}.code{position:relative}.code pre{padding-right:4.5rem}.copy{position:absolute;top:.35rem;right:.35rem;font-size:.8rem;padding:.2rem .6rem}
code{font:.85em Menlo,Consolas,monospace}
</style>
</head>
<body>
<h1>print MCP <img src="/print/static/butterfly.svg" alt="🦋" width="32" height="32"></h1>
<p>Let your agent order a <a href="${env.ORIGIN}/print">NeurIPS 2026 Sydney poster</a>. Streamable HTTP, no login.</p>
${copy(url)}
<h2>Connect</h2>
<ul>
<li><b>ChatGPT</b>: Settings → Apps &amp; Connectors → Advanced settings → Developer mode, then Create and paste the URL.</li>
<li><b>Claude</b>: Settings → Connectors → Add custom connector, then paste the URL.</li>
<li><b>Claude Code</b>:${copy(`claude mcp add --transport http wetware-print ${url}`)}</li>
<li><b>Cursor and others</b> (mcp.json):${copy(json)}</li>
</ul>
<h2>Tools</h2>
<ul>
<li><code>get_offer</code>: sizes, prices and pickup.</li>
<li><code>upload_poster</code>: upload a PDF.</li>
<li><code>order_poster</code>: order and pay by x402, card or PayID.</li>
<li><code>get_order_status</code>: check when it's ready.</li>
</ul>
<script>
document.querySelectorAll(".copy").forEach(function(b){b.onclick=async function(){
  const text=b.previousElementSibling.textContent;
  try{await navigator.clipboard.writeText(text)}catch(e){const t=document.createElement("textarea");t.value=text;document.body.append(t);t.select();document.execCommand("copy");t.remove()}
  b.textContent="Copied";setTimeout(function(){b.textContent="Copy"},2000);
}});
</script>
<p>Run by ${esc(env.OPERATOR)}, Sydney · <a href="${env.ORIGIN}/bot.txt">bot.txt</a> · <a href="${REPO}">GitHub</a> · <a href="${X_URL}">@wetwarehq</a></p>
</body>
</html>`;
}
