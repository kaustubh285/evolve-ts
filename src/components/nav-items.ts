import {
  CalendarCheck,
  Dumbbell,
  HeartPulse,
  House,
  type LucideIcon,
} from "lucide-react";

type NavItem = {
  label: string;
  to: "/" | "/check-in" | "/workout" | "/health" | "/expense";
  icon: LucideIcon;
};

/** The app's top-level pages. Header links and side nav both render this. */
export const NAV_ITEMS: NavItem[] = [
  { label: "Home", to: "/", icon: House },
  // UI name only: the route, code and tables keep "check-in".
  { label: "D-Sol", to: "/check-in", icon: CalendarCheck },
  { label: "Workouts", to: "/workout", icon: Dumbbell },
  { label: "Health", to: "/health", icon: HeartPulse },
  // Expenses: hidden until the page exists (/expense is still a "Coming soon" stub).
];
