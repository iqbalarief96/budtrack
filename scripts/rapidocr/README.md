# Local RapidOCR

BudTrack reads receipts and scales locally before any AI fallback. The worker
speaks HTTP over a Unix socket, accepts JPEG only, and uses a single process.

## Install on the BudTrack host

```sh
sudo install -d -o iqbalarief96 /opt/budtrack-ocr
sudo install -o iqbalarief96 -m 0644 scripts/rapidocr/worker.py /opt/budtrack-ocr/worker.py
sudo /home/iqbalarief96/.local/bin/uv venv --python 3.12 /opt/budtrack-ocr/venv
sudo /home/iqbalarief96/.local/bin/uv pip install --only-binary :all: \
  --python /opt/budtrack-ocr/venv/bin/python -r scripts/rapidocr/requirements.txt
sudo cp scripts/rapidocr/budtrack-ocr.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now budtrack-ocr
```

The socket default is `/run/budtrack-ocr/worker.sock`. Set
`BUDTRACK_OCR_SOCKET` in the app environment only if a different path is used.
The app runs as the same user so no socket permission change is needed.
A missing/slow worker returns 503; scale/receipt input is never sent to a cloud
provider just because the worker failed. AI fallback still requires the
matching privacy permission in Settings -> Security.
