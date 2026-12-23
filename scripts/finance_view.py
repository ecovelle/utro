"""Create a dated local reference copy. Payment requires the live master file."""
import json
import os
import sys
from pathlib import Path
here = Path(__file__).resolve().parents[1] / 'agent'
book = json.loads(Path(sys.argv[1]).read_text())
head = (here/'brief.html').read_text().split('<body>')[0].replace('Утро · Ecovelle','Финансы · Ecovelle')
payload = json.dumps(book,ensure_ascii=False).replace('<',r'\u003c')
out = Path(sys.argv[2])
local_home = '--home' in sys.argv[3:]
finance = (here/'finance.html').read_text()
if local_home:
    finance = finance.replace('href="#overview" hidden', 'href="./Утро Ecovelle.html"')
out.write_text(head+'<body><main><div class="wordmark">утро <small>ECOVELLE</small></div>'+
               finance+'</main><script id="snapshot" type="application/json">'+payload+
               '</script><script>'+(here/'finance_export.js').read_text()+'\n'+(here/'finance.js').read_text()+'</script></body></html>')
os.chmod(out,0o600)

# Add a local footer after the sales page renders. Keep the original build intact.
if local_home:
    shell = (here.parent/'index.html').read_text()
    marker = 'document.open();document.write(html);document.close();'
    if shell.count(marker) != 1:
        raise ValueError('Проверьте шаблон локального «Утра»')
    footer = """
  const link = document.createElement('a');
  link.href = """ + json.dumps('./'+out.name) + """;
  link.textContent = 'Финансы · Поступления и расчёты по неделям  →';
  link.style.cssText = 'display:block;margin:24px auto;padding:18px 22px;background:#184a3b;color:white;border-radius:14px;text-align:center;font:600 16px system-ui;text-decoration:none';
  const previous = document.getElementById('finLink');
  if (previous) previous.style.display = 'none';
  (document.getElementById('sales') || document.querySelector('main') || document.body).append(link);
"""
    home = out.with_name('Утро Ecovelle.html')
    home.write_text(shell.replace(marker, marker + footer))
    os.chmod(home, 0o600)
