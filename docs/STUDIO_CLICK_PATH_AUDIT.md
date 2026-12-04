# Studio click-path audit

Historical Studio pass. Current Prism state, QR/key interactions and encryption boundaries are covered in [PRISM_GUIDE.md](PRISM_GUIDE.md), [E2EE_API.md](E2EE_API.md) and [VERIFICATION.md](VERIFICATION.md).

Reviewed November 13–14, 2026. The state-store/action map was completed before splitting source/API and browser-flow reviews. All browser data is synthetic. The local preview remains separate from isolated regression databases.

## State interactions corrected

| Trigger | Earlier behavior | Current behavior and evidence |
| --- | --- | --- |
| Phone room-list pane receives a message | Polling could mark the hidden active conversation read | Read updates require the visible conversation. A two-account browser test observes polling and verifies unread remains 1 until opening the room. |
| Load earlier in A, switch A→B→A while response is delayed | A stale page could modify the new visit's cursor/history | Room request sequence guards messages, cursor, scroll and loading state. Delayed actual-server-response regression verifies only the current 50-row window remains. |
| Older room-list request finishes after a newer request | Older membership data could replace the latest result | Latest-request sequencing prevents a stale room-list write. |
| Reaction/edit while reading older messages | Any message-object update could claim new arrivals | New-message indicator depends on an increased latest sequence. |
| Insert HTTPS media | Dialog focus restoration overrode early composer focus | Successful insertion resolves its return target to the composer; cancellation returns to the trigger. Browser regression verifies the final focused element. |
| Press Escape with emoji picker and Focus mode | Picker had no scoped dismissal | First Escape closes the picker and focuses the draft; Focus mode remains active. |
| Leave Files or Performance and return | Filter/query/sort and lab destination reset | Per-account session preferences retain these views and clear on logout. |
| File room contains over 200 entries | Library endpoint silently capped results | API exposes cursor pagination; UI reads pages, with an explicit 5,000-item room bound. Integration test retrieves 203 available real encrypted-file manifests without duplicates despite a concurrent late upload. |
| Landing “Open the transport lab” | Link opened generic chat | Explicit lab destination survives signup; UI regression creates an account and opens Diagnostics. |
| Save/copy message menu actions | New nonmodal actions initially inherited modal focus behavior | Menu returns focus to its exact trigger; clipboard link and bookmark state are verified. |
| Short 812×375 landscape | Desktop sidebar consumed too much vertical room | Compact navigation applies by both height and width; DOM bounds and screenshot verify full-width chat/composer. |
| New command trigger / short nav label | Visible labels and accessible names diverged | Label text matches accessible intent; shortcut hint is outside the button name. Light/dark audits verify the controls. |
| Signup/privacy/theme controls | Legacy colors competed with new palette | Explicit privacy text and selected-theme colors corrected. Final visual review also removed a legacy dot style colliding with the section number and redundant attachment wrappers. |

## Browser action matrix

| Area | Actions exercised |
| --- | --- |
| Landing/auth | Home/feature/privacy navigation; signup/login and validation; password visibility; lab destination through signup; invitation continuation; light/dark and pointer/reduced-motion behavior. |
| Rooms | Create/default privacy; dirty cancel/keep/discard; public join; private copy invitation and second-account join; roster; leave cancel/confirm and rejoin; room switching and drafts. |
| Messaging | Send; reply/cancel/quote context; reaction submenu/back/add/remove; paginated reactions; Markdown/edit/history/details; delete cancel/confirm/tombstone; earlier history/search positioning. |
| Recovery | Accepted message with dropped response; reload; same-ID retry without duplicates; next draft preserved. Reconnect/error paths retain actionable feedback. |
| Composer/media | Emoji insert/close/Escape; formatting help; HTTPS URL validation/insertion and focus; disabled GIF-provider state; signature rejection, valid attachment upload/download; external-image consent; raw HTML/malformed Markdown remains inert. |
| Files | Room/all-room filters; search/no-match; newest/name/size sorts; original-byte download; context link; refresh; return-state retention. |
| Settings/account | Profile values/colors/email save; keyboard tab movement; dirty guard; both themes/motion/effects; invalid-password error/focus; valid rotation; logout cancellation/confirmation; new-password login and persistent profile. |
| Saved | Actual menu save; private independent account collection; reload persistence; loaded collection search/no-match; remove; historical original-context navigation; copy permalink and focus return. |
| Command menu | Visible desktop/phone triggers; Cmd/Ctrl-K; filtering; arrow/Enter selection; room switching; direct message search remains on Cmd/Ctrl-Shift-K; theme/focus/install actions. |
| Exports | Markdown/JSON native-radio selection; actual browser downloads; complete 108-message history beyond loaded50; version/count, tombstones, redaction and attachment manifests. Backend tests enforce membership, bounds and no read-position mutation. |
| Install/offline | Manifest/icons/worker headers; install guide; actual worker control/cache contents; offline navigation; private API network failure; online recovery. No native OS installation was automated. |
| Diagnostics | Actual8-check run; Noise/TLS1.3 framed-socket benchmark; workload/protocol controls; table/chart/methodology; real CSV/JSON downloads. Earlier baseline also measured TLS1.2/plain TCP. |
| Responsive/accessibility | Desktop, 375 px phone, 812×375 landscape, 200% text; visible skip destination; focus/escape/return behavior;22 axe page-state audits across existing and new surfaces. |

Native Chrome was used for final visual inspection; Playwright supplies repeatable DOM interactions and saved screenshots. Optional configured GIF-provider behavior, full assistive-technology testing and public-network deployment were not exercised. See VERIFICATION.md for current results and scope.
