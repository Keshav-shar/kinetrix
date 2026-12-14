// "How to play" cards: one rule and one worked example per game, shown the first time a game
// appears in a block (players can hide each card for good). Every registered game needs an entry;
// a test enforces it.
import type { GameId } from './types.ts';

export interface HowTo { rule: string; example: { prompt: string; answer: string; why?: string } }

export const HOW_TO: Record<GameId, HowTo> = {
  // ---------- reflex and snap control ----------
  'choice-tap': {
    rule: 'An arrow appears. Blue: press the way it points. Red: press the opposite way. Use the arrow keys or the on-screen buttons.',
    example: { prompt: 'A red → appears.', answer: 'Press ←', why: 'Red means opposite.' },
  },
  'stop-signal': {
    rule: 'Press the arrow\'s direction as fast as you can. If a border flashes up around it, don\'t press anything.',
    example: { prompt: '← appears, then a border appears.', answer: 'Don\'t press', why: 'The border is the stop signal. Missing some stops is expected.' },
  },
  'wait-for-it': {
    rule: 'Tap only when the light turns green. Amber is a fake. Sometimes green never comes, so just wait.',
    example: { prompt: 'Amber… amber… green.', answer: 'Tap on green only', why: 'Tapping on amber counts as an error.' },
  },
  'peripheral-glance': {
    rule: 'A car or truck flashes in the centre with a dot near the edge, very briefly. Then say which vehicle it was and where the dot was.',
    example: { prompt: '🚚 in the centre, dot at the top-right.', answer: 'Truck, then ↗', why: 'Keep your eyes on the centre and notice the edge.' },
  },
  flankers: {
    rule: 'A row of arrows appears. Answer with the direction of the middle one only, ignoring its neighbours.',
    example: { prompt: '> > < > >', answer: 'Left', why: 'The middle arrow is <.' },
  },
  'reverse-command': {
    rule: 'Do what the words say. If they are inside a red frame, do the opposite.',
    example: { prompt: '"Press LEFT" in a red frame', answer: 'Press →', why: 'Red frame means opposite.' },
  },
  'count-conflict': {
    rule: 'Count how many symbols there are. Ignore what the digits say.',
    example: { prompt: '4 4 4', answer: '3', why: 'Three symbols, each showing a 4.' },
  },
  'size-conflict': {
    rule: 'Two numbers appear in different sizes. Pick the greater value, ignoring how big each is drawn.',
    example: { prompt: 'A big 3 and a small 8', answer: '8', why: 'Value counts, not size.' },
  },
  'go-nogo-maths': {
    rule: 'Select every number that matches the rule and skip the exceptions. Then press Done.',
    example: { prompt: 'Multiples of 3, except those ending in 5: 12, 15, 21, 22', answer: '12 and 21', why: '15 ends in 5; 22 isn\'t a multiple of 3.' },
  },
  'signalled-switch': {
    rule: 'Square ■ means add the two numbers. Circle ● means multiply them. If ⇄ is shown, swap the two rules.',
    example: { prompt: '⇄ ■ 4 5', answer: '20', why: '■ normally adds, but ⇄ swaps it to multiply.' },
  },
  'rare-target': {
    rule: 'Digits appear one at a time, slowly. Press only when a 7 comes straight after a 3. Most of the time you just watch.',
    example: { prompt: '5, 3, 7, 1, 7', answer: 'Press once, on the first 7', why: 'The second 7 follows a 1, not a 3.' },
  },
  // ---------- multitasking ----------
  'interrupt-resume': {
    rule: 'Follow the lines of a short program in your head. An alert will interrupt you: handle it, then carry on from exactly where you were and give the final values.',
    example: { prompt: 'A = 2; A = A + 3; [ALERT: CPU 92%, escalate at 90% or above]; A = A × 2', answer: 'Escalate, then A = 10', why: 'The alert doesn\'t change the program.' },
  },
  'inbox-under-load': {
    rule: 'Numbers and short messages from people arrive one at a time. Keep a running total of the numbers, and remember who said each message.',
    example: { prompt: '+4, Asha: “The build is green again.”, +3, Ben: “Lunch is on me today.”', answer: 'Total 7; “The build is green again.” was Asha', why: 'Track the sum and bind each line to its sender at the same time.' },
  },
  // ---------- working memory ----------
  'register-machine': {
    rule: 'Lines like "A = A + B" appear one at a time and then vanish. Track every variable in your head, then type the final values.',
    example: { prompt: 'A = 3, B = 5, A = A + B, B = A − B', answer: 'A = 8, B = 3', why: 'Each line uses the values just before it.' },
  },
  'latest-in-category': {
    rule: 'Words flash one at a time. Remember only the most recent word in each category, such as city, animal or colour.',
    example: { prompt: 'Paris, red, tiger, Rome, blue', answer: 'City Rome, animal tiger, colour blue', why: 'Newer words replace older ones in the same category.' },
  },
  'backward-span': {
    rule: 'Digits appear one per second. Type them back in reverse order.',
    example: { prompt: '4, 9, 2', answer: '294' },
  },
  'silent-rule': {
    rule: 'Sort each card onto a pile. A hidden rule (colour, shape or count) decides the right pile, and feedback shows whether you were right. The rule can change without warning: notice, and switch.',
    example: { prompt: 'Two red stars: piles are red ●, blue ★★, green ▲▲▲', answer: 'Try a pile and use the feedback', why: 'If "colour" keeps working, stay with it until it stops.' },
  },
  'alternating-chain': {
    rule: 'Start at a number and apply the two steps in turn. Give the number after the stated count of steps.',
    example: { prompt: 'Start at 20. Alternate +3, then −1. After 4 steps?', answer: '24', why: '23, 22, 25, 24.' },
  },
  // ---------- long-term memory ----------
  'memory-heist': {
    rule: 'Each word is placed at a spot on a familiar route (front door, hallway…). Picture each word vividly at its spot. Later, walk the route in your mind and type every word.',
    example: { prompt: 'Front door → ANCHOR, Hallway → TRUMPET', answer: 'anchor, trumpet', why: 'Imagine an anchor jammed in your door and a trumpet blaring in the hall.' },
  },
  // ---------- reasoning ----------
  'number-series': {
    rule: 'Find the rule that makes the sequence, pick the next number, then say which rule you used.',
    example: { prompt: '3, 6, 11, 18, 27, ?', answer: '38', why: 'The gaps grow 3, 5, 7, 9, so the next gap is 11.' },
  },
  matrix: {
    rule: 'Each row is three numbers. The third is made from the first two by one rule that is the same in every row. Work out the rule from the complete rows, then apply it to the row with the ?.',
    example: { prompt: '2 · 3 → 6\n4 · 5 → 20\n3 · 7 → ?', answer: '21', why: 'Third = first × second: 3 × 7 = 21.' },
  },
  'mini-grid': {
    rule: 'Each person has exactly one of each item, with no repeats. Use the clues to rule things out until only one arrangement fits.',
    example: { prompt: 'A, B, C use Go, Java, Python. A doesn\'t use Python. B uses Java.', answer: 'A Go, B Java, C Python', why: 'B has Java, A can\'t have Python, so A has Go.' },
  },
  'knights-knaves': {
    rule: 'Each person either always tells the truth or always lies. Test each possibility against what they said.',
    example: { prompt: 'A says: "We are both liars."', answer: 'A liar, B truth-teller', why: 'A truth-teller can\'t call themselves a liar, so A lies, and "both liars" is false.' },
  },
  'four-cards': {
    rule: 'Pick only the cards you must turn over to check the rule could be broken. Turn the card that shows the "if" part, and the card that shows the "then" part failing.',
    example: { prompt: 'Rule: vowel → even number. Cards: E, K, 4, 7', answer: 'E and 7', why: '4 can\'t break the rule; 7 could hide a vowel.' },
  },
  'digit-cipher': {
    rule: 'Each letter is a different digit 0–9. Find the digits that make the sum work.',
    example: { prompt: 'AA + BB + CC = ABC', answer: '198', why: '11 + 99 + 88 = 198.' },
  },
  'code-trace': {
    rule: 'Run the code in your head, line by line, and give what it prints.',
    example: { prompt: 'x = 1\nfor i in 1..4: x = 2·x + i', answer: '42', why: 'x goes 3, 8, 19, 42.' },
  },
  'fewest-weighings': {
    rule: 'One coin is heavier. Each weighing on a two-pan balance has three outcomes (left heavy, right heavy, equal), so split coins into three groups.',
    example: { prompt: '9 coins: minimum weighings to guarantee finding the heavy one?', answer: '2', why: '3 groups of 3, then 3 single coins.' },
  },
  // ---------- number sense ----------
  'structure-shortcut': {
    rule: 'Compute the product using the hint: look for a structure such as (a − b)(a + b) = a² − b².',
    example: { prompt: '47 × 53', answer: '2491', why: '50² − 3² = 2500 − 9.' },
  },
  'calendar-jump': {
    rule: 'Work out the weekday a number of days away. Only the remainder after dividing by 7 matters.',
    example: { prompt: '100 days after Monday', answer: 'Wednesday', why: '100 = 14 × 7 + 2, so two days on.' },
  },
  'cycle-finder': {
    rule: 'Find the repeating cycle of last digits or remainders, then use where the power falls in the cycle.',
    example: { prompt: 'Remainder of 7¹⁰⁰ ÷ 5', answer: '1', why: 'Powers of 7 mod 5 cycle 2, 4, 3, 1 (length 4), and 100 is a multiple of 4.' },
  },
  'dashboard-liar': {
    rule: 'A dashboard shows related figures. Exactly one doesn\'t agree with the others. Check how they relate, then pick the inconsistent one.',
    example: { prompt: 'Requests 1,200; errors 36; success 1,164; error rate 4%', answer: 'Error rate', why: '36 ÷ 1,200 = 3%.' },
  },
  'base-rate': {
    rule: 'Picture 1,000 or 10,000 cases. Count the true positives and the false alarms, then work out the share of positives that are real.',
    example: { prompt: '1 in 1,000 ill; the test catches 99%; 5% false positives', answer: 'About 2%', why: 'About 1 true positive vs about 50 false ones.' },
  },
  'expected-value': {
    rule: 'Average outcome = sum of (chance × result). Pick the option with the higher average, then give its value.',
    example: { prompt: 'A: 60% +100, 40% −100. B: 10% +500, 90% −40', answer: 'A, 20', why: 'A: 60 − 40 = 20. B: 50 − 36 = 14.' },
  },
  // ---------- spatial ----------
  'mind-walk': {
    rule: 'Start facing north. Follow the turns and steps in your head, then give the direction you face and the straight-line distance back to the start.',
    example: { prompt: 'Turn right, walk 3; turn right, walk 4', answer: 'South, 5', why: '3 east and 4 south make a 3-4-5 triangle.' },
  },
  'fold-punch': {
    rule: 'Each fold doubles the layers. A hole punched through every layer appears once per layer when you unfold.',
    example: { prompt: 'Fold in half twice, punch away from folds', answer: '4', why: '2 folds make 4 layers.' },
  },
  'blackout-map': {
    rule: 'Study the service graph: an arrow X → Y means X needs Y. When it hides, say which services fail if one stops. Failures pass back along the arrows.',
    example: { prompt: 'A → C, B → C, D → A. C stops.', answer: 'A, B and D', why: 'A and B need C; D needs A.' },
  },
  // ---------- Stage 3 games ----------
  'target-storm': {
    rule: 'Circles pop up for a moment each. Tap only BLUE circles showing an ODD number. Leave every other circle alone.',
    example: { prompt: 'Blue 7, red 3, blue 4, green 9', answer: 'Tap only the blue 7', why: 'Blue 4 is even; red and green are never targets.' },
  },
  'dot-tracker': {
    rule: 'Several identical dots appear and a few flash. Then all of them move around. Keep your eyes on the ones that flashed, and tap them when the dots stop.',
    example: { prompt: '8 dots; dots 2, 5 and 7 flash, then everything moves for 8 seconds', answer: 'Tap where dots 2, 5 and 7 ended up', why: 'Tip: picture the targets as the corners of a shape that stretches as they move.' },
  },
  'needle-search': {
    rule: 'A grid of the same letters hides one look-alike. Find it and tap it before the bar runs out.',
    example: { prompt: 'm m m m rn m m m', answer: 'Tap the rn', why: 'Scan row by row instead of jumping around.' },
  },
  'change-hunt': {
    rule: 'Study a grid of numbers. It blanks for a moment, then comes back with exactly one number changed. Tap the cell that changed.',
    example: { prompt: 'Before: 23 41 87. After: 23 47 87', answer: 'The middle cell', why: '41 became 47.' },
  },
  'track-and-judge': {
    rule: 'Two jobs at once: keep your pointer or finger on the moving dot, and judge each equation that appears as True or False (keys T and F also work).',
    example: { prompt: 'The dot drifts right while "7 + 5 = 13" shows', answer: 'Follow the dot, then press F', why: '7 + 5 = 12. Both jobs count.' },
  },
  'three-timers': {
    rule: 'Solve sums for a minute or so while keeping three timers alive. Each timer has a hidden clock; restart it before it runs out. Peek shows the clocks briefly.',
    example: { prompt: 'Timers of 20 s, 30 s and 45 s', answer: 'Restart timer 1 about every 15 s, timer 2 every 25 s, timer 3 every 40 s', why: 'Keep a rough sense of time while you work.' },
  },
  'ear-and-eye': {
    rule: 'Shapes appear one at a time: sort circles left and squares right. At the same time, numbers are spoken (or flash at the screen edge when sound is off). Count the numbers above 50, and type the count at the end.',
    example: { prompt: 'Square while "72" is heard, then circle while "31"', answer: 'Right, left; count = 1', why: 'Only 72 is above 50.' },
  },
  'parallel-lanes': {
    rule: 'Two to four lanes each hold a hidden value: a number, a word or a list. Updates arrive one at a time, each for one lane, then vanish. Keep every lane current in your head. The stream may pause to ask for one lane. At the end, give the value of every lane, then put a few earlier updates in the order they happened.',
    example: { prompt: 'A = 4, B = "ka". Then: A ← A + 7, B ← B + "ro", A ← A × 2', answer: 'A = 22, B = karo', why: 'Apply each update only to its own lane.' },
  },
  'mission-control': {
    rule: 'Follow a short program line by line. Alerts interrupt it: escalate only the alerts the current rule says are urgent. One alert announces a new rule, which applies to every alert after it. Then give the program\'s final values.',
    example: { prompt: 'Rule: escalate at ≥ 85%. Later: "RULE CHANGE: escalate only payments, or ≥ 95%". Alert: search 90%', answer: 'No action', why: 'Under the new rule, 90% search isn\'t urgent.' },
  },
  'operation-span': {
    rule: 'Judge each equation True or False. After each one a letter flashes: remember it. At the end, type all the letters in order.',
    example: { prompt: '3 + 4 = 8 → K, then 6 − 2 = 4 → R', answer: 'False, True, then "KR"', why: 'Equation accuracy counts too, so don\'t rush them.' },
  },
  'maths-nback': {
    rule: 'A new sum appears each step. Don\'t answer the sum on screen: type the answer to the sum from N steps back (N is shown).',
    example: { prompt: '2-back: 3+4, 5+1, 2+2', answer: 'At the third sum, type 7', why: '7 is the answer to 3+4, two steps back.' },
  },
  'spatial-span': {
    rule: 'Squares on a grid light up one at a time. Then tap the same squares in the same order, or in reverse when it says so.',
    example: { prompt: 'Top-left, centre, bottom-right (reverse)', answer: 'Bottom-right, centre, top-left' },
  },
  'mental-maths': {
    rule: 'Work it out in your head and type the answer. Break numbers into friendly parts.',
    example: { prompt: '27 × 6', answer: '162', why: '20 × 6 = 120, plus 7 × 6 = 42.' },
  },
  'paired-links': {
    rule: 'Word pairs appear one at a time. Link each pair with a vivid picture. After a quick sum, you\'re given the first word and type its partner.',
    example: { prompt: 'KETTLE — ROCKET', answer: 'Cue "KETTLE" → type "rocket"', why: 'Picture a kettle blasting off like a rocket.' },
  },
  'face-and-name': {
    rule: 'Study invented faces and their names. After a short break, pick each face\'s name. Afterwards you\'re asked which cue helped (not scored).',
    example: { prompt: 'Glasses and red hair: "Priya"', answer: 'Link a feature to the name', why: 'For example, Priya → "pretty red" hair.' },
  },
  'memory-vault': {
    rule: 'Each digit of a code is placed at a spot on your memory route. Solve three vault puzzles, then walk the route backwards and type the code in reverse.',
    example: { prompt: 'Front door → 4, Doormat → 9, Coat hook → 1', answer: '194', why: 'Reverse order: coat hook, doormat, front door.' },
  },
  'rotation-nets': {
    rule: 'Rotation: pick the option that is the shape only TURNED, not flipped (a mirror image doesn\'t count). Nets: pick the flat pattern that folds into a closed cube.',
    example: { prompt: 'An L-shape: one option is the L turned 90°, the others are a backwards J', answer: 'The turned L', why: 'Turn it in your head; never flip it.' },
  },
  'word-precision': {
    rule: 'Read the sentence and pick the word that fits its exact meaning. All the options are close, but only one is precise.',
    example: { prompt: 'The note was ____: it could be read two ways. (ambiguous / vague)', answer: 'ambiguous', why: 'Vague means lacking detail; ambiguous means having two meanings.' },
  },
  'spoken-recall': {
    rule: 'Read a short explanation. When you hide it, explain it in your own words for up to two minutes: speak with the mic button if your browser supports it, or type. Each key idea you cover scores.',
    example: { prompt: 'Why the sky is blue', answer: '"Sunlight has all colours; air molecules scatter short blue wavelengths more…"' },
  },
  'liars-boardroom': {
    rule: 'Four short reports describe one chart. Check each against the numbers: exactly one conflicts. Then decide whether the chart\'s title is supported or overstated.',
    example: { prompt: 'Chart: North 900, South 700. Report: "North sold 300 more than South"', answer: 'That report is wrong', why: 'The real difference is 200.' },
  },
  'evidence-market': {
    rule: 'You start with 100 points. Each clue costs points and may rule out a cause. Buy only clues that could change your answer, then accuse a cause. One expensive clue tells you nothing.',
    example: { prompt: 'Causes: bad deploy, DNS, disk full, certificate. Clue (10): "No deploys in 48 hours"', answer: 'Buying it rules out "bad deploy"', why: 'A cheap clue that can eliminate a suspect is usually worth it.' },
  },
  'pressure-ladder': {
    rule: 'Answer which way the middle arrow points: one calm round, then a short paced breath, then the same task with much less time. The aim is to stay accurate under pressure.',
    example: { prompt: '< < > < <', answer: 'Right', why: 'Only the middle arrow counts.' },
  },
  // ---------- curated deep and planning games ----------
  'wiki-recall': {
    rule: 'Read a passage from a random Wikipedia article. When you\'re ready it hides. Then rewrite it word for word, one sentence per box. A slip in the middle doesn\'t cost the words after it, and words near the top count a little more.',
    example: { prompt: '"The kiwi is a flightless bird. It is native to New Zealand."', answer: 'Type it back as closely as you can', why: '"The kiwi is a bird that cannot fly. It is native to New Zealand." still scores most words.' },
  },
  'teach-back': {
    rule: 'Read, then answer as if explaining to a curious 12-year-old: the key ideas, no mistakes, and one fitting new example.',
    example: { prompt: 'Explain why we see lightning before thunder.', answer: 'Light travels much faster than sound.', why: 'Example: a starter pistol is seen before it\'s heard.' },
  },
  'argument-map': {
    rule: 'Read the opinion piece. Pick out the main claim, its evidence, the hidden assumption and the strongest objection.',
    example: { prompt: '"Schools should ban phones; grades rose at the school that did."', answer: 'Assumption: the ban caused the rise.', why: 'Objection: something else changed that year too.' },
  },
  'incident-detective': {
    rule: 'Read the outage timeline and logs. Name the cause, and the evidence that rules out the other suspects.',
    example: { prompt: 'Errors began 2 minutes after a config push; the database was healthy throughout.', answer: 'The config push', why: 'Healthy database metrics rule out the database.' },
  },
  'study-judge': {
    rule: 'Find another explanation for the claimed effect, then pick a test that could tell them apart.',
    example: { prompt: '"Coffee drinkers score higher, so coffee raises scores."', answer: 'Confounder: sleep or age', why: 'Test: randomly assign coffee or decaf.' },
  },
  'proof-rebuild': {
    rule: 'Study the proof, hide it, then put its steps back in the right order and say what each step depends on.',
    example: { prompt: 'Why is √2 irrational?', answer: 'Assume p/q in lowest terms → p even → q even → contradiction' },
  },
  'design-limits': {
    rule: 'Pick the design that meets the requirements, then adjust it when a new limit arrives. Name the trade-off.',
    example: { prompt: 'Link shortener; reads grow 100 times', answer: 'Add a cache in front of the database', why: 'Trade-off: links can be briefly stale.' },
  },
  'question-maker': {
    rule: 'After reading, classify or choose questions that cover fact, cause, comparison, limit and application.',
    example: { prompt: 'About tides', answer: 'Cause: "Why are there two bulges?"', why: 'Limit: "Where doesn\'t this model work?"' },
  },
  'fermi-dossier': {
    rule: 'Estimate by multiplying simple, stated assumptions. Keep units straight; aim for the right order of magnitude.',
    example: { prompt: 'Bath water per year, town of 10,000', answer: '≈ 10,000 × 2 baths/week × 52 × 0.1 m³ ≈ 100,000 m³' },
  },
  'precise-compression': {
    rule: 'Pick the shortest version that keeps the main condition and meaning.',
    example: { prompt: '"Refunds are possible, but only if you ask within 30 days and still have the receipt."', answer: '"Refund within 30 days with receipt."' },
  },
  'sunk-cost': {
    rule: 'Compare only future costs and benefits. Time or money already spent can\'t be recovered, so it shouldn\'t decide.',
    example: { prompt: '20 hours spent on X; Y needs less remaining work for the same result', answer: 'Switch to Y' },
  },
  'pre-mortem': {
    rule: 'Imagine the plan has already failed. List likely causes, an early warning sign and one prevention.',
    example: { prompt: 'Launch next week', answer: 'Cause: untested payments. Sign: sandbox errors. Prevent: an end-to-end test today.' },
  },
  'buy-the-clue': {
    rule: 'Buy a clue only if it could change your decision enough to be worth its cost. Otherwise decide now.',
    example: { prompt: 'Pay 5 points for a log line that can\'t change the diagnosis?', answer: 'Don\'t buy' },
  },
  invariant: {
    rule: 'Look for something that never changes, such as colour counts, parity or sums, and use it to show what\'s possible or impossible.',
    example: { prompt: 'Chessboard minus two opposite corners: can 31 dominoes cover it?', answer: 'No', why: 'Each domino covers one black and one white square, but both removed corners are the same colour.' },
  },
};
