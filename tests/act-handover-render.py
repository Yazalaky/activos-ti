"""Valida un borrador ficticio producido por act-handover.cjs, nunca datos reales."""
from io import BytesIO
from pathlib import Path
import json
import sys

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'act-renderer'))
from render_act import generate_act_pdf

draft = json.loads(Path(sys.argv[1]).read_text())
pdf, _ = generate_act_pdf(ROOT / 'act-renderer' / 'templates', draft,
                          {'companyName': 'Empresa ficticia', 'nit': '123'},
                          'Sistemas nuevo', '03/12/2026')
pages = PdfReader(BytesIO(pdf)).pages
assert len(pages) == 2
text = pages[0].extract_text()
for expected in ('Felipe ficticio', 'Director vigente', 'Sistemas nuevo', 'NUEVO'):
    assert expected in text, f'Falta {expected}'
print('PASS: PDF ficticio de relevo conserva dos páginas y datos correctos')
