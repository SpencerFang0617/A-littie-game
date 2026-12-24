"""本地靜態預覽伺服器（選用）。

遊戲已改為 100% 純前端單人＋AI 架構，可直接將本專案部署至
GitHub Pages / Cloudflare Pages / Netlify / Vercel 等任何靜態網頁空間。
若想在本地用 Python 快速預覽，執行 `python app.py` 即可開啟 http://localhost:5000。
"""

from pathlib import Path
from flask import Flask, send_from_directory

ROOT_DIR = Path(__file__).resolve().parent
app = Flask(__name__, static_folder=str(ROOT_DIR / "static"), static_url_path="/static")


@app.route("/")
def home():
    return send_from_directory(ROOT_DIR, "index.html")


if __name__ == "__main__":
    app.run(debug=False, host="0.0.0.0", port=5000)
