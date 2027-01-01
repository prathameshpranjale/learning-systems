# How to write and review the plain-words briefs

Each lesson opens with a brief. The reader is a beginner who may not know English well. After one minute they must be able to say what the lesson is about, and why anybody needs it. The full lesson below keeps every detail, so a brief never tries to be complete.

## The format
One file per topic, `briefs/<topic id>.md`. Mock interviews have no brief.

```
@@ 2 | Exact title of the lesson
Simple: Two to six short sentences, 15 to 60 words.
Like: Title of the picture story
- pictures | What you see in everyday life | What it really is
- pictures | ... | ...
Breaks: Where the comparison stops being true. Optional.
Remember:
- First point
- Second point
- Third point
Quiz: 1, 6
```

**Simple.** What problem exists, and what this thing does about it. No word that the reader cannot know. If one technical word is needed, explain it in the same sentence. Do not repeat the title, and do not begin with "This lesson".

**Like.** A story of 2 to 4 frames from everyday life, with one clear situation that goes on from frame to frame: something is needed, something goes wrong, something solves it. Each part of the story stands for one part of the mechanism. The third field names the real thing, in few words. Each topic needs many different situations: never the same one twice. If no honest comparison exists (a coding round, a list of commands, a worked calculation), show the real thing itself in small steps and leave out the third field.

**Pictures.** Names from `tools/pics.js`, separated by spaces. `>` is an arrow. A mark after a name: `*` important, `!` wrong or lost, `~` faint or waiting. `=text` adds a short label, `_` is a space: `server*=new file-text!=lost`. The row must show what the sentence says: who acts, on what, and what changes. Width: about 5 pictures with 2 frames, 4 without an arrow (3 with an arrow and labels) with 3 frames, 3 or fewer with 4 frames. The check tells you when a row is too wide.

**Breaks.** Write it when the comparison could teach something wrong.

**Remember.** Exactly three points, at most 150 characters each. Each is a full sentence that helps in real work or in an interview: a rule, a reason, a warning. Not a title.

**Quiz.** One to three numbers of existing questions that this lesson really answers, or `none`. Each question may be used once per topic. Spread them well.

## Rules
- Every fact comes from the lesson. Add no new number, name or claim. Simple must still be true: leave something out, but never say something false.
- Short sentences. Everyday words. Active voice. No dashes as punctuation, no "simply", "just", "basically", no exclamation marks.
- The one or two main terms of the title are explained in the brief, in a few words.
- A technical word in Remember, Breaks or the third field is explained there, or in an earlier brief of the same topic.
- One idea per sentence. Say who does what.
- People in stories are "a cook", "your friend", "the clerk", never he or she by guess.
- Limits: title 60 characters, frame text 110, real meaning 110, Breaks 220.

## Commands
- `node tools/build.js --quiz dns` lists the lesson numbers, titles and quiz questions of a topic.
- `node tools/build.js --brief dns` checks the file. It needs a brief for every lesson except mock interviews.

## The review
Read as the beginner first, and only then as the expert. For each lesson ask:
1. Could a beginner explain the idea to a friend after reading only the brief? Which word stopped them?
2. Does the story carry the mechanism, or is it only decoration? Do the pictures show what the sentence says?
3. Is anything false, also in the simple version? Compare with the lesson.
4. Do the three points help, or do they repeat the title? Is each one still true when you read it without the lesson, with its condition?
5. Does the lesson really answer the chosen quiz questions?

Fix what fails, run the check, and read the changed parts once more. Stop when a full pass finds nothing important.
