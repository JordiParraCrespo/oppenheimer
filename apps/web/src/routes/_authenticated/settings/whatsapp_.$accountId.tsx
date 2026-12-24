import { createFileRoute } from '@tanstack/react-router';
import { WhatsappNumberScreen } from '@/whatsapp/screens/whatsapp-number';
import { whatsappChatsSearchSchema } from '@/whatsapp/tables/whatsapp-chats-table/lib/chats-search';

/**
 * Settings → WhatsApp → one number: its default bot and every chat it has
 * seen, with who answers each. Un-nested from Settings → WhatsApp, which
 * renders no outlet.
 */
export const Route = createFileRoute('/_authenticated/settings/whatsapp_/$accountId')({
  validateSearch: whatsappChatsSearchSchema,
  component: WhatsappNumberRoute,
});

function WhatsappNumberRoute() {
  const { accountId } = Route.useParams();
  return <WhatsappNumberScreen accountId={accountId} />;
}
