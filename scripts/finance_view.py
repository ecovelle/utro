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
out.write_text(head+'<body><main><div class="wordmark">утро <small>ECOVELLE</small></div>'+
               (here/'finance.html').read_text()+'</main><script id="snapshot" type="application/json">'+payload+
               '</script><script>'+(here/'finance.js').read_text()+'</script></body></html>')
os.chmod(out,0o600)
