// Ready-made client messages so anyone (judges included) can try the app in one click.
export interface Sample { id: string; label: string; text: string }

export const SAMPLES: Sample[] = [
  {
    id: "vague-email",
    label: "Vague startup email",
    text: `Hi there,

We're a small clinic and we need a simple, modern booking portal ASAP. Patients should be able to book online and it should be fast and easy to manage. Maybe payments later, something like Practo but cheaper.

Our current site is quite old. We'll send the logo. Budget is flexible.

Thanks,
Dr. Mehta`,
  },
  {
    id: "slack-thread",
    label: "Messy Slack thread",
    text: `@anita: hey, client wants the dashboard thing for their sales team
@raj: which client?
@anita: Brightline. they said "clean, like Notion" and they need it by next month
@raj: do they have designs?
@anita: not sure, maybe. they mentioned exporting reports to Excel and a login with Google
@raj: budget?
@anita: around 5k I think, could stretch
@raj: ok, who signs off on their side?
@anita: probably Karan, or his boss`,
  },
  {
    id: "contradictory",
    label: "Contradictory agency request",
    text: `Hello team,

We need a marketing website with 5 pages and a blog. Launch must be 15 March 2027 for the trade show. Actually, the trade show might move, so let's say sometime in April instead.

Budget is $12,000. We do NOT need an online shop for now, but it would be nice if the site could sell tickets later.

Our designer will send the brand guidelines. Please make it premium and user-friendly.

Best,
Sofia (Marketing Lead)`,
  },
  {
    id: "clear-request",
    label: "Clear, detailed request",
    text: `Hi,

We need a booking website for our yoga studio, for web and mobile browsers.
- Budget: $8,000
- Launch date: 15 May 2027
- Maria (the owner) approves the designs and signs off.
- Scope: class booking and payments only, no online shop.
- Customers and instructors need separate logins with email.
- Payments through Stripe.
- Sync classes with Google Calendar.
- We will supply all photos and text, and our logo.
- You host it on our domain, and we need GDPR compliance.
- We will test it ourselves before launch.
- Please include 3 months of support after launch.
- English only.

Thanks,
Maria`,
  },
];
