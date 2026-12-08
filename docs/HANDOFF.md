# Sponsor handoff checklist

## Package contents

The complete code release includes deployment files, configuration examples, a local user guide, maintainer documentation, operations/restore instructions and automated tests. It does not contain live research records, passwords, provider keys, hosting-account access or a promise of continued student support.

## Before transfer

- [ ] Confirm the sponsor has an owned copy of the Git repository and knows the release commit.
- [ ] Assign a sponsor-side technical owner or contracted maintainer. Student responsibilities end at handoff unless separately agreed.
- [ ] Transfer hosting/billing ownership or deploy a new sponsor-owned instance.
- [ ] Create sponsor-controlled OpenRouter credentials and budgets; transfer secrets privately.
- [ ] Agree on a domain, network access, shared-password users and who can initiate paid research.
- [ ] Confirm contributor/code rights before redistribution; no open-source license is added by this release.

## Existing data

- [ ] Record old research/profile paths and take a verified complete backup.
- [ ] Transfer records, batch state, CSV update backups and dashboard/profile state privately.
- [ ] Rehearse restoration into empty storage; confirm counts, manual contacts, notes, decisions and drafts.
- [ ] Keep the original deployment/data until the sponsor accepts the replacement.

## Acceptance

- [ ] Complete the Deployment acceptance checklist and record any failures.
- [ ] Demonstrate CSV import, local existing-record update, review, saved prospects, manual contacts and exports.
- [ ] Demonstrate one budgeted research request and one eligible draft; verify sources and contacts before approval.
- [ ] Confirm data survives a restart, backups are copied off-host, and the assigned owner can restore them.
- [ ] Review known limitations, especially shared authentication, single-instance storage and no automatic sending.
- [ ] Give the sponsor the final report, user guide, source release and available test evidence. Historical report screenshots may differ from the deployed controls.

## After acceptance

- [ ] Update bookmarks/instructions to the sponsor's URL.
- [ ] Rotate transferred workspace/provider credentials, then remove student access when agreed.
- [ ] Sponsor schedules backups, dependency review, provider-budget monitoring and periodic quality checks.
- [ ] Sponsor retains an issue tracker and routes future support to the assigned owner.

Record the deployment URL, code commit, acceptance date, backup location and operational owner in the sponsor's private handoff record. Record secret-manager references rather than actual passwords or API keys.
