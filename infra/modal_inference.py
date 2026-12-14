"""Serve the exact local GGUF base + EARS adapter with Modal's authenticated proxy.

The model files must be uploaded to the `reqlens-models` Volume before deploy.
No GPU stays warm when idle. A Workspace spend limit must be set in Modal first.
"""

import os
import subprocess
from pathlib import Path

import modal


MODEL_ROOT = Path("/models")
# Match the llama-server version used on the Mac. The GGUF conversion revision
# is recorded separately in .local/models/manifest.json.
LLAMA_REVISION = "7fe450e19"

image = (
    modal.Image.from_registry("nvidia/cuda:12.4.1-devel-ubuntu22.04", add_python="3.11")
    .apt_install("git", "cmake", "build-essential", "curl")
    .run_commands(
        "git clone https://github.com/ggml-org/llama.cpp /opt/llama.cpp",
        f"cd /opt/llama.cpp && git checkout {LLAMA_REVISION}",
        "cmake -S /opt/llama.cpp -B /opt/llama.cpp/build "
        "-DGGML_CUDA=ON -DLLAMA_CURL=OFF -DCMAKE_BUILD_TYPE=Release "
        "-DCMAKE_CUDA_ARCHITECTURES=89 "
        "-DCMAKE_EXE_LINKER_FLAGS='-L/usr/local/cuda/lib64/stubs -lcuda' "
        "-DCMAKE_SHARED_LINKER_FLAGS='-L/usr/local/cuda/lib64/stubs -lcuda'",
        "cmake --build /opt/llama.cpp/build --config Release -j4 --target llama-server",
    )
)

app = modal.App("reqlens-ears-sandbox")
models = modal.Volume.from_name("reqlens-models")


@app.server(
    image=image,
    gpu="L4",
    volumes={str(MODEL_ROOT): models},
    port=8000,
    target_concurrency=2,
    max_concurrency=2,
    min_containers=0,
    max_containers=4,
    scaledown_window=30,
    startup_timeout=600,
    exit_grace_period=300,
)
class EarsServer:
    @modal.enter()
    def startup(self):
        base = MODEL_ROOT / "mistral-v0.3-Q4_K_M.gguf"
        adapter = MODEL_ROOT / "ears-adapter.gguf"
        for path in (base, adapter):
            if not path.is_file():
                raise RuntimeError(f"Falta el archivo del modelo: {path}")
        self.process = subprocess.Popen(
            [
                "/opt/llama.cpp/build/bin/llama-server",
                "--model", str(base),
                "--lora", str(adapter),
                "--lora-init-without-apply",
                "--host", "0.0.0.0", "--port", "8000",
                "--ctx-size", "16384", "--parallel", "2",
                "--n-gpu-layers", "99", "--alias", "reqlens-mistral-ears",
                "--no-webui",
            ],
            env=os.environ.copy(),
        )

    @modal.exit()
    def shutdown(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                self.process.kill()
