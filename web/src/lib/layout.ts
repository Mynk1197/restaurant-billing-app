// Distance from the screen bottom to just above BottomNav: its pt-2
// (0.5rem) + 4rem bar + a 0.25rem gap, on top of the bottom padding it
// keeps for the iPhone home indicator. Screens that pin a bar above the
// nav (Billing's and Tables' cart bar) sit at this offset.
export const NAV_OFFSET = 'calc(4.75rem + max(env(safe-area-inset-bottom), 0.5rem))'
