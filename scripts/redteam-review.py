#!/usr/bin/env python3
"""Local review page for red-team findings: serves one built page and saves Brayden's rulings.

    python3 scripts/redteam-review.py docs/handoffs/red-team/growth-tax-explainer.html \
        docs/handoffs/red-team/growth-tax-rulings.json [--port 8790]

GET /            the page
GET /rulings     the saved rulings, {item_id: {verdict, note, at}}
POST /rulings    one ruling {id, verdict, note}; verdict accept | dispute | reject | clear
GET /questions   Brayden's questions, [{id, sec, text, at, answer?, answered_at?}]
POST /questions  {sec, text} adds a question; {id, delete: true} removes an unanswered one

Questions save to <rulings stem>-questions.json unless --questions names another file. Claude answers
by writing "answer" and "answered_at" into that file; the page polls and shows answers in place.

Each save rewrites the rulings file atomically and appends the change to <rulings>.log.jsonl, so
nothing is lost if two tabs disagree. Standard library only; binds to 127.0.0.1.
"""
import argparse, json, os, threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOCK = threading.Lock()
VERDICTS = {"accept", "dispute", "reject", "clear"}


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("page")
    ap.add_argument("rulings")
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--questions")
    a = ap.parse_args()
    page, rulings = os.path.abspath(a.page), os.path.abspath(a.rulings)
    questions = os.path.abspath(a.questions or rulings.replace("-rulings.json", "-questions.json").replace("rulings.json", "questions.json"))
    assert questions != rulings

    class H(BaseHTTPRequestHandler):
        def send(self, code, body, ctype="application/json"):
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                with open(page, "rb") as fh:  # read on every request, so a rebuild shows on reload
                    return self.send(200, fh.read(), "text/html; charset=utf-8")
            if self.path == "/rulings":
                return self.send(200, load(rulings))
            if self.path == "/questions":
                return self.send(200, load(questions) or [])
            self.send(404, {"error": "not found"})

        def post_question(self):
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            except Exception as e:
                return self.send(400, {"error": str(e)})
            at = datetime.now().isoformat(timespec="seconds")
            with LOCK:
                qs = load(questions) or []
                if body.get("delete"):
                    qs = [q for q in qs if not (q["id"] == body.get("id") and not q.get("answer"))]
                else:
                    text = str(body.get("text", "")).strip()[:4000]
                    if not text or not body.get("sec"):
                        return self.send(400, {"error": "a question needs sec and text"})
                    qid = f"q{max([int(q['id'][1:]) for q in qs] + [0]) + 1}"
                    qs.append({"id": qid, "sec": str(body["sec"]), "text": text, "at": at})
                write_json(questions, qs)
            self.send(200, qs)

        def do_POST(self):
            if self.path == "/questions":
                return self.post_question()
            if self.path != "/rulings":
                return self.send(404, {"error": "not found"})
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                rid, verdict, note = str(body["id"]), body.get("verdict", ""), str(body.get("note", ""))[:4000]
                if verdict not in VERDICTS:
                    raise ValueError(f"verdict must be one of {sorted(VERDICTS)}")
            except Exception as e:  # malformed request: report it, change nothing
                return self.send(400, {"error": str(e)})
            at = datetime.now().isoformat(timespec="seconds")
            with LOCK:
                state = load(rulings)
                if verdict == "clear":
                    state.pop(rid, None)
                else:
                    state[rid] = {"verdict": verdict, "note": note, "at": at}
                write_json(rulings, state)
                with open(rulings.replace(".json", ".log.jsonl"), "a", encoding="utf-8") as fh:
                    fh.write(json.dumps({"id": rid, "verdict": verdict, "note": note, "at": at}) + "\n")
            self.send(200, {"saved": at, "rulings": state})

        def log_message(self, *args):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", a.port), H)
    print(f"review page at http://127.0.0.1:{a.port}/  (rulings -> {rulings}, questions -> {questions})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
