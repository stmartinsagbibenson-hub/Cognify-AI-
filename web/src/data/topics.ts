const languageTopics = [
  "Alphabet & tones",
  "Grammar & sentence structure",
  "Vocabulary & everyday expressions",
  "Proverbs & sayings",
  "Comprehension",
  "Culture, customs & festivals",
] as const;

export const curriculumTopics: Record<string, readonly string[]> = {
  Mathematics: ["Number bases", "Fractions, decimals & percentages", "Indices & logarithms", "Surds", "Algebraic expressions", "Linear & quadratic equations", "Inequalities", "Sequences & series", "Variation", "Sets & Venn diagrams", "Angles & geometry", "Trigonometry", "Mensuration", "Statistics & probability", "Coordinate geometry", "Differentiation & integration"],
  "Further Mathematics": ["Matrices & determinants", "Vectors", "Binomial theorem", "Permutations & combinations", "Probability", "Differentiation", "Integration", "Statistics"],
  Biology: ["Cell structure & function", "Classification of living things", "Nutrition", "Respiration", "Transport in plants & animals", "Excretion", "Reproduction", "Genetics & heredity", "Evolution", "Ecology", "Hormones & coordination"],
  Chemistry: ["Atomic structure", "The periodic table", "Chemical bonding", "Acids, bases & salts", "The mole concept", "Gas laws", "Rates of reaction", "Chemical equilibrium", "Electrochemistry", "Hydrocarbons & organic chemistry", "Energy changes", "Metals & non-metals"],
  Physics: ["Motion", "Forces & Newton's laws", "Work, energy & power", "Heat & temperature", "Waves & sound", "Light & optics", "Current electricity", "Magnetism & electromagnetism", "Atomic & nuclear physics", "Gravitation", "Pressure & fluids", "Simple machines"],
  "Computer Science": ["Computer hardware", "Software & operating systems", "Number systems", "Algorithms & flowcharts", "Programming basics", "Networks & the internet", "Databases", "Cybersecurity"],
  "Basic Science": ["Living & non-living things", "Matter & its states", "Energy & its forms", "Force & motion", "Earth & space", "The environment", "Health & hygiene"],
  "Agricultural Science": ["Soil science", "Crop production", "Animal husbandry", "Farm tools & machinery", "Agricultural economics", "Pests & diseases", "Forestry & fisheries"],
  English: ["Comprehension", "Summary writing", "Lexis & structure", "Tenses & concord", "Oral English", "Essay writing", "Letter writing", "Figures of speech", "Punctuation"],
  Literature: ["Poetry appreciation", "Prose analysis", "Drama", "Literary devices", "Themes & characterisation", "African literature", "Writing a literary essay"],
  History: ["Pre-colonial Nigerian states", "The slave trade", "Colonial rule", "Nationalism & independence", "The Nigerian civil war", "The world wars", "Africa & the world"],
  Geography: ["Map reading", "Weather & climate", "Landforms", "Vegetation zones", "Population", "Agriculture & industry", "Transport & trade", "Environmental issues"],
  "Government & Civics": ["Concepts of government", "Democracy", "The constitution", "Arms of government", "Federalism", "Political parties & elections", "Citizenship", "International organisations"],
  French: ["Greetings & introductions", "Verbs & tenses", "Articles & nouns", "Everyday vocabulary", "Comprehension", "Pronouns"],
  Yoruba: languageTopics,
  Igbo: languageTopics,
  Hausa: languageTopics,
  "Civic Education": ["Citizenship", "Human rights", "Rule of law", "Democracy & elections", "Corruption & ethics", "National symbols & values"],
  "Religious Studies": ["Creation & origins", "Prophets & leaders", "Teachings & moral values", "Worship & festivals", "Family & community life", "Religion & society"],
  "Art & Design": ["Elements & principles of design", "Drawing", "Colour theory", "Painting", "Printmaking", "Sculpture & craft", "History of art"],
  Economics: ["Demand & supply", "Production", "Market structures", "National income", "Money & banking", "International trade", "Public finance", "Economic development"],
  Accounting: ["Double-entry bookkeeping", "Ledgers & trial balance", "Final accounts", "Bank reconciliation", "Depreciation", "Partnership accounts", "Company accounts", "Control accounts"],
  Commerce: ["Trade", "Retail & wholesale", "Business organisations", "Banking & insurance", "Transport & warehousing", "Advertising", "Consumer protection"],
  "Business Studies": ["The business environment", "Forms of business ownership", "Management", "Marketing", "Business communication", "Business finance"],
  "Financial Literacy": ["Budgeting", "Saving", "Borrowing & debt", "Investing basics", "Banking & mobile money", "Insurance", "Taxes", "Avoiding financial scams"],
  Entrepreneurship: ["Finding a business idea", "Writing a business plan", "Funding a business", "Marketing", "Record keeping", "Customer service"],
  "Office Practice": ["Filing & records", "Office communication", "Office equipment", "Reception & meetings", "Handling mail", "Office ethics"],
};

export function getCurriculumTopics(subject: string): readonly string[] {
  return curriculumTopics[subject] || [];
}
