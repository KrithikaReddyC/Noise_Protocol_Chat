# Harmless QA fixtures

- `sample-message.txt`: small valid text upload; download and compare.
- `resumable-sample.txt`: exactly 1 MiB of synthetic text; use a slow network throttle to reach Pause/Resume.
- `blocked-file.unsupported`: harmless text with an unsupported extension; upload should be rejected.
- `invalid-image.png`: deliberately invalid image content; upload should be rejected.
- `SHA256SUMS.txt`: expected hashes for the four fixture files.

These are synthetic test files. The invalid PNG is intentionally not a usable image. Do not rename unsupported test material and treat it as a valid upload.
