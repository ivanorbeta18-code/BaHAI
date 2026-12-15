# Feature 004: House rules

## Why
Landlords could already type house rules in one text box under Rent settings, and Ask BaHAI used them,
but boarders had no screen to read them and no way to know when they changed. The request:
"implement the house rules features for the boarding house".

## Goals
- A landlord keeps a list of rules per house, each in a category, and can add, edit and remove rules.
- Every boarder of the house can read the rules on their own screen, grouped by category.
- When the rules change, boarders see "Rules updated" on the home screen until they tap "I've read the rules".
- The landlord sees which boarders have read the latest rules.
- Ask BaHAI answers from the same list.

## Non-goals
- Fines, penalties or rule violations; signed agreements; push notifications for rule changes.

## Approaches
1. **Keep one text box, add a boarder screen and a "changed" date.** Smallest change, but rules stay one
   block of text, hard to read on a phone and impossible to organise.
2. **A list of rules in its own table, written through checked database functions (chosen).** Each rule is a
   row (category, text, order). Saving bumps the house's `rules_updated_at`; each boarder's last read time is
   kept per membership. Matches how the app already works (RLS + `security definer` functions, migration 019).
3. **Rules as a JSON column on the house.** One write per save, but RLS and per-rule edits get awkward
   and the database can't check each rule.

## Design (my calls)
- Migration `022_house_rules.sql`: tables `house_rules` and `house_rule_reads`, column
  `boarding_houses.rules_updated_at`; functions `save_house_rule`, `delete_house_rule`,
  `mark_house_rules_read`, `house_rule_readers`. The app writes these tables only through the functions.
- Read access: the house's landlord, its current boarders, and the admin. Writes: only the landlord.
- Categories: curfew and gate, visitors, quiet hours, water and electricity, cleanliness, rent and payments,
  safety, other. Each rule is 1 to 300 characters; at most 50 rules per house.
- Old text rules are copied into the list, one rule per line (category "other"), so nothing is lost; the old
  column stays read-only for older app versions and is no longer used.
- Saving a rule with no change does not count as an update.
- The migration also brings the repository's `h_read` policy in line with the live database
  (it compared memberships.id instead of boarding_houses.id in a fresh setup).

## Deploy order
Apply migration 022 first, then deploy the backend and the web app from the same commit.
