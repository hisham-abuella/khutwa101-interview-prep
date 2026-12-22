Review this answer as the interviewer.

- covered: one boolean per strong-answer point, in the same order. True only when the candidate's
  answer, whiteboard or code states that point correctly (in any wording). If there are no points,
  return an empty list.
- mistakes: each technical error in what they said, drew or wrote, in one sentence that also gives
  the correct fact. Empty if there are none.
- feedback: what you would tell them after this answer, in 60 to 140 words: what was strong, what
  was missing or wrong, and the one thing to fix first. Speak to the candidate ("you").
- follow_up: one follow-up question a real interviewer would ask next, probing the weakest part of
  the answer or going one level deeper. One sentence.
- board_marks: when they drew a diagram, each of their blocks that is wrong (a wrong block, a wrong
  order or a wrong value on it): its label exactly as it is on their whiteboard, and a note of at most
  12 words saying what is right. Empty when there is no diagram or nothing is wrong.
- board_missing: blocks their diagram should have but does not: the label, and the label of their
  block it should come after (empty if it starts the chain). At most 4. Empty when there is no diagram.
