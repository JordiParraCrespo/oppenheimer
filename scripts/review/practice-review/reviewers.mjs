/**
 * From this many added lines of code on, each job has a reviewer of its own. Below it
 * there are few ways in, facts and lines to go through, and one reader sees them all.
 */
export const LEAST_CODE_FOR_JOBS = 80;

/** Areas share a reviewer up to here: opening the change costs as much for one question as for ten. */
const MOST_FOR_SEVERAL_AREAS = 12;
/** Past this an area has two reviewers: whoever has more to answer ticks instead of looking. */
const MOST_FOR_AN_AREA = 16;

/**
 * Who answers which questions, one entry a reviewer: `{ name, questions }`, with a
 * `job` for the ones that have a single one. Those come first, because they find most.
 * `code` is how many lines of it the change adds.
 */
export function reviewersFor(questions, code) {
  const jobOf = ({ job }) => (code >= LEAST_CODE_FOR_JOBS ? job : undefined);
  const jobs = Map.groupBy(questions.filter(jobOf), jobOf);
  return [
    ...[...jobs].map(([job, asked]) => ({ name: job, job, questions: asked })),
    ...reviewersOfAreas(questions.filter((question) => !jobOf(question))),
  ];
}

/** The largest first, each with the first reviewer who has room for it: that takes the fewest of them. */
function reviewersOfAreas(questions) {
  const areas = [...Map.groupBy(questions, ({ area }) => area)].flatMap(inHalvesIfLarge);
  const reviewers = [];
  for (const area of areas.toSorted((a, b) => b.questions.length - a.questions.length)) {
    const hasRoom = (taken) =>
      sum(taken.map((other) => other.questions.length)) + area.questions.length <=
      MOST_FOR_SEVERAL_AREAS;
    const taken = reviewers.find(hasRoom);
    if (taken) taken.push(area);
    else reviewers.push([area]);
  }
  return reviewers.map((taken) => {
    const inOrder = areas.filter((area) => taken.includes(area));
    return {
      name: inOrder.map(({ name }) => name).join('+'),
      questions: inOrder.flatMap((area) => area.questions),
    };
  });
}

function inHalvesIfLarge([area, questions]) {
  if (questions.length <= MOST_FOR_AN_AREA) return [{ name: area, questions }];
  return halves(questions).map((half, i) => ({ name: `${area}-${i + 1}`, questions: half }));
}

const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);

/**
 * The questions in two halves, each going where it adds the fewest files to
 * read. The ones about few files choose first; those about many fill both up.
 */
function halves(questions) {
  const most = Math.ceil(questions.length / 2);
  const parts = [new Set(), new Set()].map((files) => ({ files, taken: [] }));
  for (const question of questions.toSorted((a, b) => a.files.length - b.files.length)) {
    const newTo = (part) => question.files.filter((file) => !part.files.has(file)).length;
    const [part] = parts
      .filter(({ taken }) => taken.length < most)
      .sort((a, b) => newTo(a) - newTo(b) || a.taken.length - b.taken.length);
    part.taken.push(question);
    for (const file of question.files) part.files.add(file);
  }
  return parts.map(({ taken }) => questions.filter((question) => taken.includes(question)));
}
