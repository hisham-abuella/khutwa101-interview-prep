# Run Interview Prep on your computer

This edition of Interview Prep runs from this folder and supports an optional AI interviewer.

## 1. Start it

Needs Python 3.10 or newer. Nothing to install for the app itself.

```bash
git clone https://github.com/hisham-abuella/khutwa101-interview-prep
cd khutwa101-interview-prep
python3 tools/fetch_vendor.py      # once: Transformers.js from npm, SHA-256 checked
python3 server/serve.py --open
```

It prints `http://127.0.0.1:8101/interview-prep/` (with `--open` it opens it for you). Any tab on that address can use the AI interviewer and code runs, also after the server restarts. Arabic and Egyptian pages: `/ar/interview-prep/` and `/eg/interview-prep/` in the same tab.

### Choose a session

**Quick practice** starts five questions for the selected role and level. **Topic practice** focuses on one subject across levels. These sessions, the daily challenge and saved-question drills use browser grading.

**Personalized interview** lets you add a CV or job post. In **Get ready**, choose practice for feedback after each answer or a timed mock interview for feedback at the end. General mock interviews can adjust the next question’s difficulty within its topic. Mock interviews use browser grading and leave reported questions ungraded.

Use **Enter** to send a chat reply, **Shift + Enter** for a new line and **Ctrl / Cmd + Enter** to finish the whole answer. **Alt + 1 / 2 / 3** switches between chat, whiteboard and code. Pause keeps the interview open in this tab. Leaving or reloading the page can discard work.

The report averages graded questions equally. Skips count as zero. The browser keeps saved question IDs and up to 50 recent role scores with missed question IDs. **Clear local scores** clears this history for every role.

## 2. Add an AI interviewer

Pick one (`docs/ai-models.md` helps you choose):

| You have | Command |
|---|---|
| Claude Code, signed in | `python3 server/serve.py --ai claude-code --open` |
| A Claude Console account | `pip install anthropic`, then `ant auth login` (or set `ANTHROPIC_API_KEY`), then `python3 server/serve.py --ai anthropic --open` |
| Ollama | `ollama pull <model>`, then `python3 server/serve.py --ai ollama:<model> --open` |
| LM Studio or llama.cpp server | `--ai lmstudio:<model>` or `--ai llamacpp` |
| An OpenAI, Gemini, OpenRouter, Groq or Mistral key | set `OPENAI_API_KEY` (and so on), then `--ai openai:<model>` |
| Any other OpenAI-compatible server | `--ai custom:<model> --base-url http://127.0.0.1:8000/v1 --key-env MY_KEY` |
| Any agent or AI command-line tool (OpenCode, a Codex or Gemini CLI, your own script) | `--ai agent --agent-cmd "<command>"`: the command gets the prompt on stdin, as a file via `{prompt_file}`, or as an argument via `{prompt}` (visible to other users in the process list, so prefer the first two), and prints the reply. Add `--vision` if it can open image files. |

**Privacy:** a local model (Ollama, LM Studio, llama.cpp) or no AI keeps everything on your computer. With Claude, an agent or any online model, your answer, code and whiteboard go to that provider. Use a local model when that matters, for example with an employer's material.

**Agents:** the agent runs with its own sign-in and its own tool permissions, in a throwaway folder. Give it a print-only mode that cannot edit files or run commands where its CLI has one, because the prompt holds your answer and code. Try it first with `python3 server/bench.py --ai agent --agent-cmd "…" --limit 2`.

With no `--ai`, the server picks Claude when it finds a sign-in or Claude Code, and otherwise runs the app alone.

In **Personalized interview**, select **Practice** in step 3, open **Settings & AI** and tick **AI interviewer**. The card lists exactly what is sent and where: your answer, your code, and your whiteboard (the image only when the model can read images; otherwise the block diagram as text). Your CV and job post stay in the browser.

## What the AI interviewer adds

After each answer:
- **Correctness.** It judges the points by meaning, and catches a fluent answer that is confidently wrong, which the in-browser model cannot do.
- **Your work.** It reads your whiteboard and your code, names your mistakes and gives the right fact for each.
- **A follow-up.** It asks one follow-up question, as an interviewer would.
- **Discussion.** You can chat about the answer, ask for a hint or a worked example, and send code it suggests to your code pad.
- **Your PDF.** The PDF report includes its feedback and the chat.

## Run code from the code pad

- **In the browser:** JavaScript and an Octave subset (vectors, `fft`, `filter`, `conv`, `plot`…) always run, with nothing sent anywhere. JavaScript runs in a throwaway worker with no network or storage, stopped after 5 s.
- **On your computer:** `--allow-run` also runs **Python**, and **real GNU Octave** when it is installed (`brew install octave`, `apt install octave`, or octave.org).
  - **On macOS it runs in a sandbox:**
    - no network or local sockets;
    - no reading your home folder or other drives, and no writing outside its own throwaway folder;
    - no starting other programs, no messages to apps, no signals to other processes, no reading terminals.
    - It stops after 15 s or above 2 GB of memory, and its output is capped at about 50 MB.
  - **Elsewhere there is no sandbox,** so it also needs `--allow-run-unsandboxed`. The code then has your full access, so leave it off.
  - **Code suggested by the AI** needs a second press of Run.
  - **What is not blocked:** code can still read other programs' environment settings, but has no way to send them off the computer except its own output. Don't keep API keys in the environment of the shell that starts the app; use `ant auth login` or a key file.

## Safety

- The server listens on 127.0.0.1 only, and refuses other Host names (a guard against DNS rebinding).
- Every API call needs a token. The server writes it into the app's page only when your browser opens
  that page itself, so neither another website nor code you run in the code pad can get it. It is kept
  in `~/.config/khutwa101-interview-prep/token` so open tabs keep working after a restart;
  `--new-token` replaces it. Other programs running on this computer can still reach the server and
  read the page, so use `--allow-run` (code runs) only on a computer you do not share.
- No account, no tracking: the website's page counter is removed from the local copy.

## Troubleshooting

- **"No AI model"**: run `python3 server/serve.py --ai <provider>` and read the reason it prints.
- **Ollama is slow or runs out of memory:** pick a smaller model (`docs/local-models.md`). The server sends a modest context size and unloads the model on exit.
- **Port in use:** add `--port 8102`.
