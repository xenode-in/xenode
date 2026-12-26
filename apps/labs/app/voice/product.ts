export const product = {
  name: "Freefall",
  path: "/freefall",
  summary:
    "Control your Windows PC with your voice, from opening apps to editing notes.",
  platform: "Windows",
  price: null as string | null,
  description:
    "Control your computer with your voice. Open apps, edit notes and find your way around the screen, hands-free.",
};

type Scene = {
  title: string;
  windowTitle: string;
  initial: string[];
  steps: {
    command: string;
    result: string;
    rows: string[];
    highlight?: number;
  }[];
};

export const demos: Scene[] = [
  {
    title: "Edit a list",
    windowTitle: "Shopping list",
    initial: ["Coffee"],
    steps: [
      {
        command: "Add milk and bread to my shopping list.",
        result: "Milk and bread added.",
        rows: ["Coffee", "Milk", "Bread"],
      },
      {
        command: "No, make that oat milk.",
        result: "Milk changed to oat milk.",
        rows: ["Coffee", "Oat milk", "Bread"],
      },
    ],
  },
  {
    title: "Find a setting",
    windowTitle: "Settings",
    initial: ["Opening Settings…"],
    steps: [
      {
        command: "Open settings.",
        result: "Settings opened.",
        rows: ["Account", "Appearance", "Notifications"],
      },
      {
        command: "Show me where to change the colors.",
        result: "Appearance highlighted.",
        rows: ["Account", "Appearance", "Notifications"],
        highlight: 1,
      },
    ],
  },
  {
    title: "Navigate mail",
    windowTitle: "Inbox",
    initial: ["Opening Mail…"],
    steps: [
      {
        command: "Open my mail.",
        result: "Inbox opened.",
        rows: ["Train tickets", "Weekend plans", "Book club"],
      },
      {
        command: "Open the second one.",
        result: "The second message opened.",
        rows: ["Weekend plans", "How about a picnic at the lake on Saturday?"],
      },
    ],
  },
];

export function frameAt(scene: Scene, frame: number) {
  const step = scene.steps[Math.floor(frame / 2)]!;
  const visible = scene.steps[Math.floor((frame - 1) / 2)];
  return {
    command: step.command,
    result: frame % 2 ? step.result : null,
    rows: visible?.rows ?? scene.initial,
    highlight: visible?.highlight,
    done: frame === scene.steps.length * 2 - 1,
  };
}
