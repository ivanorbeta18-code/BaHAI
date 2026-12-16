# Survey test house (Feature 005)

One boarding house is set aside so everyone answering the BaHAI survey can try the app with one shared join code.

## What a respondent gets
1. Sign up at the web app (or the phone app) as a boarder, agree to the privacy notice.
2. Join a boarding house with the shared code.
3. Right away they see their own sample records: last month's rent and WiFi paid and confirmed, this month
   part-paid with a payment waiting for them to **Confirm** or **Question this amount**, the amount still owed,
   a welcome message from the landlord, the house rules, and Ask BaHAI (10 questions a day for testers).

Testers never see each other: no house group chat in a test house, and payments, receipts and private chats
stay per boarder as everywhere else. The landlord account of the test house sees every tester.

## Set up (SQL editor, once)
```sql
select setup_survey_test_house('<house id>', 'TRYBAHAI', 300000, 300, '2027-01-31 23:59+08');
-- house, shared code, monthly rent in centavos (P3,000), most joins, last moment the code works
```
It refuses a house that already has boarders. It adds a WiFi charge and seven sample rules only if the house
has none. Running it again replaces the old shared code.

## Stop it early
```sql
update invite_codes set expires_at = now() where house_id = '<house id>' and max_uses is not null;
```

# Landlord test code (migration 024)

A second shared code lets respondents try the landlord side. Each tester gets a sample boarding house of their own.

## What a respondent gets
1. Sign up with a new account (any email not already in a boarding house), agree to the privacy notice.
2. Tap **Join a boarding house** and enter the landlord code.
3. The account becomes a landlord of "Sample Boarding House" with three sample boarders (accounts nobody can sign in to):
   - **Maria Santos (sample)**: P3,000 + WiFi, last month and this month paid and confirmed.
   - **Juan Dela Cruz (sample)**: P2,500 + WiFi, this month half paid and not confirmed yet.
   - **Ana Reyes (sample)**: P3,000 + WiFi, this month not paid, with an unread message asking to pay on Friday.
   - Seven house rules, read by Maria and Juan; WiFi P300 a month; partial and advance payments allowed.

The tester can record payments, change rent settings, edit rules, reply to Ana, move a boarder out and make
invite codes for their sample house. Testers never see each other's houses. A real boarder or landlord account
cannot use the code. No rent reminders are sent for test houses.

## Set up (SQL editor, once)
```sql
select setup_landlord_test_code('TRYLANDLORD', 300, '2027-01-31 23:59+08');
-- code, most testers, last moment the code works
```
The first run makes the three sample boarder accounts. Running it again replaces the old code.

## Stop it early
```sql
update invite_codes set expires_at = now() where kind = 'landlord_test';
```
