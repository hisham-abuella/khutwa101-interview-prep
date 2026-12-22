# Choosing an AI model for the interviewer

The in-browser models (WebAssembly) are small and private. Here is what each does, and what it cannot:

| Job | In-browser model | What a large model adds |
|---|---|---|
| Speech to text | Whisper base (ONNX) | — (keep it in the browser) |
| When you start and stop talking | Silero VAD | — |
| Read a PDF CV or job post | pdf.js | — |
| Which questions fit your CV and the post | MiniLM embeddings + BM25 | a reasoned shortlist, if you ask in chat |
| Did the answer cover each point? | MiniLM similarity + keywords | **judges meaning and truth**: a confident wrong answer about the right topic fools similarity, not a good model |
| Feedback, follow-up, discussion | fixed lines | written for your answer, your whiteboard and your code |

The local server keeps the browser models and adds one AI model for the last two rows.

## Recommendations

| Situation | Pick | Why |
|---|---|---|
| Best grading and discussion | **Claude Opus 5.5** (`--ai anthropic`) | strongest reasoning; reads whiteboards; asks the sharpest follow-ups |
| Good and cheaper | **Claude Sonnet 5.5** (`--ai anthropic:claude-sonnet-5-5`) | close to Opus for this task at half the price |
| Lowest cost online | **Claude Haiku 5.5** (`--ai anthropic:claude-haiku-5-5`) | fast; fine for grading; shallower follow-ups |
| You already use Claude Code | `--ai claude-code` | no key; uses your Claude Code sign-in and plan |
| You use another agent or AI CLI | `--ai agent --agent-cmd "<command>"` | any tool that takes a prompt and prints a reply; see `docs/run-locally.md` |
| Nothing may leave the computer | **Ollama** with the largest model your memory allows | **the most private choice**: nothing goes online; see the table below and `docs/local-models.md` |

Local models by memory (unified memory on a Mac, or VRAM plus RAM on a PC):

| Memory | Model class | Expect |
|---|---|---|
| 8 GB | 3–4B instruct (e.g. Granite, Gemma, Qwen small) | follows the format; misses subtle wrong answers |
| 16 GB | 7–12B (e.g. Gemma 12B, Qwen 8B) | usable grading; vision on some models |
| 32 GB | 24–32B (Qwen, Gemma 27B, Mistral Small) | good grading and follow-ups |
| 64 GB+ | 30–70B, or mixture-of-experts models | close to the online models |

For whiteboard reading, choose a model with vision (Ollama lists `vision` in `ollama show <model>`). Without vision, the interviewer still gets your block diagram as text: the blocks and how they connect.

## Your own AI, chosen in the page

The setup card has **Use your own AI**. The page then calls the AI itself, with no server needed (so the
same choice can work on khutwa101.com):

| Choice | What you need | What leaves your computer |
|---|---|---|
| **OpenRouter** | An OpenRouter account. **Sign in with OpenRouter** (the safest choice) approves a key for the page with the spending limit ($1, $5 or $20) and expiry (1 hour, 1 day or 7 days) you pick; you never paste it, it is never saved (a reload forgets it), and the card shows what is left and when it expires. You choose the model (Claude, GPT, Gemini…). Signing out forgets the key; delete it on OpenRouter's keys page to end it at once | Your answers, code and, with a model that reads images, your whiteboard, to OpenRouter and the model's provider |
| **Claude** | An Anthropic API key. Make a separate one with a spending limit and delete it after: a key typed into a web page should be treated as exposed | The same, to Anthropic |
| **Ollama** | Ollama running on this computer. On khutwa101.com, start it with `OLLAMA_ORIGINS=https://khutwa101.com` and allow the browser's prompt to reach your computer | Nothing |

- The key stays in the page's memory, or until the tab closes if you tick that box, and goes only to the provider you chose.
- Never type personal or private information in your answers: they go to the AI you choose.
- The prompts and the review format are the server's own (`interview-prep/local/ai-prompts.js`, made by `python3 tools/build_ai_prompts.py`; run it after editing `server/prompts/`).
- When the page comes from `server/serve.py`, each Ollama call first runs the server's `K101_BEFORE_MODEL` memory check (see `docs/local-models.md`), and the model is unloaded two minutes after its last use.

## Measure before you trust it

```bash
python3 server/bench.py --ai ollama:<model>          # 24 questions x 3 answers
python3 server/bench.py --compare                    # every model you have run, side by side
```

The test set (`server/bench/grade_set.json`) has, for each question, a strong answer, a partial one and a **confidently wrong** one, written in a candidate's voice. The bench reports:
- how often the model agrees with the labels;
- whether each score lands in the right band;
- how many wrong answers it catches;
- how often its output is broken;
- how long each review takes.

It compares all of these with the website's keyword check, and gives a verdict: good interviewer, usable, or weak. Paid online models ask before running. Results stay in `server/bench/results/`.

## Measured results

See `server/bench/RESULTS.md` (12 questions, 36 reviews per model).
