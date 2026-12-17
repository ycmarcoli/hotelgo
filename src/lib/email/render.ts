import type { WatchKind } from "~/lib/types";
import type { NewAlert } from "~/lib/alerts/rules";
import { LOWEST_INCLUDES_TAXES } from "~/lib/serpapi/config";
import { signUnsubscribeToken } from "./unsubscribe";

export type EmailAlert = Omit<NewAlert, "propertyToken"> & {
  isTeaser: boolean;
  id?: string;
};
export type AlertGroup = {
  watchId: string;
  label: string;
  alerts: EmailAlert[];
};
export type Recipient = { id: string; email: string };
export const priceLabel = LOWEST_INCLUDES_TAXES
  ? "per night, incl. taxes & fees"
  : "per night, before taxes & fees";
export function watchLabel(w: {
  kind: WatchKind;
  placeQuery: string | null;
  hotelName: string | null;
  checkIn: string;
  checkOut: string;
  maxPricePerNight: number;
}) {
  const start = new Date(w.checkIn),
    end = new Date(w.checkOut);
  const formatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const dateRange =
    formatter.format(start) +
    "–" +
    (start.getUTCMonth() === end.getUTCMonth()
      ? end.getUTCDate()
      : formatter.format(end));
  return [
    w.kind === "area" ? w.placeQuery : w.hotelName,
    dateRange,
    "under $" + w.maxPricePerNight,
  ].join(" · ");
}
function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function renderAlertEmail({
  appUrl,
  user,
  groups,
}: {
  appUrl: string;
  user: Recipient;
  groups: AlertGroup[];
}) {
  const url = (path: string) => new URL(path, appUrl).href;
  const unsubscribe = (watchId: string | null) =>
    url(
      "/unsubscribe?token=" +
        signUnsubscribeToken(
          { userId: user.id, watchId },
          process.env.AUTH_SECRET ?? "",
        ),
    );
  const n = groups.flatMap((g) => g.alerts).filter((a) => !a.isTeaser).length;
  const subject = n
    ? n + " hotel" + (n === 1 ? "" : "s") + " dropped under your budget"
    : "Prices dropped in " + (groups[0]?.label.split(" · ")[0] ?? "your area");
  const text = [subject],
    html = [
      '<div style="max-width:580px;margin:auto;font:16px/1.6 Arial;color:#121417"><b>HotelGo</b><h1 style="font-size:24px">' +
        escape(subject) +
        "</h1>",
    ];
  function line(message: string, href?: string | null) {
    const link = href && /^https?:\/\//i.test(href) ? href : null;
    text.push(link ? message + " " + link : message);
    html.push(
      link
        ? '<a style="color:#075c3b" href="' +
            escape(link) +
            '">' +
            escape(message) +
            "</a><br>"
        : "<div>" + escape(message) + "</div>",
    );
  }
  for (const g of groups) {
    html.push('<hr style="border:1px solid #e2e3de">');
    line(g.label + " " + priceLabel);
    const hidden = g.alerts.filter((a) => a.isTeaser).length;
    if (hidden) {
      const parts = g.label.split(" · ");
      const place = parts.slice(0, -2).join(" · ");
      const budget = parts.at(-1);
      line(
        hidden +
          " more hotel" +
          (hidden === 1 ? "" : "s") +
          " in " +
          place +
          " dropped " +
          budget +
          ". Upgrade to Traveler to see them.",
        url("/upgrade"),
      );
    }
    for (const a of g.alerts) {
      if (a.isTeaser) continue;
      line(
        [
          a.name,
          a.hotelClass && a.hotelClass + " stars",
          a.guestRating && "Rated " + a.guestRating + "/5",
        ]
          .filter(Boolean)
          .join(" · "),
        a.link,
      );
      line(
        [
          "$" + a.price + " " + priceLabel,
          a.source ?? "Google Hotels",
          a.freeCancellation && "Free cancellation",
        ]
          .filter(Boolean)
          .join(" · "),
      );
      if (a.id) line("Watch this hotel", url("/dashboard#alert-" + a.id));
    }
    line("Unsubscribe from this watch", unsubscribe(g.watchId));
  }
  line("Manage watches", url("/dashboard"));
  line("Unsubscribe from all alerts", unsubscribe(null));
  line("HotelGo · Price alerts for " + user.email);
  return { subject, html: html.join("") + "</div>", text: text.join("\n") };
}
