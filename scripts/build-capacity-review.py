"""Build the existing self-contained review with harmless capacity fixtures.

Usage: python scripts/build-capacity-review.py /absolute/path/to/review.html
No network requests, registrations or mail are sent by this builder/preview.
"""
from pathlib import Path
import base64, hashlib, json, mimetypes, re, sys

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1])
wrapper = target.read_text()
decoder = json.JSONDecoder()
pages_start = wrapper.index('const pages=') + len('const pages=')
_, pages_length = decoder.raw_decode(wrapper[pages_start:])
assets_start = wrapper.index('const assets=') + len('const assets=')
assets, assets_length = decoder.raw_decode(wrapper[assets_start:])
routes = {'guide': 'musubu-redcarpet-2026/public/guide/index.html',
          'general': 'musubu-redcarpet-2026-general/public/index.html',
          'vip': 'musubu-redcarpet-2026-vip/public/index.html',
          'specialvip': 'musubu-redcarpet-2026-specialvip/public/index.html',
          'premiumvip': 'musubu-redcarpet-2026-premiumvip/public/index.html'}
pages = {}
guard = '''<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; form-action 'none'"><script>
let previewAvailability=__CAPACITY_FIXTURE__;let previewStarted=Date.now();
window.fetch=async function(input,options){const url=String(input);if(url.includes('/api/availability')){if(previewAvailability.state==='scheduled'){const remaining=5000-(Date.now()-previewStarted);previewAvailability={...previewAvailability,serverNow:Date.parse(previewAvailability.opensAt)-remaining,state:remaining>0?'scheduled':'open'};}return Response.json(previewAvailability);}if(url.includes('/api/signup')){try{const record=JSON.parse(options?.body||'{}');document.documentElement.dataset.previewSubmittedTier=record.tier;document.documentElement.dataset.previewSubmittedLunch=record.lunchLocation||'';}catch{}}if(url.includes('/api/signup')&&previewAvailability.state==='open'&&previewAvailability.remaining===1){previewAvailability={...previewAvailability,state:'closed',accepted:10,remaining:0};parent.postMessage({type:'musubu-preview-submitted'},'*');return Response.json({ok:true,mailed:false,sheeted:true,preview:true});}return Response.json(url.includes('/api/signup')?{ok:false,code:previewAvailability.state==='closed'?'CAPACITY_FULL':'PREVIEW_ONLY',error:'確認用プレビューのため、お申込みは送信されません。'}:{ok:true,items:[],media:[]},{status:url.includes('/api/signup')?409:200});};
window.addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='musubu-preview-capacity'){previewAvailability=e.data.status;previewStarted=Date.now();window.MUSUBU_CAPACITY?.refresh();}});
document.addEventListener('click',function(e){const a=e.target.closest('a');if(!a)return;if(a.getAttribute('aria-disabled')==='true'){e.preventDefault();e.stopImmediatePropagation();return;}const href=a.getAttribute('href')||'';if(href.startsWith('#')){e.preventDefault();e.stopImmediatePropagation();document.querySelector(href)?.scrollIntoView({behavior:'instant',block:'start'});return;}const match=a.href.match(/musubu-redcarpet-2026-(general|vip|specialvip|premiumvip)\\.vercel\\.app/);if(match){e.preventDefault();parent.postMessage({type:'musubu-preview-route',route:match[1]},'*');}},true);
</script>'''

for route, relative in routes.items():
    path = root / relative
    html = path.read_text()
    html = re.sub(r'<link rel="stylesheet" href="style.css[^"]*">', lambda _: '<style>' + path.with_name('style.css').read_text() + '</style>', html)
    controller = (root / 'musubu-redcarpet-2026/public/reopening-capacity.js').read_text()
    html, count = re.subn(r'<script src="(?:\.\./)?reopening-capacity.js" defer></script>', lambda _: '<script id="reopening-capacity">' + controller + '</script>', html)
    assert count == 1, route
    for ref in sorted(set(re.findall(r'assets/[a-zA-Z0-9_./-]+', html)), key=len, reverse=True):
        asset = path.parent / ref
        if not asset.is_file():
            html = html.replace(ref, 'data:,')
            continue
        data = asset.read_bytes()
        key = hashlib.sha256(data).hexdigest()[:20]
        assets[key] = {'mime': mimetypes.guess_type(asset.name)[0] or 'application/octet-stream', 'data': base64.b64encode(data).decode()}
        html = html.replace(ref, '__ASSET_' + key + '__')
    html = html.replace('<head>', '<head>' + guard, 1)
    html = re.sub(r'<iframe\b[^>]*title="アニヴェルセル[^>]*>.*?</iframe>', '<div style="padding:60px 20px;border:1px solid #d8c5a4;text-align:center;color:#786b65">アニヴェルセル 表参道</div>', html, flags=re.S)
    pages[route] = html

