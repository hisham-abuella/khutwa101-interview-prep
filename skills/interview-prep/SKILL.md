---
name: interview-prep
description: Mock technical interviews for wireless communications, DSP, RF and embedded signal-processing roles, from Khutwa101's free bank of 1,407 questions with strong-answer points and lesson links. Use when someone wants to practise or run a mock interview for a PHY / modem / DSP / RF / radar / GNSS role, be quizzed by role, level or topic, have an answer graded, get questions that fit a job post or CV, save an interview report as PDF, run the Interview Prep web app locally with an AI interviewer (Claude, a local Ollama model or any OpenAI-compatible model), measure which AI model grades answers well, build their own interviewer mascot or voice with local models, or use the question data.
allowed-tools: Bash(python3 "${CLAUDE_SKILL_DIR}/scripts/questions.py" *), Bash(python3 ${CLAUDE_SKILL_DIR}/scripts/questions.py *), Bash(python3 "${CLAUDE_SKILL_DIR}/scripts/report.py" *), Bash(python3 ${CLAUDE_SKILL_DIR}/scripts/report.py *)
---

# Khutwa101 Interview Prep

A free mock-interview kit for wireless and DSP roles. Everything here lives in this repository, at `${CLAUDE_PLUGIN_ROOT}` (paths below are relative to it; the two scripts are in `${CLAUDE_SKILL_DIR}/scripts/` and run from any folder). For the app commands, `cd "${CLAUDE_PLUGIN_ROOT}"` first:

| Path (from the repo root, two levels up from this file) | What it is |
|---|---|
| `data/questions.json` | 1,407 questions: id, topic, level (L1 new grad, L2 engineer, L3 senior), type, roles, `q`, strong-answer points `a`, formal Arabic `ar`, Egyptian `eg`, Khutwa101 `learn` links |
| `data/topics.json`, `roles.json`, `reported.json` | topic names with lessons and labs; role names; questions reported by candidates (reworded, with sources) |
| `skills/interview-prep/scripts/questions.py` | pick, search and show questions |
| `skills/interview-prep/scripts/report.py` | a session JSON to an HTML and PDF report |
| `interview-prep/`, `server/serve.py` | the web app from khutwa101.com/interview-prep, plus a local server that adds an AI interviewer |
| `server/bench.py` | measures how well any AI model grades answers |
| `docs/` | guides: running the app, choosing an AI model, local models, your own mascot and voice |

Run scripts with `python3` from the repository root (standard library only).

## 1. Run a mock interview in this chat

0. **Chat or the app?** Before anything else, ask once where they want to practise:
   - **here in the chat**, typing answers (follow this section); or
   - **the web app** in their browser: a voiced interviewer, spoken answers, a whiteboard, a code pad and a PDF report, with an AI interviewer behind it. For the app, go to section 2 and help them start it.

   Skip the question if their message already says which, and default to the chat if they say "just start".
1. **Set it up in one message.** Ask for: role (PHY algorithms, modem firmware, DSP implementation, RF systems; `questions.py roles` lists all), level, how many questions (default 5), and, optionally, a job post or CV to match. Don't ask more than that; use sensible defaults when they say "just start".
2. **Pick the questions** with the script, not from memory, so ids, points and lessons are real:
   `python3 "${CLAUDE_SKILL_DIR}/scripts/questions.py" pick --role phy_algorithms --level L2 -n 5 --behavioral`
   Some questions come with other numbers each time: pick names them `<id>.v<n>` (for example `ofdm-001.v2`). Use that exact id with `show`, so the points you grade against match the numbers you asked; never mix in the original's numbers.
   If they ask for particular questions (by id, or "ask me about X"), find them with `search "X"` and put them first with `pick --ids id1,id2 -n 5`. In the web app they can press **Ask me this** on any card in the question bank, or open `/interview-prep/?q=id1,id2`.
   With a job post or CV, pass the file they gave: `pick --match-file <path> -n 5` (or `--match-file -` with the text on stdin). Never paste the text into the command line, where the shell could expand it; for a typed description, pass only plain keywords to `--match`. Get the points for each with `show <id>`, and **do not reveal the points before they answer**.
