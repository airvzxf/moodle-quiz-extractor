import { defineConfig } from 'wxt';

// Minimal permissions: the extension only acts on the active tab when the person
// clicks the icon (activeTab). There are no host_permissions and no <all_urls>.
export const MANIFEST_PERMISSIONS = ['activeTab', 'scripting', 'storage', 'downloads'];

export const SOURCES_ZIP = [
  'src/**',
  'public/**',
  'LICENSE',
  'PRIVACY.md',
  'README.md',
  'package.json',
  'pnpm-lock.yaml',
  'tsconfig.json',
  'wxt.config.ts',
];

// WXT_SMOKE=1 only for the smoke tests: the popup opens as a tab and does not
// get activeTab, so it is granted access to the local test server.
const smoke = process.env.WXT_SMOKE === '1';

export default defineConfig({
  srcDir: 'src',
  outDir: smoke ? '.output-smoke' : '.output',
  // The source ZIP is sent to AMO. Closed list: only what is needed to build.
  // This way Moodle HTML (resources/, tests/fixtures/) never gets in.
  zip: { includeSources: SOURCES_ZIP },
  manifest: {
    // Texts in public/_locales/, only for the manifest. The Chrome Web Store takes
    // from here the main language of the listing, English, and only accepts another
    // one if the package declares it this way. es_419 (Latin America) repeats es
    // because the store does not use es there: it would show the listing in English.
    // Those of the interface are in src/i18n/: browser.i18n cannot change language
    // while the extension runs.
    default_locale: 'en',
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    permissions: MANIFEST_PERMISSIONS,
    ...(smoke
      ? {
          host_permissions: ['http://127.0.0.1/*'],
          // Firefox (BiDi) does not allow navigating to moz-extension://; the
          // test opens the popup from the fake page with window.open.
          web_accessible_resources: [{ resources: ['popup.html'], matches: ['http://127.0.0.1/*'] }],
        }
      : {}),
    action: { default_title: '__MSG_extName__' },
    browser_specific_settings: {
      gecko: {
        id: 'quiztractor@rovisoft.net',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  },
});
