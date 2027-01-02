"""Single-worker OCR. Only accept JPEG bytes from the local application."""
import json
import os
import socketserver
import statistics
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import cv2
from rapidocr_onnxruntime import RapidOCR

os.umask(0o077)
cv2.setNumThreads(1)
ocr = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, use_cls=False,
               det_limit_type="max", det_limit_side_len=960)


def rows(image):
    boxes = ocr(image)[0] or []
    if len(boxes) > 400:
        return []
    cells = []
    for box, text, score in boxes:
        x, y = zip(*box)
        cells.append((statistics.mean(y), min(x), max(y)-min(y), text, float(score)))
    groups = []
    for cy, x, h, text, score in sorted(cells):
        if not groups or abs(cy-statistics.mean(a[1] for a in groups[-1])) > h*0.65:
            groups.append([])
        groups[-1].append((x, cy, text, score))
    return [{"text": " ".join(a[2] for a in sorted(group)),
             "score": min(a[3] for a in group)} for group in groups]


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if self.path != "/ocr" or not 0 < size <= 8*1024*1024:
                return self.send_error(400)
            data = self.rfile.read(size)
            if len(data) != size or not data.startswith(b"\xff\xd8\xff"):
                return self.send_error(400)
            result = json.dumps(rows(data), allow_nan=False).encode()
        except Exception:
            return self.send_error(422)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(result)))
        self.end_headers()
        self.wfile.write(result)


class Server(socketserver.UnixStreamServer):
    request_queue_size = 2

    def handle_error(self, request, client_address):
        pass  # Never log request content or client disconnects.


path = Path(os.environ.get("BUDTRACK_OCR_SOCKET", "/run/budtrack-ocr/worker.sock"))
if path.is_socket():
    path.unlink()
with Server(str(path), Handler) as server:
    server.serve_forever()
