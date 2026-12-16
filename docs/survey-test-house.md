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
