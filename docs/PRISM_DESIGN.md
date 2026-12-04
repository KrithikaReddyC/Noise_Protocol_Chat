# Noise Prism

> Current feature implementation: the nine workspace capabilities and their limits are documented in [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md); [VERIFICATION.md](VERIFICATION.md) records the current checks. Earlier offline/proposal descriptions below are historical.

> The later matte/interactivity pass adds the live landing sandbox, local encryption experiment and Explore Noise guide. See [CLICKTHROUGH.md](CLICKTHROUGH.md) for the current full tour and [VERIFICATION.md](VERIFICATION.md) for current evidence.

The current refinement of **Prismatic** is **Porcelain / Graphite**. Warm porcelain and copper give the light theme an editorial character; graphite and champagne define the dark theme. Slate and mist blue supply secondary detail. This supersedes the earlier green/cyan/coral palette across chat, files, saved messages, diagnostics, authentication, menus and dialogs. Exact semantic tokens and material rules are in [the design system](../design-system/noise-chat/MASTER.md).

The main visual is custom Three.js geometry: two interlocking swept loops, one smoked blue glass and one polished bronze. The geometry changes section width and orientation around a subtly squared path. Generated studio lighting supplies reflections without fetching an external HDR image. Both closed geometry seams have smoothed normals. The scene is an illustration of connection, not a visualization of encryption strength or live network activity.

The scene uses a 1.6-second entrance and then stops rendering. Pointer input schedules frames until the response settles. There is no perpetual decorative animation. Three.js is dynamically imported only when the artwork is in view on a capable device. Pixel ratio is capped at 1.5. An accessible Reduce effects control is visible beside the artwork.

Reduced motion, reduced visual effects, touch/coarse pointers, low-core devices, hidden tabs and unavailable WebGL receive a matching static SVG composition. The static artwork retains the same focal point. GPU geometry, materials, environment targets, PMREM resources, renderer, observers and scheduled frames are released on unmount or theme changes; WebGL context loss also returns to the still.

Room cards, Scan invitation, Share app and Explore Noise have filled matte-glass faces, rounded bevels, inset highlights and layered elevation. Pointer-responsive light moves within the card while the native click target stays fixed. Touch, reduced motion/effects, low-core devices and hidden tabs disable the reflection. Message bubbles use high-opacity matte translucency and stable reading layouts. The light and dark themes share layout and action hierarchy. Stronger contrast and reduced effects override the material treatment. The existing compact landscape and phone navigation behavior is preserved.

The landing page describes the implemented boundary: new encrypted private rooms encrypt content in the browser, while room names, membership and timestamps remain server-visible. Existing rooms retain server-readable history. No claim of independent cryptographic certification, forward secrecy or universal encryption is made.

## Verification

An isolated production build was used for browser checks, without replacing the running preview's assets. Checks include real WebGL rendering, immediate reduced-motion fallback, persistent theme/effects controls, console errors, desktop and phone accessibility, and horizontal overflow at 320, 375, 768, 812×375 and 1024 pixels. Runtime captures and results are in `.local/prism-qa/`.

## Implementation references

- [Three.js MeshPhysicalMaterial](https://threejs.org/docs/#MeshPhysicalMaterial) — transmission, IOR, iridescence and clearcoat.
- [Three.js cleanup](https://threejs.org/manual/en/cleanup.html) — explicit GPU-resource disposal.
- [Three.js responsive rendering](https://threejs.org/manual/en/responsive.html) — canvas sizing and pixel-density tradeoffs.
- [Motion accessibility](https://motion.dev/docs/react-accessibility) — user motion preferences.
