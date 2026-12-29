from __future__ import annotations

import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import FrameType

ROOT = Path(__file__).resolve().parent.parent
SERVICES = [
    (
        "backend",
        "\033[33m",
        8000,
        [
            "uv",
            "run",
            "uvicorn",
            "app.main:app",
            "--reload",
            "--host",
            "127.0.0.1",
            "--port",
            "8000",
        ],
    ),
    (
        "frontend",
        "\033[36m",
        5173,
        [
            str(ROOT / "frontend" / "node_modules" / ".bin" / "vite"),
            "--port",
            "5173",
            "--strictPort",
        ],
    ),
]

stop_requested = threading.Event()
output_lock = threading.Lock()


def log(message: str) -> None:
    with output_lock:
        print(message, flush=True)


def stream_output(process: subprocess.Popen[str], name: str, color: str) -> None:
    prefix = f"{color}[{name}]\033[0m" if sys.stdout.isatty() else f"[{name}]"
    if process.stdout is None:
        return
    for line in process.stdout:
        log(f"{prefix} {line.rstrip()}")


def handle_signal(signum: int, frame: FrameType | None) -> None:
    stop_requested.set()


def port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def signal_group(process: subprocess.Popen[str], sig: signal.Signals) -> None:
    try:
        os.killpg(process.pid, sig)
    except ProcessLookupError:
        pass


def group_alive(process: subprocess.Popen[str]) -> bool:
    process.poll()
    try:
        os.killpg(process.pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def shutdown(processes: list[subprocess.Popen[str]]) -> None:
    for process in processes:
        signal_group(process, signal.SIGTERM)
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and any(group_alive(p) for p in processes):
        time.sleep(0.1)
    for process in processes:
        signal_group(process, signal.SIGKILL)
        process.wait()


def main() -> int:
    if not (ROOT / "frontend" / "node_modules").is_dir():
        log("Faltan las dependencias del frontend. Ejecuta: pnpm --dir frontend install")
        return 1

    for name, _, port, command in SERVICES:
        if shutil.which(command[0]) is None:
            log(f"No se encontró '{command[0]}', necesario para iniciar {name}.")
            return 1
        if port_in_use(port):
            log(f"El puerto {port} ya está en uso. Libéralo para iniciar {name}.")
            return 1

    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, handle_signal)

    processes: list[subprocess.Popen[str]] = []
    threads: list[threading.Thread] = []
    exit_code = 0

    try:
        for name, color, _, command in SERVICES:
            if stop_requested.is_set():
                break
            process = subprocess.Popen(
                command,
                cwd=ROOT / name,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                errors="replace",
                bufsize=1,
                start_new_session=True,
                env={
                    **os.environ,
                    "PYTHONUNBUFFERED": "1",
                    "PATH": os.pathsep.join(
                        [
                            str(ROOT / "frontend" / "node_modules" / ".bin"),
                            os.environ.get("PATH", ""),
                        ]
                    ),
                },
            )
            processes.append(process)
            thread = threading.Thread(
                target=stream_output, args=(process, name, color), daemon=True
            )
            thread.start()
            threads.append(thread)

        while not stop_requested.wait(0.2):
            for process, service in zip(processes, SERVICES):
                code = process.poll()
                if code is not None:
                    log(f"{service[0]} se detuvo (código {code}). Cerrando ambos servicios.")
                    exit_code = code if code > 0 else 1
                    stop_requested.set()
                    break
    except OSError as exc:
        log(f"No se pudieron iniciar los servicios: {exc}")
        exit_code = 1
    finally:
        shutdown(processes)
        for thread in threads:
            thread.join(timeout=1)

    return exit_code


if __name__ == "__main__":
    sys.exit(main())
