import type { PermissionGroup } from './definition.js';

export const HOSTS_GROUP: PermissionGroup = {
  resource: 'hosts',
  label: 'Hosts',
  description: 'The machines the credential owner has paired, and the tokens that pair them.',
  levels: {
    read: {
      scope: 'hosts:read',
      label: 'Read',
      description: 'List hosts, their capabilities and their pending pairing tokens.',
      policies: [{ action: 'read', subject: 'Host' }],
    },
    write: {
      scope: 'hosts:write',
      label: 'Edit',
      description: 'Mint and revoke pairing tokens, rename a host, and unpair one.',
      policies: [
        { action: 'create', subject: 'Host' },
        { action: 'update', subject: 'Host' },
        { action: 'delete', subject: 'Host' },
      ],
    },
  },
};

export const HOST_DESKTOPS_GROUP: PermissionGroup = {
  resource: 'host-desktops',
  label: 'Host desktops',
  description:
    "The screens of the credential owner's hosts, live, where their owner shares them: watched, and clicked and typed into once in control.",
  // A screen and its mouse and keyboard are the machine. Apart from `hosts`,
  // so a credential that manages hosts never gains control of one, and no
  // grant made before desktops existed carries it.
  sensitive: true,
  levels: {
    read: {
      scope: 'host-desktops:read',
      label: 'Read',
      description:
        'Nothing on its own: a desktop is opened with Edit, since whoever watches one can take control.',
      policies: [{ action: 'read', subject: 'Host' }],
    },
    write: {
      scope: 'host-desktops:write',
      label: 'Edit',
      description: "Open a host's desktop, watch it, and take control of its mouse and keyboard.",
      policies: [{ action: 'update', subject: 'Host' }],
    },
  },
};
