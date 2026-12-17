import { consumerModules } from '@oppenheimer/frontend-consumer';
import { OppenheimerApp } from '@oppenheimer/frontend-core/di';
import { createEventSourceFactory, ExpoSecureStoreService } from '@oppenheimer/frontend-mobile';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  apiBaseUrl,
  mobileAuthClient,
  mobileDeviceAccounts,
  sessionCookieHeaders,
} from './auth-client';

export const app = OppenheimerApp.create({
  apiBaseUrl,
  storage: new ExpoSecureStoreService(),
  // The phone keeps each account's cookie itself, so it lists and signs out
  // its accounts from that store rather than through the API's façade.
  deviceAccounts: mobileDeviceAccounts,
  authClient: mobileAuthClient,
  // What the API can target a flag on besides the session: this platform, at
  // this build.
  featureFlags: {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version,
  },
  // React Native has no EventSource: the workspace's change feed dials
  // through XHR, carrying the session cookie the app holds.
  eventSource: createEventSourceFactory(sessionCookieHeaders),
  // Loading the consumer product's modules is what makes this app that product.
  modules: consumerModules,
});
