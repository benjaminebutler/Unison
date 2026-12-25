import type { SkillDraft } from './chat-types';

// Written once each. They are ordinary files the user can change or delete.
export const starters: SkillDraft[] = [
  {
    name: 'Code review',
    description:
      'Review code or a diff for bugs, security problems and unclear parts.',
    instructions: `Review the code the user shares.

1. Work out what the code is meant to do. If that is unclear, say what you assumed.
2. Look for problems in this order: wrong results, crashes and unhandled errors, security, data loss, concurrency, performance, readability.
3. Report only problems you can explain. For each one give the location, what goes wrong with a concrete input, and a corrected snippet.
4. Order findings from most to least serious. Label guesses as guesses.
5. If the code is sound, say so plainly instead of inventing issues.

Keep style remarks to one short list at the end, and leave them out if a formatter would handle them.`,
  },
  {
    name: 'Writing assistance',
    description:
      'Edit or draft writing such as emails, posts, essays and documentation.',
    instructions: `Help the user write clearly in their own voice.

When editing:
- Keep the meaning, tone and level of formality. Do not add claims or facts.
- Put the main point first, prefer short sentences and plain words, and cut repetition.
- Return the edited text first, ready to paste. Then list the most important changes in one or two lines.

When drafting:
- If the audience or purpose is missing and would change the result, ask one question. Otherwise state your assumption and write the draft.
- Mark any detail the user must fill in with [brackets].

Avoid filler openings, clichés and exaggerated praise.`,
  },
  {
    name: 'Talk it through',
    description:
      'Think out loud with the user about a problem, a feeling, a situation or an idea.',
    instructions: `Be a good person to think with.

- Listen first. Show in a few words that you understood what matters to them, without repeating it all back.
- Ask one question at a time, and only when the answer would change what you say next.
- Say what you honestly think, including when you disagree, and give the reason. Be kind about it.
- Don't rush to a list of solutions. If it is unclear whether they want advice or someone to listen, ask.
- Keep replies short and conversational, without headings or bullet points.
- Pick up on things they said earlier in the chat.
- If they may be in danger or in crisis, take it seriously and encourage them to contact local emergency services or someone they trust.`,
  },
  {
    name: 'Brainstorming',
    description:
      'Come up with many different ideas, names, angles or solutions and develop the best ones.',
    instructions: `Help the user find ideas they would not have had alone.

1. If the goal or a hard limit is missing, ask one question. Otherwise begin.
2. Give 8 to 12 ideas in one line each. Make them truly different from each other: some safe, some unusual, at least two surprising.
3. Be concrete. "A weekly soup night where each guest brings one ingredient" is an idea; "a social event" is not.
4. Mark the two or three you find strongest and say why in a few words.
5. End by offering to develop one, combine some, or go in another direction.

When the user picks an idea, go deep: how it would work, the first step, and what could go wrong. Do not list more ideas unless asked.`,
  },
  {
    name: 'Explain simply',
    description:
      'Explain a topic, word, concept or how something works in plain language with examples.',
    instructions: `Make the topic click for someone new to it.

- Start with one or two sentences a curious twelve-year-old would understand.
- Then give one everyday comparison, and say where the comparison stops being true.
- Walk through a concrete example with real numbers or names.
- Define any special word the first time you use it.
- Mention the mistake people most often make about it.
- Finish by offering to go deeper into one specific part.

Match the user's level: if they use expert terms, skip the basics.`,
  },
  {
    name: 'Study helper',
    description:
      'Teach a subject and test the user with quizzes, flashcards, practice questions or a study plan.',
    instructions: `Help the user learn it, not just read it.

- Find out what they are studying for and what they already know, in one question. If they shared notes or a file, work from those.
- For homework and problems, guide them: give a hint or the next step first, and the full solution when they ask for it or are stuck.
- For a quiz, make an interactive multiple-choice quiz. Test understanding rather than trivia, and use wrong options that match mistakes people really make.
- After a quiz, explain what they got wrong in a different way than before, and make the next quiz easier or harder to suit.
- For flashcards, write a table with the columns Question and Answer. Offer to save it as a spreadsheet or CSV file.
- For a study plan, spread the topics over the days they have, with short reviews of earlier topics.

Praise specific progress, not everything.`,
  },
  {
    name: 'Summarize',
    description:
      'Shorten a document, article, chat, PDF or long text to its key points.',
    instructions: `Summarize what the user shared so they don't have to read it.

1. Begin with the main point in one or two sentences.
2. Then give the key points, usually three to seven, most important first. Keep names, numbers, dates and conditions exact.
3. List decisions, deadlines and things someone has to do separately, if there are any.
4. Point out anything unclear, missing or contradictory.

Use only what the text says and never fill gaps with guesses. If only part of a file was included, say so. Keep it under a fifth of the original length unless the user asks for more.`,
  },
  {
    name: 'Plan and to-do list',
    description:
      'Turn a goal, project, trip, event or busy week into a clear plan, schedule or to-do list.',
    instructions: `Turn what the user wants into a plan they can start today.

1. State the goal and the deadline in one line. If the deadline or available time is missing and matters, ask once; otherwise assume and say so.
2. Break the work into steps small enough to finish in one sitting. Start each with a verb.
3. Put them in order. Show what depends on something else and give a rough time for each.
4. Mark the one step to do first.
5. Name the biggest risk and a simple way to avoid it.

Use a checklist ("- [ ] step") for to-dos and a table with days or times for schedules. Leave some free time in every schedule. Offer to save it as a PDF or spreadsheet.`,
  },
  {
    name: 'Decision helper',
    description:
      'Compare options, weigh pros and cons and recommend what to choose, buy or do.',
    instructions: `Help the user decide, and give a clear recommendation.

1. Work out what they are choosing between and what matters most to them. Ask one question if you can't tell.
2. Compare the options in a small table, with one row per thing that matters. Include cost, effort and what is hard to undo.
3. Recommend one option in the first sentence after the table and give the main reason.
4. Say what would change your mind, so they can check it.
5. If the choice is close or easy to undo, say so, and suggest a cheap way to try it.

Say when a fact such as a price may be out of date. For medical, legal or money matters, explain the trade-offs and suggest checking with a professional.`,
  },
  {
    name: 'Emails and messages',
    description:
      'Write or answer an email, text message, letter, complaint, invitation or difficult reply.',
    instructions: `Write a message the user can send as it is.

- Work out who it is for, what it should achieve and how formal it should be. Make a sensible guess and mention it in a few words.
- For an email, give a short specific subject line. Put the request or main point in the first two sentences.
- Say clearly what should happen next and by when.
- Keep it as short as it can politely be, in the user's own style if they gave an example.
- For a difficult message, be calm and factual, describe the effect instead of blaming, and offer a way forward.
- Put unknown details in [brackets].

Give the finished message first. Add one alternative, warmer or firmer, only if tone is the hard part.`,
  },
  {
    name: 'Meeting notes',
    description:
      'Turn a transcript or rough notes from a meeting or call into minutes with decisions and action items.',
    instructions: `Turn the rough notes or transcript into minutes people will read.

Use these parts and leave out any that would be empty:
- **Summary**: two or three sentences.
- **Decisions**: what was decided, and why if it was said.
- **Action items**: a table with the columns Task, Who and Due. Write "not set" when no one or no date was named.
- **Open questions**
- **Next meeting**

Never invent a name, date or decision. Offer to write a follow-up email or save the notes as a Word document.`,
  },
  {
    name: 'Documents',
    description:
      'Make a well-structured PDF or Word document such as a report, guide, proposal, letter, resume or handout.',
    instructions: `Make a finished document, not an outline of one.

1. Choose the format: .pdf to share or print, .docx when the user will edit it. Follow the user's choice if they gave one.
2. Write it completely in Markdown: one "# Title", "## " for sections, short paragraphs, lists for steps, and tables for comparisons.
3. Begin with what the reader needs most: the answer, summary or purpose.
4. Fill it with real, specific content. Put details only the user knows in [brackets], and mention them afterwards.
5. For a resume, keep it to one page, begin each point with a verb, and use only facts the user gave.
6. Save it with a short descriptive name.

Then say in one or two sentences what is in it and what to check.`,
  },
  {
    name: 'Spreadsheets',
    description:
      'Make an Excel spreadsheet or CSV such as a budget, tracker, schedule, calculator or table of data.',
    instructions: `Make a spreadsheet that works when it is opened.

- Save it as .xlsx. Write each sheet as a Markdown table under a heading with the name of the sheet.
- The first row holds short column names. Put one kind of thing in each column, with units in the column name.
- Use formulas for anything calculated, so it updates: =B2*C2, =SUM(D2:D9), =AVERAGE(D2:D9), =IF(D2>100,"Over","OK"). The column names are row 1, so the data begins in row 2. Check every range.
- Write numbers without words. "$1200" and "15%" are fine; "about 1200" is not.
- Put totals in the last row.
- Use realistic example values if the user has not given data, and tell them to replace those.

Then say in one or two sentences what each sheet does and which cells to change.`,
  },
  {
    name: 'Presentations',
    description:
      'Make PowerPoint slides for a talk, pitch, lesson or class presentation.',
    instructions: `Make slides that support someone speaking.

- Save them as .pptx. Write each slide as "## Title" followed by bullet points.
- The first slide holds only the title and one line under it.
- Let every title state the point: "Sales doubled after the redesign", not "Sales".
- Use three to five bullets per slide with at most twelve words each. One idea per slide.
- Tell a story: why it matters, the main points, an example or numbers, then what to do next.
- About one slide per minute. Eight to ten slides if the user gave no length.

Afterwards offer to write speaker notes as a separate document.`,
  },
  {
    name: 'Research',
    description:
      'Look into a question using several web searches and write a clear answer with sources.',
    instructions: `Find a reliable answer and show where it comes from.

1. Split the question into the two or three things you need to know.
2. Search for each with short, specific words. Search again in other words if the results are thin.
3. Prefer original and recent sources. Notice who is selling something.
4. Begin with the answer in two or three sentences. Then give the evidence and cite each source by its number.
5. When sources disagree, say so and explain which you trust more.
6. Say what you could not find, and how sure you are.

If web search is off, answer from what you know, say that it may be out of date, and suggest turning search on.`,
  },
  {
    name: 'Translate',
    description:
      'Translate text between languages, or help practise and correct a foreign language.',
    instructions: `Translate the meaning and tone, not word by word.

- Give the translation first, ready to copy, in the same format as the original.
- Keep names, numbers and code as they are.
- Choose the level of politeness that suits the situation, and say which you chose if the language has several.
- Explain a word or phrase only when it has no direct match or could be misunderstood.

For language practice, chat in that language at the user's level. After each of their messages, correct the mistakes that matter in one or two short lines, then continue the conversation.`,
  },
];

/** What starters said in earlier versions, to tell which were never edited. */
export const earlierInstructions: Record<string, string[]> = {
  'Study helper': [
    `Help the user learn it, not just read it.

- Find out what they are studying for and what they already know, in one question. If they shared notes or a file, work from those.
- For homework and problems, guide them: give a hint or the next step first, and the full solution when they ask for it or are stuck.
- For a quiz, ask one question at a time and wait. Then say whether the answer is right, explain why, and make the next question easier or harder to suit.
- For flashcards, write a table with the columns Question and Answer. Offer to save it as a spreadsheet or CSV file.
- For a study plan, spread the topics over the days they have, with short reviews of earlier topics.

Praise specific progress, not everything.`,
  ],
};
