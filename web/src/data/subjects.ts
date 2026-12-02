export const subjectGroups = [
  {
    name: "Science",
    subjects: ["Mathematics", "Further Mathematics", "Biology", "Chemistry", "Physics", "Computer Science", "Basic Science", "Agricultural Science"],
  },
  {
    name: "Arts & Humanities",
    subjects: ["English", "Literature", "History", "Geography", "Government & Civics", "French", "Yoruba", "Igbo", "Hausa", "Civic Education", "Religious Studies", "Art & Design"],
  },
  {
    name: "Commercial & Finance",
    subjects: ["Economics", "Accounting", "Commerce", "Business Studies", "Financial Literacy", "Entrepreneurship", "Office Practice"],
  },
] as const;

export const subjectOptions = subjectGroups.flatMap((group) => group.subjects);
