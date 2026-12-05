"""Persistent Edge TTS worker used by EnglishListeningStudio.

Protocol: one JSON object per line on stdin, one JSON object per line on stdout.
  in : {"id":"...", "text":"...", "voice":"...", "rate":"+0%", "pitch":"+0Hz",
        "volume":"+0%", "out":"C:\\path\\file.mp3"}
  out: {"id":"...", "ok":true, "path":"..."} | {"id":"...", "ok":false, "error":"..."}

Synthesis runs concurrently (max 4) and results may arrive out of order; the
caller correlates by id.
"""

import asyncio
import json
import os
import sys

import edge_tts

MAX_CONCURRENCY = 4
_sem = None


def _emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


async def _synth(job):
    async with _sem:
        job_id = job.get("id")
        out = job.get("out")
        text = (job.get("text") or "").strip()
        if not text:
            _emit({"id": job_id, "ok": False, "error": "empty text"})
            return
        try:
            communicate = edge_tts.Communicate(
                text,
                job.get("voice") or "en-US-AriaNeural",
                rate=job.get("rate") or "+0%",
                pitch=job.get("pitch") or "+0Hz",
                volume=job.get("volume") or "+0%",
            )
            tmp = out + ".part"
            await communicate.save(tmp)
            os.replace(tmp, out)
            _emit({"id": job_id, "ok": True, "path": out})
        except Exception as exc:  # noqa: BLE001 - report any failure to caller
            try:
                if os.path.exists(out + ".part"):
                    os.remove(out + ".part")
            except OSError:
                pass
            _emit({"id": job_id, "ok": False, "error": f"{type(exc).__name__}: {exc}"})


async def main():
    global _sem
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    _sem = asyncio.Semaphore(MAX_CONCURRENCY)
    tasks = set()
    loop = asyncio.get_running_loop()

    def on_line(line):
        line = line.strip()
        if not line:
            return
        try:
            job = json.loads(line)
        except json.JSONDecodeError:
            _emit({"id": None, "ok": False, "error": "invalid json"})
            return
        if job.get("cmd") == "ping":
            _emit({"id": job.get("id"), "ok": True, "pong": True})
            return
        task = asyncio.create_task(_synth(job))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        on_line(line)
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
