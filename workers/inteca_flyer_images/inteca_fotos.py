"""INTECA's local flyer renderer. Python 3.10+, stdlib only."""
import argparse
import contextlib
import ctypes
import datetime as dt
import getpass
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tempfile
import time
import uuid
import urllib.error
import urllib.request
import zipfile

ORIGIN = "https://sales.ia.crm.inteca.com.do/api/local-flyer/worker"
ROOT = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "INTECA-Fotos"
CHECKPOINT = "realisticVisionV60B1_v51HyperVAE-Q4_0.gguf"
MODEL_URL = ("https://huggingface.co/second-state/Realistic_Vision_V6.0_B1-GGUF/resolve/"
             f"81bf97de0845f1373bf99b7d9b541642deac3dab/{CHECKPOINT}?download=true")
MODEL_HASH = "04b3a83ff7511dca57e4733d7093f3f5eefd6dc88b1b44ed97279119ccecfa26"
MODEL_BYTES = 1_570_410_496
OFFICE_PREVIEW = ("professional corporate photograph, wide view of an empty healthcare call "
                  "center in Santo Domingo, headsets on desks with computer monitors, contemporary "
                  "office, neutral daylight, clean white walls, wood desks, sharp focus, natural contrast")
GIB = 1024 ** 3
RUNTIME_DIR = "runtime-addada6"
RUNTIME_URL = ("https://github.com/leejet/stable-diffusion.cpp/releases/download/"
               "master-1288-addada6/sd-master-addada6-bin-win-cpu-x64.zip")
RUNTIME_HASH = "1b4df16a19a3ad21e327b58f4ef087cde297f7928835be262f0dde601d6bc1f9"
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
PNG = b"\x89PNG\r\n\x1a\n"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def api(token, path, body=b"", headers=None):
    """Outbound HTTPS only. Never redirect a request with the private token."""
    if isinstance(body, dict):
        body = json.dumps(body).encode()
        headers = {"Content-Type": "application/json"}
    request = urllib.request.Request(ORIGIN + path, data=body, method="POST",
                                     headers={"Authorization": "Bearer " + token, **(headers or {})})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=55) as response:
        return json.loads(response.read(32_768))


