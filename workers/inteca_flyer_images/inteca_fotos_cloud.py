"""Generate the CRM's queued course photos on the trusted GitHub Linux runner."""
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

import inteca_fotos as worker

AUDIENCE = worker.ORIGIN
ENGINE_NAME = "sd-master-addada6-bin-Linux-Ubuntu-24.04-x86_64.zip"
ENGINE_URL = "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1288-addada6/" + ENGINE_NAME
ENGINE_HASH = "919569945b991605dd33465ed0fad4223017cf2f2eed53d2ee2895b97a9981cd"
real_api = worker.api


def oidc_token():
    provider = urllib.parse.urlsplit(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"])
    if provider.scheme != "https" or not (provider.hostname or "").endswith(".actions.githubusercontent.com"):
        raise ValueError("Unexpected GitHub workload endpoint")
    qs = urllib.parse.parse_qsl(provider.query, keep_blank_values=True)
    qs = [(k, v) for k, v in qs if k != "audience"] + [("audience", AUDIENCE)]
    url = urllib.parse.urlunsplit(provider._replace(query=urllib.parse.urlencode(qs)))
    request = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"],
        "Accept": "application/json",
    })
    with urllib.request.build_opener(worker.NoRedirect()).open(request, timeout=15) as response:
        token = json.loads(response.read(16_384)).get("value", "")
    if not isinstance(token, str) or not re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", token, re.ASCII):
        raise ValueError("Invalid GitHub workload credential")
    return token


def cloud_api(_ignored, path, body=b"", headers=None):
    return real_api(oidc_token(), path, body, headers)


def install(root):
    runtime = root / "runtime-linux"
    runtime.mkdir(exist_ok=True)
    engine = root / ENGINE_NAME
    worker.download(ENGINE_URL, engine, ENGINE_HASH)
    with zipfile.ZipFile(engine) as archive:
        if any(not (runtime / name).resolve().is_relative_to(runtime.resolve()) for name in archive.namelist()):
            raise ValueError("Unexpected path in the verified runtime")
    subprocess.run(["unzip", "-oq", str(engine), "-d", str(runtime)], check=True, timeout=90)
    binary = next(runtime.rglob("sd-cli"))
    binary.chmod(0o755)
    os.environ["LD_LIBRARY_PATH"] = str(binary.parent)
    model = root / worker.CHECKPOINT
    worker.download(worker.MODEL_URL, model, worker.MODEL_HASH)
    return binary, model


def first_claim():
    # On rollout GitHub may start before Render has promoted the new version.
    for trial in range(11):
        try:
            return cloud_api("", "/claim").get("job")
        except urllib.error.HTTPError as exc:
            if exc.code not in {401, 429, 502, 503, 504} or trial == 10:
                raise
        except (OSError, ValueError):
            if trial == 10:
                raise
        time.sleep(35)
    return None


def main():
    worker.api = cloud_api
    job = first_claim()
    if not job:
        print("No queued photos need generation.")
        return
    root = Path(os.getenv("RUNNER_TEMP", "/tmp")) / "inteca-model"
    root.mkdir(parents=True, exist_ok=True)
    binary, model = install(root)
    started = time.monotonic()
    for attempt in range(7):
        if not job:
            break
        try:
            worker.handle(job, "", binary, model, max(1, min(4, os.cpu_count() or 2)))
        except urllib.error.HTTPError as exc:
            if exc.code != 409:
                raise
            print("The CRM rejected this picture or the lease expired; checking the next eligible job.")
        if attempt == 6 or time.monotonic() - started >= 24 * 60:
            break
        job = cloud_api("", "/claim").get("job")


if __name__ == "__main__":
    main()
