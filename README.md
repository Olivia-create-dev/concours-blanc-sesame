# SESAME mock exam

A web platform that lets the Hello Prépa teaching team run a SESAME mock exam online on its own: students sit the tests from home, and every paper is marked and ranked school by school as soon as it is handed in. AI prepares the tests from the PDF files the team already produces, and nothing it outputs counts until a person has checked it.

Live demo: https://concours-blanc-sesame.vercel.app (demo accounts available on request).

## Objective

The project answers the four requirements of the case study:

1. **The team prepares a mock exam on its own, without a developer.** It creates the exam, imports the question papers and answer keys as PDF files, sets the schedule and the coefficients of each school, manages the participants (PDF list import, single addition, editing, removal, new access code), publishes the exam, enrols absent students in the make-up session and closes the exam. A checklist shows what is done and what is missing before publication, and a sticky navigation bar groups the dashboard into three stages: Preparation, Follow-up and Results.
2. **Students sit the exam online, with the same time limits as the real one.** The timer runs on the server and the paper is handed in automatically when time is up.
3. **Every student quickly knows where they stand, school by school.** Each test gets a mark out of 20 as soon as it is handed in, with an average and a rank for ESSEC, emlyon, SKEMA and NEOMA. Once the exam is closed, the answer key and the explanations become visible.
4. **AI saves the team real time, without ever silently distorting the results.** It reads question papers and answer keys, and writes the missing explanations, but nothing enters the exam without human validation.

## Prerequisites / Configuration

- Node.js 20 or later, npm
- A PostgreSQL database (hosted on Neon)
- An OpenAI API key
- A `.env.local` file at the project root with four variables:
  - `DATABASE_URL`: PostgreSQL connection string (with `sslmode=verify-full`)
  - `OPENAI_API_KEY`: OpenAI API key
  - `OPENAI_MODEL`: model used to read the PDF files
  - `SESSION_SECRET`: long random string used to sign sessions

## Installation

1. Clone the repository, then run `npm install`.
2. Create the `.env.local` file (see above).
3. Create the tables by running `db/schema.sql` on the database (for example in the Neon SQL editor).
4. Load the demo data: `node --env-file=.env.local db/seed.js`.
5. Start the application with `npm run dev`, then open http://localhost:3000.
6. Optional: simulate the papers of the other students for a finished test with `node --env-file=.env.local db/simuler-copies.js "Mathématiques"` (add `rattrapage` for the make-up session).

## Technical choices

- **Next.js (App Router, TypeScript, Tailwind CSS)**: interface and server logic in a single project, with Server Actions instead of a separate REST API.
- **PostgreSQL with hand-written SQL (`pg`)**, no ORM: every query stays readable and easy to explain. 16 tables.
- **Stateless sessions**: a signed token (`jose`) stored in an `httpOnly` cookie, valid for 12 hours. Passwords and access codes are hashed with `bcryptjs`.
- **AI: OpenAI Responses API with strict JSON output.** The text of each PDF is extracted by the code (`unpdf`), never by the AI.
- **Interface**: Hello Prépa colours, Plus Jakarta Sans font, Lucide icons.
- **Hosting**: Vercel.

## AI safeguards

1. The code extracts the text from the PDF file.
2. The AI must answer in an imposed JSON format.
3. The code checks the result: number of questions, letters A to D, duplicates, errata.
4. **Double check**: the AI answers the questions on its own, and every disagreement with the answer key is shown to the team, who decides. During development, the AI actually got question 11 of the maths test wrong: the discrepancy was flagged and settled before any mark existed.
5. For explanations, the code rejects any text that justifies a letter other than the validated answer.
6. Nothing enters the exam without human validation, every action is recorded in a log, and **the AI never computes a mark**.

## Business rules and assumptions

- Scoring: +1 for a right answer, −0.25 for a wrong one, 0 when left blank; the mark out of 20 never goes below 0.
- School average: marks weighted by the coefficients of the school. Coefficients belong to each exam and can be edited by the team.
- Ranking: students with the same average share the same rank. A student missing a mark is not ranked (as in the real SESAME, where absence is eliminating) and the team gets an alert.
- Timer: fixed end time computed by the server, with a 5-second tolerance. Right answers are never sent to the browser during a test.
- A new exam takes the tests, coefficients and schedule of the previous one, but no students.
- Publication is refused until every test has a complete question paper and answer key, the main session is in the future and in the right order, and at least one student is enrolled.
- Enrolment closes as soon as the main session has started. The make-up session uses the same papers on other time slots; it is only for students who missed tests, never to improve a mark, and the team decides who takes it.
- Access codes are shown only once: only their hashed version is stored. The team can generate a new code for an enrolled student.
- Closing: only possible after the last test of every session with enrolled students. It freezes marks and ranks and makes the answer key visible. Once closed, schedules and enrolments stay locked, even after reopening.
- Out of scope: sending emails, anti-cheating.

## Future improvements

- Import of the session schedule from a file, and a single save for all time slots.
- Different papers for the make-up session, with an AI alert when questions are too similar.
- Sending access codes and results by email.
- A progress chart for each student across mock exams.
- Changing a right answer outside the flagged discrepancies, with a double validation.
- Anti-cheating measures.

## Author

Olivia TOSSOU
