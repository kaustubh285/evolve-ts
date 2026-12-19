import {
  CalendarCheck,
  Dumbbell,
  HeartPulse,
  House,
  type LucideIcon,
} from "lucide-react";

type Section = "/" | "/check-in" | "/gym" | "/health" | "/expense";

type NavItem = {
  label: string;
  /** Where the link goes. */
  to: Section | "/gym/history";
  /** The pages it's highlighted on: this path and everything under it. */
  section: Section;
  icon: LucideIcon;
};

/** The app's top-level pages. Header links, side nav and bottom nav all render this. */
export const NAV_ITEMS: NavItem[] = [
  { label: "Home", to: "/", section: "/", icon: House },
  // UI name only: the route, code and tables keep "check-in".
  {
    label: "D-Sol",
    to: "/check-in",
    section: "/check-in",
    icon: CalendarCheck,
  },
  // UI name only: the route, code and tables keep "gym".
  // Opens the history (days, library, Today). Highlighted on every D-Terra page.
  { label: "D-Terra", to: "/gym/history", section: "/gym", icon: Dumbbell },
  { label: "Health", to: "/health", section: "/health", icon: HeartPulse },
  // Expenses: hidden until the page exists (/expense is still a "Coming soon" stub).
];
