# Visionary · Chapter and classroom review

20 December 2026 · Student and teacher web workspaces · Local build

**Release decision — further verification required.** The student can follow a concrete example through a question, a retry and a project. Teachers can demonstrate the same material without entering the publishing flow. A product-wide claim of Apple-level quality would exceed the evidence from browser tests. The service, device and curriculum gaps below remain open.

## What changed

| Starting point | What got in the way | What people can do now |
| --- | --- | --- |
| Student chapter | The chapter title and official document dominated the page. Five examples covered only part of the two tested courses. | See an illustration of the actual activity beside Explore. Change one value, compare readings, check a prediction and review the reason. The official syllabus remains a separate link. |
| Switching tasks | Leaving the question lost the current answer. | Return from Ask or Build to the same step. A short-lived, account-, workspace- and release-scoped memory entry restores a choice and checked state in the current tab. The activity link carries the chapter, step, language and setting. Reloading or expiry clears the temporary answer. |
| Student and teacher Ask | A chapter name alone omitted the selected values. A blank conversation could be created with one tap. | Review the diagram and reading at the composer. Add to question inserts editable text without sending. Unchecking the chapter hides the linked preview. Text already inserted stays under the writer’s control. A blank server draft now requires an explicit Create draft action. |
| Build | An empty project list offered only a blank document. | Open the illustrated picker, search by activity, choose an idea or start blank. Project creation remains explicit. A suggested brief can only enter a newly created empty draft by request. |
| Other subjects | A formula-based activity would be a poor fit for an English text or a history chapter. | Start a reading journal, timeline, comparison, diagram, worked example or study notes. The subject sets the prompts and the selected chapter suggests the title. The prompts are authored questions. They do not summarize the textbook. |
| Teacher preparation and assignments | A teacher had to make a draft to demonstrate an example. The curriculum title “Chapter–3” prevented a match. | Open a teaching example, select a value and present it. Reuse a title, preview a matching topic in a draft or insert instructions into an empty editor. The preview preserves existing instructions and leaves class, due date and publishing choices with the teacher. |
| Teacher Growth | An empty form provided little guidance on a measurable goal. | Choose a starting point about discussion or feedback, then edit the goal and evidence before creating it. |

## Design decisions and references

I used the supplied Apple visual rule SVG to connect role needs, interface references, implementation and verification. The Apple Store screenshots informed the space around the main subject, the alignment of actions and the use of a single focused sheet. The two supplied Classroom empty states informed the restraint around empty lists. The original Visionary covers remain in place.

