export const HELP_TOPICS = [
  {
    id: "account", label: "Accounts and sign-in", summary: "Create a profile, sign in or recover a password.",
    articles: [
      { q: "How do I create an account?", a: "If you’re 18 or older, register for free, verify your sign-in and choose a role during setup. You can choose your preferred learning language there too.", keys: "join start sign up signup register onboarding language preferences", to: "/register", action: "Create a free account" },
      { q: "How do I reset my password?", a: "Enter the email address you use with Visionary on the password reset page. If it’s linked to an eligible account, you can use the link in the email to choose a new password.", keys: "forgot forgotten locked recover login change reset email", to: "/forgot-password", action: "Reset your password" },
      { q: "Who can help me change my sign-in email address?", a: "Contact the account team about a change to your sign-in email. Tell them which sign-in method you use so they can advise you on the next step.", keys: "update replace email address change identity login", to: "mailto:hello@visionary.org.in", action: "Email the account team" },
      { q: "How can I contact support about my account?", a: "Email the Visionary team with the step you were trying to complete and what happened.", keys: "contact support human email help account issue problem", to: "mailto:hello@visionary.org.in", action: "Email the support team" },
      { q: "How do I sign in on another device?", a: "Open Visionary in your browser and use the same account and sign-in method. Your profile and any saved learning history stay with your account.", keys: "login new phone computer sync log in", to: "/login", action: "Sign in to Visionary" },
    ],
  },
  {
    id: "learning", label: "Learning and work", summary: "Find saved learning and explore planned lessons and projects.",
    articles: [
      { q: "Where can I find my saved learning?", a: "Sign in and open Learning to revisit any sessions saved to your account. A new account starts with an empty history.", keys: "student history continuity memory progress remember resume view see find my learning", to: "/dashboard/learn", action: "Open saved learning" },
      { q: "Can I ask a question or practise a lesson?", a: "Guided explanations and practice with hints are in development. How it works walks through a learning example you can explore now.", keys: "ask question interactive teaching practice first lesson", to: "/how-it-works", action: "Explore the learning example" },
      { q: "How is Visionary designed for work?", a: "The Professional page shows how a question from work could become something to practise or build. Guided projects are in development.", keys: "career professional skill job build workplace", to: "/professional", action: "Explore Visionary for professionals" },
    ],
  },
  {
    id: "teaching", label: "Teaching and classes", summary: "Explore lesson planning and classroom progress.",
    articles: [
      { q: "Can I adapt a lesson for my class?", a: "The Teacher page describes how Visionary is designed to help explain a concept in different ways. Interactive lesson adaptation is in development.", keys: "teacher teaching classroom change lesson prepare", to: "/teacher", action: "Explore Visionary for teachers" },
      { q: "Can I see which students understood a lesson?", a: "Classroom progress reporting is in development. The Teacher page explains the questions those reports are intended to help teachers answer.", keys: "insight teaching class assessment learner reports", to: "/teacher", action: "Read about classroom progress" },
    ],
  },
  {
    id: "family", label: "Family and privacy", summary: "Understand family billing, guardians and personal data.",
    articles: [
      { q: "What learning information can a parent see?", a: "Family billing gives the plan owner no access to another person’s learning history. Guardian reports are in development and require a verified relationship and separate permission.", keys: "parent guardian child children report permission family members", to: "/parent", action: "Explore Visionary for parents" },
      { q: "How do I request a copy or deletion of my data?", a: "The Privacy policy explains how to request access, correction or deletion. Visionary may ask you to verify your identity.", keys: "erase delete remove export privacy personal data account close download copy", to: "/privacy", action: "Read the Privacy policy" },
    ],
  },
  {
    id: "billing", label: "Plans and billing", summary: "Compare prices and find your account’s billing options.",
    articles: [
      { q: "What do Personal and Family cost?", a: "You can create an adult account for free. Pricing shows Personal and Family test prices by month or year. Comparing a plan here collects no payment.", keys: "price pricing monthly annual yearly cost free subscription family seats", to: "/pricing", action: "Compare billing previews" },
      { q: "Where can I change or cancel a plan?", a: "Open Plans & payments with the account that manages billing. When test billing is available, you can review the terms and renewal options recorded for that account.", keys: "payment charges charged subscription unsubscribe renewal invoice cancel", to: "/dashboard/subscription", action: "Open Plans & payments" },
    ],
  },
  {
    id: "devices", label: "Apps and devices", summary: "Use Visionary in a browser on your phone, tablet or computer.",
    articles: [
      { q: "Do I need to install an app?", a: "You can use Visionary in a modern web browser. The Downloads page lists the status of the desktop and mobile apps.", keys: "download install ios iphone android mac windows linux tablet phone requirements device", to: "/download", action: "Check app availability" },
      { q: "Can I pick up where I left off on another device?", a: "Sign in with the same account to see your profile and saved learning history. Resuming an active lesson across devices is in development.", keys: "sync computer laptop switch continue", to: "/how-it-works", action: "See how learning works" },
    ],
  },
  {
    id: "organization", label: "Schools and organizations", summary: "Ask about pricing and introducing Visionary to a group.",
    articles: [
      { q: "Who can discuss Visionary for our organization?", a: "Schools, colleges, coaching teams and workplaces can contact the partnerships team. Include the kind of group you support and what you’d like to explore.", keys: "institution organisation organization school college workplace team rollout admin", to: "/contact#organization-enquiries", action: "Contact the partnerships team" },
      { q: "Is education pricing available?", a: "Institutional pricing is discussed directly with Visionary. The partnerships team can answer questions about terms for your group.", keys: "education discount institutional pricing cost school", to: "/contact#organization-enquiries", action: "Ask about institutional pricing" },
    ],
  },
  {
    id: "safety", label: "Safety and reporting", summary: "Report a concern or read about account protections.",
    articles: [
      { q: "How do I report a safety concern?", a: "Email the safety team and describe what happened and where you saw it. If the concern is urgent, explain why in your message.", keys: "report harmful inappropriate urgent unsafe abuse incident contact", to: "mailto:safety@visionary.org.in", action: "Email the safety team" },
      { q: "What protections are planned for younger learners?", a: "The Safety page describes the approach to younger learners and guardian involvement. Independent account registration is for adults.", keys: "child children minor age appropriate family control safe", to: "/safety", action: "Read about safety" },
    ],
  },
];

const words = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/);
const commonWords = new Set("a about am an and are can could do does for how i in is it like me much my of on or our please the to want we what where will with would you your".split(" "));

export function findHelpArticles(query) {
  const terms = words(query).filter(word => word && !commonWords.has(word));
  if (!terms.length) return [];
  const matches = text => {
    const candidates = words(text);
    return terms.every(term => candidates.some(word => word.startsWith(term)));
  };
  const direct = [];
  const related = [];
  for (const topic of HELP_TOPICS) {
    for (const article of topic.articles) {
      const subject = [topic.label, article.q, article.keys].join(" ");
      if (matches(subject)) direct.push(article);
      else if (matches(subject + " " + article.a)) related.push(article);
    }
  }
  return direct.length ? direct : related;
}
