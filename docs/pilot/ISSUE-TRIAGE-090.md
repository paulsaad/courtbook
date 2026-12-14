# Pilot issues: how they are recorded and decided (0.9.0)

Recorded as GitHub issues in `paulsaad/courtbook` with the label `pilot-090` and one category label. No new tool.
Never put a password, a full card number, a full phone number of another person or a customer's personal note in an
issue; a club name, an account role and a time are enough.

## Categories and what each triggers

| Category | Examples | Response |
|---|---|---|
| Booking safety | two bookings on one court and time; a booking lost after "booked"; a closed time bookable | **pause the pilot** (bookings) until understood |
| Security | someone sees another club's data or another person's booking; a removed staff member can still act | **pause** the affected function at once |
| Financial | a payment counted twice or not at all; a total that disagrees with the history | **urgent fix**; the club keeps paper notes meanwhile |
| Functional defect | a screen gives a wrong result without data loss | next patch |
| Native-device defect | crash, a phone-specific layout break | urgent if it blocks booking; else next patch |
| Visual defect | alignment, colours, cut text without loss of meaning | next patch or later |
| Usability | hard to find, confusing words | later, grouped |
| Feature request | new capability | later, after the pilot |

## Template

```
Device and OS: (e.g. Galaxy A17, Android 15)
App version and build: (Profile, bottom rows)
Account role: (player / reception / manager / owner)
Club: (name)
Starting point: (screen and what was already done)
Action: (what was tapped, in order)
Expected:
Actual:
Time it happened: (Beirut time)
Screenshot: (if it shows no other person's details)
```
