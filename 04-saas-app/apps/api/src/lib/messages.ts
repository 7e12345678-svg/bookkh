import { HOLD_MINUTES } from "./time";

// All user-facing Telegram text lives here, so it is easy to translate to Khmer.
export const t = {
  linked: "Connected! You will now receive your booking updates here.",
  linkExpired: "This link has expired. Please generate a new one in the BookKH app.",
  startHelp: "Hi! To connect your account, open the connect link from your BookKH account.",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export interface BookingForMsg {
  status: string;
  startsAt: Date;
  service: { name: string; priceCents: number; depositCents: number };
  shop: { name: string; timezone: string };
  customer: { name: string; phone: string | null };
  staff: { user: { name: string } };
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: "is waiting for the deposit",
  CONFIRMED: "has been confirmed",
  CANCELLED: "has been cancelled",
  COMPLETED: "is completed",
  NO_SHOW: "was marked as no-show",
};

// Try "km-KH" instead of "en-GB" if you want Khmer dates
export const fmtWhen = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);

function details(b: BookingForMsg) {
  return [
    `<b>${esc(b.service.name)}</b> at <b>${esc(b.shop.name)}</b>`,
    `When: ${fmtWhen(b.startsAt, b.shop.timezone)}`,
    `With: ${esc(b.staff.user.name)}`,
    `Price: ${money(b.service.priceCents)}`,
  ].join("\n");
}

export type BookingEvent = "created" | "updated";

export function customerBookingText(event: BookingEvent, b: BookingForMsg) {
  if (event === "created") {
    const head = b.status === "CONFIRMED" ? "<b>Booking confirmed</b>" : "<b>Booking received</b>";
    const note =
      b.status === "PENDING"
        ? `\n\nDeposit due: ${money(b.service.depositCents)}. Your slot is held for ${HOLD_MINUTES} minutes.`
        : "";
    return `${head}\n\n${details(b)}${note}`;
  }
  return `<b>Your booking ${STATUS_LABEL[b.status] ?? b.status.toLowerCase()}</b>\n\n${details(b)}`;
}

export function shopBookingText(event: BookingEvent, b: BookingForMsg) {
  const who = `Customer: ${esc(b.customer.name)}${b.customer.phone ? ` (${esc(b.customer.phone)})` : ""}`;
  const head =
    event === "created"
      ? "<b>New booking</b>"
      : `<b>Booking ${STATUS_LABEL[b.status] ?? b.status.toLowerCase()}</b>`;
  return `${head}\n\n${details(b)}\n${who}`;
}

export function reminderText(b: BookingForMsg) {
  return `<b>Reminder: your appointment is coming up</b>\n\n${details(b)}`;
}
