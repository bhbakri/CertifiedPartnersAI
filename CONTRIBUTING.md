# Contributing and maintaining

Start with [the maintainer guide](docs/MAINTAINER.md). Work on a branch using synthetic records or a protected copy, never the live data directory.

Before proposing changes, run:

```sh
npm ci
npm run format
npm run check
npm test
npm run format:check
```

Tests must mock paid providers. Include a regression test when changing persistence, imports, scoring or eligibility. Explain data compatibility and any new configuration in the change description. Update the user and deployment guides when behavior changes.

Keep provider credentials, workspace passwords, runtime data and private contact exports out of commits, screenshots and issue reports. Preserve source attribution. Do not weaken human verification or suppression requirements to make a demo pass.

The sponsor's designated maintainer owns review and deployment after the internship. CI tests code; it does not deploy the service or authorize paid requests.
