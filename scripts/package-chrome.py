from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
source = root / "extension"
destination = root / "dist" / "yiqikan-chrome.zip"

if not (source / "manifest.json").is_file():
    raise SystemExit("Chrome extension manifest is missing")

destination.parent.mkdir(exist_ok=True)
with TemporaryDirectory(dir=destination.parent) as temp:
    package = Path(temp) / destination.name
    with ZipFile(package, "w", compression=ZIP_DEFLATED) as archive:
        for file in sorted(source.rglob("*")):
            relative = file.relative_to(source)
            if file.is_symlink() or not file.is_file():
                continue
            if any(part.startswith(".") or part == "__MACOSX" for part in relative.parts):
                continue
            archive.write(file, relative.as_posix())
    package.replace(destination)

print(f"Chrome ZIP built at {destination}")
