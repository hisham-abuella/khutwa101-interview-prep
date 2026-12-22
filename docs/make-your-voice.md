# Make your own interviewer voice

The app plays pre-recorded MP3 clips. Nothing is synthesised at run time, so any voice tool works, and the browser never needs a voice model. The Khutwa101 clips are the owner's cloned voice: they are **not** under the open licences and must not be used to clone his voice (see `audio/LICENSE.md`). Record your own:

## 1. List what to record

Every clip has a stable key, and its file lives at `audio/interview/<key>.mp3`:

| Key | Text from | Count |
|---|---|---|
| `questions/<id>.en` | `data/questions.json` → `q` | 1,407 |
| `lines/<id>.en` | `data/lines.json` (greetings, acknowledgements, thinking sounds, transitions) | 187 |
| `names/<slug>.ar` | "أهلاً يا <name>" (`data/names.json`) | 200 |

You can record only the lines and leave the questions out. A question without a clip is shown on screen and not spoken.

## 2. Pick a voice model

| Option | Good for | Notes |
|---|---|---|
| **Kokoro** (local, Apache-2.0) | a clear preset voice, fast, English | no cloning, no Arabic |
| **Chatterbox** (local, MIT) | cloning your own voice from 10–30 s of speech; speaks Arabic | through Voicebox |
| **Fish Audio S2-Pro** (local) | the most natural clone; follows delivery tags such as `[warmly]` or `[thoughtful]` | **non-commercial licence**; softens Arabic emphatic letters |
| **ElevenLabs** (online, paid) | the best Arabic and Egyptian Arabic; instant cloning | costs credits; check your plan's terms before you publish |

[Voicebox](https://github.com/jamiepine/voicebox) (MIT) runs Kokoro, Chatterbox, Fish S2-Pro and other engines behind one local API on port 17493. Clone a voice there from a clean recording of yourself (record it yourself; no one else's voice without their consent).

## 3. Record

A clip is a POST to Voicebox's `/generate` with a profile and text, polled until done, then converted to MP3:

```bash
ffmpeg -i clip.wav -ac 1 -ar 24000 -b:a 48k audio/interview/lines/hello.en.mp3
```

Write the text for the ear: spell out numbers and symbols, hyphenate initialisms (`O-F-D-M`), and say what a formula means rather than reading its letters out.

## 4. Check every clip

Transcribe each clip back with Whisper and compare the words with the script. Record again any clip that drops words, adds words or reads a tag aloud. Then listen to a sample yourself. Run the voice model and Whisper one after the other, never both at once.

## 5. Ship

Rebuild `interview-prep/data.json` so it lists the clips that exist (`tools/sync_from_khutwa101.py` does this for the Khutwa101 copy; for your own voice, keep the keys and replace the files). Reload the app.
