<p align="center"><img src="assets/brand/logo.png" alt="Khutwa 101" width="220"></p>

# Khutwa101 Interview Prep

Free mock interviews for **wireless communications, DSP, RF and embedded signal-processing** roles: 1,407 curated questions with strong-answer points, 190 questions reported by candidates, and links to Khutwa101 lessons, in English with formal-Arabic and Egyptian-Arabic translations.

This is the open copy of [khutwa101.com/interview-prep](https://khutwa101.com/interview-prep/). You can use it in three ways:

| | What you get | Start with |
|---|---|---|
| **A Claude skill** | Claude runs a mock interview in chat, grades each answer against the points, asks follow-ups and saves a PDF report | `/plugin marketplace add hisham-abuella/khutwa101-interview-prep`, then `/plugin install khutwa101-interview-prep@khutwa101` and ask "mock interview me for a PHY algorithms role" |
| **The web app, on your computer** | the voiced interviewer, speech to text, whiteboard with block diagrams, code pad (JavaScript and Octave in the browser; Python with `--allow-run`), PDF report, plus an **AI interviewer** of your choice | `python3 tools/fetch_vendor.py` once, then `python3 server/serve.py --open` (see [docs/run-locally.md](docs/run-locally.md)) |
| **Your own AI agent** | mock interviews inside Claude Desktop, Claude Code, Cursor or any MCP client, with the points hidden until you answer and a saved report | add `server/mcp_server.py` as an MCP server (see [docs/connect-your-agent.md](docs/connect-your-agent.md)) |
| **The data** | the question bank as JSON, CC BY 4.0 | [docs/data.md](docs/data.md) |

## For practice only

This is a practice tool for candidates. It is not for hiring, and it must never be used to screen, score or compare real candidates.
- **No recordings.** Speech is turned into text in the browser and the audio is thrown away; nothing is recorded or uploaded.
- **No hire or no-hire scores, and no rankings** of people. Scores are points covered, for the learner's own practice.
- **No accent, voice or face analysis.** Voice detection only notices when someone starts and stops speaking.
- **No company names.** Questions are general; reported questions are reworded and say only where they were reported (the site), never which company.

## The AI interviewer, any model

The browser models (Whisper, Silero VAD, MiniLM, pdf.js) keep running on your device. The local server adds one AI model that can judge whether an answer is actually right, read your whiteboard and code, ask a follow-up and discuss it with you:

```bash
python3 server/serve.py --ai claude-code          # your Claude Code sign-in
python3 server/serve.py --ai anthropic            # Claude Opus 5.5 (ant auth login, or ANTHROPIC_API_KEY)
python3 server/serve.py --ai ollama:<model>       # fully local
python3 server/serve.py --ai openai:<model>       # or gemini, openrouter, groq, mistral, lmstudio, llamacpp, custom
```

Which model? See [docs/ai-models.md](docs/ai-models.md). Measure any model on labelled strong, partial and confidently wrong answers with `python3 server/bench.py --ai <provider>[:<model>]`.

## Make it yours

- **Your own interviewer face:** [docs/make-your-mascot.md](docs/make-your-mascot.md)
- **Your own interviewer voice:** [docs/make-your-voice.md](docs/make-your-voice.md), using local TTS (Kokoro, Chatterbox, Fish S2-Pro) or ElevenLabs
- **The local models used, and how to set them up:** [docs/local-models.md](docs/local-models.md)

## Layout

```
data/                     the question bank (JSON)
interview-prep/           the web app (same files as the website)  · local/  the AI add-on
ar/  eg/                  Arabic and Egyptian pages
audio/interview/          1,970 recorded clips (see audio/LICENSE.md)
vendor/                   browser runtimes and models (see THIRD-PARTY.md)
server/                   serve.py, ai/ (providers), prompts/, bench.py
skills/interview-prep/    the Claude skill and its scripts
tools/                    sync from Khutwa101, mascot sheet maker
```

## Licences

- **Code:** MIT ([LICENSE](LICENSE)).
- **Question data:** CC BY 4.0 ([LICENSE-DATA](LICENSE-DATA)).
- **Recorded voice:** non-commercial playback only, no voice cloning ([audio/LICENSE.md](audio/LICENSE.md)).
- **Khutwa 101 name, logos and mascot:** reserved ([TRADEMARKS.md](TRADEMARKS.md)).
- **Third-party runtimes and models:** their own licences ([THIRD-PARTY.md](THIRD-PARTY.md)).

Khutwa 101 is free and always will be.
