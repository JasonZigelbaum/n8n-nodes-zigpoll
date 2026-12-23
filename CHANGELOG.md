# Changelog

## 0.2.2

- README: API access is included on every Zigpoll plan, including the free one. The Premium requirement is gone.

## 0.2.1

- **Zigpoll Trigger**: the stored webhook ID is cleared once the subscription is removed.
- **Zigpoll Trigger**: a rejected API key or a plan without API access is reported clearly when a workflow is activated.
- **Zigpoll Polling Trigger**: fix for accounts returning more than 2,000 items in one check, where older items could be sent again on every check.
- README: usage examples added, template comments removed.

## 0.2.0

- New node: **Zigpoll**. Get survey answers, per-question results, NPS scores, attribution reports and response counts; find a respondent; list patterns, captured emails and surveys; publish or pause a survey; create a survey link; send email and SMS invitations. Usable as a tool by an n8n AI Agent.
- New node: **Zigpoll Polling Trigger**. Starts a workflow on New Email Captured, New Pattern or New Survey, with an option to ignore items older than a set number of hours.
- **Zigpoll Trigger**: new Completed Surveys Only switch. Each response now also carries the survey title, the participant ID and whether the survey was completed.
- Dates without a time zone are read in the workflow's time zone.
- Clearer errors for a rejected API key, a plan without API access, and sends the API refuses.
- Published from GitHub Actions with npm provenance. Built and linted with `@n8n/node-cli`.

## 0.1.9

- Dependency updates.
