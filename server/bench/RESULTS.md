# Bench results

Run on 2026-12-18 on a computer with 64 GB of memory, with `python3 server/bench.py --ai <model> --limit 12` (seed 7): 12 questions × 3 answers (strong, partial, wrong) = 36 reviews per model.

| Model | Agrees with labels | Right score band | Wrong answers caught | Strong credited | Broken output | Seconds per review |
|---|---|---|---|---|---|---|
| Keyword check (the website, no AI) | 92% | 89% | 100% | 92% | 0% | — |
| Claude Code (Claude Opus 5.5) | 99% | 94% | 100% | 100% | 0% | 9.8 |
| Ollama gemma4 (9.6 GB) | 97% | 92% | 100% | 100% | 0% | 11.9 |
| Ollama granite4.2:3b (2.2 GB) | 98% | 92% | 100% | 100% | 0% | 22.8 |
| Ollama qwen3.8:27b (19 GB) | 98% | 94% | 100% | 92% | 3% | 17.3 |

**Read with care:** the keyword check also caught every wrong answer. The wrong answers in this test set use different words from the points, so they don't yet test the case that matters most: a fluent answer that uses the right terms and gets the facts wrong. A harder set, with wrong answers that reuse each point's terms, is the next step. Until then, these numbers show that every model listed returns valid reviews and agrees with the labels; they don't separate the models' judgement.
