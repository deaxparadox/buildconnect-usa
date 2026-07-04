import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ShieldCheck,
  Hammer,
  Users,
  Star,
  ArrowRight,
  CheckCircle2,
  Search,
  Camera,
  MessageSquare,
  Award,
  Building2,
  Wrench,
  HardHat,
  Zap,
  Droplet,
  Wind,
  Layers,
  PaintBucket,
  Home,
  TreePine,
  Plus,
  Minus,
} from "lucide-react";
import { useState } from "react";

import hero from "@/assets/hero-jobsite.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BuildConnect USA — The Verified Contractor Network for America" },
      {
        name: "description",
        content:
          "Showcase your work, connect with trusted construction pros, and grow your business. Verified contractors, GCs, architects, engineers, and suppliers across America.",
      },
      { property: "og:title", content: "BuildConnect USA — Verified Contractor Network" },
      {
        property: "og:description",
        content:
          "The professional network built for construction. Verified pros, project showcase, referrals, reviews.",
      },
    ],
  }),
  component: LandingPage,
});

const TRADES = [
  { name: "Foundation", icon: Layers },
  { name: "Framing", icon: Hammer },
  { name: "Roofing", icon: Home },
  { name: "Electrical", icon: Zap },
  { name: "Plumbing", icon: Droplet },
  { name: "HVAC", icon: Wind },
  { name: "Concrete", icon: Building2 },
  { name: "Drywall", icon: Layers },
  { name: "Painting", icon: PaintBucket },
  { name: "Tile & Flooring", icon: Layers },
  { name: "Windows & Doors", icon: Home },
  { name: "Landscaping", icon: TreePine },
];

const PLANS = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    description: "Get on the map. Test the network.",
    features: [
      "Basic company profile",
      "Up to 3 project posts",
      "10 connections",
      "Browse the directory",
    ],
    cta: "Start free",
    featured: false,
  },
  {
    name: "Pro",
    price: "$99",
    period: "per month",
    description: "Win more jobs. Stand out in your trade.",
    features: [
      "Verified badge",
      "Unlimited portfolio uploads",
      "Priority directory ranking",
      "Full referral board access",
      "Direct messaging",
    ],
    cta: "Go Pro",
    featured: true,
  },
  {
    name: "Elite",
    price: "$299",
    period: "per month",
    description: "Top of the network. Top of mind.",
    features: [
      "Everything in Pro",
      "Featured profile placement",
      "Lead alerts in your service area",
      "Premium project showcase",
      "Business analytics tools",
    ],
    cta: "Go Elite",
    featured: false,
  },
];

const TESTIMONIALS = [
  {
    quote:
      "BuildConnect filled my framing crew in a week. The referral board is where the real jobs are.",
    name: "Carlos M.",
    role: "General Contractor, Pasadena",
  },
  {
    quote:
      "The verified badge actually means something. Homeowners trust it. I've doubled my booked projects.",
    name: "Mel R.",
    role: "Foundation Specialist, LA County",
  },
  {
    quote:
      "Finally a network built for us, not LinkedIn suits. Project feed is genuinely useful.",
    name: "Tasha B.",
    role: "Electrical Subcontractor",
  },
];

const FAQS = [
  {
    q: "Who can join BuildConnect USA?",
    a: "Licensed contractors, GCs, architects, engineers, designers, suppliers, and homeowners looking for verified pros. We're starting with Los Angeles County and expanding nationally.",
  },
  {
    q: "How does verification work?",
    a: "Pro and Elite members upload their contractor license, insurance certificate, and business license. Our admin team reviews each document before issuing the verified badge.",
  },
  {
    q: "What does it cost to get started?",
    a: "Free forever. Pro is $99/month and Elite is $299/month if you want priority placement, unlimited project uploads, and lead alerts.",
  },
  {
    q: "Can homeowners use BuildConnect?",
    a: "Yes. The directory is public and SEO-friendly so homeowners can find verified contractors by trade, city, and license status without an account.",
  },
];

function LandingPage() {
  return (
    <>
      <Hero />
      <FeaturedTrades />
      <HowItWorks />
      <Benefits />
      <ProjectShowcase />
      <Pricing />
      <Testimonials />
      <FAQ />
      <CTA />
    </>
  );
}

