# Discord Server Designer

- Use English throughout the plugin. Follow the repository's scoped Conventional Commits and release version rules.
- Read README.md and CONFIGURATION.md before editing. Keep the core independent of Mango, Vue, network calls and filesystem paths. Use only documented Mango APIs in src/main.ts.
- Keep fixtures synthetic. Never include a private configuration, credentials or live Discord operations. Preserve IDs and reject lossy imports. Extend compatibility tests and documentation when the schema changes.
- Edit src and build.mjs. Regenerate main.js and styles.css together with npm run build. Keep the installed module import-free and use mango.vue.
- Run npm run typecheck, npm run build, npm test and npm run test:browser in this directory. Run node --test plugins/*/*.test.mjs at the repository root. Verify activation and the offline workflow in a browser before release.
