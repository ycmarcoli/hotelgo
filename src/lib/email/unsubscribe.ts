import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const payload = z.object({
  userId: z.string().min(1),
  watchId: z.string().min(1).nullable(),
});
function signature(data: string, secret: string) {
  if (!secret) throw new Error("AUTH_SECRET is required");
  return createHmac("sha256", secret)
    .update("unsubscribe." + data)
    .digest("base64url");
}
export function signUnsubscribeToken(
  p: z.infer<typeof payload>,
  secret: string,
) {
  const data = Buffer.from(JSON.stringify(p)).toString("base64url");
  return data + "." + signature(data, secret);
}
export function verifyUnsubscribeToken(token: string, secret: string) {
  const [data, mac, extra] = token.split(".");
  if (!secret || !data || !mac || extra !== undefined) return null;
  const expected = Buffer.from(signature(data, secret)),
    supplied = Buffer.from(mac);
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    return null;
  try {
    return payload.parse(
      JSON.parse(Buffer.from(data, "base64url").toString("utf8")),
    );
  } catch {
    return null;
  }
}
