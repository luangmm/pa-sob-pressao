"""Empacota fontes e documentação, omitindo ambiente, caches e o próprio ZIP."""
import os
from pathlib import Path
import zipfile


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    archive = root / "backend-pedro.zip"
    excluded = {".venv", ".pytest_cache", "__pycache__", ".git"}
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as output:
        for directory, folders, files in os.walk(root):
            folders[:] = sorted(name for name in folders if name not in excluded)
            for name in sorted(files):
                path = Path(directory) / name
                if path == archive or path.suffix == ".pyc":
                    continue
                output.write(path, "backend-pedro/" + path.relative_to(root).as_posix())
    with zipfile.ZipFile(archive) as saved:
        bad = saved.testzip()
        if bad:
            raise RuntimeError(f"Arquivo com erro de integridade no ZIP: {bad}")
        print(f"ZIP verificado: {len(saved.namelist())} arquivos, {archive.stat().st_size} bytes.")


if __name__ == "__main__":
    main()