3. **Ask one question at a time**, as an interviewer would: the question only, then wait. If they ask for a hint, give a small nudge, not a point.
4. **Grade each answer** against the strong-answer points, judging technical correctness, not wording: a right idea in their own words covers the point; a confident wrong formula, factor or conclusion does not. Reply with: which points they covered (✓ / ○), any mistakes with the correct fact, 2–4 sentences of feedback, the one thing to fix first, and the question's Khutwa101 lesson link. Then ask **one follow-up** that probes the weakest part (they may answer or say "next").
5. **Whiteboard and code.** If they share an image (a block diagram, spectrum or derivation), read it and grade it with the answer. If they write code, check it; run it only if they ask and only with their OK.
6. **Keep a session file** as you go (`interview-session.json` in the working folder, the format in `scripts/report.py`'s header: question id, answer, covered list, feedback, mistakes, follow-up, any image paths and code).
7. **At the end** give the overall score (share of points covered), the two weakest topics with their lesson links, and offer the report:
   `python3 "${CLAUDE_SKILL_DIR}/scripts/report.py" interview-session.json` writes the HTML and, when Chrome, Edge or Chromium is installed, a PDF to keep or share.

Answers and grading are in English (the interviews for these roles are). If they ask, explain a question in Arabic using the `ar` (formal) or `eg` (Egyptian) text from `show <id> --lang ar|eg`.

## 2. Run the web app locally, with an AI interviewer

The same app as khutwa101.com/interview-prep: a voiced interviewer, questions read aloud, speech to text, grading and voice detection by small models running **in the browser** (WebAssembly), a whiteboard with block diagrams, a code pad that runs JavaScript (and Python with `--allow-run`), and a PDF report. The local server adds an AI interviewer that judges correctness, reads the whiteboard and code, asks a follow-up and talks it through.

When they choose the app, set it up for them step by step. Run the commands yourself from the repository root, and say what each one does:

1. **Check the basics.** Run `python3 --version` (3.10 or newer is needed), then `python3 tools/fetch_vendor.py`. That fetches Transformers.js once from npm and checks its SHA-256; when the file is already there it only says `ok`. The in-browser models (Whisper, Silero VAD, MiniLM) are already in `vendor/models/`, so they need no download.
2. **Choose the interviewer.** Ask one question, and say plainly that a **local model gives the most privacy**: with every other choice, the answers, code and whiteboard go to that agent's or model's provider. The choices:
   - **Claude through Claude Code** (`--ai claude-code`): no key and no download. It uses their Claude Code sign-in.
   - **Any other agent or AI command-line tool they already use** (`--ai agent --agent-cmd "<command>"`), such as OpenCode, a Codex or Gemini CLI, or their own script. The command gets the prompt on stdin, as a file path via `{prompt_file}`, or as an argument via `{prompt}`, and prints the reply. Prefer stdin or `{prompt_file}`: an argument is visible to other users of the computer in the process list. Check its `--help` for a one-shot, print-only mode, and prefer a mode that can't edit files or run commands. Add `--vision` only if it can open image files. Then try it once with `python3 server/bench.py --ai agent --agent-cmd "…" --limit 2` before relying on it.
   - **Claude API** (`--ai anthropic`): needs `pip install anthropic`, then `ant auth login` or `ANTHROPIC_API_KEY`. The user runs the login and sets any key themselves; never ask them to paste a key into the chat.
   - **A local model with Ollama** (`--ai ollama:<model>`): nothing leaves the computer. It's the best choice when privacy matters, at the cost of a download of several GB and enough memory.
   - **No AI** (`--ai off`): the app exactly as on the website, with keyword grading. Also fully private.

   Default to the agent they already use (Claude Code here), and offer the local model when they mention privacy, a CV, or an employer's material.
3. **For a local model, get it ready:**
   - Check that Ollama is installed (`command -v ollama`) and running (`ollama list`). If it is missing, point them to ollama.com, or offer `brew install ollama` on a Mac, and install only after they agree.
   - Offer a model they already have from `ollama list` first, because that needs no download.
   - Otherwise, find the computer's memory (`sysctl -n hw.memsize` on macOS, `free -g` on Linux, `systeminfo` on Windows; on a PC, GPU memory counts too) and suggest a model from the memory table in `docs/ai-models.md`. Prefer one with vision for whiteboard reading (`ollama show <model>`).
   - Tell them the download size, and run `ollama pull <model>` only after they say yes. Run it in the background and report when it is done.
   - Before starting the server, check that enough memory is free. Follow any rules their own instructions set for local models, such as a memory check or a gate script. Never run a local model beside another large one (`docs/local-models.md`, Memory).
4. **Start the server in the background**, so the chat stays free. With Claude Code's Bash tool, use `run_in_background`: `python3 server/serve.py --ai <choice> --open`. Add `--allow-run` only if they want the code pad to run Python on their computer, and say what that permits first (see `docs/run-locally.md`, Run code). Then read the server's output:
   - Give them the link it prints (`http://127.0.0.1:8101/interview-prep/`). With `--open` it is already open in their browser. Any tab on that address works, also after a restart: the page gets its key from the server.
   - If it reports "No AI model", or that a port is in use, read the reason, fix it (for example `--port 8102`) and start it again.
5. **Hand over.** Tell them to tick **AI interviewer** on the setup card (step 3, Get ready); the card shows what is sent where. Arabic and Egyptian pages are at `/ar/interview-prep/` and `/eg/interview-prep/`.
6. **Working with them in the app.** If they want you (this agent) at the board too, and the khutwa101 MCP server is connected (`docs/connect-your-agent.md`), use `read_app` (with `image: true`) to see their question, chat, code and whiteboard, `draw_on_board` to sketch or circle mistakes on your own layer of their board (it never changes their drawing), and `say_in_chat` to talk in the app. In an interview, don't draw the answer before they submit unless they ask for help.
7. **When they are done**, stop the server you started, by its task or process id. The server unloads an Ollama model on exit unless that model was loaded before it started; if it isn't unloaded, run `ollama stop <model>`.

The same steps by hand, for the README or a user who wants them:

```bash
python3 tools/fetch_vendor.py                           # once: Transformers.js from npm, SHA-256 checked
python3 server/serve.py --open                          # auto: Claude if signed in or Claude Code installed
python3 server/serve.py --ai ollama:<model> --open      # fully on this computer
python3 server/serve.py --ai anthropic --open           # Claude: run `ant auth login` first (or set ANTHROPIC_API_KEY)
```
Details, every provider and troubleshooting: `docs/run-locally.md`. Help them pick a model with `docs/ai-models.md`, and measure one with `python3 server/bench.py --ai <provider>[:<model>]` (paid online models ask before running).

## 2b. Connect another AI agent

If they want interviews inside another agent they use (Claude Desktop, Cursor or any MCP client), point them to `docs/connect-your-agent.md`. `server/mcp_server.py` is a local MCP server with the same bank: it hides the points until an answer is submitted, records the agent's grading and saves the report. As a Claude Code plugin it is already connected: its tools (`pick_questions`, `submit_answer`, `record_grade`, `save_report`, ...) can run this chat interview too.

## 3. Build their own interviewer

- **Mascot** (the face that reacts and lip-syncs): `docs/make-your-mascot.md`, three 3×3 sprite sheets drawn with a local image model or by hand.
- **Voice** (questions and lines in their own or a chosen voice): `docs/make-your-voice.md`, local text-to-speech (Kokoro, Chatterbox, Fish S2-Pro via Voicebox) or ElevenLabs, then every clip checked with Whisper.
- **Which local models for what**, with sizes and licences: `docs/local-models.md`.
Never record someone's microphone for them; they run any recording command themselves.

## 4. Use or extend the data

`docs/data.md` describes every file and how to add questions. Data is CC BY 4.0 (credit "Khutwa101 Interview Prep"); code is MIT. The Khutwa101 name, logos, the "mini Hisham" mascot and the recorded voice are not covered by those licences: see `TRADEMARKS.md` and `audio/LICENSE.md`.

## Ground rules

- **For practice only.** Never use this to screen, score or compare real candidates for a job. No recordings, no hire or no-hire verdict, no rankings of people, no judging accent, voice or face. Don't name companies as the source of a question or tie questions to a company's interviews.
- Questions, points and lesson links come from the data files, never invented. If the bank has nothing on a topic, say so and offer the closest topic.
- Be honest in grading: a generous score teaches nothing. Be kind in tone.
- Their CV and job post stay where they are: never paste them anywhere online on their behalf.
- Khutwa101 is free; never suggest a paid plan of it.