def digest(file):
    hasher = hashlib.sha256()
    with open(file, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(block)
    return hasher.hexdigest()


def download(url, path, sha):
    if path.is_file() and digest(path) == sha:
        return
    part = path.with_suffix(path.suffix + ".download")
    offset = part.stat().st_size if part.exists() else 0
    print(f"Descargando {path.name}. Esto solo se hace una vez.", flush=True)
    request = urllib.request.Request(url, headers={"Range": f"bytes={offset}-"} if offset else {})
    try:
        with urllib.request.urlopen(request, timeout=90) as upstream:
            expected = upstream.headers.get("Content-Range", "")
            append = offset and upstream.status == 206 and expected.startswith(f"bytes {offset}-")
            if upstream.status == 206 and not append:
                raise ValueError("El servidor devolvió un tramo de descarga inesperado.")
            remaining = int(upstream.headers.get("Content-Length", "0"))
            copied = 0
            next_notice = 128 * 1024**2
            with open(part, "ab" if append else "wb") as stream:
                for chunk in iter(lambda: upstream.read(1024 * 1024), b""):
                    stream.write(chunk)
                    copied += len(chunk)
                    if copied >= next_notice:
                        prefix = offset if append else 0
                        print(f"Descargado: {(prefix+copied)//1024**2} MB.", flush=True)
                        next_notice += 128 * 1024**2
            if remaining and copied != remaining:
                raise OSError("La descarga se interrumpió. Vuelve a abrir el instalador para continuarla.")
    except urllib.error.HTTPError as exc:
        if exc.code != 416 or not offset:
            raise
    if digest(part) != sha:
        part.unlink()
        raise ValueError("La descarga no coincide con la firma SHA-256 esperada.")
    part.replace(path)


def install_windows(data_dir):
    if os.name != "nt" or platform.machine().lower() not in {"amd64", "x86_64"}:
        raise ValueError("El instalador automático es para Windows 64 bits x86. En otro sistema usa --bin y --model.")
    data_dir.mkdir(parents=True, exist_ok=True)
    engine = data_dir / RUNTIME_DIR
    binary = next(engine.rglob("sd-cli.exe"), None)
    if binary is None:
        archive = data_dir / "motor.zip"
        download(RUNTIME_URL, archive, RUNTIME_HASH)
        # This package is verified against the upstream release SHA-256 prior to extraction.
        with zipfile.ZipFile(archive) as artifact:
            for name in artifact.namelist():
                if not (engine / name).resolve().is_relative_to(engine.resolve()):
                    raise ValueError("Ruta inválida en el instalador del motor.")
            artifact.extractall(engine)
        binary = next(engine.rglob("sd-cli.exe"), None)
        if binary is None:
            raise ValueError("No se encontró sd-cli.exe en el paquete.")
        archive.unlink()
    model = data_dir / CHECKPOINT
    partial = model.with_suffix(model.suffix + ".download")
    existing = partial.stat().st_size if partial.exists() else 0
    if not model.exists() and shutil.disk_usage(data_dir).free + existing < 3 * GIB:
        raise ValueError("Deja al menos 3 GB libres en el disco de trabajo.")
    download(MODEL_URL, model, MODEL_HASH)
    return binary, model


def load_token():
    ROOT.mkdir(parents=True, exist_ok=True)
    path = ROOT / "worker.key"
    try:
        token = path.read_text(encoding="ascii").strip()
        if TOKEN_PATTERN.fullmatch(token):
            return token
    except (FileNotFoundError, UnicodeError):
        pass
    return None


def enter_code():
    if os.name == "nt":
        try:
            import tkinter as tk
            from tkinter import simpledialog
        except ImportError:
            pass
        else:
            root = tk.Tk()
            root.withdraw()
            try:
                return simpledialog.askstring(
                    "Enlazar fotos de INTECA",
                    "Pega con Ctrl+V el código privado del panel Generador local de fotos.\n"
                    "Podrás verlo antes de aceptar. No lo compartas por chat.",
                    parent=root,
                ) or ""
            finally:
                root.destroy()
    return getpass.getpass("Pega el código privado de la sección Fotos del CRM: ")


def save_token():
    ROOT.mkdir(parents=True, exist_ok=True)
    token = enter_code().strip()
    if not TOKEN_PATTERN.fullmatch(token):
        raise ValueError("Código de enlace inválido.")
    file = ROOT / "worker.key"
    # The file is in the current user's private app-data folder on Windows.
    fd, pending = tempfile.mkstemp(dir=ROOT, prefix="enlace-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="ascii") as stream:
            stream.write(token)
        os.replace(pending, file)
    finally:
        Path(pending).unlink(missing_ok=True)
    return token


def photo_command(binary, model, prompt, people, seed, output, threads):
    negative = ("oversaturated, neon, grain, color noise, soft focus, low resolution, illustration, "
                "drawing, jpeg artifacts, deformed anatomy, readable text, logo, watermark, medical records")
    if not people:
        negative += ", people, person, face, silhouette, human figure"
    compact = model.suffix.lower() == ".gguf"
    if model.name == CHECKPOINT:
        width, height = "640", "384"
        settings = ["--steps", "8", "--sampling-method", "dpm++2m", "--scheduler", "karras", "--cfg-scale", "1.75"]
    else:
        width, height, steps = ("640", "384", "14") if compact else ("896", "512", "20")
        settings = ["--steps", steps, "--sampling-method", "euler", "--cfg-scale", "6"]
    return [str(binary), "-m", str(model), "-p", prompt, "-n", negative, "-W", width, "-H", height,
            *settings,
            "-s", str(seed), "-t", str(threads), "-o", str(output),
            "--mmap", "--batched-cfg", "off", "--vae-tiling"]


def generate(binary, model, prompt, people, seed, output, threads, deadline):
    seconds = min(28 * 60, deadline - time.time() - 35)
    if seconds < 10:
        raise subprocess.TimeoutExpired("sd-cli", seconds)
    subprocess.run(photo_command(binary, model, prompt, people, seed, output, threads),
                   check=True, timeout=seconds, stdin=subprocess.DEVNULL, shell=False)
    if not output.is_file() or not 32 <= output.stat().st_size <= 4 * 1024**2:
        raise ValueError("La salida no es una imagen PNG utilizable.")
    with output.open("rb") as stream:
        if stream.read(8) != PNG:
            raise ValueError("El motor no creó un PNG válido.")


class MemoryStatus(ctypes.Structure):
    _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
        (key, ctypes.c_uint64) for key in ("total_phys", "available_phys", "total_commit",
                                           "available_commit", "total_virtual", "available_virtual", "extended")]


def wait_for_memory(model):
    if os.name != "nt":
        return
    limit = 2 * GIB if model.suffix.lower() == ".gguf" else 5 * GIB
    stats = MemoryStatus()
    stats.length = ctypes.sizeof(stats)
    measure = ctypes.WinDLL("kernel32", use_last_error=True).GlobalMemoryStatusEx
    measure.argtypes = (ctypes.POINTER(MemoryStatus),)
    measure.restype = ctypes.c_int
    while True:
        if not measure(ctypes.byref(stats)):
            raise ctypes.WinError(ctypes.get_last_error())
        if stats.available_phys >= limit and stats.available_commit >= limit + GIB // 2:
            return
        print(f"RAM libre: {stats.available_phys/GIB:.1f} GB. Cierra aplicaciones pesadas; "
              "el generador esperará y volverá a intentarlo. No tomó trabajos del CRM.", flush=True)
        time.sleep(45)


@contextlib.contextmanager
def single_instance(data_dir):
    if os.name != "nt":
        yield
        return
    import msvcrt
    with (data_dir / "generador.lock").open("a+b") as handle:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as error:
            raise ValueError("El generador ya está abierto en este equipo.") from error
        try:
            yield
        finally:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)


