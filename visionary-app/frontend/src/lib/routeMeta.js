/**
 * Per-route meta matrix — drafted by 08-seo, approved by 01-PM (Wave L1).
 * One entry per public landing-pack route. Titles ≤60 chars; descriptions
 * sentence-case, claims-disciplined (MASTER_SPEC §8). Internal surfaces
 * (dashboard/onboarding/dev) are excluded — they keep document defaults.
 */
import { HERO_SIZES, HERO_AVIF_SOURCES, HEROES } from "@/lib/heroVariants";
import { PLANS, PRICING_FAQ } from "@/data/pricingConfig";
import { UNIVERSAL_HERO_AVIF_SRCSET, UNIVERSAL_HERO_SIZES } from "@/lib/universalHero";

/* D3 preload law: the LCP image preload byte-matches the <img> the route
 * actually renders. Persona routes render <picture> (NewPersona), whose
 * first candidate is the AVIF sizeset — so the preload is the AVIF family
 * with type="image/avif" (about half the WebP wire for the same pixels).
 * The universal "/" hero uses the same declarative lifecycle with its
 * responsive student cutout srcset, restored correctly after SPA journeys. */
const heroPreload = (img) => {
  const avif = HERO_AVIF_SOURCES[img];
  return { src: avif.src, srcSet: avif.srcSet, sizes: HERO_SIZES, type: "image/avif" };
};
const universalHeroPreload = {
  srcSet: UNIVERSAL_HERO_AVIF_SRCSET,
  sizes: UNIVERSAL_HERO_SIZES,
  type: "image/avif",
};

