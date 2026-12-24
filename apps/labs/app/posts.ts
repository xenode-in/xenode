export type Post = {
  slug: string;
  title: string;
  date: string;
  category: string;
  artwork: "layers" | "lens" | "threads";
  paragraphs: string[];
};

const entries: Post[] = [
  {
    slug: "introducing-xenode-labs",
    title: "Introducing Xenode Labs",
    date: "2026-12-24",
    category: "Announcement",
    artwork: "threads",
    paragraphs: [
      "When you drop a photo into Xenode, a lot happens before it reaches storage. Your browser prepares a preview, encrypts the photo, and keeps track of the transfer in case your connection drops. Each of those steps started with a design question.",
      "We’re opening Xenode Labs to share those questions as we build. Some entries will walk through a product change you can see. Others will follow a small experiment, including what we tried and why we changed course.",
      "The moving landscape on this page is the first experiment. It’s made of individual points of light. Where the surface folds back on itself, more points land in the same place and a bright ridge appears. Try the arrows to see what happens when we rearrange the same points.",
    ],
  },
  {
    slug: "one-interface",
    title: "One interface for Drive, Photos, and Accounts",
    date: "2026-12-22",
    category: "Design",
    artwork: "layers",
    paragraphs: [
      "Switching from a folder in Drive to an album in Photos used to mean learning a different layout. The account menu moved, page headings changed, and on a phone, finding your way back took extra effort.",
      "The three apps now share the same navigation, product switcher, and account menu. In Photos, selecting a picture brings the available actions within reach on a small screen. Upload progress stays visible there, too.",
      "Sharing the interface also gives us one place to improve it. A change to keyboard navigation in the common menu can reach all three products together.",
    ],
  },
  {
    slug: "remembering-a-browser",
    title: "What it means to remember a browser",
    date: "2026-10-18",
    category: "Engineering",
    artwork: "lens",
    paragraphs: [
      "Opening an encrypted file involves two separate questions. Are you signed in to the right account? And can this browser unlock your Vault? Keeping those questions separate matters on a device you share.",
      "You can choose to let Accounts remember this browser for Vault unlock for 30 days. The browser stores a protected copy of the key it needs. Accounts checks the deadline when the browser tries to use that copy again.",
      "This choice leaves your sign-in session and two-factor settings alone. You may still be asked to sign in during the 30 days. When the time is up, you’ll need to unlock your Vault again.",
    ],
  },
];

export const posts = entries.sort((a, b) => b.date.localeCompare(a.date));
