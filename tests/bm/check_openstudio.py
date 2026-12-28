"""Optional import test. Requires openstudio, lxml and openpyxl. Run from the repo root."""
import tempfile
from pathlib import Path
import openstudio as os
from test_export_integrity import export, ROOT

print("OpenStudio", os.openStudioVersion())
failures = []
with tempfile.TemporaryDirectory() as folder:
    for file in sorted((ROOT / "tests/bm/real").glob("*.dxf")):
        result = export(file.name)
        model = result["p"]["building"]
        xml = Path(folder) / (file.stem + ".xml")
        xml.write_text(result["xml"], encoding="utf-8")
        tx = os.gbxml.GbXMLReverseTranslator()
        imp = tx.loadModel(os.path(str(xml)))
        print(file.name, "warnings", len(tx.warnings()), "errors", len(tx.errors()))
        if tx.errors():
            failures.append(file.name)
        if not imp.is_initialized():
            failures.append(file.name)
            continue
        b = imp.get()
        expected = sum(s["floorArea"] for s in model["spaces"])
        measured = sum(s.floorArea() for s in b.getSpaces())
        print("rooms", len(b.getSpaces()), "surface sides", len(b.getSurfaces()),
              "opening sides", len(b.getSubSurfaces()), "floor m2", measured, "reference m2", expected)
        if len(b.getSpaces()) != len(model["spaces"]) or abs(measured - expected) > .001 * expected:
            failures.append(file.name)
if failures:
    raise SystemExit("Check import fidelity for " + ", ".join(sorted(set(failures))))
