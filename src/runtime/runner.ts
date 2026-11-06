// Fixed helper; callers can select only validated policy recipes, never Python code or tool arguments.
// A venv stays at its creation path and is published via a symlink so absolute shebangs remain valid.
const script = String.raw`
import hashlib
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time

class PreparationError(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)

def fail(code, message):
    raise PreparationError(code, message)

def safe_path(path):
    return isinstance(path, str) and re.fullmatch(r"/[A-Za-z0-9_./+-]+", path) and os.path.normpath(path) == path and path != "/"

def remaining():
    seconds = deadline - time.monotonic()
    if seconds <= 0:
        fail("REMOTE_COMMAND_TIMEOUT", "Runtime preparation exceeded the command time limit.")
    return seconds

def interrupted(signum, frame):
    fail("RUNTIME_PREPARATION_FAILED", "Runtime preparation was interrupted.")

def run_tool(arguments, phase):
    global active_phase
    active_phase = phase
    remaining()
    process = subprocess.Popen(arguments, cwd=staging, env=environment,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        code = process.wait(timeout=remaining())
        if code != 0:
            fail("RUNTIME_PREPARATION_FAILED", phase + " failed (tool exit " + str(code) + ").")
    except subprocess.TimeoutExpired:
        fail("REMOTE_COMMAND_TIMEOUT", phase + " exceeded the command time limit.")
    finally:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()

def inventory(root):
    total = 0
    count = 0
    pending = [root]
    while pending:
        remaining()
        current = pending.pop()
        info = os.lstat(current)
        count += 1
        if count > max_files:
            fail("RESOURCE_LIMIT_EXCEEDED", "Prepared runtime exceeds max_runtime_files.")
        if stat.S_ISDIR(info.st_mode):
            with os.scandir(current) as children:
                for child in children:
                    if len(pending) + count >= max_files:
                        fail("RESOURCE_LIMIT_EXCEEDED", "Prepared runtime exceeds max_runtime_files.")
                    pending.append(child.path)
        elif stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode):
            total += info.st_size
        else:
            fail("RUNTIME_PREPARATION_FAILED", "Prepared runtime contains a special file.")
        if total > max_bytes:
            fail("RESOURCE_LIMIT_EXCEEDED", "Prepared runtime exceeds max_runtime_bytes.")
    return total, count

staging = None
published = False
active_phase = "Runtime preparation"
try:
    os.umask(0o077)
    spec = json.loads(sys.argv[1])
    kind = spec["kind"]
    destination = spec["destination"]
    max_bytes = spec["max_bytes"]
    max_files = spec["max_files"]
    deadline = time.monotonic() + spec["timeout_seconds"]
    if kind not in ("image", "virtualenv") or not safe_path(destination) or max_bytes <= 0 or max_files <= 0:
        fail("RUNTIME_PREPARATION_FAILED", "Invalid runtime preparation specification.")
    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(sig, interrupted)
    parent = os.path.dirname(destination)
    os.makedirs(parent, mode=0o700, exist_ok=True)
    parent = os.path.realpath(parent)
    if not safe_path(parent):
        fail("RUNTIME_PREPARATION_FAILED", "Runtime parent resolved to an unsafe path.")
    destination = os.path.join(parent, os.path.basename(destination))
    if os.path.lexists(destination):
        fail("RUNTIME_ALREADY_EXISTS", "Runtime destination already exists; choose a new policy alias/path.")
    if kind == "image":
        executable = spec["apptainer"]
        if not safe_path(executable) or not os.path.isfile(executable) or not os.access(executable, os.X_OK):
            fail("RUNTIME_NOT_FOUND", "Configured Apptainer executable is unavailable.")
    staging = tempfile.mkdtemp(prefix=".slurm-agent-runtime-", dir=parent)
    temporary = os.path.join(staging, "tmp")
    os.mkdir(temporary, 0o700)
    environment = os.environ.copy()
    environment.update({"TMPDIR": temporary, "APPTAINER_TMPDIR": temporary,
                        "APPTAINER_CACHEDIR": os.path.join(staging, "cache")})
    if kind == "image":
        runtime = os.path.join(staging, "image.sif")
        run_tool([executable, "pull", "--disable-cache", runtime, spec["source"]], "Apptainer pull")
        if not os.path.isfile(runtime) or os.path.islink(runtime) or os.path.getsize(runtime) == 0:
            fail("RUNTIME_PREPARATION_FAILED", "Apptainer did not produce a nonempty regular image file.")
    else:
        runtime = os.path.join(staging, "env")
        run_tool([sys.executable, "-I", "-m", "venv", runtime], "Python venv creation")
        python = os.path.join(runtime, "bin", "python")
        if not os.path.isfile(python) or not os.access(python, os.X_OK) or not os.path.isfile(os.path.join(runtime, "pyvenv.cfg")):
            fail("RUNTIME_PREPARATION_FAILED", "Python did not produce a usable virtualenv.")
        if spec["packages"]:
            run_tool([python, "-I", "-m", "pip", "--isolated", "--require-virtualenv", "install",
                      "--no-input", "--disable-pip-version-check", "--no-cache-dir", "--no-compile",
                      "--only-binary=:all:", "--index-url", "https://pypi.org/simple", *spec["packages"]],
                     "Virtualenv package installation")
    size, count = inventory(runtime)
    result = {"path": destination, "bytes": size, "files": count}
    if kind == "image":
        digest = hashlib.sha256()
        with open(runtime, "rb") as content:
            for chunk in iter(lambda: content.read(1024 * 1024), b""):
                remaining()
                digest.update(chunk)
        result["sha256"] = digest.hexdigest()
        os.link(runtime, destination)
        published = True
        result["resolved_path"] = destination
    else:
        shutil.rmtree(temporary)
        remaining()
        os.symlink(runtime, destination)
        published = True
        result["resolved_path"] = runtime
    print(json.dumps({"ok": True, "runtime": result}))
except FileExistsError:
    print(json.dumps({"ok": False, "code": "RUNTIME_ALREADY_EXISTS", "message": "Runtime destination already exists; no runtime was replaced."}))
except PreparationError as error:
    print(json.dumps({"ok": False, "code": error.code, "message": str(error)}))
except Exception:
    print(json.dumps({"ok": False, "code": "RUNTIME_PREPARATION_FAILED", "message": active_phase + " failed; check remote paths, permissions and tool availability."}))
finally:
    if staging and (not published or kind == "image"):
        shutil.rmtree(staging, ignore_errors=True)
`;

// shellEscape rejects literal newlines. Keep the fixed program in one argument;
// all per-operation values are a separate JSON argument, never interpolated code.
export const RUNTIME_PREPARATION_RUNNER = `exec(${JSON.stringify(script)})`;
