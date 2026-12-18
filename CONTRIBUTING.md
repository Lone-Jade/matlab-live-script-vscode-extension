# Contributing

The project is private and marked UNLICENSED. External contributions and redistribution are on hold pending a licensing decision. This guide describes the local review process.

Use Node.js 24, `npm ci` and `npm run ci`. Start an Extension Development Host with F5. Use synthetic fixtures and keep private files, machine settings and MATLAB installation data outside Git. Record reproducible measurements with [the benchmark harness](benchmark/README.md).

Keep .m editing with the user's existing editor. Changes to .mlx writing need a round trip through the supported MATLAB release on a copy. Preserve unknown parts, refuse unsafe overwrites and exercise undo, split editors and hot exit. Execution changes must cover trust, cancellation, stale results and process cleanup.

Include focused tests, English and Simplified Chinese strings, the tested OS and skipped checks. Verify the rebuilt third-party notices. Keep commits local until publication is authorized.
