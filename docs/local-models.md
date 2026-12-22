# Local models: what runs where, and how to set it up

Everything here runs on your own computer. Prefer well-known projects from established organisations, and read a model's licence before you use it for anything you publish.

## Already in the app (in the browser, nothing to install)

| Job | Model | Size | Licence |
|---|---|---|---|
| Speech to text | OpenAI Whisper base.en, ONNX (transformers.js) | ~75 MB | MIT |
| Voice activity | Silero VAD v6, ONNX | ~2 MB | MIT |
| Answer and CV matching | all-MiniLM-L6-v2 (sentence-transformers), ONNX | ~23 MB | Apache-2.0 |
| PDF text | Mozilla pdf.js | ~1 MB | Apache-2.0 |
| Runtime | ONNX Runtime Web (Microsoft), transformers.js (Hugging Face) | — | MIT, Apache-2.0 |

They live in `vendor/` and load from this server, never from a CDN.

## The interviewer: a language model

**Ollama** (ollama.com) is the simplest option:

```bash
ollama pull <model>          # pick a size from docs/ai-models.md
python3 server/serve.py --ai ollama:<model> --open
```
The server sends an explicit context size and a short `keep_alive`, and unloads the model when it stops, unless it was already loaded before.

Alternatives:
- **LM Studio**: start its server, then `--ai lmstudio:<model>`.
- **llama.cpp**: `llama-server -m model.gguf --port 8080`, then `--ai llamacpp`.
- **MLX on Apple silicon**: any OpenAI-compatible MLX server, then `--ai custom:<model> --base-url http://127.0.0.1:<port>/v1`.

## Voice (text to speech), for your own interviewer voice

See `docs/make-your-voice.md`. In short:

| Model | Runs with | Voices | Arabic | Licence |
|---|---|---|---|---|
| Kokoro 82M | Voicebox, or kokoro (Python) | 50+ preset voices | no | Apache-2.0 |
| Chatterbox (Resemble AI) | Voicebox | clones from a 10–30 s sample | yes (multilingual) | MIT |
| Fish Audio S2-Pro | Voicebox (MLX on a Mac) | clones; follows tags like `[warmly]` | weak on emphatic letters | **non-commercial only** |
| ElevenLabs (online, paid) | their API or website | clones; best Arabic | yes | paid plan terms |

[Voicebox](https://github.com/jamiepine/voicebox) (MIT) puts these engines behind one local API and app.

## Images, for your own mascot

See `docs/make-your-mascot.md`. Draw Things (Mac, free, local) or ComfyUI (any OS) with an image-edit model such as Qwen-Image-Edit, keeping the same character across frames.

## Checking recorded audio

Whisper (`openai-whisper`, or `mlx-whisper` on a Mac) transcribes each clip back. A clip whose words differ from its script is recorded again.

## Memory

A large language model, an image model and a voice model each need many gigabytes, so run them **one at a time**. Unload one before starting the next: `ollama stop <model>`, quit Draw Things, or use Voicebox's unload.

To make the server wait for free memory, set `K101_BEFORE_MODEL` to a command of your own, such as a script that checks free memory. The server runs it before each call that would load a model (`{model}` in it becomes the model name, also in `K101_MODEL`), and waits for it; a non-zero exit stops the call and shows its message.
