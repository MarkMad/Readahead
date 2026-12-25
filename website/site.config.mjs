// Where the website lives and what it links to. To move it (another domain, another repository), change it here
// only. SITE_URL in the environment overrides `url` for one build, e.g. SITE_URL=https://readahead.app npm run build.
//
// In the translations (src/i18n/*.json) and page text (src/fragments/), write {{site}}, {{repo}}, {{sponsor}},
// {{webApp}}, {{plugins}} or {{issues}} instead of these addresses: they are filled in when the site is built.
export default {
  /** The address the site is served at, with its folder if it has one, and no slash at the end. */
  url: process.env.SITE_URL || 'https://readaheadnow.com',
  /** The GitHub repository: owner/name. Downloads come from its latest release. */
  repo: 'TimurCravtov/Readahead',
  /** The app's page in each store that has it. Empty while a store does not: its links are left out. */
  stores: {
    microsoft: 'https://apps.microsoft.com/detail/9P5XVC570V1F',
    // Once it is out: https://play.google.com/store/apps/details?id=dev.readahead.app
    googlePlay: '',
    appStore: '',
  },
  /** The web version of the app. */
  webApp: 'https://online.readaheadnow.com',
  /** The plugin store's website (its repository: TimurCravtov/ReadaheadPluginStore). */
  plugins: 'https://plugins.readaheadnow.com',
  /** Where to support the project. */
  sponsor: 'https://github.com/sponsors/TimurCravtov',
  /** Google Search Console's proof that the site is ours (on the front address). Empty to leave it out. */
  googleSiteVerification: 'J7pGJXapzV8Ceb-qoIA1k3WNkMKdobAF11ZCfAmb6ow',
}