export const ROUTE_META = {
  "/": {
    title: "Visionary — Learn, ask, practice, and build",
    description: "One intelligence that helps anyone learn, teach, support, and build. Start free with Visionary.",
    image: "/og-image.jpg",
    preloadImage: universalHeroPreload,
  },
  "/student": {
    title: "Visionary for students | Learn at your pace",
    description: "Understand every concept deeply, practice with feedback, and build real projects — in the language you think in.",
    image: "/og-image.jpg",
    preloadImage: heroPreload(HEROES.studentHero),
  },
  "/teacher": {
    title: "Visionary for teachers | Prepare and teach",
    description: "Prepare lessons, assign practice, and see evidence-backed insights — Visionary assists, you stay in control.",
    image: "/og-image.jpg",
    preloadImage: heroPreload(HEROES.teacherHero),
  },
  "/parent": {
    title: "Visionary for parents | Follow their progress",
    description: "Get plain-language summaries of your child's learning, connect with teachers, and know how to help each week.",
    image: "/og-image.jpg",
    preloadImage: heroPreload(HEROES.parentHero),
  },
  "/professional": {
    title: "Visionary for professionals | Grow your skills",
    description: "Learn from real work problems, practice interviews, and build a portfolio of evidence-backed skills at your pace.",
    image: "/og-image.jpg",
    preloadImage: heroPreload(HEROES.proHero),
  },
  "/organization": {
    title: "Visionary for organizations | Teach at scale",
    description: "Give your institution one workspace for classes, cohorts, insights, and safety controls your people can trust.",
    image: "/og-image.jpg",
    preloadImage: heroPreload(HEROES.orgHero),
  },
  "/how-it-works": {
    title: "How Visionary works",
    description: "Follow a question about scale from the first sketch to a floor plan. Explore Visionary’s plans for your role and what a free adult account offers today.",
    image: "/og-image.jpg",
  },
  "/help": {
    title: "Help Center | Visionary",
    description: "Find answers about your Visionary account, learning, billing and privacy. Reset a password or contact the team.",
    image: "/og-image.jpg",
  },
  "/pricing": {
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Product",
        name: "Visionary",
        description: "Create a free adult account and explore Visionary’s learning plans.",
        brand: { "@type": "Brand", name: "Visionary" },
        offers: PLANS.filter(plan => plan.id === "start").map(plan => ({
          "@type": "Offer", name: plan.name, price: String(plan.monthly), priceCurrency: "INR",
        })),
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: PRICING_FAQ.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
    title: "Pricing | Visionary",
    description: "Start with a free account. Compare Personal and Family billing previews in Indian rupees, or contact Visionary about your organization.",
    image: "/og-image.jpg",
  },
  "/download": {
    title: "Download Visionary",
    description: "Use Visionary on the web. Check browser access for your phone, tablet or computer and see the status of native apps.",
    image: "/og-image.jpg",
  },
  "/about": {
    jsonLd: [{
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Visionary",
      url: "https://visionary.org.in",
      description: "Visionary builds an education product with role-based workspaces for learning, teaching, and building.",
      founder: { "@type": "Person", name: "Md Shahid Ali" },
    }],
    title: "About Visionary",
    description: "Who we are and what we build: one learning flow with role-based workspaces for students, teachers, parents, professionals, and organizations.",
    image: "/og-image.jpg",
  },
  "/research": {
    title: "Research | Visionary",
    description: "Explore Visionary’s open questions about learning, the evidence we would look for, and the current publication status.",
    image: "/og-image.jpg",
  },
  "/community": {
    title: "Community | Visionary",
    description: "Explore Visionary’s plans for class discussions, teacher moderation, and the personal learning workspace available today.",
    image: "/og-image.jpg",
  },
  "/updates": {
    title: "Updates | Visionary",
    description: "Read dated development notes from Visionary and choose the topics to include in an email request.",
    image: "/og-image.jpg",
  },
  "/partners": {
    title: "Partners | Visionary",
    description: "Explore a partnership enquiry route and find out whether a public Visionary partner directory is available.",
    image: "/og-image.jpg",
  },
  "/referral": {
    title: "Refer a friend | Visionary",
    description: "Share the registration link or a public Visionary page for a student, teacher, parent, professional or organization.",
    image: "/og-image.jpg",
  },
  "/privacy": {
    title: "Privacy policy | Visionary",
    description: "How Visionary collects, uses, and protects your data — explained in plain language.",
    image: "/og-image.jpg",
  },
  "/terms": {
    title: "Terms of service | Visionary",
    description: "The terms that govern your use of Visionary.",
    image: "/og-image.jpg",
  },
  "/cookies": {
    title: "Cookie policy | Visionary",
    description: "How Visionary uses cookies and the controls you have.",
    image: "/og-image.jpg",
  },
  "/safety": {
    title: "Safety | Visionary",
    description: "Email a learner safety concern, check age restrictions at setup and read about the proposed family and school safeguards.",
    image: "/og-image.jpg",
  },
  "/security": {
    title: "Security | Visionary",
    description: "How Visionary protects your account and data with layered security practices.",
    image: "/og-image.jpg",
  },
  "/accessibility": {
    title: "Accessibility | Visionary",
    description: "Our commitment to an accessible product for every learner, teacher, and parent.",
    image: "/og-image.jpg",
  },
  "/careers": {
    title: "Careers | Visionary",
    description: "See how Visionary works and how to introduce yourself. There are no public roles listed right now.",
    image: "/og-image.jpg",
  },
  "/contact": {
    title: "Contact | Visionary",
    description: "Find the email address for product help, institutional enquiries, safety, media, research, careers or a formal privacy grievance.",
    image: "/og-image.jpg",
  },
  /* Auth surfaces (login/register/recovery) are owned by the auth pack — the
     head system leaves them untouched, per Head-of-Product scope decision. */
};

/* Per-persona OG share cards (L6). Other routes share og-image.jpg (JPEG q90 — crawler-friendly, 6x lighter than PNG). */
export const PERSONA_OG = {
  "/": "/og-image.jpg",
  "/student": "/og-student.jpg",
  "/teacher": "/og-teacher.jpg",
  "/parent": "/og-parent.jpg",
  "/professional": "/og-professional.jpg",
  "/organization": "/og-organization.jpg",
};

/* 404 fallback applies to any path that is not an internal or auth surface. */
const AUTH_PATHS = ["/login", "/signin", "/register", "/forgot-password", "/forgot-user-id", "/reset-password", "/auth/action"];
export const ROUTE_EXACT = (pathname) =>
  !pathname.startsWith("/dashboard") && !pathname.startsWith("/onboarding") && !pathname.startsWith("/dev") &&
  !AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));

/* Public routes shipped in sitemap.xml (no redirects, no auth/internal/utility routes). */
export const SITEMAP_ROUTES = [
  "/", "/student", "/teacher", "/parent", "/professional", "/organization",
  "/how-it-works", "/help", "/pricing", "/download", "/about", "/research", "/community",
  "/updates", "/partners", "/referral", "/privacy", "/terms", "/cookies",
  "/safety", "/security", "/accessibility", "/careers", "/contact",
];