def configure_storage(data_dir):
    scratch = data_dir / "Temporal"
    photos = data_dir / "Fotos"
    for folder in (scratch, photos):
        if not folder.resolve().is_relative_to(data_dir):
            raise ValueError("Las fotos y los temporales deben estar en la carpeta del generador.")
        folder.mkdir(parents=True, exist_ok=True)
    for name in ("TEMP", "TMP", "TMPDIR"):
        os.environ[name] = str(scratch)
    tempfile.tempdir = str(scratch)
    return photos


def start_on_logon(data_dir):
    folder = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Startup"
    launcher = data_dir / "Iniciar-INTECA-Fotos.cmd"
    if not launcher.is_file() or any(c in str(launcher) for c in '%"\r\n'):
        raise ValueError("No se encontró el iniciador de Windows en la carpeta instalada.")
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "INTECA-Fotos.cmd").open("w", encoding="utf-8", newline="") as script:
        script.write('@echo off\r\nchcp 65001 >nul\r\n'
                     f'if exist "{launcher}" call "{launcher}" --automatico\r\n')


def install_launchers(data_dir):
    source = Path(__file__).resolve().parent
    if source == data_dir:
        return
    names = ("Iniciar-INTECA-Fotos.cmd", "Volver-a-Enlazar.cmd", "inteca_fotos.py")
    # Validate all packaged files, and keep the existing installation until
    # the new model has passed its local render test.
    packaged = {name: (source / name).read_bytes() for name in names}
    with tempfile.TemporaryDirectory(prefix="instalacion-", dir=data_dir) as stage:
        for name, contents in packaged.items():
            (Path(stage) / name).write_bytes(contents)
        for name in names:
            (Path(stage) / name).replace(data_dir / name)


def smoke_test(binary, model, photos, threads):
    wait_for_memory(model)
    preview = photos / "Prueba-Fotografica.png"
    print("Probando el motor en esta computadora. La prueba no publica nada.", flush=True)
    generate(binary, model, OFFICE_PREVIEW, False, 15346,
             preview, threads, time.time() + 29 * 60)
    print(f"Prueba local aprobada. Foto guardada en {preview}", flush=True)


def handle(job, token, binary, model, threads, photos=None):
    asset, lease, prompt = job["asset"], job["lease"], job["prompt"]
    if not re.fullmatch(r"[0-9a-f]{32}", asset) or str(uuid.UUID(lease)) != lease or not 1 <= len(prompt) <= 1800:
        raise ValueError("El CRM devolvió una tarea inválida.")
    deadline = dt.datetime.fromisoformat(job["expiresAt"].replace("Z", "+00:00")).timestamp()
    error = None
    with tempfile.TemporaryDirectory(prefix="inteca-foto-", dir=photos) as folder:
        output = Path(folder) / "escena.png"
        try:
            generate(binary, model, prompt, job["people"], int(job["seed"]), output, threads, deadline)
        except subprocess.TimeoutExpired:
            error = "RENDER_TIMEOUT"
        except (OSError, subprocess.CalledProcessError):
            error = "RENDER_FAILED"
        except ValueError:
            error = "OUTPUT_INVALID"
        if error:
            api(token, "/failure", {"asset": asset, "lease": lease, "error": error})
            print("El CRM registró:", error, flush=True)
            return False
        else:
            api(token, "/upload", output.read_bytes(),
                {"Content-Type": "image/png", "X-INTECA-Asset": asset, "X-INTECA-Lease": lease})
            if photos is not None:
                destination = photos / f"{dt.date.today():%Y-%m-%d}-{asset}.png"
                output.replace(destination)
                print(f"Foto recibida por el CRM y guardada en: {destination}", flush=True)
            else:
                print("Foto recibida por el CRM.", flush=True)
            return True