function Hero() {
  return (
    <section className="relative isolate overflow-hidden bg-ink text-background">
      <div className="absolute inset-0 -z-10">
        <img
          src={hero}
          alt="Construction jobsite at golden hour"
          className="h-full w-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-ink/60 via-ink/70 to-ink" />
        <div className="absolute inset-0 grid-overlay opacity-30" />
      </div>

      <div className="container-app relative py-24 md:py-36">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 border border-gold/40 bg-gold/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-gold">
            <ShieldCheck className="h-3.5 w-3.5" />
            Verified contractor network
          </span>
          <h1 className="mt-6 font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight md:text-7xl">
            The Verified <br />
            <span className="text-gradient-gold">Contractor Network</span> <br />
            for America
          </h1>
          <p className="mt-6 max-w-xl text-lg text-background/80 md:text-xl">
            Showcase your work, connect with trusted construction professionals,
            and grow your business. Built for contractors, GCs, architects, and
            the people who hire them.
          </p>

          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/auth"
              search={{ mode: "signup" }}
              className="inline-flex items-center justify-center gap-2 bg-gold px-6 py-4 text-sm font-bold uppercase tracking-wider text-gold-foreground transition-transform hover:-translate-y-0.5"
            >
              <HardHat className="h-4 w-4" />
              Join as Contractor
            </Link>
            <Link
              to="/contractors"
              className="inline-flex items-center justify-center gap-2 border border-background/30 bg-background/5 px-6 py-4 text-sm font-bold uppercase tracking-wider text-background backdrop-blur transition-colors hover:bg-background/10"
            >
              <Search className="h-4 w-4" />
              Find Contractors
            </Link>
          </div>

          <div className="mt-12 grid max-w-2xl grid-cols-3 gap-6 border-t border-background/10 pt-8">
            <Stat label="Verified pros" value="2,400+" />
            <Stat label="Project posts" value="18K" />
            <Stat label="Trades covered" value="22" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-display text-3xl font-bold text-gold md:text-4xl">{value}</p>
      <p className="mt-1 text-xs uppercase tracking-widest text-background/60">{label}</p>
    </div>
  );
}