- [Apple Design Resources](https://developer.apple.com/design/resources/), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) and [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) informed the separation of headings, readable text, actions and compact presentations.
- [Apple Books iOS](https://mobbin.com/screens/f4100da8-5edc-46ba-93bf-a68d2a541c02?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed chapter selection. [Brilliant iOS](https://mobbin.com/screens/3b7ce1ce-dc9d-4b67-b4f2-b9071be6f81c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the diagram, single question and retry.
- [Google Gemini iOS](https://mobbin.com/screens/bf2470dd-8854-4c62-a77d-f7608693ff0e?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Google Gemini Web](https://mobbin.com/screens/91df3a07-3cd3-451c-9385-e5fe9ead681d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the placement of removable context near the composer. [Apple’s guidance on generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai) informed review before sending.
- [PandaDoc Web](https://mobbin.com/screens/da762fd3-f25c-4f17-89a7-a4cb8819454a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the searchable picker. [Google Classroom Web](https://mobbin.com/screens/0c8ad6a6-6431-409c-adb8-a28e69eac853?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and the [due date flow](https://mobbin.com/flows/10e0d914-2c54-477c-b16c-ecfafe62c5c7) informed separation of authoring and class settings. I searched Classroom and inspected relevant flows and screens in the in-app browser. The review covered selected references.
- Formula checks included [Faraday’s law](https://openstax.org/books/university-physics-volume-2/pages/13-1-faradays-law), [wave interference](https://openstax.org/books/university-physics-volume-3/pages/3-summary), [radioactive decay](https://openstax.org/books/university-physics-volume-3/pages/10-3-radioactive-decay) and [inverse trigonometric functions](https://openstax.org/books/algebra-and-trigonometry/pages/8-3-inverse-trigonometric-functions). The public sources provide a cross-check. The activities and SVGs are original and require subject review before release.

## What the checks cover

I opened all 14 subjects on the local student account. I followed the 14 Physics and 10 Mathematics chapter entries to their activities. Two entries for Relations and Functions share an example, giving 23 distinct models. I also opened a chapter in each remaining subject. Those chapters use study prompts. Full teaching content for every topic is still pending.

The final matrix records **660 distinct view, state and viewport checks**, 442 for student and 218 for teacher. It includes repeated page families, selected dark appearances, Hindi and Bengali screens, empty states, keyboard behavior and a short landscape viewport. I measured horizontal page overflow, scroll width against selected visible elements and unloaded visible images. The final samples raised no flags in those three checks. Measurements do not establish content accuracy, interaction quality or device compatibility.

The gallery includes 528 current captures across 131 views and 30 paired comparisons. Sensitive screens including the student directory, grades and returned work are omitted from the gallery. Phone, tablet, wide and landscape sizes were simulated in the in-app browser at 320, 390, 768, 834, 844, 1024, 1440 and 1920 CSS pixels. The sizes describe the requested CSS viewports. Original captures are preserved, and the displayed file dimensions can differ from the requested width by up to six pixels. The comparison HTML contains both Ask images. The browser disallowed local file navigation, so the standalone board could not be visually rendered in that browser. The underlying application screenshots were inspected directly.

**Local validation** passed for the production build, lint, type checks, 1,132 frontend tests, repository layout and surface audit. The repository-wide audit still labels 58 declarations missing, 47 preview and 63 intentionally unreleased. These are counts of controls across the repository. They do not measure completed roles or screens. Hosted verification is false.

**Data boundary.** Testing the original New conversation control created one empty Matrices draft on the local student account. I verified its zero-length text and archived only that draft. I then verified Cancel and Escape on the revised dialog. No question was sent, invitation issued, classroom work published or grade changed. The teacher goal, lesson title and project drafts shown in the review were left unsaved. No deployment was performed.

## Remaining product review

The comparison uses the Visionary master product document, the student and teacher role descriptions and the current product status in this worktree. The product vision remains the acceptance target.

| Goal | Current evidence | Still needed |
| --- | --- | --- |
| Teach each learner at the right level | A real chapter, interactive reading, targeted hint, explanation and follow-on task work together. | Educator and language review, prerequisites and age-appropriate alternatives, broader authored coverage, and evidence that home recommendations reflect real goals and due work. |
| Measure durable progress | Practice and Progress retain their own server-backed records. The ungraded example remains temporary. | Objective-level attempts, reflection, spaced review and recovery across sessions and devices. Do not count local exploration as mastery. |
| Ask and Build across workspaces | Both roles can use shared question and project tools. The server reported unavailable AI replies and project assistance. | Enabled providers for generated answers, voice, citations, interruption, error recovery and language quality. Exercise versioned project saves, source associations, feedback and sharing in controlled accounts. |
| Teach and follow through | Topic search, lesson planning, presentation, assignment preview, submissions, feedback, gradebook, class library and teaching goals were exercised. | Publish a version in a test class with separate users, submit, grade and return it. Verify permission revocation, interrupted writes, accommodations and the next teacher intervention. |
| Ship confidently | Responsive checks caught weak dark contrast and excessive height on landscape screens. Both were fixed and rechecked. | Real iPhone and iPad Safari, desktop Safari, screen readers, keyboard and zoom across all paths, large text, right-to-left layouts, weak networks and independent student and teacher usability review. Check hosted services, including payments where unavailable. |

The code patch is incremental against the pre-review state of the running `codex/visionary-live-product` worktree at `2480e8c48`, which already included earlier uncommitted work. The separate `dev` checkout stayed on its original revision.
