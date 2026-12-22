# Ideas to consider

Collected 2026-12-21 from six points of view: a new graduate, a senior engineer changing roles, a technical
interviewer, a recruiter, the owner of an engineering company and a startup founder. Nothing here is built yet.

## Rules every idea must keep

This is a **practice tool only. No hiring is done with it**, and nothing may turn it into one.
- No recordings. Speech becomes text in the browser; the audio is thrown away.
- No hire or no-hire score, no pass or fail for a job, no ranking of people.
- No accent, voice or face analysis.
- No company names: no company tracks, no company-tagged questions, no "interview at X" greetings.
- Practice stays free and works without signing in. Only the AI features need sign-in on the website.
- Answers stay on the learner's device unless they choose otherwise, each time, and they can see where they go.

Ideas below were reworded to fit these rules where needed; the change is noted.

## 1. Trust in the grading (asked by 3 of 6)
- **Show the evidence.** Each AI mark lists the strong-answer points it checked, which matched, and which model graded. *Small* (the points are already shown).
- **Dispute a mark.** "I think this is right": the AI looks again with the learner's reason, or the learner overrides it. *Small.*

## 2. Where the data goes (asked by 4 of 6)
- **An always-visible label:** "AI on this computer" or "AI in the cloud: OpenRouter / Anthropic", and what is sent (answer text, whiteboard image, code). *Small.*
- **Cloud AI off by default for a self-hosted copy**, with a setting an organisation can lock off. *Small.*
- **Cost before you start:** with OpenRouter, the key's limit and what is left (the status line exists), plus a rough cost per question. *Small.*

## 3. Remember what you got wrong (asked by 2 of 6)
- **Spaced review:** missed questions come back after 1, 3 and 7 days with the lesson link, stored on the device. *Small.*
- **"Rusty theory" queue:** ten minutes a night, with a "derive it on the whiteboard" option. *Small to medium.*

## 4. Practise the hard parts of an interview
- **Derivation checkpoints:** write a derivation step by step; the AI stops you at the first wrong step, as an interviewer would. *Medium.*
- **System-design rounds by stage:** requirements → block diagram → numbers → failure modes, each graded. *Large.*
- **Tradeoff drill:** short "A or B?" prompts, scored on whether you recommended something, gave a number, said when the answer flips and named the cost; flags answers over 90 seconds. *Medium.*
- **Behavioral stories (STAR):** write your stories once and practise with them. Stored on the device only, with an NDA warning, and never sent to a cloud AI unless you choose so for that session. *Medium.*
- **Say it in English under time:** answer in Arabic first for the concept, then in English in 60 seconds; flags filler words and missing terms. Audio stays in the browser. *Medium.*
- **Follow-up ladders:** three harder follow-ups per question, so memorised answers are found out in practice. Start with the 200 most used questions. *Medium.*

## 5. Tracks and packs (no company names)
- **Role and topic tracks** in place of company tracks (the student's idea, changed): "L1 PHY, first job", "RF systems from firmware". *Medium.*
- **Firmware to RF bridge track:** link budgets, noise figure, PA and EVM, DPD, phase noise, starting from what a baseband engineer knows. *Medium.*
- **Your own question packs:** a study group, university or training team loads its own questions from a local file; nothing goes to Khutwa101. *Medium.*
- **Practice labs with your own numbers:** small offline DSP labs (e.g. estimate the CFO from this capture) with numbers that change each time and a checker you run yourself. For practice, not take-home tests for candidates (the founder's idea, changed). *Medium.*
- **Sponsored free tracks:** an organisation writes or funds a general topic track, credited as a contributor, free for all. No hiring links. *Small.*

## 6. Practising with other people
- **Practice partner mode:** a friend or mentor plays the interviewer with a ready question kit, rubric, follow-ups and a fresh set of numbers with its answer key and common wrong answers. For mock interviews between people, not real interviews (the interviewer's idea, changed). *Small to medium.*
- **Mentor calibration:** mentors grade the same made-up sample answers and see where they differ, so feedback to learners is consistent. Made-up answers only. *Small to medium.*
- **Shareable practice link:** a set of role, level and topics in a link, for a study group or a course. No tracking. *Small.*
- **Study groups:** a group code; the organiser sees only the group's topic totals, never one person's results. Opt-in, leave any time. Needs the website sign-in. *Medium.*
- **Mentor feedback helper:** during a mock interview the mentor ticks points and types notes; it drafts written feedback and flags vague phrases. Local model by default; no audio. *Medium.*
- **Silent helper through the agent tools:** suggests the next follow-up to a mentor running a mock interview; it never scores. *Small to medium.*

## 7. Access
- **Accessibility modes:** longer timers, text only, captions, slower voice, Arabic first. Settings stay on the device. *Small to medium.*
- **Lite mode:** no in-browser models or mascot animation, for slow laptops and small data plans; downloadable question packs. *Small.*
- **Fully offline bundle:** app, questions and a local AI in one package for networks without internet. *Small to medium* (the local server and Ollama exist).
- **Your own summary:** export the topics you practised and your notes, without scores or recordings, for yourself. *Small* (the PDF report exists).

## Left out, because they break the rules
- Company tracks and company-written "our interview" pages (company names).
- Interview kits, calibration and feedback tools for real interviews, take-home tests for candidates, a team skill map for managers, and a live helper during real interviews (hiring use).
- Any dashboard where an employer sees a person's results (hiring use, privacy).

## Suggested first batch
All small, using what exists: show the evidence and dispute a mark; the where-the-data-goes label; spaced review; practice partner mode; the shareable practice link; lite mode.
