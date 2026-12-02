export interface JambQuestion {
  subject: string;
  topic: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface QuestionBankFilters {
  subjects: string[];
  topics?: string[];
}

export interface QuestionBankAdapter {
  list(filters: QuestionBankFilters): Promise<JambQuestion[]>;
}

const bank: JambQuestion[] = [
  { subject: "Use of English", topic: "Grammar", question: "Choose the correct completion: Each of the players ___ ready for the match.", options: ["are", "were", "is", "have been"], answer: 2, explanation: "“Each” is singular, so it takes the singular verb “is.”" },
  { subject: "Use of English", topic: "Vocabulary", question: "Choose the word nearest in meaning to “reluctant.”", options: ["Unwilling", "Careless", "Cheerful", "Certain"], answer: 0, explanation: "A reluctant person is unwilling or hesitant to do something." },
  { subject: "Use of English", topic: "Vocabulary", question: "Choose the word opposite in meaning to “scarce.”", options: ["Rare", "Limited", "Plentiful", "Costly"], answer: 2, explanation: "“Plentiful” is the opposite of scarce, which means available in small amounts." },
  { subject: "Use of English", topic: "Grammar", question: "Choose the correct reported form: Tola said, “I have finished my work.”", options: ["Tola said that I have finished my work.", "Tola said that she had finished her work.", "Tola says she finished my work.", "Tola said she has finish her work."], answer: 1, explanation: "In reported speech, “I” changes to “she” and the present perfect usually shifts to the past perfect." },
  { subject: "Use of English", topic: "Punctuation", question: "Which sentence uses the apostrophe correctly?", options: ["The teachers room is upstairs.", "The teacher's room is upstairs.", "The teachers' room is upstairs.", "The teachers's room is upstairs."], answer: 1, explanation: "The room belongs to one teacher, so the singular possessive form is “teacher's.”" },

  { subject: "Mathematics", topic: "Algebra", question: "Solve 2x + 7 = 19.", options: ["4", "5", "6", "13"], answer: 2, explanation: "Subtract 7 from both sides to get 2x = 12, then divide by 2. Therefore x = 6." },
  { subject: "Mathematics", topic: "Fractions", question: "Evaluate 3/4 − 1/8.", options: ["1/8", "3/8", "5/8", "7/8"], answer: 2, explanation: "Convert 3/4 to 6/8, then 6/8 − 1/8 = 5/8." },
  { subject: "Mathematics", topic: "Geometry", question: "Find the area of a circle of radius 7 cm. Use π = 22/7.", options: ["44 cm²", "77 cm²", "154 cm²", "308 cm²"], answer: 2, explanation: "Area = πr² = (22/7) × 7² = 154 cm²." },
  { subject: "Mathematics", topic: "Percentages", question: "A shirt costs ₦8,000 before a 15% discount. What is the sale price?", options: ["₦1,200", "₦6,800", "₦7,200", "₦9,200"], answer: 1, explanation: "15% of ₦8,000 is ₦1,200. Subtract the discount: ₦8,000 − ₦1,200 = ₦6,800." },
  { subject: "Mathematics", topic: "Statistics", question: "What is the mean of 4, 7, 9 and 12?", options: ["7", "8", "9", "32"], answer: 1, explanation: "Add the values to get 32, then divide by the 4 values: 32 ÷ 4 = 8." },

  { subject: "Physics", topic: "Mechanics", question: "A car travels 120 m in 10 s. What is its average speed?", options: ["10 m/s", "12 m/s", "120 m/s", "1,200 m/s"], answer: 1, explanation: "Average speed = distance ÷ time = 120 ÷ 10 = 12 m/s." },
  { subject: "Physics", topic: "Forces", question: "What is the weight of a 5 kg object where g = 10 m/s²?", options: ["0.5 N", "5 N", "15 N", "50 N"], answer: 3, explanation: "Weight = mass × gravitational field strength = 5 × 10 = 50 N." },
  { subject: "Physics", topic: "Electricity", question: "A 6 Ω resistor carries a current of 2 A. What is the potential difference?", options: ["3 V", "8 V", "12 V", "24 V"], answer: 2, explanation: "Ohm’s law gives V = IR = 2 × 6 = 12 V." },
  { subject: "Physics", topic: "Waves", question: "A wave has frequency 5 Hz and wavelength 2 m. What is its speed?", options: ["2.5 m/s", "7 m/s", "10 m/s", "25 m/s"], answer: 2, explanation: "Wave speed = frequency × wavelength = 5 × 2 = 10 m/s." },
  { subject: "Physics", topic: "Energy", question: "Which energy change occurs in a simple electric motor?", options: ["Electrical to mechanical", "Mechanical to chemical", "Heat to nuclear", "Light to sound"], answer: 0, explanation: "A motor uses electrical energy to produce mechanical motion." },

  { subject: "Chemistry", topic: "Atomic Structure", question: "What is the atomic number of an element equal to?", options: ["Number of neutrons", "Number of protons", "Number of shells", "Mass number"], answer: 1, explanation: "The atomic number is the number of protons in the nucleus." },
  { subject: "Chemistry", topic: "Acids and Bases", question: "A solution with pH 2 is best described as:", options: ["Strongly acidic", "Neutral", "Weakly alkaline", "Strongly alkaline"], answer: 0, explanation: "A pH below 7 is acidic; a value of 2 indicates a strongly acidic solution." },
  { subject: "Chemistry", topic: "Chemical Reactions", question: "Which gas is produced when an acid reacts with a reactive metal?", options: ["Oxygen", "Hydrogen", "Nitrogen", "Chlorine"], answer: 1, explanation: "A typical acid–metal reaction produces a salt and hydrogen gas." },
  { subject: "Chemistry", topic: "Periodic Table", question: "Elements in the same group of the periodic table generally have the same number of:", options: ["Neutrons", "Electron shells", "Valence electrons", "Isotopes"], answer: 2, explanation: "For main-group elements, members of a group share the same number of outer-shell electrons." },
  { subject: "Chemistry", topic: "Separation Techniques", question: "Which method is most suitable for separating an insoluble solid from a liquid?", options: ["Filtration", "Fractional distillation", "Chromatography", "Sublimation"], answer: 0, explanation: "Filtration traps the insoluble solid while the liquid passes through the filter." },

  { subject: "Biology", topic: "Cell Biology", question: "Which organelle is the main site of aerobic respiration?", options: ["Ribosome", "Mitochondrion", "Chloroplast", "Golgi body"], answer: 1, explanation: "Mitochondria release energy from food during aerobic respiration." },
  { subject: "Biology", topic: "Ecology", question: "In a food chain, green plants are usually:", options: ["Primary consumers", "Decomposers", "Producers", "Parasites"], answer: 2, explanation: "Green plants make organic food from simple substances, so they are producers." },
  { subject: "Biology", topic: "Genetics", question: "Which molecule carries hereditary information in most organisms?", options: ["Starch", "DNA", "Cellulose", "Glycogen"], answer: 1, explanation: "DNA stores the genetic instructions inherited from parents." },
  { subject: "Biology", topic: "Human Physiology", question: "Which blood vessel carries blood away from the heart?", options: ["Vein", "Capillary", "Artery", "Venule"], answer: 2, explanation: "Arteries carry blood away from the heart; veins return it." },
  { subject: "Biology", topic: "Plant Biology", question: "Which tissue transports water from roots toward the leaves?", options: ["Phloem", "Xylem", "Epidermis", "Cambium"], answer: 1, explanation: "Xylem carries water and mineral salts from roots through the plant." },

  { subject: "Literature in English", topic: "Literary Terms", question: "A comparison using “like” or “as” is called a:", options: ["Metaphor", "Simile", "Irony", "Pun"], answer: 1, explanation: "A simile compares two things explicitly using “like” or “as.”" },
  { subject: "Literature in English", topic: "Drama", question: "A speech by a character alone on stage that reveals private thoughts is a:", options: ["Prologue", "Soliloquy", "Aside", "Dialogue"], answer: 1, explanation: "A soliloquy lets an audience hear a character’s private thoughts." },
  { subject: "Literature in English", topic: "Poetry", question: "The pattern of end sounds in a poem is its:", options: ["Rhyme scheme", "Plot", "Setting", "Stage direction"], answer: 0, explanation: "A rhyme scheme describes the pattern made by rhyming line endings." },
  { subject: "Literature in English", topic: "Prose", question: "The sequence of events in a story is its:", options: ["Theme", "Plot", "Tone", "Diction"], answer: 1, explanation: "Plot is the sequence and arrangement of events in a narrative." },
  { subject: "Literature in English", topic: "Literary Terms", question: "A narrator who knows the thoughts of many characters is usually:", options: ["First-person", "Omniscient", "Unreliable", "Dramatic"], answer: 1, explanation: "An omniscient narrator can know and describe the thoughts of multiple characters." },

  { subject: "Government", topic: "Constitution", question: "The principle that government powers are shared among branches is:", options: ["Federal character", "Separation of powers", "Universal suffrage", "Judicial review"], answer: 1, explanation: "Separation of powers divides legislative, executive and judicial functions." },
  { subject: "Government", topic: "Democracy", question: "In a representative democracy, citizens mainly exercise political power by:", options: ["Selecting representatives in elections", "Serving as judges", "Writing every law themselves", "Appointing all civil servants"], answer: 0, explanation: "Citizens elect representatives to make decisions and laws on their behalf." },
  { subject: "Government", topic: "Citizenship", question: "Which is a civic responsibility of a citizen?", options: ["Obeying valid laws", "Ignoring court orders", "Preventing others from voting", "Avoiding all public duties"], answer: 0, explanation: "Citizens are expected to obey the law and respect the rights of others." },
  { subject: "Government", topic: "Legislature", question: "The main function of a legislature is to:", options: ["Make laws", "Interpret laws", "Enforce court judgments", "Conduct police investigations"], answer: 0, explanation: "The legislature debates and makes laws for the state." },
  { subject: "Government", topic: "Elections", question: "A secret ballot is intended mainly to protect a voter’s:", options: ["Identity from public disclosure", "Age from the election officer", "Right to run for office", "Political party from registration"], answer: 0, explanation: "A secret ballot keeps each voter’s choice private and helps reduce intimidation." },

  { subject: "Economics", topic: "Basic Concepts", question: "The next best alternative forgone when a choice is made is its:", options: ["Fixed cost", "Opportunity cost", "Profit margin", "Market price"], answer: 1, explanation: "Opportunity cost is the value of the next best option given up." },
  { subject: "Economics", topic: "Demand and Supply", question: "If demand increases while supply is unchanged, equilibrium price will generally:", options: ["Fall", "Rise", "Remain zero", "Become fixed by law"], answer: 1, explanation: "Higher demand with unchanged supply tends to push the equilibrium price upward." },
  { subject: "Economics", topic: "Production", question: "Which factor of production receives rent as its traditional reward?", options: ["Land", "Labour", "Capital", "Enterprise"], answer: 0, explanation: "Rent is the traditional reward associated with the factor land." },
  { subject: "Economics", topic: "Money", question: "Which is a primary function of money?", options: ["Medium of exchange", "Factor of production", "Natural resource", "Consumer good"], answer: 0, explanation: "Money is widely accepted as a medium of exchange for goods and services." },
  { subject: "Economics", topic: "Public Finance", question: "A tax charged as a fixed percentage of income is usually:", options: ["Progressive", "Proportional", "Regressive", "Indirect"], answer: 1, explanation: "A proportional tax applies the same percentage rate across income levels." },

  { subject: "Commerce", topic: "Trade", question: "Trade between people or firms within the same country is:", options: ["Entrepôt trade", "Home trade", "Foreign trade", "Bilateral trade"], answer: 1, explanation: "Home trade, also called internal trade, takes place within a country." },
  { subject: "Commerce", topic: "Insurance", question: "The amount paid regularly to keep an insurance policy active is the:", options: ["Premium", "Dividend", "Commission", "Indemnity"], answer: 0, explanation: "A premium is the payment made for insurance cover." },
  { subject: "Commerce", topic: "Banking", question: "A cheque is an instruction to a bank to:", options: ["Pay a stated amount from an account", "Create a new currency", "Set the national interest rate", "Guarantee a business profit"], answer: 0, explanation: "A cheque directs a bank to pay a stated sum from the drawer’s account." },
  { subject: "Commerce", topic: "Transport", question: "Which transport mode is most suitable for large quantities of crude oil over long distances?", options: ["Pipeline", "Bicycle", "Motorcycle", "Tram"], answer: 0, explanation: "Pipelines can move large volumes of liquids continuously over long distances." },
  { subject: "Commerce", topic: "Business Units", question: "A business owned by one person is a:", options: ["Co-operative", "Public corporation", "Sole proprietorship", "Joint-stock company"], answer: 2, explanation: "A sole proprietorship is owned and controlled by one individual." },

  { subject: "Accounting", topic: "Bookkeeping", question: "Which book records credit sales of goods before they are posted to the ledger?", options: ["Sales journal", "Cash book", "Purchases journal", "Petty cash voucher"], answer: 0, explanation: "Credit sales of goods are first recorded in the sales journal." },
  { subject: "Accounting", topic: "Accounting Equation", question: "The accounting equation is:", options: ["Assets = Liabilities + Capital", "Capital = Assets + Expenses", "Liabilities = Income + Assets", "Assets = Capital − Liabilities"], answer: 0, explanation: "The basic accounting equation is Assets = Liabilities + Owner’s equity (capital)." },
  { subject: "Accounting", topic: "Ledgers", question: "An increase in an asset account is normally recorded on the:", options: ["Credit side", "Debit side", "Balance column only", "Narration line"], answer: 1, explanation: "Under double-entry rules, increases in assets are debited." },
  { subject: "Accounting", topic: "Trial Balance", question: "A trial balance is prepared mainly to check the:", options: ["Arithmetic equality of ledger balances", "Market value of every asset", "Profitability of competitors", "Accuracy of source documents only"], answer: 0, explanation: "A trial balance checks whether debit balances equal credit balances arithmetically." },
  { subject: "Accounting", topic: "Depreciation", question: "Depreciation is the allocation of an asset’s cost over its:", options: ["Useful life", "Purchase invoice number", "Resale tax rate", "Cash discount period"], answer: 0, explanation: "Depreciation allocates the depreciable cost of a non-current asset over its useful life." },

  { subject: "Geography", topic: "Map Reading", question: "On a map with scale 1:50,000, 2 cm represents:", options: ["100 m", "500 m", "1 km", "10 km"], answer: 2, explanation: "2 cm × 50,000 = 100,000 cm, which equals 1 km." },
  { subject: "Geography", topic: "Weather and Climate", question: "Which instrument measures atmospheric pressure?", options: ["Barometer", "Hygrometer", "Rain gauge", "Anemometer"], answer: 0, explanation: "A barometer measures atmospheric pressure." },
  { subject: "Geography", topic: "Earth Science", question: "Lines of longitude meet at the:", options: ["Equator", "Poles", "Tropics", "Prime Meridian"], answer: 1, explanation: "Meridians of longitude converge at the North and South Poles." },
  { subject: "Geography", topic: "Population", question: "Population density is calculated as population divided by:", options: ["Birth rate", "Land area", "Death rate", "Migration rate"], answer: 1, explanation: "Population density measures people per unit of land area." },
  { subject: "Geography", topic: "Rocks", question: "Rocks formed when molten material cools and solidifies are:", options: ["Sedimentary", "Metamorphic", "Igneous", "Organic"], answer: 2, explanation: "Igneous rocks form from cooled magma or lava." },

  { subject: "Christian Religious Studies", topic: "New Testament", question: "In the parable of the Good Samaritan, who helped the injured traveller?", options: ["A priest", "A Levite", "A Samaritan", "A tax collector"], answer: 2, explanation: "The Samaritan stopped and cared for the injured traveller." },
  { subject: "Christian Religious Studies", topic: "Old Testament", question: "Who led the Israelites out of Egypt according to Exodus?", options: ["Moses", "Joshua", "Samuel", "Nehemiah"], answer: 0, explanation: "Moses led the Israelites out of Egypt." },
  { subject: "Christian Religious Studies", topic: "New Testament", question: "Which disciple is traditionally associated with denying Jesus three times?", options: ["Peter", "John", "Andrew", "Thomas"], answer: 0, explanation: "Peter denied knowing Jesus three times before the rooster crowed." },
  { subject: "Christian Religious Studies", topic: "Christian Teaching", question: "In the Lord’s Prayer, people ask for daily:", options: ["Bread", "Gold", "Victory", "Fame"], answer: 0, explanation: "The prayer includes a request for daily bread." },
  { subject: "Christian Religious Studies", topic: "Old Testament", question: "Who built an ark to survive the flood in Genesis?", options: ["Noah", "Abraham", "Isaac", "Jacob"], answer: 0, explanation: "Noah built the ark before the flood described in Genesis." },

  { subject: "Islamic Religious Studies", topic: "Qur’an", question: "The Qur’an was revealed to Prophet Muhammad through:", options: ["Angel Jibril", "Angel Mikail", "Prophet Musa", "Prophet Isa"], answer: 0, explanation: "Islamic teaching holds that Angel Jibril conveyed the Qur’anic revelation." },
  { subject: "Islamic Religious Studies", topic: "Pillars of Islam", question: "Which pillar of Islam is the obligatory annual almsgiving?", options: ["Sawm", "Zakat", "Hajj", "Shahadah"], answer: 1, explanation: "Zakat is the obligatory almsgiving paid by eligible Muslims." },
  { subject: "Islamic Religious Studies", topic: "Worship", question: "The month of fasting in the Islamic calendar is:", options: ["Muharram", "Rajab", "Ramadan", "Shawwal"], answer: 2, explanation: "Muslims observe the prescribed fast during Ramadan." },
  { subject: "Islamic Religious Studies", topic: "History", question: "The migration of Prophet Muhammad and his followers from Makkah to Madinah is called the:", options: ["Hijrah", "Hajj", "Jumu’ah", "Tawaf"], answer: 0, explanation: "The Hijrah was the migration from Makkah to Madinah in 622 CE." },
  { subject: "Islamic Religious Studies", topic: "Pillars of Islam", question: "The pilgrimage to Makkah that eligible Muslims perform is:", options: ["Hajj", "Zakat", "Sawm", "Wudu"], answer: 0, explanation: "Hajj is the pilgrimage to Makkah required once in a lifetime for eligible Muslims." },

  { subject: "Agricultural Science", topic: "Soil Science", question: "Which soil type generally has the largest particles?", options: ["Clay", "Silt", "Loam", "Sand"], answer: 3, explanation: "Sand has larger particles than silt and clay." },
  { subject: "Agricultural Science", topic: "Crop Production", question: "The removal of unwanted plants from a crop field is:", options: ["Pruning", "Weeding", "Thinning", "Harvesting"], answer: 1, explanation: "Weeding removes unwanted plants that compete with crops." },
  { subject: "Agricultural Science", topic: "Animal Production", question: "Which farm animal is a ruminant?", options: ["Goat", "Pig", "Chicken", "Rabbit"], answer: 0, explanation: "Goats are ruminants and have a multi-compartment stomach." },
  { subject: "Agricultural Science", topic: "Farm Tools", question: "Which tool is commonly used for loosening soil around plants?", options: ["Hoe", "Sickle", "Sprayer", "Rake handle"], answer: 0, explanation: "A hoe is used for activities such as loosening soil and making ridges." },
  { subject: "Agricultural Science", topic: "Soil Fertility", question: "Leguminous crops can improve soil nitrogen mainly through:", options: ["Root nodules containing bacteria", "Deep shade", "Thick stems", "Large flowers"], answer: 0, explanation: "Nitrogen-fixing bacteria in legume root nodules convert atmospheric nitrogen into usable compounds." },

  { subject: "History", topic: "Nigerian History", question: "The amalgamation of Northern and Southern Nigeria took place in:", options: ["1900", "1914", "1922", "1960"], answer: 1, explanation: "The Northern and Southern protectorates were amalgamated in 1914." },
  { subject: "History", topic: "World History", question: "The trans-Atlantic slave trade mainly transported enslaved Africans to:", options: ["The Americas", "Central Asia", "Northern Europe only", "Australia"], answer: 0, explanation: "Millions of enslaved Africans were forcibly transported across the Atlantic to the Americas." },
  { subject: "History", topic: "Nigerian History", question: "Nigeria became independent on:", options: ["1 October 1960", "1 January 1963", "29 May 1999", "1 October 1979"], answer: 0, explanation: "Nigeria gained independence from Britain on 1 October 1960." },
  { subject: "History", topic: "Ancient Civilizations", question: "The ancient city of Rome developed on the banks of the River:", options: ["Tiber", "Nile", "Niger", "Danube"], answer: 0, explanation: "Rome was founded near the River Tiber in Italy." },
  { subject: "History", topic: "Nigerian History", question: "The first republic of Nigeria began in:", options: ["1954", "1960", "1963", "1970"], answer: 2, explanation: "Nigeria became a republic in 1963, beginning the First Republic." },

  { subject: "Computer Studies", topic: "Computer Fundamentals", question: "Which component performs most arithmetic and logical operations?", options: ["CPU", "Keyboard", "Monitor", "Printer"], answer: 0, explanation: "The central processing unit executes instructions and performs arithmetic and logic operations." },
  { subject: "Computer Studies", topic: "Data", question: "Which is the smallest unit of digital information?", options: ["Byte", "Bit", "Kilobyte", "Megabyte"], answer: 1, explanation: "A bit represents a binary value of 0 or 1." },
  { subject: "Computer Studies", topic: "Software", question: "Which software manages hardware and provides services for applications?", options: ["Operating system", "Spreadsheet", "Web page", "Presentation"], answer: 0, explanation: "An operating system manages computer hardware and provides a platform for applications." },
  { subject: "Computer Studies", topic: "Networks", question: "A network that covers a small area such as one office is usually a:", options: ["LAN", "WAN", "Satellite link", "Mainframe"], answer: 0, explanation: "A local area network (LAN) connects devices within a limited area." },
  { subject: "Computer Studies", topic: "Internet Safety", question: "Which is the safest response to an unexpected email asking for your password?", options: ["Reply with the password", "Open every attachment", "Report or delete it without sharing credentials", "Forward it to everyone"], answer: 2, explanation: "Legitimate services should not ask for a password by email; report or delete suspicious messages." },

  { subject: "French", topic: "Vocabulary", question: "What is the French meaning of “bonjour”?", options: ["Good morning / hello", "Good night", "Thank you", "Goodbye"], answer: 0, explanation: "“Bonjour” is a common greeting meaning good morning or hello." },
  { subject: "French", topic: "Grammar", question: "Choose the correct form: Nous ___ à Lagos.", options: ["habite", "habites", "habitons", "habitez"], answer: 2, explanation: "The first-person plural form of habiter is “habitons”: Nous habitons." },
  { subject: "French", topic: "Vocabulary", question: "The French word “livre” means:", options: ["Book", "Window", "Chair", "Road"], answer: 0, explanation: "“Un livre” means a book." },
  { subject: "French", topic: "Grammar", question: "Choose the correct article: ___ école.", options: ["Le", "La", "L’", "Les"], answer: 2, explanation: "Before a vowel sound, the article le or la is shortened to “l’”: l’école." },
  { subject: "French", topic: "Vocabulary", question: "What is the French word for “thank you”?", options: ["Merci", "Pardon", "Bonsoir", "S’il vous plaît"], answer: 0, explanation: "“Merci” means thank you." },
];

function isValidQuestion(value: unknown): value is JambQuestion {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<JambQuestion>;
  return typeof item.subject === "string" && item.subject.trim().length > 0
    && item.subject.length <= 60
    && typeof item.topic === "string" && item.topic.trim().length > 0
    && item.topic.length <= 120
    && typeof item.question === "string" && item.question.trim().length > 0
    && item.question.length <= 2_000
    && Array.isArray(item.options) && item.options.length === 4
    && item.options.every((option) => typeof option === "string" && option.trim().length > 0 && option.length <= 500)
    && Number.isInteger(item.answer) && Number(item.answer) >= 0 && Number(item.answer) <= 3
    && typeof item.explanation === "string" && item.explanation.trim().length > 0 && item.explanation.length <= 3_000;
}

export function normalizeImportedQuestions(value: unknown): JambQuestion[] {
  if (!Array.isArray(value) || !value.every(isValidQuestion)) {
    throw new Error("Imported JAMB questions must include subject, topic, question, four options, answer index, and explanation.");
  }
  return value.map((item) => ({
    subject: item.subject.trim(),
    topic: item.topic.trim(),
    question: item.question.trim(),
    options: item.options.map((option) => option.trim()),
    answer: item.answer,
    explanation: item.explanation.trim(),
  }));
}

// A future ALOC or SdashAPI adapter can map its response to this fixed question shape.
export function createImportedQuestionAdapter(fetchRows: (filters: QuestionBankFilters) => Promise<unknown>): QuestionBankAdapter {
  return {
    async list(filters) {
      const questions = normalizeImportedQuestions(await fetchRows(filters));
      return questions.filter((question) => filters.subjects.includes(question.subject)
        && (!filters.topics?.length || filters.topics.includes(question.topic)));
    },
  };
}

export const localQuestionBank: QuestionBankAdapter = {
  async list(filters) {
    return bank.filter((question) => filters.subjects.includes(question.subject)
      && (!filters.topics?.length || filters.topics.includes(question.topic)))
      .map((question) => ({ ...question, options: [...question.options] }));
  },
};

export async function getExamQuestions(subject: string, count: number): Promise<JambQuestion[]> {
  const questions = await localQuestionBank.list({ subjects: [subject] });
  if (!questions.length) return [];
  const shuffled = [...questions];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return Array.from({ length: count }, (_, index) => ({ ...shuffled[index % shuffled.length] }));
}
