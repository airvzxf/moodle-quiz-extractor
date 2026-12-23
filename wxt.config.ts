import { defineConfig } from 'wxt';

// Permisos mínimos: la extensión sólo actúa sobre la pestaña activa cuando la
// persona pulsa el icono (activeTab). No hay host_permissions ni <all_urls>.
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

// WXT_SMOKE=1 sólo para las pruebas de humo: el popup se abre como pestaña y no
// recibe activeTab, así que se concede el servidor local de pruebas.
const smoke = process.env.WXT_SMOKE === '1';

export default defineConfig({
  srcDir: 'src',
  outDir: smoke ? '.output-smoke' : '.output',
  // El ZIP de fuentes se envía a AMO. Lista cerrada: sólo lo necesario para
  // compilar. Así nunca entra HTML de Moodle (resources/, tests/fixtures/).
  zip: { includeSources: SOURCES_ZIP },
  manifest: {
    // Textos en public/_locales/. Chrome Web Store toma de aquí el idioma
    // principal de la ficha, inglés, y sólo admite otro si el paquete lo declara
    // así; la interfaz sigue sólo en español.
    default_locale: 'en',
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    permissions: MANIFEST_PERMISSIONS,
    ...(smoke
      ? {
          host_permissions: ['http://127.0.0.1/*'],
          // Firefox (BiDi) no deja navegar a moz-extension://; la prueba abre
          // el popup desde la página falsa con window.open.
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
