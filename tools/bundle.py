"""Build the private resources. Import only two string literals from the backup."""
import argparse
from hashlib import sha256
from ipaddress import IPv4Address
from pathlib import Path
import re
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "bridge"
RESOURCES = {
    "node.exe": ("https://nodejs.org/dist/v24.24.0/win-x64/node.exe",
                 "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e"),
    "LICENSE": ("https://raw.githubusercontent.com/nodejs/node/v24.24.0/LICENSE",
                "0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b")
}

def get_profile(backup):
    with ZipFile(backup) as z:
        entries = [f for f in z.infolist() if f.filename.split("/")[-1]=="bridge.cjs"]
        if len(entries)!=1 or entries[0].file_size>256*1024:
            raise ValueError("Expected one Sala TV bridge in the backup")
        body = z.read(entries[0]).decode("utf-8")
    origin = re.search(r"^const origin='(https://(?:[a-z0-9-]{1,63}\.)+chatgpt\.site)'", body, re.M)
    target = re.search(r"^const target='([0-9.]+):5555'", body, re.M)
    if not (origin and target and "release:'2.10.1'" in body):
        raise ValueError("Expected the original 2.10.1 bridge configuration")
    address = IPv4Address(target.group(1))
    if str(address)=="192.0.2.10" or origin.group(1)=="https://sample.example.chatgpt.site":
        raise ValueError("The sample profile cannot be installed")
    return origin.group(1), str(address)+":5555"

def pack_bridge(backup, destination):
    origin, target = get_profile(backup)
    with ZipFile(destination, "w", compression=ZIP_DEFLATED) as z:
        for path in sorted(SOURCE.iterdir()):
            if path.suffix not in (".cjs",".mjs",".json",".ps1") or path.name.endswith(".test.cjs") or path.name=="test.cjs":
                continue
            data = path.read_bytes()
            if path.name=="bridge.cjs":
                data = data.replace(b"https://sample.example.chatgpt.site", origin.encode("ascii"))
                data = data.replace(b"192.0.2.10:5555", target.encode("ascii"))
                if origin.encode() not in data or target.encode() not in data:
                    raise ValueError("Missing public placeholders")
            z.writestr(path.name,data)
        if len(z.namelist())!=21:
            raise ValueError("Unexpected runtime inventory")

def pack_node(cache,destination):
    cache.mkdir(parents=True,exist_ok=True)
    with ZipFile(destination,"w",compression=ZIP_DEFLATED) as z:
        for name,(url,digest) in RESOURCES.items():
            path = cache/name
            if not path.exists():
                with urlopen(url,timeout=90) as response:
                    data=response.read()
            else:
                data=path.read_bytes()
            if sha256(data).hexdigest()!=digest:
                raise ValueError("Incorrect hash for "+name)
            if not path.exists():
                path.write_bytes(data)
            z.writestr("NODE-LICENSE.txt" if name=="LICENSE" else name,data)

if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("original",type=Path)
    parser.add_argument("--cache",type=Path,default=ROOT/"dist"/"cache")
    parser.add_argument("--out",type=Path,default=ROOT/"dist")
    options = parser.parse_args()
    options.out.mkdir(parents=True,exist_ok=True)
    pack_bridge(options.original,options.out/"SalaTV.zip")
    pack_node(options.cache,options.out/"Node.zip")
