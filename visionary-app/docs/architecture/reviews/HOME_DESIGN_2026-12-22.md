# Student and Teacher Home · 22 December 2026

## Decision

Approved for local integration on `codex/file-home` at `453f00cb25403209e4a749affbd8eb339a44557a`. This follow-up changes Home, shared navigation, Classes presentation and activity wording in File. It leaves the Subjects design, the storage service, permissions, database and deployment configuration unchanged. No new app, release, remote merge or deployment. The [File status and reference record](../../visionary/design/VISIONARY_FILE_2026-12-22.md) remains in effect.

## Wording and interaction

- **Recent activity** answers what the person did and where. Each row uses the app’s icon, item title, action, app name and time. Filters keep the same app names. **Recently updated** groups library changes without attributing someone else’s edit to the viewer. A change timestamp no longer hides a genuine visit. The changes include English, Hindi and Bengali copy.
- File shows its cross-app library under **Recently updated**. Title and app searches remain available. When File is bound to this computer, its activity comes from the computer’s account history. Missing storage information cannot substitute hosted File history or open a hosted editor item through the local File endpoint.
- **Your Storage** opens the breakdown in File. The navigation exposes the computer-only detail via the tooltip and accessible description. The expanded rail shows usage at its foot. The collapsed rail shortens the text to **Storage** and retains the full accessible name. There is no second capacity card on Home.
- Search is centered relative to the viewport. Small screens get their own search row. The field is available at both `/dashboard` and `/dashboard/home`, including a trailing slash. Results preserve the class cover and lesson artwork. A compact **Join class** button keeps its accessible name on narrow phones.
- **Ask Visionary** reuses the original transparent bot with a WebP fallback. It opens Ask without submitting a prompt. Class cards are limited to 25 rem (400 px at the default font size). The Teacher class and assignment lists share a top edge.

## Connected development sites

The lead checked [Student 5197](http://student.localhost:5197/dashboard/home) and [Teacher 5198](http://teacher.localhost:5198/dashboard/home) in the signed-in browser. The live checkout includes other work. Only the affected frontend changes were applied there. Targeted ESLint passed on the integrated files.

| Check | Observation |
| --- | --- |
| Search and navigation | Both roles opened search with the keyboard, used results and dismissed them. The slash shortcut also worked on the alternate Home paths. Ask opened with the prompt field ready. No message was sent. |
| Layout | Desktop class covers measured 400 px. The 544 px search field centered in a 1643 px viewport. The teacher’s class and assignment columns started at the same height. Class artwork filled 35.26 px of its 36 px thumbnail. |
| Activity | The Student filter isolated Notes and the Teacher filter isolated File. Both returned to All apps. Searching for Documents found the two corresponding library items. |
| Storage | Both links opened File. The development accounts retained their earlier 93 B and 118 B samples. These are computer-only readings, separate from the isolated run below. |
| Narrow controls | With notifications enabled, the Student account control initially extended beyond 320 px. After the fix its right edge was at 308 px. Join class opened and closed, and the account menu remained reachable. |

## Local verification

- `npm run check` passed. The five reported test groups passed 175, 35, 5, 6 and 1,350 tests. Lint, type checks, client and server builds passed. The surface audit and `git diff --check` passed.
- The [browser journey](../../../frontend/scripts/qa-file-journey.mjs) with `FILE_HOME_DESIGN=1` and its [Home assertions](../../../frontend/scripts/qa-file-home.mjs) ran in Edge with a teacher, a student and an unrelated student using disposable local services. All 40 recorded checks passed and produced 70 screenshots. The run exercised folder creation, uploads, previews, byte-for-byte downloads, search, sharing, access changes and storage recovery. A revoked worksheet preview closed in 4,982 ms during this run. A quota refusal was simulated to check retry behavior.
- The Home checks covered both roles at widths of 320, 375, 390, 600, 768, 820, 1024, 1100, 1280 and 1440 px. Checks included search centering, overlap, bot loading, class widths, activity, keyboard navigation, correct destination, navigation storage placement and agreement with File. These are browser viewports. Physical phones and a complete assistive technology review remain outstanding.
- [Before and after](../../../artifacts/research/visionary-file/home-design/overview.html) uses the earlier test run at `a09ac9a44` and the current [run record](../../../artifacts/research/visionary-file/home-design/journey.json). Only synthetic accounts appear. The local comparison is outside Git. Twelve images opened and closed using the keyboard. It loaded offline and fit at 320, 390, 768 and 1440 px.

## Review and corrections

The design and activity specialists reviewed layout and attribution. Moving the field into the app bar exposed an artwork selector limited to the main content. The first browser run caught the missing cover. The revised selector includes the search results and the journey now measures the illustration. A layout contract also caught the changed route wrapper. Moving the provider preserved the route structure. An initial development reload issue with the React preamble cleared on refresh and did not recur in the completed journeys.

The independent source reviewer requested support for the alternate Home routes on `f135ada21`, approved `19dc614ca` after the correction, then approved the final candidate above after checking the two alignment changes, the test syntax and CSS rules. The lead performed the browser checks. This review grants no additional File capability credit. The earlier [Drive](https://drive.google.com/drive/home) and [Mobbin](https://mobbin.com/apps/google-drive-web-388ab31a-d1aa-4201-ac52-5bc53f20ddaa/ed86313b-9976-4ddd-a47e-09771362e1a7/flows) observations and access limits remain recorded in the design record.
