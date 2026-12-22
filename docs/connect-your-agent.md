# Connect your own AI agent

Run mock interviews inside the agent you already use, through **MCP** (the Model Context Protocol). `server/mcp_server.py` is a small local MCP server. It reads the question bank in this folder, keeps the points hidden until an answer is in, records the agent's grading and saves the report. Standard library only; it makes no network requests.

Your agent does the judging, so your answers go to whatever model that agent uses. For the most privacy, use an agent that runs a local model.

## Set it up

Clone this repository, then add the server to your agent. Use the full path to `server/mcp_server.py` on your computer.

**Claude Code**

```bash
claude mcp add khutwa101-interview-prep -- python3 /path/to/khutwa101-interview-prep/server/mcp_server.py
```
Installed as a plugin, it is added for you.

**Claude Desktop**: Settings → Developer → Edit Config, then add:

```json
{
  "mcpServers": {
    "khutwa101-interview-prep": {
      "command": "python3",
      "args": ["/path/to/khutwa101-interview-prep/server/mcp_server.py"]
    }
  }
}
```
Restart Claude Desktop. On Windows, use `python` and a path like `C:\\Users\\you\\khutwa101-interview-prep\\server\\mcp_server.py`.

**Any other MCP client** that starts local (stdio) servers, such as Cursor and other coding agents: add a server with the command `python3` and the argument `/path/to/khutwa101-interview-prep/server/mcp_server.py`, in the same JSON shape, wherever that agent keeps its MCP settings.

Add `--out <folder>` after the path to choose where reports are saved (default: `Khutwa101-interviews` in your home folder).

## Use it

Ask your agent for a mock interview, for example "Give me a mock interview for an RF systems engineer, L2, 3 questions", or pick the **mock_interview** prompt if your agent lists prompts.

| Tool | What it does |
|---|---|
| `list_roles`, `list_topics` | the roles and topics in the bank |
| `pick_questions` | picks questions for a role, level, topics or a job post, without their points |
| `search_questions`, `get_question` | finds a question; one question by id |
| `submit_answer` | records the answer, then gives the agent the strong-answer points and lesson links |
| `record_grade` | records the agent's grading; returns the running score |
| `get_exercise`, `submit_exercise` | a question's diagram and coding exercises, when it has them |
| `save_report` | writes the interview as HTML, and as PDF when Chrome, Edge or Chromium is installed |
| `new_interview` | starts over |
| `read_app` | what you are doing in the open web app: the question, your chat messages, your code, and your whiteboard as blocks and arrows (and as a picture with `image`) |
| `draw_on_board` | draws on the agent's own layer of your whiteboard: suggested blocks and arrows (purple, dashed), red circles with a note on blocks that are wrong, notes |
| `say_in_chat` | writes in the app's chat as the interviewer |

### Work together in the web app

Start the app (`python3 server/serve.py --open`) and open an interview. Then ask your agent, for example,
"look at my whiteboard and tell me what's wrong", or "sketch an OFDM receiver and I'll fix it". The agent
reads the board with `read_app`, and answers on the board and in the chat.

- What the agent draws goes on its **own layer**, never into your drawing. The bar above the board shows it:
  **Hide** or **Show** it, **Use its suggestions** to copy its blocks and arrows into your drawing (one undo
  takes them out again), or **Clear** it.
- The AI interviewer in the app does the same in its review: after you submit, it circles your wrong blocks
  and adds the missing ones as suggestions.
- The page and the agent meet through the local server on 127.0.0.1, with the key in
  `~/.config/khutwa101-interview-prep/token`; nothing leaves your computer for this, apart from what your
  agent itself sends to its model. Any program you run can read that key, so use this on your own computer.

A job post or CV passed to `pick_questions` is used only to rank questions on your computer. Pass the skills, not names or contact details.
