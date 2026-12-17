import { Resend } from "resend";
import { renderAlertEmail, type Recipient, type AlertGroup } from "./render";
export interface AlertChannel {
  send(
    user: Recipient,
    groups: AlertGroup[],
    deliveryId?: string,
  ): Promise<void>;
}
export function createEmailChannel({
  resendApiKey,
  from,
  appUrl,
}: {
  resendApiKey: string;
  from: string;
  appUrl: string;
}): AlertChannel {
  const resend = new Resend(resendApiKey);
  return {
    async send(user, groups, deliveryId) {
      const message = renderAlertEmail({ appUrl, user, groups });
      const result = await resend.emails.send(
        { from, to: user.email, ...message },
        deliveryId ? { idempotencyKey: "watch/" + deliveryId } : undefined,
      );
      if (result.error)
        throw new Error("Alert delivery failed: " + result.error.name);
    },
  };
}