function FeaturedTrades() {
  return (
    <section className="border-b border-border py-20">
      <div className="container-app">
        <SectionHeader
          eyebrow="Trades on the network"
          title="Every trade. Every project."
          description="From foundation to finishes — find the licensed pros who actually do the work."
        />
        <div className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {TRADES.map((t) => (
            <div
              key={t.name}
              className="group flex flex-col items-center justify-center border border-border bg-card p-5 text-center transition-all hover:border-gold hover:shadow-[var(--shadow-gold)]"
            >
              <t.icon className="h-7 w-7 text-foreground/70 transition-colors group-hover:text-gold" />
              <p className="mt-3 text-sm font-medium">{t.name}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: HardHat,
      title: "Build your profile",
      desc: "License, insurance, service area, trade, project gallery. Get verified.",
    },
    {
      icon: Camera,
      title: "Showcase your work",
      desc: "Post project photos, before-and-afters, jobsite videos. Tag your trade.",
    },
    {
      icon: MessageSquare,
      title: "Connect & win jobs",
      desc: "Message GCs and homeowners, answer referrals, get reviews, repeat.",
    },
  ];
  return (
    <section className="bg-muted/50 py-20">
      <div className="container-app">
        <SectionHeader
          eyebrow="How it works"
          title="Three steps to more work."
        />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.title} className="relative border border-border bg-card p-8">
              <div className="absolute -top-4 left-8 bg-gold px-3 py-1 font-display text-sm font-bold text-gold-foreground">
                STEP {i + 1}
              </div>
              <s.icon className="mt-4 h-9 w-9 text-foreground" />
              <h3 className="mt-5 text-xl font-bold">{s.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Benefits() {
  const items = [
    { icon: ShieldCheck, title: "Verified license & insurance", desc: "Every Pro is reviewed by our team. Homeowners trust the badge." },
    { icon: Award, title: "Priority directory ranking", desc: "Show up first when GCs search your trade in your service area." },
    { icon: Users, title: "Active referral board", desc: "Real jobs, posted daily. Filter by trade, city, and budget." },
    { icon: Star, title: "Reviews that build trust", desc: "Verified project-based reviews. No fake ratings." },
  ];
  return (
    <section className="py-20">
      <div className="container-app">
        <SectionHeader
          eyebrow="Why verified pros choose us"
          title="The network you'd build for yourself."
        />
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {items.map((b) => (
            <div key={b.title} className="border-l-2 border-gold bg-card p-6">
              <b.icon className="h-7 w-7 text-gold" />
              <h3 className="mt-4 text-lg font-bold">{b.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{b.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ProjectShowcase() {
  const placeholders = [
    { trade: "Framing", city: "Pasadena, CA" },
    { trade: "Foundation", city: "Pomona, CA" },
    { trade: "Roofing", city: "Altadena, CA" },
  ];
  return (
    <section className="bg-ink py-20 text-background">
      <div className="container-app">
        <SectionHeader
          eyebrow="Project showcase"
          title="Real jobs. Real receipts."
          description="A social feed built for the trades. Photos, before/afters, jobsite progress."
          dark
        />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {placeholders.map((p, i) => (
            <div key={i} className="group overflow-hidden border border-background/10 bg-background/5">
              <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-steel/40 to-ink">
                <div className="absolute inset-0 grid-overlay opacity-40" />
                <div className="absolute bottom-4 left-4">
                  <span className="bg-gold px-2 py-1 text-xs font-bold uppercase tracking-wider text-gold-foreground">
                    {p.trade}
                  </span>
                </div>
              </div>
              <div className="p-5">
                <div className="flex items-center gap-2 text-xs text-background/60">
                  <Wrench className="h-3 w-3" />
                  {p.city}
                </div>
                <h4 className="mt-2 font-semibold">Custom build — Phase {i + 1}</h4>
                <p className="mt-1 text-sm text-background/70">
                  Concrete pour completed. Inspection passed. Moving to framing next week.
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-10 text-center">
          <Link
            to="/feed"
            className="inline-flex items-center gap-2 border border-gold px-6 py-3 text-sm font-bold uppercase tracking-wider text-gold transition-colors hover:bg-gold hover:text-gold-foreground"
          >
            See the feed <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section className="py-20" id="pricing">
      <div className="container-app">
        <SectionHeader
          eyebrow="Membership plans"
          title="Pricing that scales with your crew."
          description="Start free. Upgrade when you're ready to win more jobs."
        />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={
                "relative flex flex-col border bg-card p-8 " +
                (plan.featured
                  ? "border-gold shadow-[var(--shadow-gold)] md:-translate-y-4"
                  : "border-border")
              }
            >
              {plan.featured && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gold px-3 py-1 text-xs font-bold uppercase tracking-widest text-gold-foreground">
                  Most popular
                </div>
              )}
              <h3 className="font-display text-2xl font-bold uppercase">{plan.name}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
              <div className="mt-6 flex items-baseline gap-2">
                <span className="font-display text-5xl font-bold">{plan.price}</span>
                <span className="text-sm text-muted-foreground">/ {plan.period}</span>
              </div>
              <ul className="mt-6 flex-1 space-y-3 border-t border-border pt-6">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-3 text-sm">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className={
                  "mt-8 inline-flex items-center justify-center px-5 py-3 text-sm font-bold uppercase tracking-wider transition-colors " +
                  (plan.featured
                    ? "bg-gold text-gold-foreground hover:bg-gold/90"
                    : "border border-foreground text-foreground hover:bg-foreground hover:text-background")
                }
              >
                {plan.cta}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Testimonials() {
  return (
    <section className="border-y border-border bg-muted/50 py-20">
      <div className="container-app">
        <SectionHeader eyebrow="Built for builders" title="Pros say it best." />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {TESTIMONIALS.map((t) => (
            <figure key={t.name} className="border border-border bg-card p-7">
              <div className="flex gap-0.5 text-gold">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="h-4 w-4 fill-current" />
                ))}
              </div>
              <blockquote className="mt-4 text-base leading-relaxed">"{t.quote}"</blockquote>
              <figcaption className="mt-6 border-t border-border pt-4">
                <p className="text-sm font-bold">{t.name}</p>
                <p className="text-xs text-muted-foreground">{t.role}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function FAQ() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="py-20">
      <div className="container-app max-w-3xl">
        <SectionHeader eyebrow="FAQ" title="Questions we get a lot." />
        <div className="mt-10 divide-y divide-border border-y border-border">
          {FAQS.map((item, i) => {
            const isOpen = open === i;
            return (
              <div key={i}>
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left"
                >
                  <span className="font-display text-lg font-semibold">{item.q}</span>
                  {isOpen ? <Minus className="h-5 w-5 text-gold" /> : <Plus className="h-5 w-5 text-gold" />}
                </button>
                {isOpen && <p className="pb-5 text-muted-foreground">{item.a}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function CTA() {
  return (
    <section className="bg-ink py-20 text-background">
      <div className="container-app text-center">
        <h2 className="font-display text-4xl font-bold uppercase md:text-5xl">
          Get on the network. <span className="text-gold">Get to work.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-background/70">
          Free to join. Verified in days. Start showcasing your work to GCs and
          homeowners across LA County today.
        </p>
        <Link
          to="/auth"
          search={{ mode: "signup" }}
          className="mt-8 inline-flex items-center gap-2 bg-gold px-8 py-4 text-sm font-bold uppercase tracking-wider text-gold-foreground transition-transform hover:-translate-y-0.5"
        >
          Create your profile <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}

function SectionHeader({
  eyebrow,
  title,
  description,
  dark,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  dark?: boolean;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p
        className={
          "text-xs font-bold uppercase tracking-[0.2em] " +
          (dark ? "text-gold" : "text-gold")
        }
      >
        {eyebrow}
      </p>
      <h2
        className={
          "mt-3 font-display text-3xl font-bold uppercase md:text-4xl " +
          (dark ? "text-background" : "text-foreground")
        }
      >
        {title}
      </h2>
      {description && (
        <p
          className={
            "mt-4 text-base " +
            (dark ? "text-background/70" : "text-muted-foreground")
          }
        >
          {description}
        </p>
      )}
    </div>
  );
}
