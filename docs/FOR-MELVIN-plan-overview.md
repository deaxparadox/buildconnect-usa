# BuildConnect USA — Plan Overview (for Melvin)

*A simple walk-through of what we're building, when it'll be ready, what comes now vs. a little later, and the few decisions I need from you. No tech jargon.*

---

## What BuildConnect USA is

Think of it as a **professional network built just for construction** — like LinkedIn, Houzz, and Yelp combined, but only for verified contractors, subs, GCs, architects, engineers, designers, suppliers, and developers.

Pros get a company page, show off their finished work, get found by people who need them, earn a "verified" trust badge, refer jobs to each other, leave reviews, message each other, and pay for a membership to stand out. Homeowners and GCs can browse and find trusted, verified pros.

---

## What the app will do (all the features, in plain words)

### 1. Sign up and company profiles
Pros create an account (email or Google) and pick what they are — contractor, GC, architect/engineer, designer, supplier, developer, or homeowner. Then they build a **company page**: logo, description, city, years in business, license and insurance info, social links, and the trades they do (we have 45 trades listed). This is their storefront on the network.

### 2. Find contractors (the directory)
Anyone can **search the network** — type a trade and a city (like "framing in Los Angeles") and get a list of matching pros. They can filter by trade, location, verified-only, and more. Verified and paying members show up first. We'll also create Google-friendly pages (like "Framing Contractors in Pasadena") so people searching Google land straight on your network — **free traffic over time.**

### 3. Show off your work (projects & feed)
Pros post photos of finished jobs — including **before/after** shots, which are the most convincing proof of quality. These build a portfolio on their profile, and they all flow into a **feed** — a scrolling stream of real jobsite work from across the network. People can like, comment, and save posts. (Free members can post a few; paid members post unlimited — a reason to upgrade.)

### 4. The verified trust badge
This is the heart of the whole thing. A pro uploads their **license, insurance, and business documents**. **Your team reviews them** and approves — then a **Verified badge** appears on their profile. Homeowners trust the badge, so pros want it. (Important: I'm fixing the current version so pros **can't** just switch the badge on themselves — only your team can grant it. Right now that's not locked down, and a fake badge would ruin the trust the whole app is built on.)

### 5. Referrals / job board
A pro can post a need — "looking for a framer in Long Beach next week" — and other pros can see it and respond. Great for filling crews and passing along work. Jobs can be marked Open, Filled, or Closed.

### 6. Reviews
Pros can get star ratings and written reviews — but **only from people they've actually worked with**, so the ratings can't be faked. This is a real advantage over Yelp, where anyone can post anything.

### 7. Messaging
Members can message each other directly inside the app, in real time (no refreshing). This is also how someone gets a pro's contact — they reach out through the app, which keeps the network's contact list from being copied/stolen in bulk.

### 8. Memberships (how the app makes money)
Three plans:

| What you get | Free ($0) | Pro ($99/mo) | Elite ($299/mo) |
|---|:--:|:--:|:--:|
| Company page + browse directory | ✔ | ✔ | ✔ |
| Photos of your work | up to 3 | unlimited | unlimited |
| Verified badge (after your team approves docs) | — | ✔ | ✔ |
| Show up higher in search | — | ✔ | highest |
| Full access to the referral/job board | — | ✔ | ✔ |
| Direct messaging | limited | ✔ | ✔ |
| Featured placement | — | — | ✔ |
| Job alerts in your area | — | — | ✔ |
| Business stats (profile views, etc.) | — | — | ✔ |

Payments run through Stripe (secure card processing). Free brings people in; Pro and Elite are what they upgrade to for the badge, visibility, and leads.

### 9. Admin tools (for your team)
A private control panel where **your team** approves verifications, promotes featured pros, removes bad reviews or spam, and sees basic numbers (how many members, how many pending, etc.). Locked so only your team can get in.

### 10. Notifications
Members get alerts — a bell inside the app and emails — when they get a new message, a review, or a verification update. Keeps people coming back.

---

## The timeline — what's ready when

We're aiming for a **complete, working, chargeable app in about 3–4 weeks.** Rough order:

- **Week 1:** Lock down security + build the search directory (and the Google-friendly pages).
- **Week 2:** Photos/portfolio + the feed, plus the verification system and your admin panel.
- **Week 3:** Memberships and payments (Stripe), plus referrals, reviews, and messaging.
- **Week 4:** Notifications, phone/mobile polish, full testing, and go live.

If 4 weeks gets tight, we ship the **money-making core first** (profiles, directory, portfolio, verified badge, and paid memberships) in ~3 weeks, and add the social features (messaging, referrals, reviews) right after. Either way you get something real and chargeable fast.

---

## What we're building now vs. a little later

To hit this timeline, we're focusing on the **core network first** and adding a few bigger features **shortly after launch** (not cutting them — just doing them next, once the foundation is solid and real pros are using it):

- **Job-lead marketplace** — where a homeowner or GC posts a project and matched pros send quotes. This is potentially the **biggest money-maker**, but it's a big build and works best once there are enough pros on the network. So: right after launch.
- **Automatic license checking** — auto-verify California licenses instead of your team checking each one by hand. A nice time-saver we add once the basics run.
- **Multiple team members per company** — right now each company is one login; we'll add multiple people (owner + estimator + office) later.
- **Connecting to your takeoff app** — down the road, tie this network to your other estimating tool so a pro can attach a material estimate to a bid.

I'm calling these out so it's clear they're **planned and coming**, just not in the first 3–4 weeks.

---

## What I need from you (a few decisions, up front)

Because we're moving fast, these decisions need to be made **at the start** — if they come mid-build, we'd end up redoing work and losing days. None are technical; they're all business calls only you can make:

1. **Are you okay editing the app through me from now on** (and just testing the live app yourself), instead of the Lovable editor? Moving off Lovable is what gives us full control and lets us build faster and more securely — but it means you'd no longer tweak it in that tool yourself.
2. **Where do we launch first** — Los Angeles / California, then expand nationally? (This shapes the search pages and license checking.)
3. **What exactly do people pay for?** Is the **verified badge** the main paid perk, or is it the **job leads**? Is the money mainly from **memberships**, or from **leads**? This decides how the paid plans work.
4. **What documents do you require to verify a pro**, and **who on your team reviews them**?
5. **Reviews** — open to anyone, or only from people who've actually worked together? (I recommend the second — it keeps ratings honest.)
6. **Do you have a Stripe account** (for taking payments), or should we set one up?

Answer these six early and we stay on the fast timeline. If a couple are still up in the air, we start with the parts that don't depend on them and circle back.

---

*Bottom line: you'll have a real, working, secure app that pros can join and pay for in about 3–4 weeks, with the bigger money-making features (like the job-lead marketplace) following right after.*
