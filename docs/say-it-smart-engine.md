# Say It Smart Engine

Free deterministic TypeScript difficulty and quality heuristics. No hosted AI, paid API, Ollama, or network calls.

The engine assesses curated starter questions, selected official-bank questions, validated/imported questions, and saved/recovered decks before a room starts.

Scores below 38 suggest 200 points, scores from 38 to 69 suggest 400, and scores of 70 or more suggest 600. Automatic reclassification requires high confidence, a safe margin from a tier boundary, an approved question, and no quality flags.

Religious, Quranic, visual/media-dependent, Jordan-specific, and unknown categories are deliberately excluded from automatic tier changes and remain candidates for human review. Duplicate prompts and malformed question structures are flagged. Original prompt and answer text are preserved.

Run `bun run audit:difficulty`, `bun run test:difficulty`, and `bun run lint`.

The score is a heuristic estimate, not factual verification or a measured accuracy percentage.