import { defineResource } from '@oppenheimer/backend-authz';

/** The paid plans a workspace keeps, entered by hand: workspace-owned like the calendar. */
export const SubscriptionResource = defineResource({
  subject: 'Subscription',
  label: 'Subscriptions',
  group: 'control-plane',

  actions: [
    { name: 'read', label: 'View subscriptions and their spend' },
    { name: 'create', label: 'Add subscriptions' },
    { name: 'update', label: 'Change subscriptions' },
    { name: 'delete', label: 'Remove subscriptions' },
  ],

  keys: {
    organization: 'organizationId',
    id: 'id',
  },

  scopes: ['organization'],
  credentialScope: 'subscriptions',
});
