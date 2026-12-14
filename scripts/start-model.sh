#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
exec llama-server --model .local/models/mistral-v0.3-Q4_K_M.gguf \
  --lora .local/models/ears-adapter.gguf --lora-init-without-apply \
  --host 127.0.0.1 --port 8080 --ctx-size 16384 --parallel 2 \
  --n-gpu-layers 99 --alias reqlens-mistral --no-webui
