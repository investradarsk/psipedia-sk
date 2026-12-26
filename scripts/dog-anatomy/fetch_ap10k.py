"""Reproduce the dog-only AP-10K subset without storing the full 2.8 GB archive.

AP-10K: CC BY 4.0, Yu et al., https://github.com/AlexTheBad/AP-10K.
Converted YOLO archive: immutable revision, not the moving main branch.
"""
import argparse
import io
import json
import subprocess
import zipfile
from pathlib import Path

URL = "https://huggingface.co/datasets/LibreYOLO/ap10k-pose/resolve/f0e6c82c249602b81f72cb95d0bfbe0c16fcd3b5/ap10k-pose.zip"
SIZE = 2775699155


class RemoteZip(io.RawIOBase):
    def __init__(self):
        self.pos = 0
        self.cache = {}
        self.chunk = 1 << 20

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else SIZE + offset
        return self.pos

    def read(self, n=-1):
        if n < 0:
            n = SIZE - self.pos
        n = min(n, SIZE - self.pos)
        result = bytearray()
        while n > 0:
            start = self.pos // self.chunk * self.chunk
            if start not in self.cache:
                end = min(SIZE - 1, start + self.chunk - 1)
                response = subprocess.run(
                    ["curl", "-fsSL", "--retry", "2", "--max-time", "90",
                     "--max-filesize", str(end-start+1), "--range", f"{start}-{end}", URL],
                    capture_output=True, check=True,
                )
                if len(response.stdout) != end - start + 1:
                    raise RuntimeError("Unexpected archive range size")
                self.cache[start] = response.stdout
                if len(self.cache) > 80:
                    del self.cache[next(iter(self.cache))]
            data = self.cache[start]
            offset = self.pos - start
            amount = min(n, len(data) - offset)
            result += data[offset:offset+amount]
            self.pos += amount
            n -= amount
        return bytes(result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    dogs = args.out / "dogs"
    dogs.mkdir(exist_ok=True)
    rows = []
    with zipfile.ZipFile(RemoteZip()) as archive:
        for path in archive.namelist():
            if "/labels/" not in path or not path.endswith(".txt"):
                continue
            annotations = [line.split() for line in archive.read(path).decode().splitlines()
                           if line.startswith("7 ")]
            if not annotations:
                continue
            image = path.replace("/labels/", "/images/").replace(".txt", ".jpg")
            info = archive.getinfo(image)
            rows.append({"image": image, "label": path, "rows": annotations,
                         "offset": info.header_offset, "compressed_size": info.compress_size})
        if len(rows) != 800:
            raise RuntimeError(f"Expected 800 dog-labelled images, got {len(rows)}")
        for index, row in enumerate(sorted(rows, key=lambda x: x["offset"])):
            target = dogs / Path(row["image"]).name
            # zipfile verifies the archive CRC for every read.
            target.write_bytes(archive.read(row["image"]))
            if index % 50 == 0:
                print(index, "of", len(rows), flush=True)
    (args.out / "dog-labels.json").write_text(json.dumps(rows))


if __name__ == "__main__":
    main()
