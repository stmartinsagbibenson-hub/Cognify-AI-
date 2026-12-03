export interface PracticeQuestion {
  subject: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

const sampleSets: Record<string, PracticeQuestion[]> = {
  Mathematics: [
    { subject: "Mathematics", question: "Solve 3x − 4 = 11.", options: ["x = 3", "x = 5", "x = 7", "x = 15"], answer: 1, explanation: "Add 4 to both sides to get 3x = 15, then divide by 3. So x = 5." },
    { subject: "Mathematics", question: "What is 1/3 + 1/6?", options: ["1/9", "1/2", "2/9", "2/3"], answer: 1, explanation: "Write 1/3 as 2/6, then add: 2/6 + 1/6 = 3/6 = 1/2." },
    { subject: "Mathematics", question: "A rectangle is 8 cm long and 3 cm wide. What is its perimeter?", options: ["11 cm", "22 cm", "24 cm", "48 cm"], answer: 1, explanation: "Perimeter = 2 × (length + width) = 2 × (8 + 3) = 22 cm." },
    { subject: "Mathematics", question: "A triangle has a base of 10 cm and a height of 4 cm. What is its area?", options: ["14 cm²", "20 cm²", "40 cm²", "80 cm²"], answer: 1, explanation: "Area = ½ × base × height = ½ × 10 × 4 = 20 cm²." },
    { subject: "Mathematics", question: "What is 20% of 150?", options: ["15", "20", "30", "75"], answer: 2, explanation: "10% of 150 is 15, so 20% is twice that: 30." },
  ],
  Biology: [
    { subject: "Biology", question: "Which cell structure controls what enters and leaves the cell?", options: ["Cell membrane", "Ribosome", "Nucleus", "Vacuole"], answer: 0, explanation: "The cell membrane forms a boundary and controls movement into and out of the cell." },
    { subject: "Biology", question: "Which gas do green plants take in for photosynthesis?", options: ["Oxygen", "Nitrogen", "Carbon dioxide", "Hydrogen"], answer: 2, explanation: "Plants use carbon dioxide and water, with light energy, to make glucose and oxygen." },
    { subject: "Biology", question: "Which part of a plant mainly absorbs water from the soil?", options: ["Flower petals", "Root hairs", "Stem nodes", "Leaf veins"], answer: 1, explanation: "Root hairs provide a large surface area for absorbing water and dissolved minerals." },
    { subject: "Biology", question: "What is the basic unit of inheritance?", options: ["Tissue", "Organ", "Gene", "Cell wall"], answer: 2, explanation: "A gene is a section of DNA that carries information for inherited features." },
    { subject: "Biology", question: "Which blood cells help defend the body against infection?", options: ["Red blood cells", "White blood cells", "Platelets", "Plasma cells only"], answer: 1, explanation: "White blood cells help recognize and fight pathogens that can cause infection." },
  ],
  Physics: [
    { subject: "Physics", question: "A 2 kg object accelerates at 3 m/s². What is the net force?", options: ["1.5 N", "5 N", "6 N", "9 N"], answer: 2, explanation: "Newton’s second law is F = ma, so 2 × 3 = 6 N." },
    { subject: "Physics", question: "What is the SI unit of electric current?", options: ["Volt", "Ampere", "Ohm", "Watt"], answer: 1, explanation: "Electric current is measured in amperes (A)." },
    { subject: "Physics", question: "Which type of energy is stored in a stretched spring?", options: ["Chemical energy", "Elastic potential energy", "Sound energy", "Nuclear energy"], answer: 1, explanation: "A stretched or compressed spring stores elastic potential energy." },
    { subject: "Physics", question: "Light travels fastest through which material?", options: ["Glass", "Water", "Air", "A vacuum"], answer: 3, explanation: "Light travels fastest in a vacuum; materials slow it down through interactions with matter." },
    { subject: "Physics", question: "If the same force acts on a larger mass, what happens to its acceleration?", options: ["It increases", "It decreases", "It stays the same", "It becomes zero"], answer: 1, explanation: "From a = F/m, increasing mass while keeping force fixed decreases acceleration." },
  ],
  English: [
    { subject: "English", question: "Which sentence has correct subject–verb agreement?", options: ["The students walks home.", "The students walk home.", "The students walking home.", "The students has walked home."], answer: 1, explanation: "The plural subject “students” takes the plural verb “walk.”" },
    { subject: "English", question: "Which word is closest in meaning to “brief”?", options: ["Lengthy", "Concise", "Unclear", "Loud"], answer: 1, explanation: "“Brief” means short in duration or concise in wording." },
    { subject: "English", question: "What is the main purpose of a topic sentence?", options: ["To state a paragraph’s main idea", "To list every source", "To repeat the title", "To introduce a new chapter"], answer: 0, explanation: "A topic sentence tells the reader the main idea that the rest of the paragraph supports." },
    { subject: "English", question: "Which punctuation mark usually ends a direct question?", options: ["Comma", "Colon", "Question mark", "Semicolon"], answer: 2, explanation: "A direct question normally ends with a question mark." },
    { subject: "English", question: "Which word is an adjective in “The bright lamp lit the room”?", options: ["bright", "lamp", "lit", "room"], answer: 0, explanation: "“Bright” describes the noun “lamp,” so it is an adjective." },
  ],
};

function mixedQuestions(count: number): PracticeQuestion[] {
  const sets = Object.values(sampleSets);
  return Array.from({ length: count }, (_, index) => {
    const set = sets[index % sets.length];
    const round = Math.floor(index / sets.length);
    return set[round % set.length];
  });
}

export function getSampleQuestions(subject: string, count = 5): { questions: PracticeQuestion[]; mixedFallback: boolean } {
  if (subject === "All subjects") return { questions: mixedQuestions(count), mixedFallback: false };
  const matching = sampleSets[subject];
  if (matching?.length) {
    return { questions: Array.from({ length: count }, (_, index) => matching[index % matching.length]), mixedFallback: false };
  }
  return { questions: mixedQuestions(count), mixedFallback: true };
}

export interface SampleLesson {
  subject: string;
  title: string;
  introduction: string;
  example: string;
}

const sampleLessons: Record<string, SampleLesson> = {
  Mathematics: {
    subject: "Mathematics",
    title: "Linear equations",
    introduction: "An equation says that two sides have the same value. Imagine a balanced seesaw: if you take weight from one side, take the same weight from the other.",
    example: "Solve 2x + 5 = 13. Subtract 5 from each side to get 2x = 8. Divide each side by 2, so x = 4. Check it: 2 × 4 + 5 = 13.",
  },
  Biology: {
    subject: "Biology",
    title: "How cells work",
    introduction: "Cells are the smallest living building blocks. An animal cell has a membrane that controls what moves in and out, a nucleus that stores instructions, and mitochondria that release usable energy.",
    example: "Think of a cell like a small town: the membrane is its border, the nucleus is its library of plans, and mitochondria are the power stations. Plant cells also have chloroplasts that capture light for photosynthesis.",
  },
  Physics: {
    subject: "Physics",
    title: "Forces and motion",
    introduction: "A force is a push or pull. It can change how fast something moves or the direction it travels. Mass is how much matter an object contains.",
    example: "Newton’s second law is F = m × a. If a 2 kg ball accelerates at 3 m/s², the force is 2 × 3 = 6 newtons. A bigger mass needs a bigger force for the same acceleration.",
  },
  English: {
    subject: "English",
    title: "Writing a clear paragraph",
    introduction: "A strong paragraph usually starts with one clear main idea. Supporting details help explain that idea, and an example can make it easier to picture.",
    example: "Topic sentence: ‘Daily reading can improve vocabulary.’ Detail: readers meet unfamiliar words in context. Example: a student can infer a new word’s meaning from the sentences around it.",
  },
};

export function getSampleLesson(subject: string): SampleLesson | null {
  return sampleLessons[subject] || null;
}
