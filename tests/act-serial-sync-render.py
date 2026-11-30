"""El serial actualizado se imprime en las plantillas, sin datos reales."""
from io import BytesIO
from pathlib import Path
import sys
import unittest
from docx import Document
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'act-renderer'))
from render_act import TEMPLATE_FILES, fill_act_docx, generate_act_pdf

TEMPLATES = ROOT / 'act-renderer' / 'templates'
TEMPLATE = {'companyName': 'Empresa ficticia', 'nit': '123456789-1'}

def act(company):
    return {'companyId': company, 'fixedAssetIdSnapshot': 'TEST-001',
            'recipient': {'fullName': 'Persona ficticia', 'position': 'Auxiliar', 'documentNumber': '123'},
            'assetSnapshot': {'type': 'laptop', 'brand': 'Marca', 'model': 'Modelo', 'serial': 'SERIAL-CORREGIDO-123'},
            'documentDetails': {'blankDiscountSigners': True}}

class Tests(unittest.TestCase):
    def test_serial_in_all_templates(self):
        for company, filename in TEMPLATE_FILES.items():
            with self.subTest(company=company):
                document = Document(BytesIO(fill_act_docx(TEMPLATES / filename, act(company), TEMPLATE, 'Sistemas')))
                self.assertIn('SERIAL-CORREGIDO-123', document.tables[1].cell(2, 4).text)

    def test_serial_in_actual_pdf(self):
        pdf, _ = generate_act_pdf(TEMPLATES, act('medicuc'), TEMPLATE, 'Sistemas')
        pages = PdfReader(BytesIO(pdf)).pages
        self.assertEqual(len(pages), 2)
        self.assertIn('SERIAL-CORREGIDO-123', pages[0].extract_text())

if __name__ == '__main__': unittest.main(verbosity=2)
