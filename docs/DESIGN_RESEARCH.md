# Design research and decisions

> Updated November 14, 2026: the Prism private-room encryption, QR, accessibility and demo guide in [PRISM_GUIDE.md](PRISM_GUIDE.md) supersedes earlier visual/encryption assumptions below. Public/legacy rooms retain their previous server-readable behavior.

## Prism implementation references

The new direction uses custom geometry and semantic themes rather than copying a component showcase. The existing Radix/dialog/menu and Motion foundations are retained. Three.js and the QR libraries are self-hosted build dependencies; no external QR or rendering service receives room keys.

- [Three.js physical materials](https://threejs.org/docs/#MeshPhysicalMaterial): transmission, IOR, clearcoat and iridescence for the bespoke glass loops.
- [Three.js cleanup](https://threejs.org/manual/en/cleanup.html) and [responsive rendering](https://threejs.org/manual/en/responsive.html): disposal, resizing and bounded pixel density.
- [Motion accessibility](https://motion.dev/docs/react-accessibility): reduced-motion handling and deliberate alternatives.
- [Nimiq QR Scanner](https://github.com/nimiq/qr-scanner): camera and local image decoding, lifecycle cleanup and fallback worker.
- [node-qrcode browser APIs](https://github.com/soldair/node-qrcode): locally generated, high-contrast QR images with quiet zones.
- [MDN Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API) and [AES-GCM parameters](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams): secure contexts, fresh IVs and authenticated additional data. Protocol format and limits are documented in [E2EE_API.md](E2EE_API.md).

Current visual rationale and test evidence are in [PRISM_DESIGN.md](PRISM_DESIGN.md) and [VERIFICATION.md](VERIFICATION.md). The research below records the earlier Studio iteration and its open-source design references.

Research performed November 13–14, 2026 using upstream repositories, official documentation and the actual local application. The user's feedback was that the prior glass design felt clunky and generic. The resulting direction is **Noise Studio**: project content, one continuous navigation area, a clear reading pane and quiet physical depth.

## Sources inspected

| Source | What it contributes | Decision for Noise |
| --- | --- | --- |
| [Impeccable](https://github.com/pbakaus/impeccable) and its [design-pattern catalog](https://impeccable.style/slop/) | A vocabulary for reviewing generic layout, unnecessary decoration, nested surfaces, typography, motion and copy. Apache-2.0 repository. | Used as a critique reference. Removed competing glass containers, the large signal ornament, repeated rounded framing and vague copy. No upstream installer/script executed. |
| [Taste Skill](https://github.com/Leonxlnx/taste-skill) | Art direction, product-specific references, real UI and browser validation. MIT repository. | Used as a process reference. Committed to a studio workspace and checked actual rendered states. No copied brand assets or unverified popularity claims. |
| [Radix Colors](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale) | Role-based scales for backgrounds, states, borders and text. [MIT source](https://github.com/radix-ui/colors). | **Adopted** `@radix-ui/colors` Sand/Indigo CSS scales and semantic aliases in both palettes. |
| [Radix Themes](https://www.radix-ui.com/themes/docs/overview/getting-started) / [Primitives](https://www.radix-ui.com/primitives/docs/overview/introduction) | Composable components and established interaction behavior. | Retained the app's working Radix dialog/menu primitives. Built product-specific styling around them; did not add a second themed component layer. |
| [cmdk](https://github.com/dip/cmdk) | Unstyled React command menu with keyboard selection and filtering. MIT repository. | **Adopted** for room navigation, workspace actions, theme, focus and install discovery. |
| [Open Props](https://open-props.style/) | Framework-independent CSS tokens, incremental adoption and consistent naming. | Considered as a token foundation. Existing motion tokens plus Radix color scales cover the selected scope; did not add a competing token package. |
| [Base UI](https://base-ui.com/react/overview/quick-start) | Unstyled React primitives with composition/styling controls. | Considered for primitive behavior. Existing Radix flows already work and have regression coverage, so a wholesale primitive migration did not help this pass. |
| [Geist](https://vercel.com/geist/introduction) | Consistent typography, materials, grid and developer-tool components. | Reference for hierarchy and density. Noise keeps its own type, room structure, branding and stylesheet. |
| [shadcn/ui theming](https://ui.shadcn.com/docs/theming) | Semantic color variables and configurable component themes. | Reference for separating semantic roles from palette values. No generated block/theme was copied into the application. |
| [Motion React](https://motion.dev/docs/react-animation) | Declarative entry/exit and spring interaction APIs. | Existing Motion 14.14.0 retained with shared tokens, reduced-motion gates and bounded effects. |

These sources are design/component foundations, not evidence that a particular style is objectively the newest or best. The choices above are project-specific judgments validated against the actual screens and interactions.

## Concrete changes

| Before | Now | User benefit |
| --- | --- | --- |
| Separate floating icon rail and room frame | One visually continuous sidebar with labels | Less navigation ambiguity and more conversation width |
| Large sculptural glass object and repeated glow/edges | One restrained product preview; stable working surfaces | Product content carries the hierarchy |
| Overlapping type/material decisions | Bricolage display + IBM Plex working type, Sand/Indigo semantic roles | Consistent reading and interaction states |
| Cmd-K only opened message search | Command menu plus a separate direct message search | Faster room/action navigation without losing search |
| No personal collection or conversation snapshot download | Account-private Saved messages and full Markdown/JSON room exports | Retrieve decisions and move work between tools |
| Local-only visual polish | Install metadata/icons and a public offline recovery page | Device access without caching confidential content |
| Several interaction/state gaps | Read visibility, request sequencing, media focus, emoji Escape, retained view filters | Actions leave the state their labels promise |

## Implementation and attribution

New runtime dependencies are Radix Colors and cmdk; the font packages are self-hosted. Package locks record exact versions. The interface implementation is local product code, not a vendored theme. Existing Lucide/Radix/Motion dependencies retain their upstream licenses. The requested frontend-design, framer-motion and UI/UX Pro Max skills guided the work, with ECC click-path, interface-polish and accessibility guidance. The generated UI/UX search was used as input; its generic typography/style defaults did not replace this product's direction.

Current screenshots are in `docs/evidence/studio/`; the earlier `optical/` captures remain for comparison. Automated and manual checks, known limits and public-deployment scope are recorded in VERIFICATION.md.
