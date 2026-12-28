# Visionary student and teacher workspaces

20 December 2026 · Local implementation and visual evidence

[Browse the responsive screens](../../../artifacts/research/visual-workspaces-20261220/Visionary-review.html) · [Compare Student Home](../../../artifacts/research/visual-workspaces-20261220/student-comparison.html) · [Compare Teacher Home](../../../artifacts/research/visual-workspaces-20261220/teacher-comparison.html)

The desktop and phone captures come from the local student and teacher workspaces. The supplied `apple visual rule.svg` diagrams how Apple design and Google workflows lead to product requirements, implementation, browser checks and independent review. It contains no mockup. For the original view I used the existing signed-in screens. The revised views use the same class, chapter counts, project, draft and assignment.

## Decisions from the second review

| User task | What the references show | What changed in Visionary |
| --- | --- | --- |
| Resume an activity | On [Apple Books](https://mobbin.com/screens/55584e59-48c8-4587-9c69-9099a12d8957?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) a small cover identifies the current book alongside progress. [Apple Schoolwork](https://apps.apple.com/us/app/schoolwork/id1355112526) shows real activity titles and status in its iPad screenshots. | The student's saved project and teacher's draft each have a small activity symbol, title, saved context and one primary action. The action moves below the title on narrow screens. A lesson opens with Edit lesson and an assignment draft with Edit assignment. |
| Choose a subject | [Apple Classroom](https://apps.apple.com/us/app/classroom/id1085319084) uses colored class tiles with names and symbols. [Apple Notes](https://mobbin.com/screens/6803ba2d-cae1-4972-b257-eace657606e0?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) puts the name and count together in the folder list. | Each subject shows its name, chapter count and distinct symbol. Home and Learn no longer show “From your interests”. The existing order and link to all subjects remain. Class, board and year have a separate line on phones. |
| Find a student or review work | The People view in [Google Classroom](https://mobbin.com/screens/ae4bc193-bb0f-4b3a-afd9-8639d8311e12?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) groups teachers and students. [Google Classroom](https://mobbin.com/screens/a2fb2a8d-4e02-43f7-ae36-5a2467bd2d28?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) also shows class membership separately from coursework. Apple's Schoolwork iPad screenshots group assignments by state. | Students opens the selected class list. The sidebar Students link opens the directory. Submissions opens the review view. These terms carry through the class tabs, search, gradebook, assignment settings and review filters. Home reserves space for assignments while their data arrives. |
| Tell which assignment is due | The [Google Classroom](https://mobbin.com/screens/fb502304-d5bc-46df-b49c-3b14ef2cdb58?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) class view keeps work tied to the selected class. | An assignment keeps the class name and full date next to its title. A compact calendar tile helps locate the date. In a wide window classes and assignments sit side by side. They stack in a narrow window. |
| Start for the first time | [Apple’s writing guidance](https://developer.apple.com/videos/play/wwdc2022/10037/) considers what a person needs to know to make the next decision. | The student sees what the curriculum contains and one Choose a subject button. The teacher can create a first class or prepare a lesson. English, Hindi and Bengali examples are available in the gallery. |
| Use different screen sizes | [Apple’s layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) addresses adapting a layout to its available space. | Phone navigation sits at the bottom. Tablet navigation keeps short labels on a compact rail. A wider screen expands the sidebar. The number of subject columns depends on the available content width. Spacing, colors and breakpoints here are Visionary design decisions. |

The correction removed the generated scene illustrations. [StudyArt](../../../frontend/src/components/ui/StudyArt.jsx) uses the existing Lucide library and a [subject lookup](../../../frontend/src/lib/studyArt.js). The visible link contains the name, count or activity. Icons are decorative for assistive technology. [SubjectCover](../../../frontend/src/components/ui/SubjectCover.jsx) respects an explicitly chosen photo, tint or jacket. No Apple or Mobbin screenshots or new generated media ship with the site.

The layout rules live in [learning-collection.css](../../../frontend/src/styles/learning-collection.css). [Student Home](../../../frontend/src/components/student/StudentHome.jsx), [Teacher Home](../../../frontend/src/components/dashboard/ConnectedTeacherHome.jsx) and [Learn](../../../frontend/src/components/dashboard/PersonalCurriculum.jsx) use the shared symbols. Related changes cover classes, lesson drafts, teacher library, projects, Guide context, practice, progress, connections, teaching goals, privacy and settings. Existing project history, permissions, class membership and saved-work behavior remain in place. Empty and unavailable states preserve the information supplied by the product.

## How to read the reference search

I queried all 75 product names in the request separately in Mobbin. I inspected a direct match for 21 products and related material for 11. For 43 I could not verify a matching screen. The search register includes 39 further names from the attached brief. The Google app’s notebooks flow is adjacent evidence for NotebookLM. I could not verify a standalone NotebookLM screen. I used the official iPad screenshots linked above for Classroom and Schoolwork after the Mobbin searches returned unrelated apps.

## Google workflows checked in Mobbin

Each link below is the exact flow requested in the brief. I inspected all 39 positions across these flows, including intermediate forms, warnings and confirmations. These are references for behavior. They do not establish that Visionary has an equivalent enabled integration.

| Web flow | Positions | Observation and application |
| --- | --- | --- |
| [Google Classroom · Creating a class](https://mobbin.com/flows/3ed54568-9a72-4169-98b2-88b3f89fa4fd?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 12 | The create menu leads to a school-use notice, class form, stream and separate content, people and grades. Keep management separate from the class identity. |
| [Google Classroom · Joining a class as a student](https://mobbin.com/flows/c6a9dfb6-ed5a-48af-b486-66d15e372a0b?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 7 | The account appears before the code. A failed code returns to the form. Visionary retains its join form and does not show an unconfirmed membership. |
| [Google Classroom · Creating an assignment](https://mobbin.com/flows/ccb614ec-ccef-4802-a93a-4d5fb72eaa31?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 7 | The editor separates instructions, attachments, audience and due date. A confirmation precedes the published item. Keep preparation and publishing distinct. |
| [Google Classroom · Creating a doc](https://mobbin.com/flows/35560666-1d4d-4a81-92b5-522c2b259f18?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 3 | Document creation and access have separate steps. The project and lesson remain private until the product explicitly shares them. |
| [Google Drive · Sharing a folder](https://mobbin.com/flows/ea8edab4-146b-46dc-b96a-7a095e3d6bc0?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 7 | The selected folder, current access, recipient and message remain identifiable. A visible access control conveys the permission. No action was taken on any real Drive folder. |
| [Google Gemini · Creating a chat](https://mobbin.com/flows/27f23501-1817-4668-b685-7ae30a16e483?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | 3 | The composer, past chats and new-chat state are separate. Visionary keeps the lesson context visible without suggesting that a disabled reply service is operating. |

Google’s [assignment guide](https://support.google.com/edu/classroom/answer/6020265?hl=en-EN) and [notebook source guide](https://support.google.com/notebooklm/answer/16164461?hl=en) supplement these examples. The latter led to Google’s Gemini notebook help. Mobbin returned notebooks in the Google app. That is related evidence only for standalone NotebookLM.

## Additional iOS flows

I opened all 74 positions in these 14 examples. This total excludes the six web flows above. Each entry covers the named journey only.

- [Apple Books · Creating a new collection](https://mobbin.com/flows/c01c6826-1089-4f08-928e-cb5898ae84d4?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). Named collections sit below built-in ones.
- [Apple Music · Creating a playlist](https://mobbin.com/flows/a0cd6186-26b8-450d-8714-33c92090e419?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (7). A selected cover follows the playlist into its detail.
- [Apple TV · Watching an episode](https://mobbin.com/flows/c3ab6524-d7be-4246-a516-1ecbd420c684?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (5). The episode shelf gives way to a player with transient controls.
- [Apple Podcasts · Following a show](https://mobbin.com/flows/b6b3ee96-5967-48c7-8a6f-526cb60264b4?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). Following changes the action and offers notification choices.
- [Apple Photos · Creating an album](https://mobbin.com/flows/2af3e5d4-b70e-4c71-817c-140b7dd5812e?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). The selected photo stays visible while naming the album.
- [Google · Creating a notebook](https://mobbin.com/flows/1c9ec9ee-05b1-407d-ae44-33493a832867?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (5). The notebook sidebar leads to naming and a state with sources.
- [Google · Searching Google](https://mobbin.com/flows/84033f5b-6e9c-4c06-a260-079a3882941a?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (12). The search field persists across result formats.
- [Apple Wallet · Home](https://mobbin.com/flows/6c864cb4-d7cd-4668-ab2c-bd18414efc95?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (3). Stacked cards retain their distinct appearances.
- [Apple Mail · Sending an email](https://mobbin.com/flows/a1525872-8c07-4544-b560-a21c5eeadacb?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). The composer returns to the inbox with an undo option.
- [Freeform · Creating a board](https://mobbin.com/flows/dde023e5-28bd-4c1a-9997-1ed649084d7d?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). The empty list leads to a working canvas.
- [Apple Fitness · Starting a workout](https://mobbin.com/flows/f97300d4-50f0-496f-8258-de3c7c2d9218?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (4). An action becomes a live reading with controls.
- [Stocks · Searching stocks](https://mobbin.com/flows/92580dfd-df22-4cd2-b641-08e44b9750d6?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (3). A search narrows named items with values.
- [Apple Home · Adding an accessory (Bridge)](https://mobbin.com/flows/a80ef666-4be6-45fa-bb59-6443d8fa8c49?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (10). Location and name precede the confirmation. The final view still reports unavailable remote access.
- [Google · Adding sources](https://mobbin.com/flows/8232003a-1529-4e2c-a688-a2965b2a796f?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) (5). The source sheet distinguishes selection, upload and return to the notebook.

## Other primary references

Apple’s [teaching tools](https://www.apple.com/education/k12/teaching-tools/), [Classroom guide](https://support.apple.com/guide/classroom/welcome/web), [Schoolwork teacher guide](https://support.apple.com/guide/schoolwork-teacher/welcome/ios) and [Education Community](https://education.apple.com/) informed the separation of class identity, assigned work and teacher development. [Apple Books](https://www.apple.com/apple-books/) provided collection and reading context. Official guides are recorded separately from Mobbin screenshots.

## Product lookup register

The first 75 rows cover the list in the request. The rest cover Xcode and the extra Google products from the brief. Each name had its own Mobbin screen search. Desktop-only entries used web search and tablet-only entries used iOS search because those are the two supported Mobbin platforms. The third column records the limited first results, including false matches, and does not count them as reviewed apps. The final column includes direct images and follow-up flows actually opened. “Related” identifies the wrong app, a nearby feature or a broader site. “No verified match” describes this search only. It does not describe the entire Mobbin catalog.

| Requested product | Platform and query | First product labels | Visual evidence |
| --- | --- | --- | --- |
| Apple Classroom | iOS · Apple Classroom class list | ClassPass, Brainly | No verified match |
| Apple Schoolwork | iOS · Apple Schoolwork assignments | Coursera, ClickUp, Jira Cloud | No verified match |
| Apple Education | Web · Apple Education home | Apple | Related · [Today at Apple](https://mobbin.com/screens/04a9970d-c384-4b97-85f8-59714c5ea78d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Teacher | Web · Apple Teacher learning center | Apple | Related · [Session collection](https://mobbin.com/screens/42baaf04-f997-44e1-9474-c1d8283cdf3a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Education Community | Web · Apple Education Community home | Apple | Related · [Session collection](https://mobbin.com/screens/42baaf04-f997-44e1-9474-c1d8283cdf3a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Classroom | Web · Google Classroom classes | Google Classroom | Viewed [Class detail](https://mobbin.com/screens/fb502304-d5bc-46df-b49c-3b14ef2cdb58?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google NotebookLM | Web · Google NotebookLM notebooks | Bonsai, Canva, Mercury | Related · [Google app notebooks](https://mobbin.com/flows/1c9ec9ee-05b1-407d-ae44-33493a832867?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google | iOS · Google home | No screens | Viewed [Searching Google](https://mobbin.com/flows/84033f5b-6e9c-4c06-a260-079a3882941a?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Notes | iOS · Apple Notes notes list | Apple Notes | Viewed [Notes list](https://mobbin.com/screens/fc30f48f-5db0-4805-abc2-0cc575be0dcb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Freeform | iOS · Freeform boards | Instagram, Rover | Viewed [Creating a board](https://mobbin.com/flows/dde023e5-28bd-4c1a-9997-1ed649084d7d?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Pages | iOS · Pages documents | Linear Mobile, Wealthfront | No verified match |
| Numbers | iOS · Numbers spreadsheets | N26, Google Maps | No verified match |
| Keynote | iOS · Keynote presentations | Calm Sleep, TED | No verified match |
| Files | iOS · Files browse | Google Gemini, Linear Mobile | No verified match |
| Reminders | iOS · Reminders lists | Amazon Shopping, stoic., Slack | No verified match |
| Calendar | iOS · Calendar month | Rover, Partiful | No verified match |
| Shortcuts | iOS · Shortcuts all shortcuts | Rainbow, YouTube | No verified match |
| Journal | iOS · Journal entries | Patreon, Headspace | No verified match |
| Calculator | iOS · Calculator calculator | Amazon Shopping, Aave | No verified match |
| Apple Intelligence | iOS · Apple Intelligence writing tools | No screens | No verified match |
| Siri | iOS · Siri assistant | No screens | No verified match |
| Messages | iOS · Messages conversations | Instagram, Dimensional | Viewed [Messages call screen](https://mobbin.com/screens/42faed4d-877d-4b71-81b9-2904a0dca77f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| FaceTime | iOS · FaceTime recents | Messages, GitHub | Related · [Audio call in Messages](https://mobbin.com/screens/42faed4d-877d-4b71-81b9-2904a0dca77f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Mail | iOS · Mail inbox | N26, Linear Mobile | Viewed [Sending an email](https://mobbin.com/flows/a1525872-8c07-4544-b560-a21c5eeadacb?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Voice Memos | iOS · Voice Memos recordings | Instagram, Translate | No verified match |
| Translate | iOS · Translate translation | Instagram, Translate | Viewed [Translate](https://mobbin.com/screens/6af756e7-f884-42f9-995d-efcbf4a892ca?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Books | iOS · Apple Books home | No screens | Viewed [Creating a new collection](https://mobbin.com/flows/c01c6826-1089-4f08-928e-cb5898ae84d4?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Podcasts | iOS · Apple Podcasts home | No screens | Viewed [Following a show](https://mobbin.com/flows/b6b3ee96-5967-48c7-8a6f-526cb60264b4?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Music | iOS · Apple Music home | No screens | Viewed [Creating a playlist](https://mobbin.com/flows/a0cd6186-26b8-450d-8714-33c92090e419?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple TV | iOS · Apple TV home | No screens | Viewed [Watching an episode](https://mobbin.com/flows/c3ab6524-d7be-4246-a516-1ecbd420c684?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple News | iOS · Apple News today | Apple News | Viewed [Today](https://mobbin.com/screens/2450aa3b-98e8-45ed-a7bc-afb38e478b73?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Games | iOS · Apple Games home | Apple Fitness | Viewed [Game categories](https://mobbin.com/screens/bc4b5ad2-dcdf-4fbb-988a-f1cf2e3476c1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| App Store | iOS · App Store today | Linear Mobile, Instagram, stoic. | No verified match |
| Apple Health | iOS · Apple Health summary | Apple Health | Viewed [Health detail](https://mobbin.com/screens/fd0a3f92-31e3-4505-81eb-45d10b28013d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Fitness | iOS · Apple Fitness summary | Apple Fitness | Viewed [Summary](https://mobbin.com/screens/bdff26b1-deff-4461-ba3c-4a4a8144aba1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Fitness+ | iOS · Apple Fitness+ home | No screens | Related · [Apple Fitness workout](https://mobbin.com/flows/f97300d4-50f0-496f-8258-de3c7c2d9218?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Maps | iOS · Apple Maps places | Apple Maps | Viewed [Place details](https://mobbin.com/screens/ff9a2db4-499c-4bee-87c6-00da5e3d1cdb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Weather | iOS · Weather forecast | (Not Boring) Weather, Google Maps | No verified match |
| Stocks | iOS · Stocks watchlist | Rainbow, Trust Wallet | Viewed [Searching stocks](https://mobbin.com/flows/92580dfd-df22-4cd2-b641-08e44b9750d6?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Photos | iOS · Photos library | Google Gemini, Patreon | Viewed [Creating an album](https://mobbin.com/flows/2af3e5d4-b70e-4c71-817c-140b7dd5812e?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Home | iOS · Apple Home home | No screens | Viewed [Adding an accessory (Bridge)](https://mobbin.com/flows/a80ef666-4be6-45fa-bb59-6443d8fa8c49?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| iOS Settings | iOS · iOS Settings settings | stoic., Jomo | No verified match |
| iPadOS Settings | iOS · iPadOS Settings settings | stoic., Jomo | No verified match |
| macOS System Settings | Web · macOS System Settings settings | Productboard, Linear | No verified match |
| Finder | Web · Finder recents | Google Maps, Dovetail | No verified match |
| Safari | iOS · Safari start page | Google Gemini, Rainbow | No verified match |
| Spotlight | iOS · Spotlight search | Apple Games, Doji | No verified match |
| Control Center | iOS · Control Center controls | Muse, Venmo | No verified match |
| Notification Center | iOS · Notification Center notifications | Timeleft, Messenger | No verified match |
| Screen Time | iOS · Screen Time activity | Instagram, AllTrails | No verified match |
| Passwords | iOS · Passwords passwords | Venmo, Starling | No verified match |
| Wallet | iOS · Wallet cards | Amazon Shopping, Rainbow | Viewed [Home](https://mobbin.com/flows/6c864cb4-d7cd-4668-ab2c-bd18414efc95?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Find My | iOS · Find My devices | Venmo, Expedia | No verified match |
| Apple Tips | iOS · Apple Tips collections | Apple Fitness | No verified match |
| iCloud Home | Web · iCloud Home home | Kickstarter, TikTok | No verified match |
| iCloud Notes | Web · iCloud Notes notes list | Coursera, Evernote | No verified match |
| iCloud Drive | Web · iCloud Drive files | Dropbox, Dovetail | No verified match |
| iCloud Mail | Web · iCloud Mail inbox | Mailchimp, Superhuman Mail | No verified match |
| iCloud Calendar | Web · iCloud Calendar month | Mailchimp, Superhuman Docs | No verified match |
| iCloud Photos | Web · iCloud Photos library | Mailchimp, Air | No verified match |
| iCloud Reminders | Web · iCloud Reminders lists | Fabric, Pi | No verified match |
| Pages for iCloud | Web · Pages for iCloud documents | Dovetail, Superhuman Docs | No verified match |
| Numbers for iCloud | Web · Numbers for iCloud documents | Bonsai, Dovetail | No verified match |
| Keynote for iCloud | Web · Keynote for iCloud presentations | Superhuman Docs, Grammarly | No verified match |
| Apple Music Web | Web · Apple Music home | No screens | No verified match |
| Apple Maps Web | Web · Apple Maps maps | Apple | Related · [Store directions](https://mobbin.com/screens/11007784-71b5-4635-b2da-180125a4d0be?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple TV Web | Web · Apple TV home | No screens | No verified match |
| Apple Podcasts Web | Web · Apple Podcasts home | No screens | No verified match |
| Apple Account | Web · Apple Account sign in | Apple | Related · [Store sign-in](https://mobbin.com/screens/d824ca3a-4bdc-4fc9-bb48-3761ff8d07ed?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Support | Web · Apple Support home | No screens | No verified match |
| Apple Developer | Web · Apple Developer discover | Apple | Related · [Apple site footer](https://mobbin.com/screens/fe846c3b-7245-4573-a09f-8479c1200f4d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| App Store Connect | Web · App Store Connect apps | Nike, Fabric | No verified match |
| Apple Business Manager | Web · Apple Business Manager devices | Apple | Related · [Personal devices](https://mobbin.com/screens/88bebc9b-ff6b-4994-bfd2-4327d50450fc?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple School Manager | Web · Apple School Manager classes | Apple | Related · [Education workshop](https://mobbin.com/screens/814f68fd-eddf-4b07-bf6f-f664eddea5d8?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Apple Store Web | Web · Apple Store store | Apple | Viewed [Retail store sessions](https://mobbin.com/screens/53fe8fcb-11ce-432c-b9a8-9461765acfac?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |

### Additional products from the brief

| Product | Platform and query | First product labels | Visual evidence |
| --- | --- | --- | --- |
| Xcode | Web · Xcode projects | GitHub, Contra | No verified match |
| Google Assignments | Web · Google Assignments assignments | Bonsai, GitHub | No verified match |
| Google Practice Sets | Web · Google Practice Sets practice | Google Gemini | No verified match |
| Google Read Along | iOS · Google Read Along reading | Google | No verified match |
| Google for Education | Web · Google for Education home | Kickstarter, TikTok | No verified match |
| Google Workspace for Education | Web · Google Workspace for Education home | No screens | No verified match |
| Google Gemini | Web · Google Gemini conversation | Google Gemini | Viewed [Chat home](https://mobbin.com/screens/f3b9012f-3f75-433b-a9e0-c70c2a39e9bc?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Gemini Live | iOS · Gemini Live voice conversation | No screens | No verified match |
| Gemini Guided Learning | Web · Gemini Guided Learning lesson | Gemini | Related · [Gemini settings only](https://mobbin.com/screens/ba2a28e5-3c06-47c0-a6c2-6450617af3af?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Gemini Canvas | Web · Gemini Canvas editor | Gemini | Related · [Gemini workspace only](https://mobbin.com/screens/8f9e4acb-fcd8-4dfb-ad84-66f79f1d16bb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google AI Studio | Web · Google AI Studio chat | Google AI Studio | Viewed [Studio](https://mobbin.com/screens/f9366f65-5a44-40c4-968e-e29dca66c6d1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Lens | iOS · Google Lens search | Google | Related · [Google Search](https://mobbin.com/screens/f2b8f3a0-4445-4189-a9e3-a94475d65ab3?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Translate | iOS · Google Translate translation | No screens | No verified match |
| Google Learn About | Web · Google Learn About topic | Google Gemini | No verified match |
| Google Docs | Web · Google Docs documents | Dovetail, Superhuman Docs | No verified match |
| Google Sheets | Web · Google Sheets spreadsheets | Figma, Microsoft Loop | No verified match |
| Google Slides | Web · Google Slides presentations | Superhuman Docs, Grammarly | No verified match |
| Google Drive | Web · Google Drive home | No screens | Viewed [Drive folder sharing](https://mobbin.com/flows/ea8edab4-146b-46dc-b96a-7a095e3d6bc0?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Forms | Web · Google Forms form | Bonsai, HoneyBook | No verified match |
| Google Calendar | Web · Google Calendar week | Bonsai, Superhuman Mail | No verified match |
| Google Tasks | iOS · Google Tasks list | Google | No verified match |
| Google Keep | iOS · Google Keep notes | Google | No verified match |
| Google Colab | Web · Google Colab notebook | Google Gemini | No verified match |
| Google Sites | Web · Google Sites editor | Canva, Base44 | No verified match |
| Google Meet | iOS · Google Meet meeting | Google | No verified match |
| Google Chat | iOS · Google Chat chat | Google | No verified match |
| Gmail | iOS · Gmail inbox | Gmail | Viewed [Messages](https://mobbin.com/screens/fe3a8124-64db-4ad1-8847-3d836195b087?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Contacts | iOS · Google Contacts contacts | No screens | No verified match |
| Google Earth | iOS · Google Earth globe | Google | No verified match |
| Google Maps | iOS · Google Maps saved places | Google Maps | Viewed [Saved locations](https://mobbin.com/screens/feae1e18-ed27-41d5-80a9-380103e9fbda?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Arts & Culture | iOS · Google Arts & Culture explore | Google Arts & Culture | Viewed [Explore](https://mobbin.com/screens/fd1e772c-69e8-476e-abc1-32f58cf39cbe?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Photos | iOS · Google Photos library | Google Photos | Viewed [Collections](https://mobbin.com/screens/a0550ea9-9cef-4ccc-a987-69116a50a750?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| YouTube | iOS · YouTube home | No screens | No verified match |
| YouTube Music | iOS · YouTube Music home | No screens | No verified match |
| Google Account | Web · Google Account settings | Google Gemini | No verified match |
| Google Workspace | Web · Google Workspace home | No screens | No verified match |
| Google Admin Console | Web · Google Admin Console home | Google Gemini | No verified match |
| Google Chrome | iOS · Google Chrome new tab | Google Chrome | Viewed [Permission prompt](https://mobbin.com/screens/fa773b5f-8af0-47e1-b145-75393198d1f8?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Google Search | Web · Google Search results | Google Gemini | Viewed [Search results](https://mobbin.com/screens/f2b8f3a0-4445-4189-a9e3-a94475d65ab3?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |

## Local verification

- [Review gallery](../../../artifacts/research/visual-workspaces-20261220/Visionary-review.html) contains 136 images. Home has original and revised views at 390, 1280 and 1440 CSS pixels. Other widths and screens show the revised state. The gallery deliberately leaves out class codes and student lists. Files under the research artifacts directory are local and ignored by Git.
- [Viewport results](../../../artifacts/research/visual-workspaces-20261220/viewport-checks.csv) record the last sample for each combination of role, view and requested width in the correction pass. The 134 checks include 24 isolated first-visit previews. No main-column overflow, sampled elements outside the main column or unloaded visible images appeared in those checks. A browser dimension can round up by one CSS pixel. Each home, curriculum view and Personalization was checked at 320, 375, 390, 768, 1024, 1280, 1440 and 1920. Other views use a subset.
- [Subject heading measurements](../../../artifacts/research/visual-workspaces-20261220/heading-gaps.csv) show a 10–11 px gap between the heading and class details and 20 px before the first subject row. Mathematics fits at 320 px. The academic year stays on one line on the sample phones. The sample has two subject columns through 768 px and four from 1024 px.
- In the 390 px Home sample the visible navigation and main links and main buttons measured at least 44 px in both dimensions after rounding. Both homes were checked in dark mode with reduced motion at 390 and 1280 and with forced colors at 320, 768 and 1280. The nine base tile colors give white labels contrast ratios from 4.94 to 6.36. This calculation covers the base palette only.
- A quick class selection exposed an assignment loading shift. After the fix, four selections made while data was pending opened the correct student list or review view. Verified the name filter, saved lesson editor and Physics chapter list. Also inspected project history, classes, assignment drafts, editor preview, gradebook, plans and privacy. No submissions, invitations, publications, payments, membership changes or saved preference changes were performed. Browser testing did not run the write-based classwork and handoff scripts.
- The final frontend checks passed locally. The test runner reported 1,073 passing and zero skipped. Lint, both type checks, client and server builds, layout verification and surface audit passed. The [focused tests](../../../frontend/tests/study-art.test.mjs) cover 14 subject symbols, fallback behavior, supported scripts, labels and chapter counts. The edited browser scripts passed syntax checks.
- The inventory retains 72 routes, 285 registered endpoints and 1,932 control declarations. Three declaration hashes changed in the sidebar, submission filters and work panel. The compared event bindings, disabled conditions, calls, role associations and endpoint evidence were unchanged. The generated inventory was refreshed.
- This is Chromium viewport emulation. Physical iPhones, iPads, Safari, VoiceOver, complete signed-in Hindi and Bengali sessions and hosted behavior remain unverified. Some Guide replies, Build tools, payments and progress sharing were unavailable in these accounts. The gallery includes the displayed unavailable states where captured.

## Delivery and review

The active role servers use `codex/visionary-live-product` at `2480e8c48` with pre-existing local edits. The other `dev` checkout at `97051bf79` lacks the connected teacher home. The [source patch](../../../artifacts/research/visual-workspaces-20261220/Visionary-workspaces.patch) is relative to the files as they were in the live working directory at the start of this work. It contains the implementation, affected browser checks, tests, inventory and this note. Check it against matching files before use. Unrelated earlier edits are outside the patch.

Local browser verification is complete for the states above. The project’s [independent candidate review](../../architecture/delivery/TASK_REVIEW_TEMPLATE.md), device testing and release checks remain open. There is no candidate commit, reviewer decision, Jira transition, integration or deployment from this pass.
