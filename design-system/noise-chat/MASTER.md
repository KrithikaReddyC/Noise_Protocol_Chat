# Noise Prism design system

The current direction is **Porcelain / Graphite: solid matte glass, copper and smoked blue**. It refines the requested Prismatic direction and supersedes its earlier green/cyan/coral palette. Full rendering rationale is in [PRISM_DESIGN.md](../../docs/PRISM_DESIGN.md).

## Identity and hierarchy

Bricolage Grotesque Variable supplies the editorial headings; IBM Plex Sans Variable supports conversation and working controls. Fonts are self-hosted. The light palette uses warm porcelain, dark brown ink, copper actions and slate-blue details. The dark palette uses graphite, warm white ink, champagne actions and mist-blue details. Semantic tokens live in `frontend/src/prism.css`, loaded after the foundation styles. Historical token names remain compatibility aliases; their values use the current palette. `sharing.css` handles QR/key controls and reading/contrast overrides.

| Role | Porcelain | Graphite |
| --- | --- | --- |
| Canvas | `#f1eeea` | `#171a20` |
| Surface | `#fffdf9` | `#242932` |
| Ink | `#302a25` | `#f1ede7` |
| Primary action | `#855132` | `#dfb992` |
| Secondary detail | `#3d6188` | `#adc1dc` |

Reading bubbles use high-opacity matte translucency, rounded edges and diffuse elevation. Room cards, Scan invitation, Share app and Explore Noise use `MaterialButton.jsx` / `material.css`: filled faces, a rounded bevel, inset highlights, a contact shadow and a soft cast shadow. The native button stays fixed while a decorative reflection responds to the pointer. Selected rooms have their own fill and rim; `aria-current` exposes the active room to assistive technology. Phone targets remain at least 44px high. Reduced effects and high contrast use opaque surfaces. Materials use `--matte-*` and `--card-*` tokens in prism.css; no per-message backdrop blur is needed. A custom locally lit Three.js sculpture in smoked blue glass and bronze is the landing’s focal point. No external image or HDR service is required.

## Motion and rendering

Motion tokens and springs come from `motion.jsx`. Entrances are short and transforms stay bounded. Card light uses Motion values and springs, without React state updates on pointer movement; only the clipped decoration translates. Touch, hidden tabs, reduced motion/effects and low-core devices disable this response and reset the light. The sculpture settles after 1.6 seconds and requests frames again for pointer input or resize; it never rotates perpetually. Three.js is lazy-loaded for capable, visible fine-pointer devices. Unavailable WebGL and reduced rendering use the matching still. Theme changes/unmount dispose GPU resources, animation frames and listeners. Browser chrome follows the current canvas colour where supported.

## Accessible interaction

Maintain 44px touch targets, visible focus, keyboard menus/dialogs, focus return, native labelled forms, readable contrast in each palette, and no reliance on colour alone. Persistent 100/115/130% reading text and high contrast override material treatment. Camera scanning is explicit and optional; QR upload and pasted links provide alternatives. Long content and filenames wrap without horizontal page overflow at 375px and in short landscape.

## Truthful product language

New private rooms created in the UI use browser AES-256-GCM. Existing/public rooms remain server-readable. Display the actual room mode next to the conversation. QR invitations containing keys are secrets, not decorative sharing assets. Explain visible metadata, local key retention/loss, plaintext local exports, and shared-key limitations. A fingerprint identifies a key, not a verified person. The sculpture is an illustration, not a measured encryption visualization. Never imply independent security certification or unimplemented forward secrecy/revocation.

## Verification

Use real browser interactions for new paths, both themes, phone and landscape. Verify camera cleanup and keyboard fallbacks, authentication redirects, request opacity, local search/export boundaries, lost-response retries, and failure states. Consult [VERIFICATION.md](../../docs/VERIFICATION.md) for the current results and evidence.

## Interactive experiences

The landing’s chat sandbox supports local send, save/unsave, keyboard tabs, reset and a sample download. It is explicitly local and keeps six thoughts. The encryption experiment runs real browser AES-GCM with fresh in-memory keys, tamper rejection and no server requests. `LandingExperience.jsx` and `experience.css` own these layouts and finite Motion transitions. `WorkspaceGuide.jsx` opens real workspace actions, stores only account-separated checklist IDs locally, and offers manual text copying when clipboard permission fails. See [CLICKTHROUGH.md](../../docs/CLICKTHROUGH.md).