def main():
    cli = argparse.ArgumentParser(description="Genera fotografías de INTECA sin servicios de imagen de pago.")
    cli.add_argument("--install", action="store_true", help="Instalar modelo y motor fijados para Windows x64.")
    cli.add_argument("--pair", action="store_true", help="Guardar un nuevo código del CRM.")
    cli.add_argument("--data-dir", type=Path, help="Carpeta para el modelo, el motor y las fotos que acepte el CRM.")
    cli.add_argument("--bin", type=Path, help="Usar una compilación local de sd-cli (Linux/macOS/Windows).")
    cli.add_argument("--model", type=Path, help="Ruta local a un modelo compatible con stable-diffusion.cpp.")
    cli.add_argument("--threads", type=int, default=max(1, min(4, (os.cpu_count() or 2) // 2)))
    cli.add_argument("--preview", type=Path, help="Generar una muestra local sin conectar al CRM.")
    cli.add_argument("--start-on-logon", action="store_true", help="Iniciar automáticamente al entrar a Windows.")
    cli.add_argument("--install-launchers", action="store_true", help="Actualizar los iniciadores del paquete después de probar el modelo.")
    cli.add_argument("--unattended", action="store_true", help="Usar solo el enlace guardado, sin diálogos.")
    args = cli.parse_args()
    if args.install_launchers and not args.install:
        cli.error("--install-launchers requiere --install.")
    data_dir = args.data_dir.resolve() if args.data_dir else ROOT
    data_dir.mkdir(parents=True, exist_ok=True)
    with single_instance(data_dir):
        if args.install:
            install_windows(data_dir)
        binary = args.bin or next((data_dir / RUNTIME_DIR).rglob("sd-cli.exe"), None)
        model = args.model or data_dir / CHECKPOINT
        if not binary or not binary.is_file() or not model.is_file():
            cli.error("Primero usa el instalador de Windows, o indica --bin y --model.")
        binary, model = binary.resolve(), model.resolve()
        if args.model is None and model.stat().st_size != MODEL_BYTES:
            cli.error("El modelo no está completo. Vuelve a abrir el instalador.")
        photos = configure_storage(data_dir)
        if args.preview:
            output = args.preview if args.preview.is_absolute() else photos / args.preview
            wait_for_memory(model)
            generate(binary, model, OFFICE_PREVIEW, False, 15346, output, args.threads, time.time()+1800)
            print(f"Muestra generada: {output}")
            return
        token = None if args.pair else load_token()
        if not token:
            if args.unattended:
                cli.error("Falta el código de enlace. Abre el instalador manualmente.")
            token = save_token()
        if args.install or not (photos / "Prueba-Fotografica.png").is_file():
            smoke_test(binary, model, photos, args.threads)
        if args.install_launchers:
            install_launchers(data_dir)
        if args.start_on_logon:
            start_on_logon(data_dir)
            print("El generador iniciará automáticamente al entrar a Windows.", flush=True)
        run_worker(token, binary, model, args.threads, photos)


def run_worker(token, binary, model, threads, photos):
    print("Motor local listo. Déjalo abierto; el CRM programa las publicaciones.", flush=True)
    while True:
        try:
            wait_for_memory(model)
            job = api(token, "/claim").get("job")
            if job and handle(job, token, binary, model, threads, photos):
                continue
        except urllib.error.HTTPError as exc:
            if exc.code == 401:
                # A rotated or revoked key must be manually replaced.
                raise SystemExit("Código rechazado. Consigue otro en el CRM y ejecuta con --pair.") from None
            try:
                code = json.loads(exc.read(2048)).get("error") if exc.code == 409 else None
            except (OSError, ValueError, AttributeError):
                code = None
            if code == "NATIVE_FLYER_QUALITY":
                print("El CRM descartó la foto por falta de nitidez; comprobaré si corresponde otro intento.", flush=True)
            else:
                print(f"El CRM respondió HTTP {exc.code}; consultando de nuevo más tarde.", flush=True)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            print(f"No se completó la tarea ({type(exc).__name__}); consultando de nuevo más tarde.", flush=True)
        time.sleep(60)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"No se pudo iniciar el generador: {error}", flush=True)
        raise SystemExit(1) from None