wrapper = wrapper[:assets_start] + json.dumps(assets, separators=(',', ':')) + wrapper[assets_start + assets_length:]
wrapper = wrapper[:pages_start] + json.dumps(pages, ensure_ascii=False).replace('<', '\\u003c') + wrapper[pages_start + pages_length:]
if 'id="capacity-mode"' not in wrapper:
    wrapper = wrapper.replace('<button type="button" id="back">', '<label>受付状態<select id="capacity-mode"><option value="open">受付中・追加0名</option><option value="last">残り1名・追加9名</option><option value="closed">満席・追加10名</option><option value="busy">受付処理中</option></select></label><button type="button" id="back">', 1)
    wrapper = wrapper.replace("let mounted='';", """const capacityMode=document.getElementById('capacity-mode');
function capacityFixture(){const value=capacityMode.value;return {ok:true,batch:'musubu-2026-final-reopening-20261130',limit:10,accepted:value==='closed'?10:value==='last'||value==='busy'?9:0,remaining:value==='closed'||value==='busy'?0:value==='last'?1:10,state:value==='closed'?'closed':value==='busy'?'busy':'open'};}
capacityMode.addEventListener('change',()=>frame.contentWindow.postMessage({type:'musubu-preview-capacity',status:capacityFixture()},'*'));
let mounted='';""")
    wrapper = wrapper.replace("frame.srcdoc=html;", "frame.srcdoc=html.replace('__CAPACITY_FIXTURE__',JSON.stringify(capacityFixture()));")
wrapper = wrapper.replace('むすぶレッドカーペット｜最終追加募集・公開前プレビュー', 'むすぶレッドカーペット｜追加10名・自動クローズ確認')
wrapper = wrapper.replace('sandbox="allow-scripts allow-same-origin"', 'sandbox="allow-scripts allow-same-origin allow-forms"')
if "type==='musubu-preview-submitted'" not in wrapper:
    wrapper = wrapper.replace("window.addEventListener('message',e=>{if(e.source===frame.contentWindow", "window.addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data?.type==='musubu-preview-submitted')capacityMode.value='closed';if(e.source===frame.contentWindow")
# A five-second simulated server countdown exercises the actual controller.
if 'value="scheduled"' not in wrapper:
    wrapper = wrapper.replace('<select id="capacity-mode">', '<select id="capacity-mode"><option value="scheduled">解禁5秒前を再現</option>')
wrapper = re.sub(r"function capacityFixture\(\)\{[^\n]*\}", "function capacityFixture(){const value=capacityMode.value;return {ok:true,batch:'musubu-2026-final-reopening-20261130',limit:10,opensAt:'2026-11-30T20:00:00+09:00',serverNow:Date.parse('2026-11-30T20:00:00+09:00')-(value==='scheduled'?5000:0),accepted:value==='closed'?10:value==='last'||value==='busy'?9:0,remaining:value==='closed'||value==='busy'?0:value==='last'?1:10,state:value==='scheduled'?'scheduled':value==='closed'?'closed':value==='busy'?'busy':'open'};}", wrapper)
# Selecting the timer starts a fresh five-second fixture even in an existing page.
guard_reset="previewAvailability=e.data.status;window.MUSUBU_CAPACITY?.refresh();"
# The guard timer is reset in the page source, rather than by the real server.

target.write_text(wrapper)
preview = target.parent.parent / 'preview'
(preview / 'dist').mkdir(parents=True, exist_ok=True)
(preview / '.openai').mkdir(exist_ok=True)
(preview / 'dist/index.html').write_text(wrapper)
(preview / '.openai/hosting.json').write_text(json.dumps({'static': {'directory': 'dist'}}))
print('Updated capacity review:', target)
