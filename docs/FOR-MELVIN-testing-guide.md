# BuildConnect USA — Testing Guide (for Melvin)

*Everything below is written for clicking through the app, not reading code. No tech jargon — just steps and what you should see.*

## Before you start

- **Site link:** [ask your dev team for the current link — paste it here]
- You'll need **two email addresses** for a few steps (messaging and reviews need two different people talking to each other). Any two emails you have work — they don't need to be real businesses.
- **Payments are in "practice mode."** When you get to the upgrade/payment step, no real money moves — Stripe (the payment company we use) gives us a fake credit card number that always "works" for testing. Instructions are in that section.
- If something looks wrong, don't worry about fixing it or figuring out why — just note **what you clicked, what you expected, and what happened instead** (a screenshot helps a lot), and send it over. See "How to report a problem" at the bottom.

---

## 1. Create your account

1. Go to the site and click **Sign up**.
2. Enter an email and password, and pick what you are (contractor, GC, architect, etc. — pick whichever, it doesn't restrict anything yet).
3. You should land on your **Dashboard** right after signing up — no email confirmation step needed for now.

☐ Sign-up worked and I landed on the Dashboard.

**Not ready yet:** the "Sign in with Google" button is visible but doesn't work yet — skip it for now, use email + password.

## 2. Build your company profile

1. From the Dashboard, fill in your company name, tagline, "about" section, website, phone, email.
2. Pick your city from the dropdown and check off the trades you do.
3. Upload a company logo (any image file).
4. Click **Save**.
5. Reload the page — your info should still be there (didn't get lost).

☐ Everything I entered saved and was still there after reloading.

## 3. Get verified (the trust badge)

This is the part that makes a profile trustworthy — a badge showing your license/insurance were actually checked.

1. Go to **Dashboard → Verification**.
2. Upload each required document (your contractor's license, an ID, your bond, and workers' comp — or check the box saying you don't have employees if that applies to you). Any file works for testing, it doesn't need to be a real license.
3. Click **Submit for review**.
4. You should see a status like "Pending" — this means it's now waiting on our side to approve.

☐ I could upload all the required documents and submit.

**Note:** once you submit, someone on our side needs to approve it before you see the green "Verified" badge on your profile — let us know when you've submitted and we'll approve it quickly so you can see what that looks like.

## 4. Look yourself up (your public profile)

1. Open a private/incognito browser window (so you're "signed out"), and search for your own company in the directory, or go directly to your profile link.
2. Confirm your logo, company name, city, trades, and "about" text show up correctly.
3. Confirm your phone/email do **not** show — a signed-out visitor should never see those directly (that's intentional — contact only happens through messaging, see step 6).

☐ My public profile looks right and doesn't leak my phone/email to strangers.

## 5. Browse the directory

1. Go to the **Directory** page.
2. Try filtering by trade and by city, and try searching by company name.
3. Try the sort options (newest, alphabetical, etc.).

**Note:** browsing the directory and searching requires a paid plan (Pro or Elite) — if your account is still on the Free plan, you'll see an "Upgrade to browse" message instead of results. That's expected — see the next step to upgrade.

☐ Filtering/search/sort all worked once I was on a paid plan (or I correctly saw the upgrade prompt on Free).

## 6. Upgrade your plan (practice payment — no real money)

1. Go to **Membership** (or **Pricing**) and click **Upgrade to Pro** (or Elite).
2. This sends you to a real Stripe payment page. Use this **fake test card** — it always "succeeds" and never charges anything real:
   - Card number: `4242 4242 4242 4242`
   - Expiry: any future date (e.g. `12/34`)
   - CVC: any 3 digits (e.g. `123`)
   - ZIP: any 5 digits
3. After paying, you should land back on your Dashboard, and your plan should now show as Pro (or Elite) within a few seconds.
4. From the Dashboard, try **Manage membership** — this opens Stripe's own billing page, where you could cancel or change your card if this were real.

☐ The upgrade went through and my plan updated.

**Note on pricing:** the $99/mo (Pro) and $299/mo (Elite) prices you'll see are placeholders for testing — let us know what you actually want to charge and we'll update them.

## 7. Message another contractor

You'll need your **second test account** for this one.

1. Sign in as your second account. Make sure it's also upgraded to Pro or Elite (Free accounts can't start a new conversation, only reply to one).
2. Find your first account's profile in the directory and click **Message**.
3. Send a message. Switch back to your first account (or open it in another browser/incognito window) and confirm the message shows up in **Messages** without needing to refresh.
4. Reply from the first account.

☐ Messages sent from either side show up instantly on the other side.

## 8. Share contact info

Contact info (phone/email) is hidden by default, even between two people messaging each other — each person has to choose to share it.

1. Inside the message thread, click **Share my contact info**.
2. Confirm the other person now sees your real phone/email in that thread.
3. Confirm you do **not** see theirs unless they've also clicked the same button on their side.

☐ Contact info only appears after each side deliberately shares it, never automatically.

## 9. Leave a review

You can only review someone you've actually exchanged messages with (both sides must have sent at least one message) — this stops fake reviews.

1. From either test account, visit the other account's public profile.
2. You should see a **Write a review** box — pick a star rating and write a comment, then submit.
3. Confirm it shows up on that person's profile, along with an average rating.
4. Try editing your review (submit again with a different rating/comment) — it should update in place, not create a second review.
5. Try deleting it.

☐ Writing, editing, and deleting a review all worked as expected.

## 10. Sign out

1. Click **Sign out** from the header.
2. Confirm you're taken back to a signed-out view, and trying to visit your Dashboard directly redirects you to sign in.

☐ Sign-out worked cleanly.

---

## What's NOT ready to test yet

- **Sign in with Google** — button exists but isn't hooked up yet.
- **Project photos on your profile** — coming very soon (currently being finished on our side).
- **Referrals / job board** and **Project Feed** — placeholder pages only, not built yet.
- **A way for you to approve verifications yourself** — right now our team does this manually; a proper admin screen for you exists internally but isn't something you need to log into for this round of testing.

---

## How to report a problem

For anything that doesn't match what this guide says should happen, send us:
1. **What you clicked / did** (e.g. "clicked Upgrade to Pro on the Pricing page")
2. **What you expected** (e.g. "expected to see the Stripe payment page")
3. **What actually happened** (e.g. "got a red error message instead")
4. **A screenshot**, if you can grab one

That's all we need — no need to guess why it happened, that's on us.
